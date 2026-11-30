import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  AnatomicalStructureMeta,
  CardiacCameraPreset,
  SimulationQualityTier,
  SimulationRuntimeType
} from '../types/simulation';
import {
  CardiacCycleState,
  evaluateCardiacCycle
} from '../engine/cardiacCyclePhysics';

interface CardiacCycleThreeCanvasProps {
  runtime: SimulationRuntimeType;
  glbBytes?: Uint8Array | null;
  structures: AnatomicalStructureMeta[];
  isPlaying: boolean;
  heartRateBpm: number;
  playbackSpeed: number;
  seekPhaseNorm: number;
  seekVersion: number;
  cutawayMode: boolean;
  showLabels: boolean;
  soundEnabled: boolean;
  qualityTier: SimulationQualityTier;
  selectedStructureId: string | null;
  cameraPreset: CardiacCameraPreset;
  cameraPresetVersion: number;
  resetCameraVersion: number;
  onSelectStructure: (structureId: string) => void;
  onStateSample: (state: CardiacCycleState) => void;
  onRendererInfo?: (info: { backend: string; webGpuSupported: boolean; softwareGl: boolean }) => void;
}

const CAMERA_PRESET_VIEWS: Record<
  CardiacCameraPreset,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  anterior: { pos: [0.22, 0.42, 5.25], target: [0.0, 0.16, 0.0] },
  cutaway: { pos: [0.55, 0.25, 4.35], target: [0.02, 0.05, 0.06] },
  valves: { pos: [0.05, 3.65, 2.75], target: [0.0, 0.28, 0.1] },
  posterior: { pos: [-0.35, 0.45, -5.15], target: [0.0, 0.22, -0.05] }
};

function isSoftwareGlContext(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const rendererName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
  return /swiftshader|llvmpipe|softpipe|mesa.*software|angle.*swiftshader/i.test(rendererName);
}

function resolveEffectivePixelRatio(tier: SimulationQualityTier, softwareGl: boolean): number {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  if (softwareGl || tier === 'low') return Math.min(dpr, 1.0);
  if (tier === 'medium') return Math.min(dpr, 1.45);
  if (tier === 'high') return Math.min(dpr, 2.0);
  const isSmallScreen = typeof window !== 'undefined' && window.innerWidth < 768;
  return isSmallScreen ? Math.min(dpr, 1.45) : Math.min(dpr, 1.85);
}

/**
 * Generates an organic striated myocardial muscle-fiber normal/bump CanvasTexture
 * 100% offline in memory (zero external textures).
 */
function createMyocardiumFiberTexture(): { bumpMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 256;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  if (bCtx && rCtx) {
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#6c6c6c';
    rCtx.fillRect(0, 0, size, size);

    // Helical myocardial fiber bundles
    for (let i = 0; i < 160; i++) {
      const y = (i / 160) * size;
      const shade = 105 + Math.floor(Math.sin(i * 0.65) * 32 + (i % 5) * 6);
      bCtx.strokeStyle = `rgb(${shade},${shade},${shade})`;
      bCtx.lineWidth = 1.6;
      bCtx.beginPath();
      for (let x = 0; x <= size; x += 16) {
        const wave = Math.sin((x / size) * Math.PI * 2 + i * 0.14) * 5;
        if (x === 0) bCtx.moveTo(x, y + wave);
        else bCtx.lineTo(x, y + wave);
      }
      bCtx.stroke();

      const rShade = 85 + Math.floor(Math.cos(i * 0.48) * 28);
      rCtx.strokeStyle = `rgb(${rShade},${rShade},${rShade})`;
      rCtx.lineWidth = 1.8;
      rCtx.beginPath();
      rCtx.moveTo(0, y);
      rCtx.lineTo(size, y + Math.sin(i * 0.3) * 4);
      rCtx.stroke();
    }

    // Subtle micro-capillary surface detail
    bCtx.strokeStyle = 'rgba(215,215,215,0.22)';
    bCtx.lineWidth = 0.9;
    for (let k = 0; k < 28; k++) {
      const sx = (k * 37) % size;
      const sy = (k * 61) % size;
      bCtx.beginPath();
      bCtx.moveTo(sx, sy);
      bCtx.quadraticCurveTo(sx + 18, sy + 14, sx + 34, sy + 6);
      bCtx.stroke();
    }
  }

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(3, 3);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(3, 3);

  return { bumpMap, roughnessMap };
}

/**
 * Synthesizes crisp offline S1 ("lub") and S2 ("dub") cardiac auscultation tones via Web Audio API.
 */
class ProceduralHeartSoundEngine {
  private ctx: AudioContext | null = null;
  private lastS1Time = 0;
  private lastS2Time = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      try {
        this.ctx = new AudioCtor();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public trigger(kind: 's1' | 's2'): void {
    const nowMs = performance.now();
    if (kind === 's1' && nowMs - this.lastS1Time < 260) return;
    if (kind === 's2' && nowMs - this.lastS2Time < 260) return;
    if (kind === 's1') this.lastS1Time = nowMs;
    else this.lastS2Time = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    filter.type = 'lowpass';
    if (kind === 's1') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(64, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.11);
      filter.frequency.setValueAtTime(140, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.28, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.15);
    } else {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(98, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.085);
      filter.frequency.setValueAtTime(220, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.22, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.1);
    }
  }

  public dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

function tagStructureRecursive(obj: THREE.Object3D, structureId: string): void {
  obj.userData.structureId = structureId;
  obj.traverse((child) => {
    child.userData.structureId = structureId;
  });
}

interface HeartRigHandles {
  root: THREE.Group;
  rightAtrium: THREE.Group;
  rightVentricle: THREE.Group;
  leftAtrium: THREE.Group;
  leftVentricle: THREE.Group;
  coronaryGroup: THREE.Group;
  septumConduction: THREE.Group;
  saNodeMat: THREE.MeshStandardMaterial;
  avNodeMat: THREE.MeshStandardMaterial;
  purkinjeMat: THREE.MeshStandardMaterial;
  cutawayWallMaterials: THREE.MeshPhysicalMaterial[];
  chordaeMeshes: THREE.Mesh[];
  valves: {
    tricuspid: THREE.Object3D[];
    pulmonary: THREE.Object3D[];
    mitral: THREE.Object3D[];
    aortic: THREE.Object3D[];
  };
  deoxygenatedFlow: {
    instanced: THREE.InstancedMesh;
    curve: THREE.CatmullRomCurve3;
    offsets: Float32Array;
  };
  oxygenatedFlow: {
    instanced: THREE.InstancedMesh;
    curve: THREE.CatmullRomCurve3;
    offsets: Float32Array;
  };
  structureAnchorPositions: Record<string, THREE.Vector3>;
  selectableMeshes: THREE.Mesh[];
  texturesToDispose: THREE.Texture[];
}

function createAnatomicalValveAssembly(
  structureId: string,
  ringColor: number,
  leafletColor: number,
  radius: number,
  leafletCount: number,
  selectableMeshes: THREE.Mesh[],
  withChordaeAnchor = false
): { group: THREE.Group; leafletPivots: THREE.Object3D[]; chordae: THREE.Mesh[] } {
  const group = new THREE.Group();
  const chordae: THREE.Mesh[] = [];

  // Fibrous annulus ring
  const ringMat = new THREE.MeshPhysicalMaterial({
    color: ringColor,
    roughness: 0.3,
    metalness: 0.08,
    clearcoat: 0.45
  });
  const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.16, 16, 32), ringMat);
  ringMesh.rotation.x = Math.PI / 2;
  group.add(ringMesh);
  selectableMeshes.push(ringMesh);

  // Translucent pearlescent collagen valve cusps
  const leafletMat = new THREE.MeshPhysicalMaterial({
    color: leafletColor,
    roughness: 0.22,
    metalness: 0.02,
    clearcoat: 0.65,
    sheen: 0.4,
    side: THREE.DoubleSide
  });

  const leafletPivots: THREE.Object3D[] = [];
  const leafletGeom = new THREE.CircleGeometry(radius * 0.9, 16, 0, Math.PI);

  for (let i = 0; i < leafletCount; i++) {
    const angle = (i / leafletCount) * Math.PI * 2;
    const radialHolder = new THREE.Group();
    radialHolder.rotation.y = angle;

    const pivot = new THREE.Group();
    pivot.position.set(radius * 0.84, 0, 0);

    const cusp = new THREE.Mesh(leafletGeom, leafletMat);
    cusp.rotation.x = -Math.PI / 2;
    cusp.position.set(-radius * 0.42, 0, 0);
    cusp.scale.set(0.58, 0.88, 1);
    pivot.add(cusp);
    selectableMeshes.push(cusp);

    if (withChordaeAnchor) {
      // Fine fibrous chordae tendineae descending toward ventricular papillary muscles
      const chordMat = new THREE.MeshStandardMaterial({
        color: 0xfef9c3,
        roughness: 0.35,
        metalness: 0.02
      });
      for (let c = -1; c <= 1; c += 2) {
        const chordGeo = new THREE.CylinderGeometry(0.008, 0.006, 0.46, 6);
        const chord = new THREE.Mesh(chordGeo, chordMat);
        chord.position.set(-radius * 0.32, -0.23, c * 0.045);
        chord.rotation.z = c * 0.12;
        pivot.add(chord);
        chordae.push(chord);
      }
    }

    radialHolder.add(pivot);
    group.add(radialHolder);
    leafletPivots.push(pivot);
  }

  tagStructureRecursive(group, structureId);
  return { group, leafletPivots, chordae };
}

/**
 * Builds a high-precision sculpted composite anatomical 3D heart model:
 * - Organic asymmetric ventricular chambers with striated myocardial fiber bump/roughness maps
 * - Coronary vascular tree (LAD, LCx, RCA, Great Cardiac Vein) & epicardial sulcus accents
 * - Internal trabeculae, papillary muscles, and chordae tendineae attached to AV valves
 * - Aortic sinuses of Valsalva, arch trunks, pulmonary bifurcation & ligamentum arteriosum
 * - Synchronized SA -> AV -> His-Purkinje depolarization wave & InstancedMesh laminar blood flow
 */
function buildCompositeAnatomicalHeart(particleBudget: number): HeartRigHandles {
  const root = new THREE.Group();
  const selectableMeshes: THREE.Mesh[] = [];
  const cutawayWallMaterials: THREE.MeshPhysicalMaterial[] = [];
  const chordaeMeshes: THREE.Mesh[] = [];

  const { bumpMap, roughnessMap } = createMyocardiumFiberTexture();
  const texturesToDispose: THREE.Texture[] = [bumpMap, roughnessMap];

  const makeMyocardiumMat = (hex: number, rough = 0.42, clearcoat = 0.46) => {
    const mat = new THREE.MeshPhysicalMaterial({
      color: hex,
      roughness: rough,
      roughnessMap,
      bumpMap,
      bumpScale: 0.032,
      metalness: 0.03,
      clearcoat,
      clearcoatRoughness: 0.24,
      transparent: false,
      opacity: 1.0,
      side: THREE.DoubleSide
    });
    cutawayWallMaterials.push(mat);
    return mat;
  };

  // --- 1. LEFT VENTRICLE (thick muscular apical cone + papillary muscles) ---
  const leftVentricle = new THREE.Group();
  leftVentricle.position.set(0.42, -0.58, 0.04);
  const lvPoints = [
    new THREE.Vector2(0.02, -1.12),
    new THREE.Vector2(0.32, -0.86),
    new THREE.Vector2(0.64, -0.34),
    new THREE.Vector2(0.8, 0.26),
    new THREE.Vector2(0.7, 0.72),
    new THREE.Vector2(0.46, 0.94)
  ];
  const lvGeo = new THREE.LatheGeometry(lvPoints, 40);
  lvGeo.scale(1.06, 1.0, 0.96);
  const lvMat = makeMyocardiumMat(0x9b1c26, 0.4, 0.48);
  const lvShell = new THREE.Mesh(lvGeo, lvMat);
  lvShell.rotation.z = 0.24;
  leftVentricle.add(lvShell);
  selectableMeshes.push(lvShell);

  // Inner endocardial wall + muscular trabeculae & 2 papillary muscles (visible in cutaway)
  const lvInnerMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    bumpMap,
    bumpScale: 0.055,
    roughness: 0.55,
    metalness: 0.02,
    side: THREE.BackSide
  });
  const lvInner = new THREE.Mesh(lvGeo.clone(), lvInnerMat);
  lvInner.scale.set(0.74, 0.82, 0.74);
  lvInner.rotation.z = 0.24;
  leftVentricle.add(lvInner);
  selectableMeshes.push(lvInner);

  const papMat = new THREE.MeshStandardMaterial({
    color: 0x881337,
    bumpMap,
    bumpScale: 0.04,
    roughness: 0.48
  });
  const lvPap1 = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.42, 12), papMat);
  lvPap1.position.set(0.16, -0.34, 0.14);
  lvPap1.rotation.z = 0.18;
  leftVentricle.add(lvPap1);
  const lvPap2 = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.38, 12), papMat);
  lvPap2.position.set(0.12, -0.32, -0.18);
  lvPap2.rotation.z = 0.22;
  leftVentricle.add(lvPap2);

  tagStructureRecursive(leftVentricle, 'left_ventricle');
  root.add(leftVentricle);

  // --- 2. RIGHT VENTRICLE (crescentic anterior thinner-walled chamber + papillary muscle) ---
  const rightVentricle = new THREE.Group();
  rightVentricle.position.set(-0.46, -0.45, 0.22);
  const rvPoints = [
    new THREE.Vector2(0.03, -0.84),
    new THREE.Vector2(0.38, -0.58),
    new THREE.Vector2(0.66, -0.05),
    new THREE.Vector2(0.68, 0.44),
    new THREE.Vector2(0.45, 0.78)
  ];
  const rvGeo = new THREE.LatheGeometry(rvPoints, 36);
  rvGeo.scale(1.02, 1.0, 0.84);
  const rvMat = makeMyocardiumMat(0x284d78, 0.44, 0.42);
  const rvShell = new THREE.Mesh(rvGeo, rvMat);
  rvShell.rotation.z = -0.24;
  rightVentricle.add(rvShell);
  selectableMeshes.push(rvShell);

  const rvPap = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.34, 10), papMat);
  rvPap.position.set(-0.12, -0.26, 0.08);
  rvPap.rotation.z = -0.18;
  rightVentricle.add(rvPap);

  tagStructureRecursive(rightVentricle, 'right_ventricle');
  root.add(rightVentricle);

  // --- 3. RIGHT ATRIUM (venous dome + sculpted pectinate auricular appendage) ---
  const rightAtrium = new THREE.Group();
  rightAtrium.position.set(-0.75, 0.66, 0.08);
  const raMat = makeMyocardiumMat(0x2563eb, 0.44, 0.38);
  const raBody = new THREE.Mesh(new THREE.SphereGeometry(0.56, 30, 22), raMat);
  raBody.scale.set(1.08, 0.96, 0.92);
  rightAtrium.add(raBody);
  selectableMeshes.push(raBody);

  const raAuricle = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.32, 10, 16), raMat);
  raAuricle.position.set(0.34, 0.16, 0.34);
  raAuricle.rotation.set(0.42, 0.22, -0.82);
  rightAtrium.add(raAuricle);
  selectableMeshes.push(raAuricle);

  tagStructureRecursive(rightAtrium, 'right_atrium');
  root.add(rightAtrium);

  // --- 4. LEFT ATRIUM (posterior arterial dome + 4 pulmonary veins + left auricle) ---
  const leftAtrium = new THREE.Group();
  leftAtrium.position.set(0.68, 0.76, -0.22);
  const laMat = makeMyocardiumMat(0xc81e32, 0.4, 0.44);
  const laBody = new THREE.Mesh(new THREE.SphereGeometry(0.54, 30, 22), laMat);
  laBody.scale.set(1.14, 0.9, 0.94);
  leftAtrium.add(laBody);
  selectableMeshes.push(laBody);

  const laAuricle = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.24, 8, 14), laMat);
  laAuricle.position.set(-0.24, 0.08, 0.38);
  laAuricle.rotation.set(0.35, -0.3, 0.7);
  leftAtrium.add(laAuricle);
  selectableMeshes.push(laAuricle);

  const pvPositions: Array<[number, number, number, number]> = [
    [0.54, 0.18, -0.1, -0.95],
    [0.52, -0.14, -0.12, -1.2],
    [-0.14, 0.2, -0.46, 0.6],
    [-0.12, -0.12, -0.44, 0.8]
  ];
  for (const [px, py, pz, rz] of pvPositions) {
    const pv = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.44, 16), laMat);
    pv.position.set(px, py, pz);
    pv.rotation.z = rz;
    leftAtrium.add(pv);
    selectableMeshes.push(pv);
  }
  tagStructureRecursive(leftAtrium, 'left_atrium');
  root.add(leftAtrium);

  // --- 5. EPICARDIAL CORONARY ARTERIES (LAD, LCx, RCA) & GREAT CARDIAC VEIN ---
  const coronaryGroup = new THREE.Group();
  const corArtMat = new THREE.MeshPhysicalMaterial({
    color: 0xef4444,
    roughness: 0.26,
    metalness: 0.05,
    clearcoat: 0.65
  });
  const corVeinMat = new THREE.MeshPhysicalMaterial({
    color: 0x1e3a8a,
    roughness: 0.3,
    metalness: 0.05,
    clearcoat: 0.55
  });
  const sulcusFatMat = new THREE.MeshStandardMaterial({
    color: 0xfde68a,
    roughness: 0.62,
    transparent: true,
    opacity: 0.42
  });

  // LAD descending along anterior interventricular sulcus
  const ladCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.24, 0.36, 0.32),
    new THREE.Vector3(0.12, 0.02, 0.62),
    new THREE.Vector3(0.06, -0.45, 0.68),
    new THREE.Vector3(0.14, -0.96, 0.48),
    new THREE.Vector3(0.28, -1.35, 0.22)
  ]);
  const ladMesh = new THREE.Mesh(new THREE.TubeGeometry(ladCurve, 32, 0.036, 10, false), corArtMat);
  coronaryGroup.add(ladMesh);
  const sulcusBand = new THREE.Mesh(new THREE.TubeGeometry(ladCurve, 24, 0.072, 8, false), sulcusFatMat);
  coronaryGroup.add(sulcusBand);

  // Diagonal branch of LAD
  const diagCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.1, -0.14, 0.64),
    new THREE.Vector3(0.45, -0.44, 0.68),
    new THREE.Vector3(0.74, -0.78, 0.42)
  ]);
  coronaryGroup.add(
    new THREE.Mesh(new THREE.TubeGeometry(diagCurve, 18, 0.024, 8, false), corArtMat)
  );

  // Left Circumflex (LCx) curving into left AV groove
  const lcxCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.24, 0.36, 0.32),
    new THREE.Vector3(0.78, 0.24, 0.42),
    new THREE.Vector3(1.06, 0.05, -0.02),
    new THREE.Vector3(0.84, -0.14, -0.58)
  ]);
  coronaryGroup.add(
    new THREE.Mesh(new THREE.TubeGeometry(lcxCurve, 24, 0.032, 10, false), corArtMat)
  );

  // Right Coronary Artery (RCA) along right AV sulcus
  const rcaCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.02, 0.34, 0.34),
    new THREE.Vector3(-0.46, 0.2, 0.56),
    new THREE.Vector3(-0.92, -0.05, 0.46),
    new THREE.Vector3(-0.96, -0.34, -0.12),
    new THREE.Vector3(-0.44, -0.54, -0.52)
  ]);
  coronaryGroup.add(
    new THREE.Mesh(new THREE.TubeGeometry(rcaCurve, 28, 0.032, 10, false), corArtMat)
  );

  // Great Cardiac Vein running parallel to LAD
  const gcvCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.22, -1.12, 0.38),
    new THREE.Vector3(0.14, -0.42, 0.71),
    new THREE.Vector3(0.2, 0.06, 0.65),
    new THREE.Vector3(0.68, 0.22, 0.46)
  ]);
  coronaryGroup.add(
    new THREE.Mesh(new THREE.TubeGeometry(gcvCurve, 24, 0.024, 8, false), corVeinMat)
  );

  tagStructureRecursive(coronaryGroup, 'aorta');
  root.add(coronaryGroup);

  // --- 6. INTERVENTRICULAR SEPTUM & SYNCHRONIZED HIS-PURKINJE CONDUCTION NETWORK ---
  const septumConduction = new THREE.Group();
  const septumMat = new THREE.MeshStandardMaterial({
    color: 0x7c2d3b,
    bumpMap,
    bumpScale: 0.04,
    roughness: 0.54,
    metalness: 0.04
  });
  const septumWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.52, 0.94), septumMat);
  septumWall.position.set(-0.02, -0.46, 0.08);
  septumWall.rotation.z = 0.05;
  septumConduction.add(septumWall);
  selectableMeshes.push(septumWall);

  const saNodeMat = new THREE.MeshStandardMaterial({
    color: 0x34d399,
    emissive: new THREE.Color(0x10b981),
    emissiveIntensity: 0.9,
    roughness: 0.2
  });
  const avNodeMat = new THREE.MeshStandardMaterial({
    color: 0x34d399,
    emissive: new THREE.Color(0x10b981),
    emissiveIntensity: 0.5,
    roughness: 0.2
  });
  const purkinjeMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: new THREE.Color(0x10b981),
    emissiveIntensity: 0.4,
    roughness: 0.2
  });

  const saNode = new THREE.Mesh(new THREE.SphereGeometry(0.1, 18, 18), saNodeMat);
  saNode.position.set(-0.92, 1.05, 0.18);
  septumConduction.add(saNode);
  selectableMeshes.push(saNode);

  const avNode = new THREE.Mesh(new THREE.SphereGeometry(0.09, 18, 18), avNodeMat);
  avNode.position.set(-0.18, 0.26, 0.16);
  septumConduction.add(avNode);
  selectableMeshes.push(avNode);

  const internodalCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.92, 1.05, 0.18),
    new THREE.Vector3(-0.56, 0.68, 0.24),
    new THREE.Vector3(-0.18, 0.26, 0.16)
  ]);
  septumConduction.add(
    new THREE.Mesh(new THREE.TubeGeometry(internodalCurve, 18, 0.028, 8, false), saNodeMat)
  );

  // Left & Right Bundle Branches + Purkinje arborization
  const lbbCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.18, 0.26, 0.16),
    new THREE.Vector3(-0.02, -0.35, 0.16),
    new THREE.Vector3(0.28, -1.1, 0.16),
    new THREE.Vector3(0.68, -0.58, 0.22),
    new THREE.Vector3(0.76, -0.1, 0.18)
  ]);
  const lbbTube = new THREE.Mesh(new THREE.TubeGeometry(lbbCurve, 28, 0.032, 8, false), purkinjeMat);
  septumConduction.add(lbbTube);
  selectableMeshes.push(lbbTube);

  const rbbCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.02, -0.35, 0.16),
    new THREE.Vector3(-0.28, -0.94, 0.24),
    new THREE.Vector3(-0.66, -0.52, 0.34)
  ]);
  const rbbTube = new THREE.Mesh(new THREE.TubeGeometry(rbbCurve, 22, 0.028, 8, false), purkinjeMat);
  septumConduction.add(rbbTube);
  selectableMeshes.push(rbbTube);

  tagStructureRecursive(septumConduction, 'conduction_septum');
  root.add(septumConduction);

  // --- 7. GREAT VESSELS (Aorta + Sinuses of Valsalva + Pulmonary Bifurcation + Ligamentum + Venae Cavae) ---
  const aortaGroup = new THREE.Group();
  const aortaMat = new THREE.MeshPhysicalMaterial({
    color: 0xdc2626,
    roughness: 0.32,
    metalness: 0.04,
    clearcoat: 0.52
  });
  const aortaCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.18, 0.36, 0.02),
    new THREE.Vector3(0.14, 1.15, 0.06),
    new THREE.Vector3(0.28, 1.74, -0.06),
    new THREE.Vector3(0.68, 1.78, -0.32),
    new THREE.Vector3(0.76, 1.12, -0.58),
    new THREE.Vector3(0.62, -0.44, -0.66)
  ]);
  const aortaTube = new THREE.Mesh(new THREE.TubeGeometry(aortaCurve, 48, 0.255, 20, false), aortaMat);
  aortaGroup.add(aortaTube);
  selectableMeshes.push(aortaTube);

  // Aortic root bulb (Sinuses of Valsalva)
  const aorticBulb = new THREE.Mesh(new THREE.SphereGeometry(0.32, 20, 16), aortaMat);
  aorticBulb.position.set(0.18, 0.48, 0.04);
  aorticBulb.scale.set(1.0, 0.78, 1.0);
  aortaGroup.add(aorticBulb);

  const branchOffsets: Array<[number, number, number, number]> = [
    [0.14, 1.9, -0.04, 0.12],
    [0.36, 1.96, -0.14, 0.02],
    [0.56, 1.9, -0.24, -0.12]
  ];
  for (const [bx, by, bz, rz] of branchOffsets) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.098, 0.58, 14), aortaMat);
    trunk.position.set(bx, by, bz);
    trunk.rotation.z = rz;
    aortaGroup.add(trunk);
    selectableMeshes.push(trunk);
  }
  tagStructureRecursive(aortaGroup, 'aorta');
  root.add(aortaGroup);

  const paGroup = new THREE.Group();
  const paMat = new THREE.MeshPhysicalMaterial({
    color: 0x2563eb,
    roughness: 0.36,
    metalness: 0.04,
    clearcoat: 0.45
  });
  const paTrunkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.34, 0.32, 0.34),
    new THREE.Vector3(-0.18, 0.96, 0.38),
    new THREE.Vector3(0.12, 1.24, 0.26)
  ]);
  const paTrunk = new THREE.Mesh(new THREE.TubeGeometry(paTrunkCurve, 28, 0.215, 18, false), paMat);
  paGroup.add(paTrunk);
  selectableMeshes.push(paTrunk);

  const paLeftCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.12, 1.24, 0.26),
    new THREE.Vector3(0.75, 1.26, 0.08),
    new THREE.Vector3(1.26, 1.12, -0.12)
  ]);
  const paLeft = new THREE.Mesh(new THREE.TubeGeometry(paLeftCurve, 20, 0.155, 16, false), paMat);
  paGroup.add(paLeft);
  selectableMeshes.push(paLeft);

  const paRightCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.12, 1.24, 0.26),
    new THREE.Vector3(-0.46, 1.22, -0.14),
    new THREE.Vector3(-1.14, 1.14, -0.26)
  ]);
  const paRight = new THREE.Mesh(new THREE.TubeGeometry(paRightCurve, 20, 0.155, 16, false), paMat);
  paGroup.add(paRight);
  selectableMeshes.push(paRight);

  // Ligamentum arteriosum linking left PA to aortic arch
  const ligMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.55 });
  const ligament = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.38, 10), ligMat);
  ligament.position.set(0.24, 1.48, 0.08);
  ligament.rotation.z = -0.18;
  paGroup.add(ligament);

  tagStructureRecursive(paGroup, 'pulmonary_artery');
  root.add(paGroup);

  const vcGroup = new THREE.Group();
  const vcMat = new THREE.MeshPhysicalMaterial({
    color: 0x1d4ed8,
    roughness: 0.4,
    metalness: 0.04,
    clearcoat: 0.35
  });
  const svc = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.21, 1.08, 18), vcMat);
  svc.position.set(-0.84, 1.48, -0.02);
  vcGroup.add(svc);
  selectableMeshes.push(svc);

  const ivc = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.22, 0.94, 18), vcMat);
  ivc.position.set(-0.88, -0.28, -0.26);
  vcGroup.add(ivc);
  selectableMeshes.push(ivc);

  tagStructureRecursive(vcGroup, 'vena_cava');
  root.add(vcGroup);

  // --- 8. FOUR ARTICULATED VALVES (AV valves include fibrous chordae tendineae!) ---
  const tricuspid = createAnatomicalValveAssembly(
    'tricuspid_valve',
    0x38bdf8,
    0xbae6fd,
    0.26,
    3,
    selectableMeshes,
    true
  );
  tricuspid.group.position.set(-0.58, 0.18, 0.16);
  tricuspid.group.rotation.z = -0.18;
  root.add(tricuspid.group);
  chordaeMeshes.push(...tricuspid.chordae);

  const pulmonary = createAnatomicalValveAssembly(
    'pulmonary_valve',
    0x0ea5e9,
    0x7dd3fc,
    0.2,
    3,
    selectableMeshes,
    false
  );
  pulmonary.group.position.set(-0.32, 0.36, 0.34);
  pulmonary.group.rotation.z = -0.22;
  root.add(pulmonary.group);

  const mitral = createAnatomicalValveAssembly(
    'mitral_valve',
    0xf59e0b,
    0xfef3c7,
    0.26,
    2,
    selectableMeshes,
    true
  );
  mitral.group.position.set(0.56, 0.24, -0.06);
  mitral.group.rotation.z = 0.2;
  root.add(mitral.group);
  chordaeMeshes.push(...mitral.chordae);

  const aortic = createAnatomicalValveAssembly(
    'aortic_valve',
    0xfbbf24,
    0xfde68a,
    0.22,
    3,
    selectableMeshes,
    false
  );
  aortic.group.position.set(0.18, 0.42, 0.04);
  aortic.group.rotation.z = 0.08;
  root.add(aortic.group);

  // --- 9. DIRECTIONAL LAMINAR BLOOD FLOW CORPUSCLES (InstancedMesh) ---
  const perStreamCount = Math.max(28, Math.min(84, Math.round(particleBudget / 2)));
  const cellGeom = new THREE.SphereGeometry(0.05, 10, 10);
  cellGeom.scale(1.18, 0.65, 1.18);

  const deoxCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.84, 1.74, -0.02),
    new THREE.Vector3(-0.74, 0.72, 0.08),
    new THREE.Vector3(-0.58, 0.18, 0.16),
    new THREE.Vector3(-0.46, -0.58, 0.24),
    new THREE.Vector3(-0.32, 0.36, 0.34),
    new THREE.Vector3(-0.14, 1.04, 0.36),
    new THREE.Vector3(0.55, 1.24, 0.12),
    new THREE.Vector3(1.18, 1.12, -0.1)
  ]);
  const deoxMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: new THREE.Color(0x0284c7),
    emissiveIntensity: 0.62,
    roughness: 0.22
  });
  const deoxMesh = new THREE.InstancedMesh(cellGeom, deoxMat, perStreamCount);
  const deoxOffsets = new Float32Array(perStreamCount);
  for (let i = 0; i < perStreamCount; i++) {
    deoxOffsets[i] = i / perStreamCount;
  }
  root.add(deoxMesh);

  const oxCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(1.15, 0.88, -0.3),
    new THREE.Vector3(0.68, 0.74, -0.2),
    new THREE.Vector3(0.54, 0.22, -0.05),
    new THREE.Vector3(0.42, -0.78, 0.04),
    new THREE.Vector3(0.18, 0.42, 0.04),
    new THREE.Vector3(0.18, 1.25, 0.02),
    new THREE.Vector3(0.52, 1.76, -0.22),
    new THREE.Vector3(0.64, -0.28, -0.64)
  ]);
  const oxMat = new THREE.MeshStandardMaterial({
    color: 0xfb7185,
    emissive: new THREE.Color(0xe11d48),
    emissiveIntensity: 0.72,
    roughness: 0.2
  });
  const oxMesh = new THREE.InstancedMesh(cellGeom, oxMat, perStreamCount);
  const oxOffsets = new Float32Array(perStreamCount);
  for (let i = 0; i < perStreamCount; i++) {
    oxOffsets[i] = i / perStreamCount;
  }
  root.add(oxMesh);

  const structureAnchorPositions: Record<string, THREE.Vector3> = {
    right_atrium: new THREE.Vector3(-0.88, 0.72, 0.35),
    right_ventricle: new THREE.Vector3(-0.62, -0.55, 0.58),
    left_atrium: new THREE.Vector3(0.86, 0.82, -0.1),
    left_ventricle: new THREE.Vector3(0.66, -0.68, 0.45),
    tricuspid_valve: new THREE.Vector3(-0.58, 0.18, 0.46),
    pulmonary_valve: new THREE.Vector3(-0.32, 0.44, 0.56),
    mitral_valve: new THREE.Vector3(0.58, 0.24, 0.28),
    aortic_valve: new THREE.Vector3(0.18, 0.48, 0.3),
    aorta: new THREE.Vector3(0.42, 1.84, -0.05),
    pulmonary_artery: new THREE.Vector3(0.08, 1.32, 0.42),
    vena_cava: new THREE.Vector3(-0.92, 1.56, 0.14),
    conduction_septum: new THREE.Vector3(-0.04, -0.22, 0.52)
  };

  return {
    root,
    rightAtrium,
    rightVentricle,
    leftAtrium,
    leftVentricle,
    coronaryGroup,
    septumConduction,
    saNodeMat,
    avNodeMat,
    purkinjeMat,
    cutawayWallMaterials,
    chordaeMeshes,
    valves: {
      tricuspid: tricuspid.leafletPivots,
      pulmonary: pulmonary.leafletPivots,
      mitral: mitral.leafletPivots,
      aortic: aortic.leafletPivots
    },
    deoxygenatedFlow: { instanced: deoxMesh, curve: deoxCurve, offsets: deoxOffsets },
    oxygenatedFlow: { instanced: oxMesh, curve: oxCurve, offsets: oxOffsets },
    structureAnchorPositions,
    selectableMeshes,
    texturesToDispose
  };
}

function disposeSceneHierarchy(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        for (const value of Object.values(mat)) {
          if (value && typeof value === 'object' && 'isTexture' in value) {
            (value as THREE.Texture).dispose();
          }
        }
        mat.dispose();
      }
    }
  });
}

export const CardiacCycleThreeCanvas: React.FC<CardiacCycleThreeCanvasProps> = ({
  runtime,
  glbBytes,
  structures,
  isPlaying,
  heartRateBpm,
  playbackSpeed,
  seekPhaseNorm,
  seekVersion,
  cutawayMode,
  showLabels,
  soundEnabled,
  qualityTier,
  selectedStructureId,
  cameraPreset,
  cameraPresetVersion,
  resetCameraVersion,
  onSelectStructure,
  onStateSample,
  onRendererInfo
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelOverlayRef = useRef<HTMLDivElement | null>(null);

  const propsRef = useRef({
    isPlaying,
    heartRateBpm,
    playbackSpeed,
    cutawayMode,
    showLabels,
    soundEnabled,
    qualityTier,
    selectedStructureId,
    structures,
    onSelectStructure,
    onStateSample
  });
  propsRef.current = {
    isPlaying,
    heartRateBpm,
    playbackSpeed,
    cutawayMode,
    showLabels,
    soundEnabled,
    qualityTier,
    selectedStructureId,
    structures,
    onSelectStructure,
    onStateSample
  };

  const phaseRef = useRef(0);
  const desiredCamRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3; active: boolean }>({
    pos: new THREE.Vector3(...CAMERA_PRESET_VIEWS.anterior.pos),
    target: new THREE.Vector3(...CAMERA_PRESET_VIEWS.anterior.target),
    active: false
  });
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const softwareGlRef = useRef(false);

  useEffect(() => {
    phaseRef.current = ((seekPhaseNorm % 1) + 1) % 1;
    const state = evaluateCardiacCycle(phaseRef.current, propsRef.current.heartRateBpm);
    propsRef.current.onStateSample(state);
  }, [seekVersion, seekPhaseNorm]);

  useEffect(() => {
    if (rendererRef.current) {
      rendererRef.current.setPixelRatio(
        resolveEffectivePixelRatio(qualityTier, softwareGlRef.current)
      );
    }
  }, [qualityTier]);

  useEffect(() => {
    if (cameraPresetVersion > 0) {
      const preset = CAMERA_PRESET_VIEWS[cameraPreset] || CAMERA_PRESET_VIEWS.anterior;
      desiredCamRef.current = {
        pos: new THREE.Vector3(...preset.pos),
        target: new THREE.Vector3(...preset.target),
        active: true
      };
    }
  }, [cameraPreset, cameraPresetVersion]);

  useEffect(() => {
    if (resetCameraVersion > 0) {
      desiredCamRef.current = {
        pos: new THREE.Vector3(...CAMERA_PRESET_VIEWS.anterior.pos),
        target: new THREE.Vector3(...CAMERA_PRESET_VIEWS.anterior.target),
        active: true
      };
    }
  }, [resetCameraVersion]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(container.clientWidth, 300);
    const height = Math.max(container.clientHeight, 300);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x071318);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(...CAMERA_PRESET_VIEWS.anterior.pos);

    const renderer = new THREE.WebGLRenderer({
      antialias: qualityTier !== 'low',
      powerPreference: 'high-performance',
      alpha: false
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setSize(width, height);

    const glCtx = renderer.getContext();
    const softwareGl = isSoftwareGlContext(glCtx);
    softwareGlRef.current = softwareGl;
    rendererRef.current = renderer;

    renderer.setPixelRatio(resolveEffectivePixelRatio(propsRef.current.qualityTier, softwareGl));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const webGpuSupported =
      typeof navigator !== 'undefined' &&
      'gpu' in navigator &&
      Boolean((navigator as unknown as { gpu?: unknown }).gpu);
    const isWebGl2 =
      typeof WebGL2RenderingContext !== 'undefined' && glCtx instanceof WebGL2RenderingContext;
    onRendererInfo?.({
      backend: isWebGl2 ? 'WebGL 2' : 'WebGL 1',
      webGpuSupported,
      softwareGl
    });

    // Studio medical PBR lighting via PMREM RoomEnvironment + 3-point key/fill/rim
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x0b1520, 0.78);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff5f5, 1.68);
    keyLight.position.set(4.2, 5.4, 4.8);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.05);
    rimLight.position.set(-4.6, 2.4, -3.8);
    scene.add(rimLight);

    const fillLight = new THREE.PointLight(0x10b981, 0.45, 16);
    fillLight.position.set(0, -2.6, 3.2);
    scene.add(fillLight);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESET_VIEWS.anterior.target);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = true;
    controls.minDistance = 2.3;
    controls.maxDistance = 11.0;
    controls.update();

    // Stop smooth camera preset glide if user manually orbits
    const handleControlStart = () => {
      desiredCamRef.current.active = false;
    };
    controls.addEventListener('start', handleControlStart);

    const soundEngine = new ProceduralHeartSoundEngine();
    const particleBudget =
      propsRef.current.qualityTier === 'low' || softwareGl
        ? 56
        : propsRef.current.qualityTier === 'high'
          ? 148
          : 96;

    let heartRig: HeartRigHandles | null = null;
    let glbRoot: THREE.Object3D | null = null;
    let glbMixer: THREE.AnimationMixer | null = null;
    let glbSelectableMeshes: THREE.Mesh[] = [];

    if (runtime === 'threejs-glb' && glbBytes && glbBytes.byteLength > 0) {
      const loader = new GLTFLoader();
      const bufferCopy: ArrayBuffer = new Uint8Array(glbBytes).buffer;
      loader.parse(
        bufferCopy,
        '',
        (gltf) => {
          glbRoot = gltf.scene;
          const box = new THREE.Box3().setFromObject(glbRoot);
          const size = box.getSize(new THREE.Vector3());
          const center = box.getCenter(new THREE.Vector3());
          const maxDim = Math.max(size.x, size.y, size.z, 0.001);
          const scale = 3.0 / maxDim;
          glbRoot.scale.setScalar(scale);
          glbRoot.position.sub(center.multiplyScalar(scale));

          const structureIds = propsRef.current.structures.map((s) => s.id);
          glbSelectableMeshes = [];
          glbRoot.traverse((child) => {
            if ((child as THREE.Mesh).isMesh) {
              const mesh = child as THREE.Mesh;
              const match = structureIds.find(
                (id) =>
                  mesh.name.toLowerCase().includes(id.toLowerCase()) ||
                  id.toLowerCase().includes(mesh.name.toLowerCase())
              );
              mesh.userData.structureId = match || mesh.name || structureIds[0] || 'model';
              glbSelectableMeshes.push(mesh);
            }
          });
          scene.add(glbRoot);
          if (gltf.animations && gltf.animations.length > 0) {
            glbMixer = new THREE.AnimationMixer(glbRoot);
            gltf.animations.forEach((clip) => glbMixer?.clipAction(clip).play());
          }
        },
        () => {
          heartRig = buildCompositeAnatomicalHeart(particleBudget);
          scene.add(heartRig.root);
        }
      );
    } else {
      heartRig = buildCompositeAnatomicalHeart(particleBudget);
      scene.add(heartRig.root);
    }

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let pointerDownPos: { x: number; y: number } | null = null;

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    };

    const handlePointerUp = (e: PointerEvent) => {
      if (!pointerDownPos) return;
      const dx = e.clientX - pointerDownPos.x;
      const dy = e.clientY - pointerDownPos.y;
      pointerDownPos = null;
      if (Math.hypot(dx, dy) > 9) return;

      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);

      const candidates = heartRig ? heartRig.selectableMeshes : glbSelectableMeshes;
      const hits = raycaster.intersectObjects(candidates, false);
      if (hits.length > 0) {
        const hitId = hits[0].object.userData?.structureId;
        if (typeof hitId === 'string' && hitId.trim()) {
          propsRef.current.onSelectStructure(hitId);
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(1, Math.floor(entry.contentRect.width));
        const h = Math.max(1, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h, false);
      }
    });
    resizeObserver.observe(container);

    let isVisible = typeof document === 'undefined' ? true : !document.hidden;
    const handleVisibility = () => {
      isVisible = !document.hidden;
    };
    document.addEventListener('visibilitychange', handleVisibility);

    const dummyMatrix = new THREE.Matrix4();
    const dummyPos = new THREE.Vector3();
    const dummyQuat = new THREE.Quaternion();
    const dummyScale = new THREE.Vector3(1, 1, 1);
    const upVec = new THREE.Vector3(0, 1, 0);
    const tangentVec = new THREE.Vector3();
    const projVec = new THREE.Vector3();

    let lastFrameMs = performance.now();
    let lastTelemetryPushMs = 0;
    let prevPhase = phaseRef.current;
    let disposed = false;
    let rafId = 0;
    let timerId = 0;

    const scheduleNext = (cb: () => void) => {
      if (disposed) return;
      if (softwareGl) {
        timerId = window.setTimeout(cb, 33);
      } else {
        rafId = window.requestAnimationFrame(cb);
      }
    };

    const tick = () => {
      if (disposed) return;

      const nowMs = performance.now();
      const dtSec = Math.min((nowMs - lastFrameMs) / 1000, 0.05);
      lastFrameMs = nowMs;

      if (!isVisible) {
        timerId = window.setTimeout(tick, 250);
        return;
      }

      // Smooth damped camera preset transition
      if (desiredCamRef.current.active) {
        const lerpAlpha = Math.min(1, dtSec * 6.5);
        camera.position.lerp(desiredCamRef.current.pos, lerpAlpha);
        controls.target.lerp(desiredCamRef.current.target, lerpAlpha);
        if (
          camera.position.distanceTo(desiredCamRef.current.pos) < 0.025 &&
          controls.target.distanceTo(desiredCamRef.current.target) < 0.025
        ) {
          desiredCamRef.current.active = false;
        }
      }

      const {
        isPlaying: playing,
        heartRateBpm: hr,
        playbackSpeed: speed,
        cutawayMode: cutaway,
        showLabels: labelsVisible,
        soundEnabled: audioOn,
        selectedStructureId: activeStructId
      } = propsRef.current;

      const rrSec = 60 / Math.max(40, Math.min(180, hr));
      if (playing) {
        phaseRef.current = (phaseRef.current + (dtSec * speed) / rrSec) % 1;
      }

      const state = evaluateCardiacCycle(phaseRef.current, hr);

      if (playing && audioOn) {
        const crossed = (mark: number) =>
          (prevPhase < mark && phaseRef.current >= mark) ||
          (prevPhase > phaseRef.current && (mark >= prevPhase || mark <= phaseRef.current));
        if (crossed(0.115)) soundEngine.trigger('s1');
        if (crossed(0.435)) soundEngine.trigger('s2');
      }
      prevPhase = phaseRef.current;

      if (glbMixer && playing) {
        glbMixer.update(dtSec * speed);
      }

      if (heartRig) {
        const aScale = 1 - state.atrialContraction * 0.14;
        const aVert = 1 + state.atrialContraction * 0.06;
        heartRig.rightAtrium.scale.set(aScale, aVert, aScale);
        heartRig.leftAtrium.scale.set(aScale, aVert, aScale);

        const vRad = 1 - state.ventricularContraction * 0.16;
        const vLen = 1 - state.ventricularContraction * 0.08;
        heartRig.leftVentricle.scale.set(vRad, vLen, vRad);
        heartRig.rightVentricle.scale.set(
          1 - state.ventricularContraction * 0.13,
          1 - state.ventricularContraction * 0.06,
          1 - state.ventricularContraction * 0.13
        );
        // Subtle coronary tree motion synced with ventricular contraction
        heartRig.coronaryGroup.scale.set(1 - state.ventricularContraction * 0.08, 1 - state.ventricularContraction * 0.04, 1 - state.ventricularContraction * 0.08);
        heartRig.coronaryGroup.visible = !cutaway;

        heartRig.root.rotation.y = Math.sin(state.phaseNorm * Math.PI * 2) * 0.038;
        heartRig.root.rotation.z = state.ventricularContraction * 0.042;

        // Progressive SA -> AV -> Purkinje electrical wave synced to P-QRS-T
        const pGlow = Math.exp(-Math.pow((state.phaseNorm - 0.035) / 0.032, 2));
        const avGlow = Math.exp(-Math.pow((state.phaseNorm - 0.085) / 0.025, 2));
        const qrsGlow = Math.exp(-Math.pow((state.phaseNorm - 0.125) / 0.035, 2));
        const conductionBoost = activeStructId === 'conduction_septum' ? 0.8 : 0;
        heartRig.saNodeMat.emissiveIntensity = 0.45 + pGlow * 2.4 + conductionBoost;
        heartRig.avNodeMat.emissiveIntensity = 0.35 + avGlow * 2.4 + conductionBoost;
        heartRig.purkinjeMat.emissiveIntensity = 0.3 + qrsGlow * 2.6 + conductionBoost;

        for (const mat of heartRig.cutawayWallMaterials) {
          const targetOpacity = cutaway ? 0.28 : 1.0;
          if (Math.abs(mat.opacity - targetOpacity) > 0.01) {
            mat.transparent = cutaway;
            mat.opacity = targetOpacity;
            mat.depthWrite = !cutaway;
            mat.needsUpdate = true;
          }
        }

        for (const mesh of heartRig.selectableMeshes) {
          const mat = mesh.material as THREE.MeshStandardMaterial;
          if (!mat || !('emissive' in mat)) continue;
          const sid = mesh.userData.structureId;
          if (sid === 'conduction_septum') continue;
          if (sid === activeStructId) {
            mat.emissive.setHex(0x10b981);
            mat.emissiveIntensity = 0.55;
          } else {
            mat.emissive.setHex(0x000000);
            mat.emissiveIntensity = 0;
          }
        }

        const avAngle = (openFactor: number) => -openFactor * 1.08;
        const slAngle = (openFactor: number) => openFactor * 1.12;
        for (const pivot of heartRig.valves.tricuspid) pivot.rotation.z = avAngle(state.tricuspidOpen);
        for (const pivot of heartRig.valves.mitral) pivot.rotation.z = avAngle(state.mitralOpen);
        for (const pivot of heartRig.valves.pulmonary) pivot.rotation.z = slAngle(state.pulmonaryOpen);
        for (const pivot of heartRig.valves.aortic) pivot.rotation.z = slAngle(state.aorticOpen);

        const baseFlowSpeed = playing
          ? (0.12 + state.aorticOpen * 0.44 + state.mitralOpen * 0.25) * speed * (hr / 72)
          : 0;

        const updateStream = (
          stream: { instanced: THREE.InstancedMesh; curve: THREE.CatmullRomCurve3; offsets: Float32Array },
          valveBoost: number
        ) => {
          const count = stream.offsets.length;
          for (let i = 0; i < count; i++) {
            stream.offsets[i] = (stream.offsets[i] + dtSec * (baseFlowSpeed + valveBoost * 0.06)) % 1;
            const u = stream.offsets[i];
            stream.curve.getPointAt(u, dummyPos);
            stream.curve.getTangentAt(u, tangentVec).normalize();
            const swirl = i * 2.39996;
            dummyPos.x += Math.cos(swirl + u * 8) * 0.042;
            dummyPos.z += Math.sin(swirl + u * 8) * 0.042;
            dummyQuat.setFromUnitVectors(upVec, tangentVec);
            dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
            stream.instanced.setMatrixAt(i, dummyMatrix);
          }
          stream.instanced.instanceMatrix.needsUpdate = true;
        };

        updateStream(heartRig.deoxygenatedFlow, state.pulmonaryOpen);
        updateStream(heartRig.oxygenatedFlow, state.aorticOpen);

        const overlay = labelOverlayRef.current;
        if (overlay) {
          const w = container.clientWidth;
          const h = container.clientHeight;
          const children = overlay.children;
          for (let i = 0; i < children.length; i++) {
            const el = children[i] as HTMLElement;
            const sid = el.dataset.structureId || '';
            const anchor = heartRig.structureAnchorPositions[sid];
            if (!labelsVisible || !anchor) {
              el.style.display = 'none';
              continue;
            }
            projVec.copy(anchor).applyMatrix4(heartRig.root.matrixWorld).project(camera);
            if (projVec.z > 1) {
              el.style.display = 'none';
              continue;
            }
            const sx = (projVec.x * 0.5 + 0.5) * w;
            const sy = (-projVec.y * 0.5 + 0.5) * h;
            el.style.display = 'block';
            el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
          }
        }
      }

      controls.update();
      renderer.render(scene, camera);

      if (nowMs - lastTelemetryPushMs >= 65) {
        lastTelemetryPushMs = nowMs;
        propsRef.current.onStateSample(state);
      }

      scheduleNext(tick);
    };

    scheduleNext(tick);

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (timerId) window.clearTimeout(timerId);
      resizeObserver.disconnect();
      document.removeEventListener('visibilitychange', handleVisibility);
      controls.removeEventListener('start', handleControlStart);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      controls.dispose();
      soundEngine.dispose();
      if (heartRig) {
        disposeSceneHierarchy(heartRig.root);
        for (const t of heartRig.texturesToDispose) t.dispose();
      }
      if (glbRoot) disposeSceneHierarchy(glbRoot);
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      rendererRef.current = null;
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [runtime, glbBytes]);

  return (
    <div className="relative w-full h-full select-none overflow-hidden bg-[#071318]">
      <div
        ref={containerRef}
        className="w-full h-full touch-none cursor-grab active:cursor-grabbing"
        aria-label="Interactive 3D Medical Simulation Viewport"
      />
      <div
        ref={labelOverlayRef}
        className="pointer-events-none absolute inset-0 overflow-hidden"
      >
        {structures.slice(0, 12).map((struct) => {
          const isSelected = selectedStructureId === struct.id;
          return (
            <button
              key={struct.id}
              type="button"
              data-structure-id={struct.id}
              onClick={() => onSelectStructure(struct.id)}
              style={{ display: 'none' }}
              className={`pointer-events-auto absolute top-0 left-0 px-2 py-0.5 rounded-lg text-[10px] font-bold whitespace-nowrap border transition-colors ${
                isSelected
                  ? 'bg-emerald-600 text-white border-emerald-300 shadow-lg'
                  : 'bg-[#091b22]/92 text-slate-100 border-emerald-500/40 hover:border-emerald-400'
              }`}
            >
              {struct.nameAr}
            </button>
          );
        })}
      </div>
    </div>
  );
};

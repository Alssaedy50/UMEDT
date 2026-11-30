import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  AnatomicalStructureMeta,
  SimulationQualityTier,
  SimulationRuntimeType
} from '../types/simulation';
import {
  CardiacCycleState,
  evaluateCardiacCycle
} from '../engine/cardiacCyclePhysics';

interface CardiacCycleThreeCanvasProps {
  runtime: SimulationRuntimeType;
  /** Optional raw GLB bytes loaded from IndexedDB when runtime === 'threejs-glb' */
  glbBytes?: Uint8Array | null;
  structures: AnatomicalStructureMeta[];
  isPlaying: boolean;
  heartRateBpm: number;
  playbackSpeed: number;
  /** External seek value in [0, 1); increment seekVersion to apply */
  seekPhaseNorm: number;
  seekVersion: number;
  cutawayMode: boolean;
  showLabels: boolean;
  soundEnabled: boolean;
  qualityTier: SimulationQualityTier;
  selectedStructureId: string | null;
  resetCameraVersion: number;
  onSelectStructure: (structureId: string) => void;
  onStateSample: (state: CardiacCycleState) => void;
  onRendererInfo?: (info: { backend: string; webGpuSupported: boolean; softwareGl: boolean }) => void;
}

function isSoftwareGlContext(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  const rendererName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
  return /swiftshader|llvmpipe|softpipe|mesa.*software|angle.*swiftshader/i.test(rendererName);
}

function resolveEffectivePixelRatio(tier: SimulationQualityTier, softwareGl: boolean): number {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
  if (softwareGl || tier === 'low') return Math.min(dpr, 1.0);
  if (tier === 'medium') return Math.min(dpr, 1.4);
  if (tier === 'high') return Math.min(dpr, 2.0);
  // Auto adaptive tier: mobile-safe cap
  const isSmallScreen = typeof window !== 'undefined' && window.innerWidth < 768;
  return isSmallScreen ? Math.min(dpr, 1.35) : Math.min(dpr, 1.75);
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
      // S1 "Lub": deeper, slightly longer AV valve closure thump (42 -> 28 Hz)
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
      // S2 "Dub": crisper, slightly higher semilunar valve closure snap (92 -> 56 Hz)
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
  septumConduction: THREE.Group;
  conductionPulseMat: THREE.MeshStandardMaterial;
  cutawayWallMaterials: THREE.MeshPhysicalMaterial[];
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
}

function createValveAssembly(
  structureId: string,
  ringColor: number,
  leafletColor: number,
  radius: number,
  leafletCount: number,
  selectableMeshes: THREE.Mesh[]
): { group: THREE.Group; leafletPivots: THREE.Object3D[] } {
  const group = new THREE.Group();
  const ringMat = new THREE.MeshStandardMaterial({
    color: ringColor,
    roughness: 0.35,
    metalness: 0.08
  });
  const ringMesh = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.17, 14, 28), ringMat);
  ringMesh.rotation.x = Math.PI / 2;
  group.add(ringMesh);
  selectableMeshes.push(ringMesh);

  const leafletMat = new THREE.MeshPhysicalMaterial({
    color: leafletColor,
    roughness: 0.28,
    metalness: 0.02,
    clearcoat: 0.45,
    side: THREE.DoubleSide
  });

  const leafletPivots: THREE.Object3D[] = [];
  const leafletGeom = new THREE.CircleGeometry(radius * 0.86, 12, 0, Math.PI);

  for (let i = 0; i < leafletCount; i++) {
    const angle = (i / leafletCount) * Math.PI * 2;
    const radialHolder = new THREE.Group();
    radialHolder.rotation.y = angle;

    const pivot = new THREE.Group();
    pivot.position.set(radius * 0.82, 0, 0);

    const cusp = new THREE.Mesh(leafletGeom, leafletMat);
    cusp.rotation.x = -Math.PI / 2;
    cusp.position.set(-radius * 0.42, 0, 0);
    cusp.scale.set(0.55, 0.82, 1);
    pivot.add(cusp);
    selectableMeshes.push(cusp);

    radialHolder.add(pivot);
    group.add(radialHolder);
    leafletPivots.push(pivot);
  }

  tagStructureRecursive(group, structureId);
  return { group, leafletPivots };
}

/**
 * Builds a composite anatomical 3D heart model using multi-part sculpted geometry
 * (organic chamber shells, myocardium wall thickness, coronary sulcus, great vessels via TubeGeometry,
 * 4 articulated multi-leaflet valves, septal His-Purkinje conduction fibers, and InstancedMesh blood flow).
 */
function buildCompositeAnatomicalHeart(particleBudget: number): HeartRigHandles {
  const root = new THREE.Group();
  const selectableMeshes: THREE.Mesh[] = [];
  const cutawayWallMaterials: THREE.MeshPhysicalMaterial[] = [];

  const makeMyocardiumMat = (hex: number, rough = 0.42, clearcoat = 0.28) => {
    const mat = new THREE.MeshPhysicalMaterial({
      color: hex,
      roughness: rough,
      metalness: 0.04,
      clearcoat,
      clearcoatRoughness: 0.35,
      transparent: false,
      opacity: 1.0,
      side: THREE.DoubleSide
    });
    cutawayWallMaterials.push(mat);
    return mat;
  };

  // --- 1. LEFT VENTRICLE (thick muscular apex cone) ---
  const leftVentricle = new THREE.Group();
  leftVentricle.position.set(0.42, -0.58, 0.04);
  const lvPoints = [
    new THREE.Vector2(0.02, -1.05),
    new THREE.Vector2(0.36, -0.78),
    new THREE.Vector2(0.68, -0.25),
    new THREE.Vector2(0.78, 0.34),
    new THREE.Vector2(0.62, 0.78),
    new THREE.Vector2(0.45, 0.92)
  ];
  const lvGeo = new THREE.LatheGeometry(lvPoints, 32);
  lvGeo.scale(1.06, 1.0, 0.96);
  const lvMat = makeMyocardiumMat(0x9f1d28, 0.38, 0.34);
  const lvShell = new THREE.Mesh(lvGeo, lvMat);
  lvShell.rotation.z = 0.22;
  leftVentricle.add(lvShell);
  selectableMeshes.push(lvShell);

  // Inner trabeculated LV cavity
  const lvInnerMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.55,
    metalness: 0.02,
    side: THREE.BackSide
  });
  const lvInner = new THREE.Mesh(lvGeo.clone(), lvInnerMat);
  lvInner.scale.set(0.76, 0.84, 0.76);
  lvInner.rotation.z = 0.22;
  leftVentricle.add(lvInner);
  selectableMeshes.push(lvInner);

  tagStructureRecursive(leftVentricle, 'left_ventricle');
  root.add(leftVentricle);

  // --- 2. RIGHT VENTRICLE (crescentic thinner-walled anterior chamber) ---
  const rightVentricle = new THREE.Group();
  rightVentricle.position.set(-0.46, -0.46, 0.22);
  const rvPoints = [
    new THREE.Vector2(0.03, -0.82),
    new THREE.Vector2(0.38, -0.56),
    new THREE.Vector2(0.64, -0.05),
    new THREE.Vector2(0.66, 0.45),
    new THREE.Vector2(0.44, 0.78)
  ];
  const rvGeo = new THREE.LatheGeometry(rvPoints, 28);
  rvGeo.scale(1.0, 1.0, 0.84);
  const rvMat = makeMyocardiumMat(0x274c77, 0.42, 0.26);
  const rvShell = new THREE.Mesh(rvGeo, rvMat);
  rvShell.rotation.z = -0.24;
  rightVentricle.add(rvShell);
  selectableMeshes.push(rvShell);
  tagStructureRecursive(rightVentricle, 'right_ventricle');
  root.add(rightVentricle);

  // --- 3. RIGHT ATRIUM (superior-right venous chamber + auricle) ---
  const rightAtrium = new THREE.Group();
  rightAtrium.position.set(-0.74, 0.66, 0.08);
  const raMat = makeMyocardiumMat(0x2563eb, 0.44, 0.25);
  const raBody = new THREE.Mesh(new THREE.SphereGeometry(0.56, 26, 20), raMat);
  raBody.scale.set(1.06, 0.96, 0.92);
  rightAtrium.add(raBody);
  selectableMeshes.push(raBody);
  // Right auricular appendage
  const raAuricle = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.28, 8, 14), raMat);
  raAuricle.position.set(0.32, 0.14, 0.34);
  raAuricle.rotation.set(0.4, 0.2, -0.8);
  rightAtrium.add(raAuricle);
  selectableMeshes.push(raAuricle);
  tagStructureRecursive(rightAtrium, 'right_atrium');
  root.add(rightAtrium);

  // --- 4. LEFT ATRIUM (superior-left posterior chamber + 4 pulmonary veins) ---
  const leftAtrium = new THREE.Group();
  leftAtrium.position.set(0.68, 0.76, -0.22);
  const laMat = makeMyocardiumMat(0xc81e32, 0.4, 0.3);
  const laBody = new THREE.Mesh(new THREE.SphereGeometry(0.54, 26, 20), laMat);
  laBody.scale.set(1.12, 0.9, 0.94);
  leftAtrium.add(laBody);
  selectableMeshes.push(laBody);

  // Four pulmonary vein stubs feeding oxygenated blood into LA
  const pvPositions: Array<[number, number, number, number]> = [
    [0.52, 0.18, -0.1, -0.95],
    [0.5, -0.14, -0.12, -1.2],
    [-0.12, 0.2, -0.45, 0.6],
    [-0.1, -0.12, -0.44, 0.8]
  ];
  for (const [px, py, pz, rz] of pvPositions) {
    const pv = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.42, 14), laMat);
    pv.position.set(px, py, pz);
    pv.rotation.z = rz;
    leftAtrium.add(pv);
    selectableMeshes.push(pv);
  }
  tagStructureRecursive(leftAtrium, 'left_atrium');
  root.add(leftAtrium);

  // --- 5. INTERVENTRICULAR SEPTUM & HIS-PURKINJE CONDUCTION SYSTEM ---
  const septumConduction = new THREE.Group();
  const septumMat = new THREE.MeshStandardMaterial({
    color: 0x7c2d3b,
    roughness: 0.56,
    metalness: 0.04
  });
  const septumWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.48, 0.92), septumMat);
  septumWall.position.set(-0.02, -0.46, 0.08);
  septumWall.rotation.z = 0.05;
  septumConduction.add(septumWall);
  selectableMeshes.push(septumWall);

  const conductionPulseMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: new THREE.Color(0x10b981),
    emissiveIntensity: 0.85,
    roughness: 0.22,
    metalness: 0.1
  });
  // SA Node + AV Node + Bundle of His + Right/Left Bundle Branches
  const saNode = new THREE.Mesh(new THREE.SphereGeometry(0.095, 16, 16), conductionPulseMat);
  saNode.position.set(-0.92, 1.05, 0.18);
  septumConduction.add(saNode);
  selectableMeshes.push(saNode);

  const avNode = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 16), conductionPulseMat);
  avNode.position.set(-0.18, 0.26, 0.16);
  septumConduction.add(avNode);
  selectableMeshes.push(avNode);

  const hisCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.92, 1.05, 0.18),
    new THREE.Vector3(-0.56, 0.65, 0.22),
    new THREE.Vector3(-0.18, 0.26, 0.16),
    new THREE.Vector3(-0.02, -0.35, 0.15),
    new THREE.Vector3(0.26, -1.06, 0.16),
    new THREE.Vector3(0.62, -0.62, 0.22)
  ]);
  const hisTube = new THREE.Mesh(
    new THREE.TubeGeometry(hisCurve, 32, 0.032, 8, false),
    conductionPulseMat
  );
  septumConduction.add(hisTube);
  selectableMeshes.push(hisTube);

  tagStructureRecursive(septumConduction, 'conduction_septum');
  root.add(septumConduction);

  // --- 6. GREAT VESSELS ---
  // 6a. Aorta (ascending + arch + 3 supra-aortic trunks + descending)
  const aortaGroup = new THREE.Group();
  const aortaMat = new THREE.MeshPhysicalMaterial({
    color: 0xdc2626,
    roughness: 0.34,
    metalness: 0.05,
    clearcoat: 0.38
  });
  const aortaCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.18, 0.36, 0.02),
    new THREE.Vector3(0.14, 1.15, 0.06),
    new THREE.Vector3(0.28, 1.72, -0.06),
    new THREE.Vector3(0.68, 1.76, -0.32),
    new THREE.Vector3(0.76, 1.12, -0.58),
    new THREE.Vector3(0.62, -0.42, -0.66)
  ]);
  const aortaTube = new THREE.Mesh(new THREE.TubeGeometry(aortaCurve, 44, 0.25, 18, false), aortaMat);
  aortaGroup.add(aortaTube);
  selectableMeshes.push(aortaTube);

  // Three arch branches (Brachiocephalic, Left Common Carotid, Left Subclavian)
  const branchOffsets: Array<[number, number, number, number]> = [
    [0.14, 1.88, -0.04, 0.12],
    [0.36, 1.94, -0.14, 0.02],
    [0.56, 1.88, -0.24, -0.12]
  ];
  for (const [bx, by, bz, rz] of branchOffsets) {
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.095, 0.56, 12), aortaMat);
    trunk.position.set(bx, by, bz);
    trunk.rotation.z = rz;
    aortaGroup.add(trunk);
    selectableMeshes.push(trunk);
  }
  tagStructureRecursive(aortaGroup, 'aorta');
  root.add(aortaGroup);

  // 6b. Pulmonary Trunk & Left/Right Pulmonary Arteries
  const paGroup = new THREE.Group();
  const paMat = new THREE.MeshPhysicalMaterial({
    color: 0x2563eb,
    roughness: 0.38,
    metalness: 0.05,
    clearcoat: 0.32
  });
  const paTrunkCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.34, 0.32, 0.34),
    new THREE.Vector3(-0.18, 0.96, 0.38),
    new THREE.Vector3(0.12, 1.24, 0.26)
  ]);
  const paTrunk = new THREE.Mesh(new THREE.TubeGeometry(paTrunkCurve, 26, 0.21, 16, false), paMat);
  paGroup.add(paTrunk);
  selectableMeshes.push(paTrunk);

  const paLeftCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.12, 1.24, 0.26),
    new THREE.Vector3(0.75, 1.26, 0.08),
    new THREE.Vector3(1.24, 1.12, -0.12)
  ]);
  const paLeft = new THREE.Mesh(new THREE.TubeGeometry(paLeftCurve, 18, 0.15, 14, false), paMat);
  paGroup.add(paLeft);
  selectableMeshes.push(paLeft);

  const paRightCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.12, 1.24, 0.26),
    new THREE.Vector3(-0.46, 1.22, -0.14),
    new THREE.Vector3(-1.12, 1.14, -0.26)
  ]);
  const paRight = new THREE.Mesh(new THREE.TubeGeometry(paRightCurve, 18, 0.15, 14, false), paMat);
  paGroup.add(paRight);
  selectableMeshes.push(paRight);

  tagStructureRecursive(paGroup, 'pulmonary_artery');
  root.add(paGroup);

  // 6c. Superior & Inferior Vena Cava
  const vcGroup = new THREE.Group();
  const vcMat = new THREE.MeshPhysicalMaterial({
    color: 0x1d4ed8,
    roughness: 0.42,
    metalness: 0.04,
    clearcoat: 0.26
  });
  const svc = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.21, 1.05, 16), vcMat);
  svc.position.set(-0.84, 1.46, -0.02);
  vcGroup.add(svc);
  selectableMeshes.push(svc);

  const ivc = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.22, 0.92, 16), vcMat);
  ivc.position.set(-0.88, -0.28, -0.26);
  vcGroup.add(ivc);
  selectableMeshes.push(ivc);

  tagStructureRecursive(vcGroup, 'vena_cava');
  root.add(vcGroup);

  // --- 7. FOUR ARTICULATED HEART VALVES ---
  const tricuspid = createValveAssembly('tricuspid_valve', 0x38bdf8, 0xbae6fd, 0.25, 3, selectableMeshes);
  tricuspid.group.position.set(-0.58, 0.18, 0.16);
  tricuspid.group.rotation.z = -0.18;
  root.add(tricuspid.group);

  const pulmonary = createValveAssembly('pulmonary_valve', 0x0ea5e9, 0x7dd3fc, 0.19, 3, selectableMeshes);
  pulmonary.group.position.set(-0.32, 0.36, 0.34);
  pulmonary.group.rotation.z = -0.22;
  root.add(pulmonary.group);

  const mitral = createValveAssembly('mitral_valve', 0xf59e0b, 0xfef3c7, 0.25, 2, selectableMeshes);
  mitral.group.position.set(0.56, 0.24, -0.06);
  mitral.group.rotation.z = 0.2;
  root.add(mitral.group);

  const aortic = createValveAssembly('aortic_valve', 0xfbbf24, 0xfde68a, 0.21, 3, selectableMeshes);
  aortic.group.position.set(0.18, 0.42, 0.04);
  aortic.group.rotation.z = 0.08;
  root.add(aortic.group);

  // --- 8. DIRECTIONAL BLOOD FLOW PARTICLES (InstancedMesh) ---
  const perStreamCount = Math.max(24, Math.min(72, Math.round(particleBudget / 2)));
  const cellGeom = new THREE.SphereGeometry(0.052, 8, 8);
  cellGeom.scale(1.15, 0.72, 1.15); // Erythrocyte biconcave-like disc proportion

  const deoxCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.84, 1.72, -0.02),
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
    emissiveIntensity: 0.55,
    roughness: 0.25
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
    new THREE.Vector3(0.52, 1.74, -0.22),
    new THREE.Vector3(0.64, -0.28, -0.64)
  ]);
  const oxMat = new THREE.MeshStandardMaterial({
    color: 0xfb7185,
    emissive: new THREE.Color(0xe11d48),
    emissiveIntensity: 0.65,
    roughness: 0.22
  });
  const oxMesh = new THREE.InstancedMesh(cellGeom, oxMat, perStreamCount);
  const oxOffsets = new Float32Array(perStreamCount);
  for (let i = 0; i < perStreamCount; i++) {
    oxOffsets[i] = i / perStreamCount;
  }
  root.add(oxMesh);

  // Subtle anatomical grounding shadow disc (minimal visual noise, studio finish)
  const structureAnchorPositions: Record<string, THREE.Vector3> = {
    right_atrium: new THREE.Vector3(-0.85, 0.72, 0.35),
    right_ventricle: new THREE.Vector3(-0.62, -0.55, 0.58),
    left_atrium: new THREE.Vector3(0.84, 0.82, -0.1),
    left_ventricle: new THREE.Vector3(0.64, -0.68, 0.45),
    tricuspid_valve: new THREE.Vector3(-0.58, 0.18, 0.46),
    pulmonary_valve: new THREE.Vector3(-0.32, 0.44, 0.56),
    mitral_valve: new THREE.Vector3(0.58, 0.24, 0.28),
    aortic_valve: new THREE.Vector3(0.18, 0.48, 0.3),
    aorta: new THREE.Vector3(0.42, 1.82, -0.05),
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
    septumConduction,
    conductionPulseMat,
    cutawayWallMaterials,
    valves: {
      tricuspid: tricuspid.leafletPivots,
      pulmonary: pulmonary.leafletPivots,
      mitral: mitral.leafletPivots,
      aortic: aortic.leafletPivots
    },
    deoxygenatedFlow: { instanced: deoxMesh, curve: deoxCurve, offsets: deoxOffsets },
    oxygenatedFlow: { instanced: oxMesh, curve: oxCurve, offsets: oxOffsets },
    structureAnchorPositions,
    selectableMeshes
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
  resetCameraVersion,
  onSelectStructure,
  onStateSample,
  onRendererInfo
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const labelOverlayRef = useRef<HTMLDivElement | null>(null);

  // Live reactive refs so animation loop never restarts WebGL context on control tweaks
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
  const resetCamTriggerRef = useRef(0);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const softwareGlRef = useRef(false);

  // Apply external timeline scrubbing immediately
  useEffect(() => {
    phaseRef.current = ((seekPhaseNorm % 1) + 1) % 1;
    const state = evaluateCardiacCycle(phaseRef.current, propsRef.current.heartRateBpm);
    propsRef.current.onStateSample(state);
  }, [seekVersion, seekPhaseNorm]);

  // Apply pixelRatio quality updates dynamically without recreating WebGL context
  useEffect(() => {
    if (rendererRef.current) {
      rendererRef.current.setPixelRatio(
        resolveEffectivePixelRatio(qualityTier, softwareGlRef.current)
      );
    }
  }, [qualityTier]);

  useEffect(() => {
    resetCamTriggerRef.current = resetCameraVersion;
  }, [resetCameraVersion]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(container.clientWidth, 300);
    const height = Math.max(container.clientHeight, 300);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x071318);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
    const defaultCamPos = new THREE.Vector3(0.25, 0.45, 5.25);
    const defaultTarget = new THREE.Vector3(0, 0.18, 0);
    camera.position.copy(defaultCamPos);

    const renderer = new THREE.WebGLRenderer({
      antialias: qualityTier !== 'low',
      powerPreference: 'high-performance',
      alpha: false
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setSize(width, height);

    const glCtx = renderer.getContext();
    const softwareGl = isSoftwareGlContext(glCtx);
    softwareGlRef.current = softwareGl;
    rendererRef.current = renderer;

    renderer.setPixelRatio(resolveEffectivePixelRatio(propsRef.current.qualityTier, softwareGl));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const webGpuSupported =
      typeof navigator !== 'undefined' && 'gpu' in navigator && Boolean((navigator as unknown as { gpu?: unknown }).gpu);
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

    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.72);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1f2, 1.55);
    keyLight.position.set(3.8, 5.2, 4.6);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.95);
    rimLight.position.set(-4.5, 2.2, -3.6);
    scene.add(rimLight);

    const fillLight = new THREE.PointLight(0x10b981, 0.42, 14);
    fillLight.position.set(0, -2.5, 3.2);
    scene.add(fillLight);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(defaultTarget);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enablePan = true;
    controls.minDistance = 2.4;
    controls.maxDistance = 11.5;
    controls.update();

    const soundEngine = new ProceduralHeartSoundEngine();
    const particleBudget =
      propsRef.current.qualityTier === 'low' || softwareGl
        ? 48
        : propsRef.current.qualityTier === 'high'
          ? 128
          : 84;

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
          // Fallback to composite heart if GLB parse fails
          heartRig = buildCompositeAnatomicalHeart(particleBudget);
          scene.add(heartRig.root);
        }
      );
    } else {
      heartRig = buildCompositeAnatomicalHeart(particleBudget);
      scene.add(heartRig.root);
    }

    // Raycasting anatomical tap/click picking (differentiates tap vs orbit drag)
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
      if (Math.hypot(dx, dy) > 9) return; // Was an orbit/pan gesture, not a tap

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

    // Responsive ResizeObserver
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

    // Automatic rendering suspension when tab/app becomes hidden
    let isVisible = typeof document === 'undefined' ? true : !document.hidden;
    const handleVisibility = () => {
      isVisible = !document.hidden;
    };
    document.addEventListener('visibilitychange', handleVisibility);

    // Reusable math scratch objects (zero per-frame allocations)
    const dummyMatrix = new THREE.Matrix4();
    const dummyPos = new THREE.Vector3();
    const dummyQuat = new THREE.Quaternion();
    const dummyScale = new THREE.Vector3(1, 1, 1);
    const upVec = new THREE.Vector3(0, 1, 0);
    const tangentVec = new THREE.Vector3();
    const projVec = new THREE.Vector3();

    let lastFrameMs = performance.now();
    let lastTelemetryPushMs = 0;
    let lastAppliedResetVersion = resetCamTriggerRef.current;
    let prevPhase = phaseRef.current;
    let disposed = false;
    let rafId = 0;
    let timerId = 0;

    // Pacing helper compliant with software-WebGL guard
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

      if (resetCamTriggerRef.current !== lastAppliedResetVersion) {
        lastAppliedResetVersion = resetCamTriggerRef.current;
        camera.position.copy(defaultCamPos);
        controls.target.copy(defaultTarget);
        controls.update();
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

      // Trigger crisp procedural S1 ("lub") and S2 ("dub") on phase crossings
      if (playing && audioOn) {
        const crossed = (mark: number) =>
          (prevPhase < mark && phaseRef.current >= mark) ||
          (prevPhase > phaseRef.current && (mark >= prevPhase || mark <= phaseRef.current));
        if (crossed(0.115)) soundEngine.trigger('s1');
        if (crossed(0.435)) soundEngine.trigger('s2');
      }
      prevPhase = phaseRef.current;

      // Update GLB animation mixer if active
      if (glbMixer && playing) {
        glbMixer.update(dtSec * speed);
      }

      // Animate composite anatomical heart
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

        // Subtle anatomical systolic torsion (counter-clockwise apex twist)
        heartRig.root.rotation.y = Math.sin(state.phaseNorm * Math.PI * 2) * 0.04;
        heartRig.root.rotation.z = state.ventricularContraction * 0.045;

        // Cutaway mode smoothly makes outer chamber myocardium semi-translucent so valves & flow shine
        for (const mat of heartRig.cutawayWallMaterials) {
          const targetOpacity = cutaway ? 0.32 : 1.0;
          if (Math.abs(mat.opacity - targetOpacity) > 0.01) {
            mat.transparent = cutaway;
            mat.opacity = targetOpacity;
            mat.depthWrite = !cutaway;
            mat.needsUpdate = true;
          }
        }

        // Emissive highlight on selected anatomical structure
        for (const mesh of heartRig.selectableMeshes) {
          const mat = mesh.material as THREE.MeshStandardMaterial;
          if (!mat || !('emissive' in mat)) continue;
          const sid = mesh.userData.structureId;
          if (sid === 'conduction_septum') {
            const ecgGlow = 0.45 + Math.min(2.2, Math.abs(state.ecgMv) * 1.65);
            mat.emissiveIntensity = sid === activeStructId ? ecgGlow + 0.9 : ecgGlow;
          } else if (sid === activeStructId) {
            mat.emissive.setHex(0x10b981);
            mat.emissiveIntensity = 0.55;
          } else {
            mat.emissive.setHex(0x000000);
            mat.emissiveIntensity = 0;
          }
        }

        // Pressure-gradient driven valve leaflet rotations
        const avAngle = (openFactor: number) => -openFactor * 1.08;
        const slAngle = (openFactor: number) => openFactor * 1.12;
        for (const pivot of heartRig.valves.tricuspid) {
          pivot.rotation.z = avAngle(state.tricuspidOpen);
        }
        for (const pivot of heartRig.valves.mitral) {
          pivot.rotation.z = avAngle(state.mitralOpen);
        }
        for (const pivot of heartRig.valves.pulmonary) {
          pivot.rotation.z = slAngle(state.pulmonaryOpen);
        }
        for (const pivot of heartRig.valves.aortic) {
          pivot.rotation.z = slAngle(state.aorticOpen);
        }

        // Advance InstancedMesh directional blood flow corpuscles (pulsatile velocity synced to valves)
        const baseFlowSpeed = playing
          ? (0.12 + state.aorticOpen * 0.42 + state.mitralOpen * 0.24) * speed * (hr / 72)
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
            // Slight radial scatter for natural laminar bloodstream
            const swirl = i * 2.39996;
            dummyPos.x += Math.cos(swirl + u * 8) * 0.045;
            dummyPos.z += Math.sin(swirl + u * 8) * 0.045;
            dummyQuat.setFromUnitVectors(upVec, tangentVec);
            dummyMatrix.compose(dummyPos, dummyQuat, dummyScale);
            stream.instanced.setMatrixAt(i, dummyMatrix);
          }
          stream.instanced.instanceMatrix.needsUpdate = true;
        };

        updateStream(heartRig.deoxygenatedFlow, state.pulmonaryOpen);
        updateStream(heartRig.oxygenatedFlow, state.aorticOpen);

        // Project 2D anatomical label markers directly via DOM transforms (zero React re-renders)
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

      // Push synchronized telemetry to React HUD at ~15 Hz (lightweight, zero React thrashing)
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
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      controls.dispose();
      soundEngine.dispose();
      if (heartRig) disposeSceneHierarchy(heartRig.root);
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
                  : 'bg-[#091b22]/90 text-slate-100 border-emerald-500/40 hover:border-emerald-400'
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

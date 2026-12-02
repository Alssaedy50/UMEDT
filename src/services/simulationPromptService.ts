import { SimulationPromptConfig } from '../types/simulation';

export interface MedicalSimulationPromptPreset {
  id: string;
  labelAr: string;
  specialtyAr: string;
  config: Partial<SimulationPromptConfig>;
}

export const MEDICAL_SIMULATION_PRESETS: MedicalSimulationPromptPreset[] = [
  {
    id: 'cardiac_cycle',
    labelAr: 'الدورة القلبية والصمامات',
    specialtyAr: 'القلب والأوعية',
    config: {
      medicalTopic: 'Human Cardiac Cycle (Wiggers Diagram & 3D Hemodynamics)',
      medicalTopicAr: 'الدورة القلبية البشرية وتدفق الدم ثلاثي الأبعاد',
      classification: 'validated_simulation',
      anatomicalStructures:
        'Right Atrium, Right Ventricle, Left Atrium, Left Ventricle, Tricuspid Valve, Pulmonary Valve, Mitral Valve, Aortic Valve, Coronary Arteries, Aorta, Pulmonary Trunk, Conduction System',
      physiologicalMechanisms:
        'Atrial systole, isovolumetric contraction, ventricular ejection, isovolumetric relaxation, rapid filling, diastasis, pressure-gradient valve actuation, Lead II ECG (P-QRS-T), S1/S2 heart sounds',
      scientificEquations:
        'SV = EDV - ESV; EF = (SV / EDV) * 100; CO = (HR * SV) / 1000; RR = 60 / HR'
    }
  },
  {
    id: 'alveolar_gas_exchange',
    labelAr: 'تبادل الغازات في الأسناخ',
    specialtyAr: 'التنفسي',
    config: {
      medicalTopic: 'Pulmonary Alveolar-Capillary Gas Exchange & Ventilation-Perfusion',
      medicalTopicAr: 'تبادل الغازات في الأسناخ الرئوية والشعيرات الدموية',
      classification: 'validated_simulation',
      anatomicalStructures:
        'Alveolar Sac, Type I & II Pneumocytes, Surfactant Layer, Respiratory Membrane, Pulmonary Capillary, Erythrocytes, Deoxygenated Venous End, Oxygenated Arterial End',
      physiologicalMechanisms:
        'O2 diffusion down partial pressure gradient (PAO2 104 mmHg -> PvO2 40 mmHg), CO2 diffusion (PvCO2 45 -> PACO2 40 mmHg), hemoglobin oxygenation color transition, respiratory rate & FiO2 modulation',
      scientificEquations:
        "Fick's Law: V_gas = (A / T) * D * (P1 - P2); PAO2 = FiO2*(Patm - PH2O) - PaCO2/R"
    }
  },
  {
    id: 'nephron_filtration',
    labelAr: 'النيفرون والترشيح الكلوي',
    specialtyAr: 'الكلوي',
    config: {
      medicalTopic: 'Renal Nephron Glomerular Filtration & Countercurrent Multiplier',
      medicalTopicAr: 'النيفرون الكلوي والترشيح الكبيبي والتيار المعاكس',
      classification: 'validated_simulation',
      anatomicalStructures:
        'Afferent Arteriole, Efferent Arteriole, Glomerular Capillaries, Bowman Capsule, Proximal Convoluted Tubule, Loop of Henle, Distal Tubule, Collecting Duct',
      physiologicalMechanisms:
        'Starling filtration forces across glomerular barrier, proximal Na+/glucose reabsorption, loop of Henle medullary osmotic gradient (300 to 1200 mOsm/L), ADH-regulated collecting duct water permeability',
      scientificEquations:
        'NFP = P_GC - P_BS - pi_GC; GFR = Kf * NFP (Normal ~125 mL/min)'
    }
  },
  {
    id: 'synaptic_transmission',
    labelAr: 'التشابك العصبي وجهد الفعل',
    specialtyAr: 'العصبي',
    config: {
      medicalTopic: 'Chemical Synaptic Transmission & Action Potential Propagation',
      medicalTopicAr: 'التشابك العصبي الكيميائي وانتقال جهد الفعل',
      classification: 'validated_simulation',
      anatomicalStructures:
        'Presynaptic Axon Terminal, Voltage-Gated Ca2+ Channels, Synaptic Vesicles, Synaptic Cleft, Postsynaptic Ligand-Gated Receptors, Mitochondria, Reuptake Transporters',
      physiologicalMechanisms:
        'Depolarization arrival -> Ca2+ influx -> SNARE-mediated exocytosis -> neurotransmitter diffusion across cleft -> EPSP/IPSP generation -> enzymatic breakdown/reuptake',
      scientificEquations:
        'Nernst: E_ion = (61.5/z) * log10([Ion]_out / [Ion]_in); Goldman-Hodgkin-Katz membrane potential'
    }
  },
  {
    id: 'sarcomere_contraction',
    labelAr: 'انقباض القسيم العضلي',
    specialtyAr: 'العضلي الهيكلي',
    config: {
      medicalTopic: 'Skeletal Muscle Sarcomere Cross-Bridge Cycling',
      medicalTopicAr: 'انقباض القسيم العضلي (الأكتين والميوسين)',
      classification: 'validated_simulation',
      anatomicalStructures:
        'Z-Disc, Thick Myosin Filaments, Myosin Heads, Thin Actin Filaments, Tropomyosin, Troponin Complex, Sarcoplasmic Reticulum Ca2+, T-Tubules',
      physiologicalMechanisms:
        'Ca2+ binding to Troponin C -> Tropomyosin shift -> ATP-driven myosin head power stroke -> Z-disc shortening (A-band constant, H-zone & I-band narrow)',
      scientificEquations:
        'Active tension = f(Sarcomere Length, optimal 2.0-2.2 um); ATP -> ADP + Pi power stroke'
    }
  }
];

export const DEFAULT_CARDIAC_PROMPT_CONFIG: SimulationPromptConfig = {
  medicalTopic: 'Human Cardiac Cycle (Wiggers Diagram & 3D Hemodynamics)',
  medicalTopicAr: 'الدورة القلبية البشرية وتدفق الدم ثلاثي الأبعاد',
  classification: 'validated_simulation',
  outputFormat: 'html',
  detailLevel: 'high',
  academicLevel: '2',
  academicTerm: '1',
  blockName: 'Cardiovascular System (CVS)',
  subjectName: 'Physiology',
  topicName: 'Cardiac Cycle & Heart Sounds',
  anatomicalStructures:
    'Right Atrium, Right Ventricle, Left Atrium, Left Ventricle, Tricuspid Valve, Pulmonary Valve, Mitral Valve, Aortic Valve, Aorta, Pulmonary Trunk, Superior/Inferior Vena Cava, Interventricular Septum & Conduction System',
  physiologicalMechanisms:
    'Atrial systole, isovolumetric contraction, ventricular ejection, isovolumetric relaxation, rapid ventricular filling, diastasis, pressure-gradient valve actuation, oxygenated vs deoxygenated directional blood flow, synchronized Lead II ECG (P-QRS-T), S1/S2 heart sounds',
  required3dModels:
    'Sculpted composite anatomical 3D heart with organic chambers, myocardium fiber shading, coronary vessels, papillary muscles, chordae tendineae, and articulated multi-leaflet valves',
  animationStages:
    '1. Atrial Systole (0-11%)\n2. Isovolumetric Contraction (11-17%)\n3. Ventricular Ejection (17-43%)\n4. Isovolumetric Relaxation (43-51%)\n5. Rapid Ventricular Filling (51-74%)\n6. Diastasis (74-100%)',
  interactiveControls:
    'Play/Pause, Reset, Timeline Scrubber (0-100%), Heart Rate Slider (40-180 BPM), Cutaway Cross-Section View, Camera Presets, Touch Orbit/Pinch Zoom, Tap-to-Select Anatomical Structure',
  scientificEquations:
    'SV = EDV - ESV; EF = (SV / EDV) * 100; CO = (HR * SV) / 1000; RR = 60 / HR; AV Valve Open iff P_atrium > P_ventricle; Semilunar Valve Open iff P_ventricle > P_artery',
  educationalObjectives:
    '1. Distinguish all six cardiac cycle phases visually and hemodynamically.\n2. Correlate valve opening/closing and S1/S2 heart sounds with pressure crossovers.\n3. Observe real-time effects of heart rate changes on cardiac output.',
  targetRuntime: 'html-sandbox',
  includeAudioCues: true,
  includeDataJson: true,
  languageMode: 'english'
};

/**
 * Generates a high-precision, production-grade external AI prompt that works cleanly even if
 * the student ONLY typed a single topic name, while honoring optional advanced fields.
 */
export function buildExternalAiSimulationPrompt(config: SimulationPromptConfig): string {
  const topicEn = config.medicalTopic.trim() || config.medicalTopicAr.trim() || 'Medical 3D Simulation';
  const includeEssentialAr = config.languageMode === 'english_essential_ar';
  const slug =
    topicEn
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 44) || 'medical-sim';

  const outputFormat = config.outputFormat || 'html';
  const detailLine =
    config.detailLevel === 'light'
      ? 'LIGHTWEIGHT MOBILE WEBGL: Smooth 60 FPS on mid/low-end Android phones, cap DPR <= 1.25, clean anatomical forms.'
      : 'ULTRA-HIGH MEDICAL ATLAS PRECISION: Multi-part sculpted organic 3D anatomy (never bare primitive spheres/boxes), procedural tissue/muscle textures via offscreen Canvas, studio 3-point specular + rim lighting, smooth depth-shaded WebGL/Canvas3D shaders, cutaway interior cross-section toggle, animated physiological particles/waves, and interactive camera presets.';

  const classificationLine =
    config.classification === 'validated_simulation'
      ? 'validated_simulation — ALL pressures, rates, curves, timings, and equations MUST be medically accurate and quantitatively coupled in real time.'
      : 'educational_animation — Focus on crystal-clear anatomical clarity, labeled cutaway layers, and guided stage-by-stage physiological motion.';

  const structuresBlock = config.anatomicalStructures.trim()
    ? config.anatomicalStructures.trim()
    : `Automatically include the 8-12 most clinically important anatomical structures for "${topicEn}" with exact English anatomical names.`;

  const mechanismsBlock = config.physiologicalMechanisms.trim()
    ? config.physiologicalMechanisms.trim()
    : `Automatically model the complete step-by-step physiological mechanism and synchronized live oscilloscope/waveform curves for "${topicEn}".`;

  const equationsBlock = config.scientificEquations.trim()
    ? config.scientificEquations.trim()
    : `Include real textbook physiological equations, normal reference ranges, and live quantitative readouts for "${topicEn}".`;

  const languageRule = includeEssentialAr
    ? 'English MUST remain the primary language for ALL 3D canvas labels, HUD controls, parameters, stages, equations, and anatomical names. Add concise Arabic ONLY where essential for clinical understanding (`summaryAr` brief overview and `structures[].physiologicalRoleAr` brief explanation; optional `clinicalNoteAr`). Do NOT translate UI buttons, sliders, stage labels, or 3D canvas labels into Arabic.'
    : 'English ONLY across ALL manifest fields, 3D labels, HUD controls, parameters, stages, equations, and clinical notes. Omit ALL `*Ar` fields.';

  const sampleManifest = {
    schemaVersion: '1.0',
    id: `umedt-sim-${slug}`,
    title: topicEn,
    version: '1.0.0',
    classification: config.classification,
    runtime: outputFormat === 'zip' ? config.targetRuntime : 'html-sandbox',
    entryHtml: 'index.html',
    summaryEn: 'Concise scientific & clinical overview in English',
    ...(includeEssentialAr ? { summaryAr: 'ملخص علمي موجز بالعربية للشرح الأساسي فقط' } : {}),
    equations: ['...'],
    ...(outputFormat !== 'html'
      ? {
          parameters: [
            { id: 'rate', labelEn: 'Rate / Parameter', unit: 'units', min: 10, max: 100, step: 1, defaultValue: 50 }
          ]
        }
      : {}),
    stages: [
      { id: 'stage_1', labelEn: 'Phase 1', startNorm: 0, endNorm: 0.5, descriptionEn: 'English physiological description' }
    ],
    structures: [
      {
        id: 'struct_1',
        nameEn: 'Anatomical Structure',
        category: 'organ',
        termLookupKeys: ['Anatomical Structure'],
        physiologicalRoleEn: 'Concise physiological role in English',
        ...(includeEssentialAr
          ? {
              physiologicalRoleAr: 'شرح فسيولوجي موجز بالعربية عند الضرورة فقط',
              clinicalNoteAr: 'ملاحظة سريرية موجزة اختيارية'
            }
          : {})
      }
    ]
  };

  const deliverableSection =
    outputFormat === 'html'
      ? `DELIVERABLE FORMAT: SINGLE SELF-CONTAINED OFFLINE HTML FILE ("${slug}.html")
- Put ALL CSS, JavaScript, 3D WebGL/Canvas3D rendering engine, procedural textures, audio synthesis, and interactive HUD inside ONE standalone ".html" file.
- Include an embedded manifest tag inside <head>:
  <script type="application/json" id="umedt-manifest">
${JSON.stringify(sampleManifest, null, 2)}
  </script>
- ZERO external URLs or CDNs (NO <script src="https://...">, NO Google Fonts, NO external images). Write a crisp self-contained WebGL / 3D Canvas engine inline so the HTML runs 100% offline inside UMEDT immediately after import!`
      : outputFormat === 'json'
        ? `DELIVERABLE FORMAT: SINGLE UMEDT SIMULATION JSON FILE ("${slug}.json")
- Output ONE valid JSON object containing:
  {
    "manifest": ${JSON.stringify(sampleManifest, null, 2).replace(/\n/g, '\n    ')},
    "html": "<!DOCTYPE html>...complete self-contained offline 3D HTML simulation with ZERO external CDNs..."
  }`
        : `DELIVERABLE FORMAT: OFFLINE ZIP PACKAGE ("${slug}-v1.0.zip")
- Package at ZIP root: manifest.json, index.html, styles.css, simulation.js, data/physiology_data.json (plus optional local models/scene.glb).
- manifest.json MUST follow this exact schema (${includeEssentialAr ? 'English primary + optional summaryAr / physiologicalRoleAr only' : 'English fields only, omit *Ar fields'}):
${JSON.stringify({ ...sampleManifest, requiredFiles: ['manifest.json', 'index.html'] }, null, 2)}
- ZERO external CDNs, ZERO remote scripts/fonts/fetch calls — 100% offline self-contained assets only.`;

  return `Act as a senior medical 3D visualization engineer & physiology specialist. Create a stunning, studio-grade, 100% OFFLINE interactive 3D medical simulation for UMEDT.

=== 1. MEDICAL TOPIC & LANGUAGE POLICY ===
- Title (EN): ${topicEn}
- Language Policy: ${languageRule}
- Mode: ${classificationLine}
- Visual Quality: ${detailLine}

=== 2. ANATOMY, PHYSIOLOGY & EQUATIONS ===
- Clickable 3D Anatomical Structures: ${structuresBlock}
- Physiological Mechanisms & Live Waveforms: ${mechanismsBlock}
- Scientific Equations & Ranges: ${equationsBlock}
- Interactive Controls: Play/Pause, Reset, Timeline Scrubber (0-100%), Live Physiological Parameter Sliders, Cutaway/Cross-Section Toggle, Touch Orbit + Pinch Zoom, Tap-to-Select Structure.

=== 3. MANDATORY UMEDT OFFLINE & SANDBOX CONTRACT ===
1. ZERO INTERNET / ZERO CDNs: Never reference http:// or https:// scripts, fonts, textures, or APIs. Everything MUST run 100% offline.
2. SANDBOXED IFRAME READY: Runs inside <iframe sandbox="allow-scripts"> (no localStorage/cookies/parent DOM access).
3. UMEDT HOST BRIDGE (postMessage):
   - Ready: window.parent.postMessage({ type: 'umedt:sim:ready', version: '1.0.0' }, '*');
   - Structure clicked: window.parent.postMessage({ type: 'umedt:sim:selectStructure', structureId: '<manifest_structure_id>' }, '*');
   - Live metrics: window.parent.postMessage({ type: 'umedt:sim:telemetry', phase: '<stage_id>', metrics: { ... } }, '*');
   - Listen to host commands: { type: 'umedt:host:control', action: 'play' | 'pause' | 'reset' | 'setParam' | 'setQuality', value?: any }
4. MOBILE TOUCH & DARK STUDIO LOOK: Deep medical dark canvas (#071318), emerald/amber/crimson scientific accents, responsive full-viewport canvas, ${includeEssentialAr ? 'crisp English 3D labels & HUD (Arabic only in optional summaryAr / physiologicalRoleAr notes)' : 'crisp medical English labels and HUD'}, pause loop when document.hidden is true.

=== 4. ${deliverableSection}

Build the complete, immediately runnable, anatomically accurate offline file now without placeholders or truncated code.`;
}

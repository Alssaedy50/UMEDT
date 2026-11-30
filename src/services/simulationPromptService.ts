import { SimulationPromptConfig } from '../types/simulation';

export const DEFAULT_CARDIAC_PROMPT_CONFIG: SimulationPromptConfig = {
  medicalTopic: 'Human Cardiac Cycle (Wiggers Diagram & 3D Hemodynamics)',
  medicalTopicAr: 'الدورة القلبية البشرية وتدفق الدم ثلاثي الأبعاد',
  classification: 'validated_simulation',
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
    'Composite anatomical 3D heart (either procedural Three.js multi-part meshes or local models/heart.glb with named anatomical meshes matching manifest structures)',
  animationStages:
    '1. Atrial Systole (0-11%)\n2. Isovolumetric Contraction (11-17%)\n3. Ventricular Ejection (17-43%)\n4. Isovolumetric Relaxation (43-51%)\n5. Rapid Ventricular Filling (51-74%)\n6. Diastasis (74-100%)',
  interactiveControls:
    'Play/Pause, Reset, Timeline Scrubber (0-100%), Heart Rate Slider (40-180 BPM), Playback Speed (0.25x-2x), Cutaway Cross-Section View, Touch Orbit/Pinch Zoom, Tap-to-Select Anatomical Structure, Mute/Unmute S1-S2 Heart Sounds',
  scientificEquations:
    'SV = EDV - ESV; EF = (SV / EDV) * 100; CO = (HR * SV) / 1000; RR = 60 / HR; AV Valve Open iff P_atrium > P_ventricle; Semilunar Valve Open iff P_ventricle > P_artery',
  educationalObjectives:
    '1. Distinguish all six cardiac cycle phases visually and hemodynamically.\n2. Correlate valve opening/closing and S1/S2 heart sounds with pressure crossovers.\n3. Observe real-time effects of heart rate changes on diastolic filling time and cardiac output.',
  targetRuntime: 'html-sandbox',
  includeAudioCues: true,
  includeDataJson: true
};

/**
 * Generates a complete, deterministic prompt that a student can copy into any external AI tool
 * to produce a 100% offline-ready UMEDT Simulation `.zip` package.
 */
export function buildExternalAiSimulationPrompt(config: SimulationPromptConfig): string {
  const slug =
    (config.medicalTopic || 'medical-simulation')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'medical-sim';

  const classificationLabel =
    config.classification === 'validated_simulation'
      ? 'validated_simulation (Scientifically Validated Simulation — equations & physiological parameters MUST be quantitatively coherent)'
      : 'educational_animation (Educational 3D Animation — prioritize anatomical clarity and guided stage visualization)';

  const requiredFilesList = [
    'manifest.json',
    config.targetRuntime === 'threejs-glb' ? 'models/scene.glb' : 'index.html',
    ...(config.targetRuntime === 'html-sandbox' ? ['styles.css', 'simulation.js'] : []),
    ...(config.includeDataJson ? ['data/physiology_data.json'] : []),
    ...(config.includeAudioCues ? ['Optional procedural Web Audio cues (no external audio URLs)'] : [])
  ];

  return `You are a senior medical visualization engineer. Build a COMPLETE, 100% OFFLINE interactive 3D medical simulation packaged as a single downloadable ZIP file compatible with the UMEDT application.

============================================================
1. MEDICAL & ACADEMIC SPECIFICATION
============================================================
- Topic (English): ${config.medicalTopic.trim() || 'Medical 3D Simulation'}
- Topic (Arabic): ${config.medicalTopicAr.trim() || config.medicalTopic.trim()}
- Classification: ${classificationLabel}
- Academic Context: Level ${config.academicLevel || 'Any'} | Term ${config.academicTerm || 'Any'} | Block: ${config.blockName || 'General'} | Subject: ${config.subjectName || 'Medical Sciences'} | Topic: ${config.topicName || config.medicalTopic}
- Target UMEDT Runtime: ${config.targetRuntime}

============================================================
2. ANATOMICAL STRUCTURES (CLICKABLE / RAYCASTED)
============================================================
Include distinct, named 3D meshes for each structure below so tapping/clicking any part selects it and sends its structureId to UMEDT:
${config.anatomicalStructures.trim() || 'Specify primary anatomical structures'}

============================================================
3. PHYSIOLOGICAL MECHANISMS & SCIENTIFIC EQUATIONS
============================================================
Mechanisms:
${config.physiologicalMechanisms.trim() || 'Step-by-step physiological mechanism'}

Equations & Quantitative Parameters:
${config.scientificEquations.trim() || 'Provide exact physiological equations and normal ranges'}

============================================================
4. 3D MODELS, ANIMATION STAGES & INTERACTIVE CONTROLS
============================================================
Required 3D Models:
${config.required3dModels.trim() || 'Self-contained WebGL/Three.js procedural geometry or local .glb model'}

Animation Stages:
${config.animationStages.trim() || 'Define ordered normalized stages from 0.0 to 1.0'}

Interactive Controls:
${config.interactiveControls.trim() || 'Play/Pause, Reset, Timeline scrubber, Parameter sliders, Touch orbit/zoom'}

Educational Objectives:
${config.educationalObjectives.trim() || 'List measurable medical learning outcomes'}

============================================================
5. MANDATORY UMEDT OFFLINE & SECURITY CONTRACT (STRICT)
============================================================
1. ZERO INTERNET / ZERO CDNs: Do NOT reference any external URL (no https://cdn..., no unpkg, no Google Fonts, no remote images, no remote fetch/WebSocket). Every script, style, texture, audio, data JSON, or .glb asset MUST be bundled locally inside the ZIP using relative paths.
2. SANDBOXED IFRAME COMPATIBILITY: UMEDT executes HTML/JS packages inside <iframe sandbox="allow-scripts"> with strict offline CSP. Do NOT access localStorage, cookies, or parent DOM directly.
3. UMEDT HOST BRIDGE (postMessage):
   - On startup: window.parent.postMessage({ type: 'umedt:sim:ready', version: '1.0.0' }, '*');
   - On tapping a 3D anatomical part: window.parent.postMessage({ type: 'umedt:sim:selectStructure', structureId: '<exact_manifest_structure_id>' }, '*');
   - On live telemetry update (throttled ~5-10 Hz): window.parent.postMessage({ type: 'umedt:sim:telemetry', phase: '<stage_id>', metrics: { ... } }, '*');
   - Listen to host commands via window.addEventListener('message', ...):
     { type: 'umedt:host:control', action: 'play' | 'pause' | 'reset' | 'seek' | 'setParam' | 'setQuality', value?: any }
4. MOBILE ANDROID WEBGL PERFORMANCE:
   - Cap devicePixelRatio <= 1.5 on low/medium quality, pause requestAnimationFrame when document.hidden is true, and dispose GPU resources on unload.
   - Keep total uncompressed ZIP size lightweight (< 25 MB recommended).

============================================================
6. REQUIRED ZIP FOLDER STRUCTURE & manifest.json SCHEMA
============================================================
Package the following files at the root of "${slug}-v1.0.zip":
${requiredFilesList.map((f) => `- ${f}`).join('\n')}

Exact manifest.json template (fill ALL fields accurately):
{
  "schemaVersion": "1.0",
  "id": "umedt-sim-${slug}",
  "title": "${config.medicalTopic.trim() || 'Medical Simulation'}",
  "titleAr": "${config.medicalTopicAr.trim() || config.medicalTopic.trim()}",
  "version": "1.0.0",
  "classification": "${config.classification}",
  "scientificValidationNote": "Brief explanation of scientific basis or educational scope in Arabic",
  "runtime": "${config.targetRuntime}",
  ${config.targetRuntime === 'threejs-glb' ? '"entryModelGlb": "models/scene.glb",' : '"entryHtml": "index.html",'}
  "summaryAr": "ملخص طبي تعليمي مختصر بالعربية",
  "summaryEn": "Concise medical summary in English",
  "specialty": "${config.subjectName || 'Medical Sciences'}",
  "tags": ["3D", "Medical Simulation"],
  "educationalObjectivesAr": ["الهدف التعليمي الأول", "الهدف التعليمي الثاني"],
  "equations": ["Equation 1"],
  "parameters": [
    { "id": "param1", "labelAr": "اسم المتغير", "labelEn": "Parameter", "unit": "unit", "min": 0, "max": 100, "step": 1, "defaultValue": 50 }
  ],
  "stages": [
    { "id": "stage_1", "labelAr": "المرحلة الأولى", "labelEn": "Stage 1", "startNorm": 0, "endNorm": 0.5, "descriptionAr": "شرح المرحلة" }
  ],
  "structures": [
    {
      "id": "structure_id_1",
      "nameEn": "Structure Name",
      "nameAr": "الاسم العربي",
      "category": "organ",
      "termLookupKeys": ["Structure Name", "Keyword"],
      "physiologicalRoleAr": "الدور الفسيولوجي",
      "physiologicalRoleEn": "Physiological role",
      "clinicalNoteAr": "ملاحظة سريرية مهمة"
    }
  ],
  "requiredFiles": ${JSON.stringify(requiredFilesList.filter((f) => !f.startsWith('Optional')))},
  "academicDefaults": {
    "academicLevel": "${config.academicLevel || ''}",
    "academicTerm": "${config.academicTerm || ''}"
  }
}

Deliver the complete, runnable, offline-verified ZIP package ready for direct import into UMEDT.`;
}

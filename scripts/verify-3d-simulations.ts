import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildCardiacCycleBenchmarkZip,
  buildStandardZipArchive,
  inspectSimulationZipPackage,
  installSimulationFromZipBytes
} from '../src/services/simulationZipService';
import {
  clearMemorySimulationCacheForTests,
  deleteInstalledSimulation,
  getInstalledSimulation,
  getSimulationAssets,
  listInstalledSimulations,
  updateSimulationAcademicLinks
} from '../src/services/simulationStorageService';
import {
  buildExternalAiSimulationPrompt,
  DEFAULT_CARDIAC_PROMPT_CONFIG
} from '../src/services/simulationPromptService';
import {
  CARDIAC_ANATOMICAL_STRUCTURES,
  evaluateCardiacCycle,
  sampleFullCardiacCycleCurves
} from '../src/engine/cardiacCyclePhysics';
import { matchStructureToDictionaryTerms } from '../src/components/SimulationFullScreenViewer';
import { DictionaryTerm } from '../src/types/lexicon';

const encoder = new TextEncoder();

async function run(): Promise<void> {
  clearMemorySimulationCacheForTests();

  // 1. Prompt Builder covers all required medical, anatomical, 3D, equation & offline contract sections
  const prompt = buildExternalAiSimulationPrompt(DEFAULT_CARDIAC_PROMPT_CONFIG);
  assert.ok(prompt.includes('Right Atrium') && prompt.includes('Mitral Valve'), 'Prompt lists anatomical structures');
  assert.ok(prompt.includes('ZERO INTERNET / ZERO CDNs'), 'Prompt enforces 100% offline bundle');
  assert.ok(prompt.includes('umedt-manifest'), 'HTML prompt includes embedded umedt-manifest schema');
  const zipPrompt = buildExternalAiSimulationPrompt({ ...DEFAULT_CARDIAC_PROMPT_CONFIG, outputFormat: 'zip' });
  assert.ok(zipPrompt.includes('manifest.json'), 'ZIP prompt includes manifest.json schema');
  assert.ok(prompt.includes('umedt:sim:selectStructure'), 'Prompt specifies UMEDT postMessage bridge');
  assert.ok(prompt.includes('SV = EDV - ESV'), 'Prompt includes scientific equations');

  // 2. Benchmark Cardiac Cycle ZIP generation & full validation
  const benchmark = buildCardiacCycleBenchmarkZip();
  assert.ok(benchmark.zipBytes.byteLength > 2000, 'Benchmark ZIP archive is non-empty');
  assert.equal(benchmark.manifest.id, 'umedt-sim-cardiac-cycle-3d');
  assert.equal(benchmark.manifest.classification, 'validated_simulation');

  const inspection = await inspectSimulationZipPackage(benchmark.zipBytes);
  assert.equal(inspection.valid, true, 'Benchmark Cardiac Cycle ZIP must pass validation cleanly');
  assert.equal(
    inspection.issues.filter((i) => i.severity === 'error').length,
    0,
    'Zero validation errors on benchmark ZIP'
  );
  assert.ok(inspection.files['manifest.json'], 'manifest.json extracted');
  assert.ok(inspection.files['data/cardiac_physiology.json'], 'Scientific physiology dataset extracted');

  // 3. Offline installation, duplicate prevention, safe update, academic link editing & deletion
  const install1 = await installSimulationFromZipBytes({
    zipBytes: benchmark.zipBytes,
    source: 'benchmark_zip',
    sourceFileName: benchmark.fileName,
    academicLinks: {
      academicLevel: '2',
      academicTerm: '1',
      blockId: 'block-cvs',
      subjectId: 'subj-physiology',
      topicId: 'topic-cardiac-cycle'
    },
    allowUpdate: false
  });
  assert.equal(install1.status, 'installed', 'First installation succeeds');

  const dupAttempt = await installSimulationFromZipBytes({
    zipBytes: benchmark.zipBytes,
    allowUpdate: false
  });
  assert.equal(dupAttempt.status, 'skipped_duplicate', 'Duplicate installation prevented cleanly');

  const updateAttempt = await installSimulationFromZipBytes({
    zipBytes: benchmark.zipBytes,
    allowUpdate: true
  });
  assert.equal(updateAttempt.status, 'updated', 'Explicit update succeeds safely');

  const storedList = await listInstalledSimulations();
  assert.equal(storedList.length, 1, 'Exactly one simulation record stored (no duplication)');
  const storedAssets = await getSimulationAssets('umedt-sim-cardiac-cycle-3d');
  assert.ok(storedAssets.length >= 5, 'All simulation package assets stored locally');

  const relinked = await updateSimulationAcademicLinks('umedt-sim-cardiac-cycle-3d', {
    academicLevel: '3',
    academicTerm: '2',
    blockId: 'block-cvs',
    subjectId: 'subj-cardio',
    topicId: 'topic-heart-sounds'
  });
  assert.equal(relinked?.academicLinks.academicLevel, '3', 'Academic links updated cleanly');

  // 4. Security validation checks: Zip-Slip, External CDN rejection, Missing manifest/files
  const zipSlipArchive = buildStandardZipArchive({
    '../evil.js': encoder.encode('alert(1)'),
    'manifest.json': encoder.encode(JSON.stringify({ id: 'bad-slip', title: 'Bad', version: '1.0.0' }))
  });
  const slipInspect = await inspectSimulationZipPackage(zipSlipArchive);
  assert.equal(slipInspect.valid, false, 'Zip-Slip path traversal must be rejected');
  assert.ok(
    slipInspect.issues.some((i) => i.code === 'ZIP_SLIP'),
    'Zip-Slip error code reported'
  );

  const cdnArchive = buildStandardZipArchive({
    'manifest.json': encoder.encode(
      JSON.stringify({
        schemaVersion: '1.0',
        id: 'bad-cdn-sim',
        title: 'CDN Sim',
        version: '1.0.0',
        runtime: 'html-sandbox',
        entryHtml: 'index.html',
        classification: 'educational_animation',
        requiredFiles: ['manifest.json', 'index.html']
      })
    ),
    'index.html': encoder.encode(
      '<!DOCTYPE html><html><head><script src="https://cdn.example.com/three.min.js"></script></head><body></body></html>'
    )
  });
  const cdnInspect = await inspectSimulationZipPackage(cdnArchive);
  assert.equal(cdnInspect.valid, false, 'External CDN script must be rejected for offline security');
  assert.ok(
    cdnInspect.issues.some((i) => i.code === 'EXTERNAL_NETWORK_FORBIDDEN'),
    'External network forbidden code reported'
  );

  const missingManifestArchive = buildStandardZipArchive({
    'index.html': encoder.encode('<html><body>No manifest</body></html>')
  });
  const noManifestInspect = await inspectSimulationZipPackage(missingManifestArchive);
  assert.equal(noManifestInspect.valid, false, 'Missing manifest.json must be rejected');
  assert.ok(
    noManifestInspect.issues.some((i) => i.code === 'MISSING_MANIFEST'),
    'Missing manifest code reported'
  );

  // 5. Deletion cleans up both simulation metadata and stored binary assets
  await deleteInstalledSimulation('umedt-sim-cardiac-cycle-3d');
  assert.equal(await getInstalledSimulation('umedt-sim-cardiac-cycle-3d'), null, 'Simulation deleted');
  assert.equal(
    (await getSimulationAssets('umedt-sim-cardiac-cycle-3d')).length,
    0,
    'Simulation assets purged cleanly'
  );

  // 6. Cardiac Cycle physiological & Wiggers coherence assertions
  const atrialSys = evaluateCardiacCycle(0.05, 72);
  const isoContraction = evaluateCardiacCycle(0.13, 72);
  const peakEjection = evaluateCardiacCycle(0.28, 72);
  const isoRelax = evaluateCardiacCycle(0.46, 72);
  const rapidFill = evaluateCardiacCycle(0.62, 72);

  assert.equal(atrialSys.phaseId, 'atrial_systole');
  assert.ok(atrialSys.atrialContraction > 0.5, 'Atrial contraction peaks during atrial systole');
  assert.ok(atrialSys.mitralOpen > 0.3, 'AV valves open during atrial systole');

  assert.equal(isoContraction.phaseId, 'isovolumetric_contraction');
  assert.equal(isoContraction.mitralOpen, 0, 'AV valves closed during isovolumetric contraction');
  assert.equal(isoContraction.aorticOpen, 0, 'Semilunar valves closed during isovolumetric contraction');

  assert.equal(peakEjection.phaseId, 'ventricular_ejection');
  assert.ok(peakEjection.lvPressureMmHg >= 110, 'LV systolic pressure reaches physiological ~120 mmHg');
  assert.ok(peakEjection.aorticOpen > 0.5, 'Aortic valve opens during ventricular ejection');
  assert.equal(peakEjection.mitralOpen, 0, 'Mitral valve remains sealed during ejection');

  assert.equal(isoRelax.phaseId, 'isovolumetric_relaxation');
  assert.equal(isoRelax.mitralOpen, 0, 'Mitral valve closed during isovolumetric relaxation');
  assert.equal(isoRelax.aorticOpen, 0, 'Aortic valve closed during isovolumetric relaxation');

  assert.equal(rapidFill.phaseId, 'rapid_filling');
  assert.ok(rapidFill.mitralOpen > 0.4, 'Mitral valve opens during rapid diastolic filling');

  // Heart rate adjustment updates RR interval and Cardiac Output coherently
  const restState = evaluateCardiacCycle(0.25, 60);
  const exerciseState = evaluateCardiacCycle(0.25, 140);
  assert.ok(
    exerciseState.rrIntervalSec < restState.rrIntervalSec,
    'Higher heart rate shortens RR interval'
  );
  assert.ok(
    exerciseState.cardiacOutputLMin > restState.cardiacOutputLMin,
    'Higher heart rate increases cardiac output'
  );

  // Full cycle curves have P/R/T ECG peak coherence
  const curves = sampleFullCardiacCycleCurves(72, 120);
  const maxEcg = Math.max(...curves.map((c) => c.ecgMv));
  const minEcg = Math.min(...curves.map((c) => c.ecgMv));
  assert.ok(maxEcg > 0.9 && minEcg < -0.1, 'Lead II ECG waveform exhibits R-wave peak and Q/S deflections');

  // 7. Anatomical structure -> UMEDT Terminology integration
  const sampleTerms: DictionaryTerm[] = [
    {
      id: 'term-mitral',
      term: 'Mitral Valve',
      termNormalized: 'mitral valve',
      translation: 'الصمام التاجي',
      phonetic: '/ˈmaɪ.trəl vælv/',
      pos: 'n.',
      category: 'Medical',
      keepEnglish: false,
      favorite: false,
      collections: [],
      ingestedAt: '2026-01-01',
      definitionAr: 'الصمام الأذيني البطيني الأيسر',
      definitionEn: 'Left atrioventricular heart valve',
      examples: [],
      relations: { synonyms: [], broader: [], related: [] }
    }
  ];
  const mitralMeta = CARDIAC_ANATOMICAL_STRUCTURES.find((s) => s.id === 'mitral_valve')!;
  const matched = matchStructureToDictionaryTerms(mitralMeta, sampleTerms);
  assert.equal(matched.length, 1, 'Anatomical structure links cleanly to UMEDT DictionaryTerm');
  assert.equal(matched[0].id, 'term-mitral');

  // 8. Architectural & UI contract verification: Mind Maps page hosts 3D simulations & sandbox has NO allow-same-origin
  const mindMapStudioSrc = fs.readFileSync(
    path.resolve('src/components/MindMapStudioModal.tsx'),
    'utf8'
  );
  assert.ok(
    mindMapStudioSrc.includes('MindMapSimulationsSection') &&
      mindMapStudioSrc.includes('المحاكاة التفاعلية 3D'),
    'Simulations live directly inside the existing Mind Maps page (MindMapStudioModal)'
  );

  const sandboxSrc = fs.readFileSync(
    path.resolve('src/components/SandboxedSimulationRunner.tsx'),
    'utf8'
  );
  assert.ok(
    sandboxSrc.includes('sandbox="allow-scripts"'),
    'SandboxedSimulationRunner enforces strict allow-scripts-only iframe isolation'
  );
  assert.ok(
    !/sandbox\s*=\s*["'][^"']*allow-same-origin/i.test(sandboxSrc),
    'SandboxedSimulationRunner MUST NOT enable allow-same-origin on iframe'
  );

  // 9. Standalone HTML import + offline CDN rejection on HTML
  const {
    inspectSimulationImportInput,
    installSimulationFromInput
  } = await import('../src/services/simulationZipService');
  const { MEDICAL_SIMULATION_PRESETS } = await import('../src/services/simulationPromptService');
  assert.ok(MEDICAL_SIMULATION_PRESETS.length >= 5, 'At least 5 one-click medical presets available');

  const validHtmlBytes = encoder.encode(`<!DOCTYPE html><html><head><title>Nephron 3D</title>
<script type="application/json" id="umedt-manifest">{"schemaVersion":"1.0","id":"umedt-sim-nephron-html","title":"Nephron Filtration 3D","titleAr":"النيفرون الكلوي 3D","version":"1.0.0","classification":"validated_simulation","runtime":"html-sandbox"}</script>
</head><body><canvas id="c"></canvas><script>window.parent.postMessage({type:'umedt:sim:ready'},'*');</script></body></html>`);
  const htmlInstall = await installSimulationFromInput({
    bytes: validHtmlBytes,
    fileName: 'nephron.html',
    allowUpdate: true
  });
  assert.equal(htmlInstall.status, 'installed', 'Standalone offline HTML installs cleanly');
  assert.equal(htmlInstall.record?.sourceFormat, 'html', 'HTML sourceFormat recorded');

  const cdnHtmlBytes = encoder.encode(
    '<!DOCTYPE html><html><head><script src="https://unpkg.com/three"></script></head><body></body></html>'
  );
  const cdnHtmlInspect = await inspectSimulationImportInput(cdnHtmlBytes, 'bad.html');
  assert.equal(cdnHtmlInspect.valid, false, 'HTML referencing external CDN is blocked');

  // 10. Pure JSON simulation spec import (auto-synthesizes offline interactive 3D HTML)
  const jsonSpecBytes = encoder.encode(
    JSON.stringify({
      title: 'Alveolar Gas Exchange',
      titleAr: 'تبادل الغازات في الأسناخ',
      classification: 'validated_simulation',
      structures: [
        { id: 'alveolus', nameEn: 'Alveolus', nameAr: 'السنخ الرئوي', physiologicalRoleAr: 'تبادل O2 و CO2' },
        { id: 'capillary', nameEn: 'Pulmonary Capillary', nameAr: 'الشعيرة الرئوية', physiologicalRoleAr: 'نقل الدم' }
      ],
      stages: [
        { id: 'diff', labelAr: 'الانتشار الغازي', labelEn: 'Diffusion', startNorm: 0, endNorm: 1, descriptionAr: 'انتشار الأكسجين' }
      ]
    })
  );
  const jsonInstall = await installSimulationFromInput({
    bytes: jsonSpecBytes,
    fileName: 'alveolar.json',
    allowUpdate: true
  });
  assert.equal(jsonInstall.status, 'installed', 'Pure JSON simulation spec installs cleanly');
  assert.equal(jsonInstall.record?.sourceFormat, 'json', 'JSON sourceFormat recorded');
  const jsonAssets = await getSimulationAssets(jsonInstall.record!.id);
  assert.ok(
    jsonAssets.some((a) => a.path === 'index.html'),
    'Pure JSON spec auto-synthesizes runnable offline index.html viewer'
  );

  // Clean up test installs
  await deleteInstalledSimulation('umedt-sim-nephron-html');
  await deleteInstalledSimulation(jsonInstall.record!.id);

  console.log(
    '[verify-3d-simulations] PASS: prompt builder + presets, ZIP/HTML/JSON multi-format import, Zip-Slip/CDN security guards, IndexedDB lifecycle, Wiggers/ECG physics, terminology matching, and Mind Maps UI integration verified.'
  );
}

run().catch((err) => {
  console.error('[verify-3d-simulations] FAILED:', err);
  process.exit(1);
});

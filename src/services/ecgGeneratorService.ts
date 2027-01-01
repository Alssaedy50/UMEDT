import { computeCanonicalStepMs, roundToTenthMm } from './ecgCanonicalStandardService';
export type EcgConditionId =
  | 'nsr'
  | 'sinus_tachy'
  | 'sinus_brady'
  | 'sinus_arrhythmia'
  | 'afib'
  | 'aflutter'
  | 'svt'
  | 'pac'
  | 'vtach'
  | 'vfib'
  | 'torsades'
  | 'pvc'
  | 'av_block_1'
  | 'av_block_2_mobitz1'
  | 'av_block_2_mobitz2'
  | 'av_block_3'
  | 'rbbb'
  | 'lbbb'
  | 'wpw'
  | 'stemi_anterior'
  | 'stemi_inferior'
  | 'pericarditis'
  | 'hyperkalemia'
  | 'hypokalemia';

export type EcgQuestionMode =
  | 'rhythm_id'
  | 'rate_calc'
  | 'axis_leads'
  | 'guided_steps'
  | 'rapid_osce';

export type EcgLeadLayout = '12lead' | 'rhythm_ii';

export type StandardLeadName =
  | 'I'
  | 'II'
  | 'III'
  | 'aVR'
  | 'aVL'
  | 'aVF'
  | 'V1'
  | 'V2'
  | 'V3'
  | 'V4'
  | 'V5'
  | 'V6'
  | 'Rhythm II';

export interface EcgConditionDefinition {
  id: EcgConditionId;
  nameEn: string;
  subtitleEn: string;
  category: 'sinus' | 'atrial' | 'ventricular' | 'conduction' | 'ischemia_electrolyte';
  hrRange: [number, number];
  regular: boolean;
  pWavePresent: boolean;
  prMsRange: [number, number];
  qrsMsRange: [number, number];
  stElevationMm: number;
  tWaveScale: number;
  axisLabelEn: string;
  keyFindingsEn: string[];
  highYieldEn: string;
  differentialPairIds?: EcgConditionId[];
}

export interface EcgLeadMorphologyOverride {
  stMm?: number;
  tScale?: number;
  qDepthMm?: number;
  rScale?: number;
  sScale?: number;
  pScale?: number;
  /** v3.5.12 Direct physical millimeter amplitudes (10 mm = 1 mV; take precedence over relative scales) */
  pMm?: number;
  rMm?: number;
  sMm?: number;
  tMm?: number;
  pNotched?: boolean;
  pacerSpike?: boolean;
  pPresent?: boolean;
  abnormal?: boolean;
  findingEn?: string;
  findingAr?: string;
}

export interface EcgLeadTrace {
  leadName: string;
  /** Column (0..3) and row (0..2) in 4x3 12-lead matrix, or col=-1 row=3 for full-width rhythm strip */
  gridCol: number;
  gridRow: number;
  pathD: string;
  rPeaksMm: number[];
}

export interface EcgGeneratedStrip {
  seed: number;
  condition: EcgConditionDefinition;
  heartRateBpm: number;
  prMs: number;
  qrsMs: number;
  rrMmAvg: number;
  durationSec: number;
  paperSpeedMmPerSec?: number;
  widthMm: number;
  heightMm: number;
  layout: EcgLeadLayout;
  leads: EcgLeadTrace[];
  clueRangeMm: [number, number];
  patientDemographic?: {
    age: number;
    sex: 'M' | 'F';
    label: string;
  };
}

export interface EcgDynamicOption {
  id: string;
  labelEn: string;
  sublabelEn?: string;
  isCorrect: boolean;
}

export interface EcgDynamicQuestion {
  id: string;
  mode: EcgQuestionMode;
  strip: EcgGeneratedStrip;
  promptEn: string;
  options: EcgDynamicOption[];
  correctAnswerLabel: string;
  explanationText: string;
  highYieldNote: string;
  timeLimitSec?: number;
}

export const ECG_CONDITIONS: ReadonlyArray<EcgConditionDefinition> = [
  {
    id: 'nsr',
    nameEn: 'Normal Sinus Rhythm',
    subtitleEn: 'Regular 60–100 bpm • Upright P in II • Normal PR & QRS',
    category: 'sinus',
    hrRange: [64, 94],
    regular: true,
    pWavePresent: true,
    prMsRange: [130, 180],
    qrsMsRange: [80, 100],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal Axis (-30° to +90°)',
    keyFindingsEn: [
      'Regular rhythm with ventricular rate 60–100 bpm',
      'Upright P wave before every QRS in I, II, aVF and inverted in aVR',
      'Normal PR interval (120–200 ms), narrow QRS (<120 ms), normal V1–V6 R-wave progression'
    ],
    highYieldEn:
      'Verify all 4 pillars before calling NSR: Rate 60–100, Regular R-R, upright P before every QRS in Lead II, and PR 120–200 ms.',
    differentialPairIds: ['sinus_arrhythmia', 'av_block_1', 'sinus_brady']
  },
  {
    id: 'sinus_tachy',
    nameEn: 'Sinus Tachycardia',
    subtitleEn: 'Regular > 100 bpm • Consistent P waves',
    category: 'sinus',
    hrRange: [112, 146],
    regular: true,
    pWavePresent: true,
    prMsRange: [120, 160],
    qrsMsRange: [80, 100],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal Axis',
    keyFindingsEn: [
      'Regular narrow-complex rhythm with HR > 100 bpm (R-R < 3 large boxes)',
      'Consistent upright sinus P wave preceding every QRS',
      'Usually secondary to fever, pain, hypovolemia, anemia, PE, or anxiety'
    ],
    highYieldEn:
      'Tachycardia is HR > 100 bpm (Bradycardia < 60 bpm). Always treat the underlying physiological cause rather than blunting the sinus node.',
    differentialPairIds: ['svt', 'aflutter', 'nsr']
  },
  {
    id: 'sinus_brady',
    nameEn: 'Sinus Bradycardia',
    subtitleEn: 'Regular < 60 bpm • R-R > 5 large boxes',
    category: 'sinus',
    hrRange: [40, 56],
    regular: true,
    pWavePresent: true,
    prMsRange: [140, 190],
    qrsMsRange: [80, 100],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal Axis',
    keyFindingsEn: [
      'Regular rhythm with HR < 60 bpm (R-R > 5 large boxes / > 25 mm)',
      'Normal upright P wave before every QRS',
      'Normal PR interval and narrow QRS complex'
    ],
    highYieldEn:
      'Asymptomatic athletes require no treatment. Symptomatic bradycardia (hypotension, altered mental status): IV Atropine 1 mg.',
    differentialPairIds: ['av_block_3', 'av_block_2_mobitz2', 'nsr']
  },
  {
    id: 'sinus_arrhythmia',
    nameEn: 'Respiratory Sinus Arrhythmia',
    subtitleEn: 'Phasic R-R variation • Identical P waves',
    category: 'sinus',
    hrRange: [62, 88],
    regular: false,
    pWavePresent: true,
    prMsRange: [135, 175],
    qrsMsRange: [80, 96],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal Axis',
    keyFindingsEn: [
      'Phasic R-R variation (>120 ms) speeding on inspiration and slowing on expiration',
      'Identical upright sinus P waves before every QRS',
      'Constant normal PR interval — benign physiological variant in young adults'
    ],
    highYieldEn:
      'Unlike AFib, Sinus Arrhythmia shows identical upright P waves before every QRS and a constant PR interval.',
    differentialPairIds: ['afib', 'pac', 'nsr']
  },
  {
    id: 'afib',
    nameEn: 'Atrial Fibrillation (AFib)',
    subtitleEn: 'Irregularly irregular • Absent P waves',
    category: 'atrial',
    hrRange: [88, 142],
    regular: false,
    pWavePresent: false,
    prMsRange: [0, 0],
    qrsMsRange: [80, 100],
    stElevationMm: 0,
    tWaveScale: 0.9,
    axisLabelEn: 'Normal Axis',
    keyFindingsEn: [
      'Irregularly irregular R-R intervals with no repeating pattern',
      'Complete absence of distinct P waves across all 12 leads',
      'Fine fibrillatory baseline undulations (f-waves) with narrow QRS'
    ],
    highYieldEn:
      'Classic exam hallmark: Irregularly irregular + absent P waves. Always calculate CHA2DS2-VASc for stroke prevention.',
    differentialPairIds: ['aflutter', 'sinus_arrhythmia', 'svt']
  },
  {
    id: 'aflutter',
    nameEn: 'Atrial Flutter',
    subtitleEn: 'Sawtooth F-waves (~300/min) • 2:1 or 4:1 block',
    category: 'atrial',
    hrRange: [75, 150],
    regular: true,
    pWavePresent: false,
    prMsRange: [0, 0],
    qrsMsRange: [80, 100],
    stElevationMm: 0,
    tWaveScale: 0.95,
    axisLabelEn: 'Normal Axis',
    keyFindingsEn: [
      'Classic sawtooth flutter (F) waves at ~300/min best seen in inferior leads (II, III, aVF)',
      'Regular ventricular rate typically 150 bpm (2:1) or 75 bpm (4:1)',
      'Narrow QRS complexes with no flat isoelectric baseline'
    ],
    highYieldEn:
      'A regular narrow-complex tachycardia right at 150 bpm is Atrial Flutter with 2:1 conduction until proven otherwise.',
    differentialPairIds: ['afib', 'svt', 'sinus_tachy']
  },
  {
    id: 'svt',
    nameEn: 'Supraventricular Tachycardia (SVT)',
    subtitleEn: 'Regular 150–220 bpm • Narrow QRS • Hidden P',
    category: 'atrial',
    hrRange: [168, 212],
    regular: true,
    pWavePresent: false,
    prMsRange: [0, 0],
    qrsMsRange: [75, 95],
    stElevationMm: 0,
    tWaveScale: 0.85,
    axisLabelEn: 'Normal Axis',
    keyFindingsEn: [
      'Very rapid, strictly regular rhythm (typically 150–220 bpm)',
      'Narrow QRS complexes (<120 ms)',
      'P waves buried inside T waves or retrograde'
    ],
    highYieldEn:
      'Stable SVT: Modified Valsalva vagal maneuver -> IV Adenosine 6 mg rapid push. Unstable SVT: synchronized cardioversion.',
    differentialPairIds: ['vtach', 'aflutter', 'sinus_tachy']
  },
  {
    id: 'pac',
    nameEn: 'Premature Atrial Contraction (PAC)',
    subtitleEn: 'Early ectopic P wave • Narrow QRS',
    category: 'atrial',
    hrRange: [68, 88],
    regular: false,
    pWavePresent: true,
    prMsRange: [140, 175],
    qrsMsRange: [80, 95],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal Axis',
    keyFindingsEn: [
      'Early ectopic beat preceded by an abnormally shaped P wave and followed by a NARROW QRS',
      'Incomplete (non-compensatory) pause after the premature beat',
      'Distinguished from PVC by narrow QRS and preceding ectopic P wave'
    ],
    highYieldEn:
      'PAC = Early + Narrow QRS + Ectopic P wave; PVC = Early + Wide bizarre QRS + No preceding P wave.',
    differentialPairIds: ['pvc', 'sinus_arrhythmia', 'afib']
  },
  {
    id: 'vtach',
    nameEn: 'Ventricular Tachycardia (Monomorphic VT)',
    subtitleEn: 'Rapid wide-complex (>120 ms) • AV dissociation',
    category: 'ventricular',
    hrRange: [155, 200],
    regular: true,
    pWavePresent: false,
    prMsRange: [0, 0],
    qrsMsRange: [150, 200],
    stElevationMm: 0,
    tWaveScale: -0.9,
    axisLabelEn: 'Extreme / Left Axis Deviation',
    keyFindingsEn: [
      'Rapid regular wide-complex tachycardia (QRS > 120 ms, often > 150 ms)',
      'Broad, uniform monomorphic ventricular complexes with precordial concordance',
      'AV dissociation (no fixed P-QRS relationship)'
    ],
    highYieldEn:
      'Treat ANY regular wide-complex tachycardia as VT until proven otherwise. Pulseless VT = immediate unsynchronized defibrillation.',
    differentialPairIds: ['svt', 'torsades', 'vfib']
  },
  {
    id: 'vfib',
    nameEn: 'Ventricular Fibrillation (VFib)',
    subtitleEn: 'Chaotic arrest rhythm • No identifiable QRS',
    category: 'ventricular',
    hrRange: [0, 0],
    regular: false,
    pWavePresent: false,
    prMsRange: [0, 0],
    qrsMsRange: [0, 0],
    stElevationMm: 0,
    tWaveScale: 0,
    axisLabelEn: 'Indeterminate (Chaotic)',
    keyFindingsEn: [
      'Completely chaotic, erratic undulations of varying amplitude and frequency',
      'Zero identifiable P waves, QRS complexes, or T waves across all leads',
      'Zero cardiac output — lethal shockable cardiac arrest rhythm'
    ],
    highYieldEn:
      'VFib is a SHOCKABLE arrest rhythm: immediate high-quality CPR + unsynchronized defibrillation without delay.',
    differentialPairIds: ['torsades', 'vtach', 'afib']
  },
  {
    id: 'torsades',
    nameEn: 'Torsades de Pointes (Polymorphic VT)',
    subtitleEn: 'Twisting spindle QRS • Prolonged QT',
    category: 'ventricular',
    hrRange: [0, 0],
    regular: false,
    pWavePresent: false,
    prMsRange: [0, 0],
    qrsMsRange: [0, 0],
    stElevationMm: 0,
    tWaveScale: 0,
    axisLabelEn: 'Twisting / Oscillating Axis',
    keyFindingsEn: [
      'Polymorphic wide-complex VT whose amplitude waxes and wanes in a spindle pattern',
      'QRS peaks twist around the isoelectric baseline',
      'Triggered by prolonged QT interval (low Mg2+/K+, QT-prolonging medications)'
    ],
    highYieldEn:
      'First-line drug for Torsades de Pointes: IV Magnesium Sulfate 2 g (even if serum Mg2+ is normal); defibrillate if unstable.',
    differentialPairIds: ['vtach', 'vfib', 'pvc']
  },
  {
    id: 'pvc',
    nameEn: 'Sinus Rhythm with PVCs',
    subtitleEn: 'Early wide bizarre QRS • Compensatory pause',
    category: 'ventricular',
    hrRange: [66, 86],
    regular: false,
    pWavePresent: true,
    prMsRange: [140, 180],
    qrsMsRange: [85, 100],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal Axis',
    keyFindingsEn: [
      'Underlying sinus rhythm interrupted by an early wide, bizarre QRS (>120 ms)',
      'No P wave precedes the premature ventricular beat',
      'Discordant T wave followed by a full compensatory pause'
    ],
    highYieldEn:
      'Isolated PVCs in healthy hearts are usually benign; frequent/multifocal PVCs warrant checking K+, Mg2+, and myocardial ischemia.',
    differentialPairIds: ['pac', 'vtach', 'rbbb']
  },
  {
    id: 'av_block_1',
    nameEn: 'First-Degree AV Block',
    subtitleEn: 'Constant prolonged PR > 200 ms • No dropped beats',
    category: 'conduction',
    hrRange: [60, 82],
    regular: true,
    pWavePresent: true,
    prMsRange: [245, 320],
    qrsMsRange: [85, 100],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal Axis',
    keyFindingsEn: [
      'Fixed prolonged PR interval > 200 ms (> 5 small boxes / 1 large box)',
      'Every P wave is followed by a QRS complex (zero dropped beats)',
      'Regular rhythm with narrow QRS'
    ],
    highYieldEn:
      'Constant PR > 200 ms with NO dropped beats = First-degree AV block (usually benign; observe and review AV-nodal blocking drugs).',
    differentialPairIds: ['av_block_2_mobitz1', 'av_block_2_mobitz2', 'nsr']
  },
  {
    id: 'av_block_2_mobitz1',
    nameEn: '2nd-Degree AV Block — Mobitz I (Wenckebach)',
    subtitleEn: 'Progressive PR lengthening -> Dropped QRS',
    category: 'conduction',
    hrRange: [54, 72],
    regular: false,
    pWavePresent: true,
    prMsRange: [170, 310],
    qrsMsRange: [85, 100],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal Axis',
    keyFindingsEn: [
      'Progressive PR prolongation beat-by-beat until one P wave fails to conduct (dropped QRS)',
      'Grouped beating pattern with cycle resetting after the dropped beat',
      'Typically AV-nodal level — generally benign and Atropine-responsive if symptomatic'
    ],
    highYieldEn:
      'Classic rule: "Longer, longer, longer, DROP — then you have a Wenckebach!"',
    differentialPairIds: ['av_block_2_mobitz2', 'av_block_1', 'av_block_3']
  },
  {
    id: 'av_block_2_mobitz2',
    nameEn: '2nd-Degree AV Block — Mobitz II',
    subtitleEn: 'Constant PR -> Sudden dropped QRS',
    category: 'conduction',
    hrRange: [44, 62],
    regular: false,
    pWavePresent: true,
    prMsRange: [155, 185],
    qrsMsRange: [105, 130],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal / Leftward Axis',
    keyFindingsEn: [
      'Constant, unchanging PR interval on conducted beats with sudden intermittent dropped QRS',
      'Regular P-P intervals with non-conducted P waves',
      'Infranodal His-Purkinje pathology — high risk of progressing to complete heart block'
    ],
    highYieldEn:
      'Mobitz II = Constant PR + sudden dropped QRS -> high risk of Complete AV Block -> prepare transcutaneous/permanent pacemaker.',
    differentialPairIds: ['av_block_2_mobitz1', 'av_block_3', 'sinus_brady']
  },
  {
    id: 'av_block_3',
    nameEn: 'Third-Degree (Complete) AV Block',
    subtitleEn: 'Complete AV dissociation • Slow escape rhythm',
    category: 'conduction',
    hrRange: [34, 44],
    regular: true,
    pWavePresent: true,
    prMsRange: [0, 0],
    qrsMsRange: [130, 155],
    stElevationMm: 0,
    tWaveScale: 0.9,
    axisLabelEn: 'Variable Escape Axis',
    keyFindingsEn: [
      'Complete AV dissociation: P waves march at ~75/min, QRS marches independently at 30–45/min',
      'Constantly varying PR intervals with zero conduction relationship between P and QRS',
      'Severe bradycardia dependent on junctional or ventricular escape focus'
    ],
    highYieldEn:
      'P waves and QRS march to completely independent drummers. Definitive treatment: permanent pacemaker.',
    differentialPairIds: ['av_block_2_mobitz2', 'sinus_brady', 'av_block_2_mobitz1']
  },
  {
    id: 'rbbb',
    nameEn: 'Right Bundle Branch Block (RBBB)',
    subtitleEn: "rSR' in V1–V2 (M) • Wide slurred S in I, V5–V6 (W)",
    category: 'conduction',
    hrRange: [66, 88],
    regular: true,
    pWavePresent: true,
    prMsRange: [140, 180],
    qrsMsRange: [130, 155],
    stElevationMm: 0,
    tWaveScale: 1.0,
    axisLabelEn: 'Normal / Rightward Axis',
    keyFindingsEn: [
      'Wide QRS >= 120 ms with classic rSR\' ("M-shaped" / rabbit ears) in V1–V2',
      'Broad, slurred S wave in lateral leads (I, aVL, V5–V6)',
      'Secondary T-wave inversion in right precordial leads (V1–V3)'
    ],
    highYieldEn:
      'MaRRoW mnemonic: M-shaped rSR\' in V1 and W-shaped wide S in V6 = Right Bundle Branch Block.',
    differentialPairIds: ['lbbb', 'wpw', 'pvc']
  },
  {
    id: 'lbbb',
    nameEn: 'Left Bundle Branch Block (LBBB)',
    subtitleEn: 'Deep broad S in V1 (W) • Notched R in I, V5–V6 (M)',
    category: 'conduction',
    hrRange: [64, 86],
    regular: true,
    pWavePresent: true,
    prMsRange: [145, 185],
    qrsMsRange: [135, 165],
    stElevationMm: 0,
    tWaveScale: 1.0,
    axisLabelEn: 'Left Axis Deviation',
    keyFindingsEn: [
      'Wide QRS >= 120 ms with deep broad QS/rS in V1–V2 and broad notched R wave in I, aVL, V5–V6',
      'Appropriate discordance: ST-T segments deflect opposite to main QRS polarity',
      'New LBBB with acute chest pain requires Sgarbossa evaluation for STEMI'
    ],
    highYieldEn:
      'WiLLiaM mnemonic: W in V1 and broad M in V6 = Left Bundle Branch Block. Apply Sgarbossa criteria if ischemic symptoms present.',
    differentialPairIds: ['rbbb', 'stemi_anterior', 'vtach']
  },
  {
    id: 'wpw',
    nameEn: 'Wolff-Parkinson-White (WPW) Pattern',
    subtitleEn: 'Short PR (<120 ms) • Slurred Delta wave • Wide QRS',
    category: 'conduction',
    hrRange: [68, 92],
    regular: true,
    pWavePresent: true,
    prMsRange: [90, 110],
    qrsMsRange: [120, 140],
    stElevationMm: 0,
    tWaveScale: 0.7,
    axisLabelEn: 'Accessory Pathway Axis',
    keyFindingsEn: [
      'Classic triad: Short PR (<120 ms) + slurred QRS upstroke (Delta wave) + widened QRS',
      'Ventricular pre-excitation via accessory Bundle of Kent',
      'AV-nodal blockers (Adenosine, Verapamil, Digoxin) are CONTRAINDICATED in pre-excited AFib'
    ],
    highYieldEn:
      'WPW Triad: Short PR + Delta wave + Wide QRS. In AFib + WPW, use IV Procainamide or electrical cardioversion.',
    differentialPairIds: ['rbbb', 'lbbb', 'nsr']
  },
  {
    id: 'stemi_anterior',
    nameEn: 'Acute Anterior STEMI (LAD)',
    subtitleEn: 'Convex ST elevation V1–V4 • Reciprocal depression II, III, aVF',
    category: 'ischemia_electrolyte',
    hrRange: [78, 108],
    regular: true,
    pWavePresent: true,
    prMsRange: [140, 180],
    qrsMsRange: [90, 110],
    stElevationMm: 3.4,
    tWaveScale: 1.3,
    axisLabelEn: 'Normal / Leftward Axis',
    keyFindingsEn: [
      'Convex ("tombstone") ST-segment elevation >= 2 mm in anterior precordial leads (V1–V4)',
      'Reciprocal ST-segment depression in inferior leads (II, III, aVF)',
      'LAD occlusion — activate cath lab immediately (Primary PCI <= 90 min)'
    ],
    highYieldEn:
      'Never wait for troponin when diagnostic convex ST elevation is present in contiguous leads — immediate reperfusion saves myocardium.',
    differentialPairIds: ['pericarditis', 'stemi_inferior', 'hyperkalemia']
  },
  {
    id: 'stemi_inferior',
    nameEn: 'Acute Inferior STEMI (RCA)',
    subtitleEn: 'ST elevation II, III, aVF • Reciprocal depression I, aVL',
    category: 'ischemia_electrolyte',
    hrRange: [56, 86],
    regular: true,
    pWavePresent: true,
    prMsRange: [150, 195],
    qrsMsRange: [90, 105],
    stElevationMm: 3.0,
    tWaveScale: 1.2,
    axisLabelEn: 'Normal Axis',
    keyFindingsEn: [
      'ST-segment elevation in inferior leads (II, III, aVF — RCA territory)',
      'Reciprocal ST-segment depression in high lateral leads (I, aVL)',
      'Obtain right-sided V4R before giving Nitrates (avoid preload collapse in RV MI)'
    ],
    highYieldEn:
      'Reciprocal ST depression in I & aVL confirms Inferior STEMI and rules out Pericarditis. Avoid Nitrates if RV infarction suspected.',
    differentialPairIds: ['pericarditis', 'stemi_anterior', 'av_block_1']
  },
  {
    id: 'pericarditis',
    nameEn: 'Acute Pericarditis',
    subtitleEn: 'Diffuse concave ST elevation • PR depression (PR elevation in aVR)',
    category: 'ischemia_electrolyte',
    hrRange: [86, 114],
    regular: true,
    pWavePresent: true,
    prMsRange: [130, 165],
    qrsMsRange: [82, 96],
    stElevationMm: 1.8,
    tWaveScale: 1.0,
    axisLabelEn: 'Normal Axis',
    keyFindingsEn: [
      'Diffuse concave-upward ("saddle-shaped") ST elevation across I, II, aVL, aVF, V2–V6',
      'Characteristic PR-segment depression (with reciprocal PR elevation & ST depression in aVR)',
      'No territorial reciprocal ST depression — treated with NSAIDs + Colchicine'
    ],
    highYieldEn:
      'STEMI vs Pericarditis: Pericarditis shows DIFFUSE concave ST elevation + PR depression + aVR PR elevation without territorial reciprocal depression.',
    differentialPairIds: ['stemi_anterior', 'stemi_inferior', 'hyperkalemia']
  },
  {
    id: 'hyperkalemia',
    nameEn: 'Hyperkalemia (Peaked T Waves)',
    subtitleEn: 'Tall tented T waves (V2–V5) • Flat P • Prolonged PR',
    category: 'ischemia_electrolyte',
    hrRange: [58, 78],
    regular: true,
    pWavePresent: true,
    prMsRange: [185, 225],
    qrsMsRange: [110, 130],
    stElevationMm: 0,
    tWaveScale: 2.7,
    axisLabelEn: 'Normal Axis',
    keyFindingsEn: [
      'Tall, narrow, symmetrically peaked ("tented") T waves most prominent in V2–V5',
      'Flattened P waves with mildly prolonged PR interval',
      'Progressive QRS widening leading to sine-wave arrest if untreated'
    ],
    highYieldEn:
      'First-line immediate cardiac membrane stabilization in hyperkalemia with ECG changes: IV Calcium Gluconate.',
    differentialPairIds: ['hypokalemia', 'stemi_anterior', 'pericarditis']
  },
  {
    id: 'hypokalemia',
    nameEn: 'Hypokalemia (Flattened T + U Waves)',
    subtitleEn: 'Flat T waves • Mild ST depression • Prominent U waves',
    category: 'ischemia_electrolyte',
    hrRange: [68, 92],
    regular: true,
    pWavePresent: true,
    prMsRange: [145, 185],
    qrsMsRange: [85, 100],
    stElevationMm: -0.9,
    tWaveScale: 0.25,
    axisLabelEn: 'Normal Axis',
    keyFindingsEn: [
      'Flattened/diminished T waves with mild ST-segment depression',
      'Prominent U wave following the T wave (best seen in V2–V4 and II)',
      'Apparent QU prolongation predisposing to Torsades de Pointes'
    ],
    highYieldEn:
      'Hypokalemia = "No Pot, No T, But U!" Always check and replete Mg2+ alongside K+.',
    differentialPairIds: ['hyperkalemia', 'torsades', 'nsr']
  }
];

function createPrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function gaussian(t: number, center: number, width: number, amp: number): number {
  const z = (t - center) / width;
  return amp * Math.exp(-0.5 * z * z);
}

/**
 * Physiological asymmetric Gaussian: normal T-waves have a slower, gentler upslope
 * (widthLeft > widthRight) and a steeper, faster downslope. Symmetric peaked T-waves
 * are reserved for pathology (e.g. Hyperkalemia).
 */
function asymmetricGaussian(
  t: number,
  center: number,
  widthLeft: number,
  widthRight: number,
  amp: number
): number {
  const w = t < center ? widthLeft : widthRight;
  const z = (t - center) / w;
  return amp * Math.exp(-0.5 * z * z);
}

function buildDefaultPatientDemographic(
  conditionId: EcgConditionId,
  rand: () => number
): { age: number; sex: 'M' | 'F'; label: string } {
  const presets: Record<EcgConditionId, { minAge: number; maxAge: number; maleProb: number; note: string }> = {
    nsr: { minAge: 22, maxAge: 46, maleProb: 0.5, note: 'Routine Check' },
    sinus_tachy: { minAge: 20, maxAge: 48, maleProb: 0.45, note: 'Palpitations' },
    sinus_brady: { minAge: 20, maxAge: 38, maleProb: 0.65, note: 'Athletic / Screening' },
    sinus_arrhythmia: { minAge: 18, maxAge: 32, maleProb: 0.5, note: 'Young Adult' },
    afib: { minAge: 58, maxAge: 80, maleProb: 0.55, note: 'Irregular Pulse' },
    aflutter: { minAge: 54, maxAge: 76, maleProb: 0.6, note: 'Rapid Palpitations' },
    svt: { minAge: 20, maxAge: 42, maleProb: 0.35, note: 'Sudden Palpitations' },
    pac: { minAge: 35, maxAge: 62, maleProb: 0.5, note: 'Skipped Beats' },
    vtach: { minAge: 56, maxAge: 78, maleProb: 0.7, note: 'Syncope / Chest Pain' },
    vfib: { minAge: 54, maxAge: 78, maleProb: 0.7, note: 'Cardiac Arrest' },
    torsades: { minAge: 42, maxAge: 72, maleProb: 0.4, note: 'Prolonged QT' },
    pvc: { minAge: 40, maxAge: 68, maleProb: 0.55, note: 'Ectopic Beats' },
    av_block_1: { minAge: 48, maxAge: 74, maleProb: 0.55, note: 'Follow-up' },
    av_block_2_mobitz1: { minAge: 52, maxAge: 76, maleProb: 0.55, note: 'Lightheadedness' },
    av_block_2_mobitz2: { minAge: 60, maxAge: 82, maleProb: 0.6, note: 'Presyncope' },
    av_block_3: { minAge: 64, maxAge: 84, maleProb: 0.55, note: 'Severe Bradycardia' },
    rbbb: { minAge: 52, maxAge: 76, maleProb: 0.6, note: 'Pre-op ECG' },
    lbbb: { minAge: 58, maxAge: 80, maleProb: 0.55, note: 'Exertional Dyspnea' },
    wpw: { minAge: 19, maxAge: 38, maleProb: 0.55, note: 'Episodic Racing Heart' },
    stemi_anterior: { minAge: 50, maxAge: 74, maleProb: 0.7, note: 'Acute Chest Pain' },
    stemi_inferior: { minAge: 52, maxAge: 76, maleProb: 0.68, note: 'Chest Pain & Diaphoresis' },
    pericarditis: { minAge: 24, maxAge: 48, maleProb: 0.6, note: 'Pleuritic Chest Pain' },
    hyperkalemia: { minAge: 48, maxAge: 76, maleProb: 0.55, note: 'Renal Impairment' },
    hypokalemia: { minAge: 36, maxAge: 68, maleProb: 0.45, note: 'Weakness / Diuretics' }
  };
  const p = presets[conditionId] || presets.nsr;
  const age = Math.round(p.minAge + rand() * (p.maxAge - p.minAge));
  const sex: 'M' | 'F' = rand() < p.maleProb ? 'M' : 'F';
  return { age, sex, label: `${age}y ${sex} • ${p.note}` };
}

interface LeadProfile {
  leadName: StandardLeadName;
  gridCol: number;
  gridRow: number;
  pMult: number;
  qAmp: number;
  rAmp: number;
  sAmp: number;
  tMult: number;
  stMm: number;
  prDepMv: number;
  rbbbShape?: 'rsr_prime' | 'slurred_s' | 'normal';
  lbbbShape?: 'deep_qs' | 'broad_notched_r' | 'normal';
  pNotched?: boolean;
  pacerSpike?: boolean;
  vfibScale?: number;
  /** Direct physical millimeter overrides in mV (bypass relative baseMap multipliers when present) */
  pAmpOverrideMv?: number;
  tAmpOverrideMv?: number;
  /** Frontal-plane QRS main vector polarity for exact Einthoven limb projection */
  qrsNetSign?: number;
}

function buildLeadProfile(
  leadName: StandardLeadName,
  gridCol: number,
  gridRow: number,
  cond: EcgConditionDefinition,
  override?: EcgLeadMorphologyOverride,
  axisMode?: 'normal' | 'lad' | 'rad' | 'extreme'
): LeadProfile {
  // Base physiological 12-lead amplitudes (mV):
  // - Limb leads I and III are primary Einthoven generators (II = I + III, aVR+aVL+aVF = 0 at every ms)
  // - Precordial leads V1-V6 follow textbook R-wave progression:
  //   V1 (small r, deep S) -> V2 -> V3 (equiphasic transition R≈S) -> V4 -> V5 (peak R) -> V6 (slightly lower)
  const baseMap: Record<
    StandardLeadName,
    { pMult: number; qAmp: number; rAmp: number; sAmp: number; tMult: number }
  > = {
    I: { pMult: 0.72, qAmp: -0.06, rAmp: 0.88, sAmp: -0.08, tMult: 0.72 },
    II: { pMult: 1.0, qAmp: -0.12, rAmp: 1.26, sAmp: -0.22, tMult: 1.0 },
    III: { pMult: 0.28, qAmp: -0.06, rAmp: 0.38, sAmp: -0.14, tMult: 0.28 },
    aVR: { pMult: -0.86, qAmp: 0.09, rAmp: -1.07, sAmp: 0.15, tMult: -0.86 },
    aVL: { pMult: 0.22, qAmp: 0, rAmp: 0.25, sAmp: 0.03, tMult: 0.22 },
    aVF: { pMult: 0.64, qAmp: -0.09, rAmp: 0.82, sAmp: -0.18, tMult: 0.64 },
    V1: { pMult: 0.52, qAmp: 0, rAmp: 0.18, sAmp: -1.05, tMult: -0.22 },
    V2: { pMult: 0.45, qAmp: 0, rAmp: 0.46, sAmp: -1.10, tMult: 0.62 },
    V3: { pMult: 0.55, qAmp: -0.02, rAmp: 0.88, sAmp: -0.82, tMult: 0.92 },
    V4: { pMult: 0.65, qAmp: -0.05, rAmp: 1.38, sAmp: -0.36, tMult: 1.08 },
    V5: { pMult: 0.72, qAmp: -0.09, rAmp: 1.46, sAmp: -0.16, tMult: 1.0 },
    V6: { pMult: 0.75, qAmp: -0.10, rAmp: 1.18, sAmp: -0.08, tMult: 0.88 },
    'Rhythm II': { pMult: 1.0, qAmp: -0.12, rAmp: 1.26, sAmp: -0.22, tMult: 1.0 }
  };

  const b = { ...baseMap[leadName] };

  // Frontal-plane electrical axis projection on primary limb leads I & III
  // (II = I + III, aVR = -(I+II)/2, aVL = (I-III)/2, aVF = (II+III)/2 hold identically!)
  if (axisMode === 'lad') {
    // Axis ~ -50 deg: I strongly (+), III strongly (-), so II = I + III is (-), aVF is (-), aVL is (+)
    if (leadName === 'I') { b.qAmp = -0.05; b.rAmp = 0.92; b.sAmp = -0.06; }
    else if (leadName === 'III') { b.qAmp = 0.04; b.rAmp = -1.32; b.sAmp = -0.18; }
  } else if (axisMode === 'rad') {
    // Axis ~ +120 deg: I strongly (-), III strongly (+), so II = I + III is (+), aVF is (+)
    if (leadName === 'I') { b.qAmp = 0.04; b.rAmp = -0.78; b.sAmp = -0.16; }
    else if (leadName === 'III') { b.qAmp = -0.06; b.rAmp = 1.42; b.sAmp = -0.08; }
  } else if (axisMode === 'extreme') {
    // Axis ~ -135 deg ("Northwest"): I (-), III (-), so II (-), aVF (-), aVR (+)
    if (leadName === 'I') { b.qAmp = 0.04; b.rAmp = -0.76; b.sAmp = -0.14; }
    else if (leadName === 'III') { b.qAmp = 0.04; b.rAmp = -0.72; b.sAmp = -0.14; }
  }

  let stMm = 0;
  let prDepMv = 0;
  let rbbbShape: LeadProfile['rbbbShape'] = 'normal';
  let lbbbShape: LeadProfile['lbbbShape'] = 'normal';

  // Pathology-specific territorial & lead-vector modeling (limb leads configured on I & III for exact Einthoven compliance)
  if (cond.id === 'stemi_anterior') {
    if (leadName === 'V1') stMm = 2.4;
    else if (leadName === 'V2') stMm = 3.8;
    else if (leadName === 'V3') stMm = 3.6;
    else if (leadName === 'V4') stMm = 2.6;
    else if (leadName === 'I') stMm = 0.6;
    else if (leadName === 'III') stMm = -1.8; // -> II = -1.2, aVF = -1.5 (reciprocal inferior), aVL = +1.2
  } else if (cond.id === 'stemi_inferior') {
    if (leadName === 'I') stMm = -1.6; // Reciprocal high lateral
    else if (leadName === 'III') stMm = 4.4; // Classic RCA: ST elevation III > II -> II = +2.8, aVF = +3.6, aVL = -3.0
  } else if (cond.id === 'pericarditis') {
    if (leadName === 'I') {
      stMm = 1.4;
      prDepMv = -0.07;
    } else if (leadName === 'III') {
      stMm = 0.5;
      prDepMv = -0.03;
      // -> II: stMm = +1.9, prDep = -0.10; aVR: stMm = -1.65, prDep = +0.085 (automatic PR elevation & ST depression in aVR!)
    } else if (leadName !== 'V1' && leadName !== 'aVR') {
      stMm = 1.7;
      prDepMv = -0.08;
    }
  } else if (cond.id === 'hypokalemia') {
    if (leadName === 'I') stMm = -0.55;
    else if (leadName === 'III') stMm = -0.35; // -> II = -0.9, aVR = +0.725
    else if (leadName !== 'aVR') stMm = -0.8;
  } else if (cond.id === 'rbbb') {
    if (leadName === 'V1' || leadName === 'V2') {
      rbbbShape = 'rsr_prime';
      b.tMult = -0.65;
    } else if (leadName === 'V3') {
      b.tMult = -0.35;
    } else if (leadName === 'I' || leadName === 'V5' || leadName === 'V6') {
      rbbbShape = 'slurred_s';
    }
  } else if (cond.id === 'lbbb') {
    if (leadName === 'V1' || leadName === 'V2' || leadName === 'V3') lbbbShape = 'deep_qs';
    else if (leadName === 'I' || leadName === 'V4' || leadName === 'V5' || leadName === 'V6') {
      lbbbShape = 'broad_notched_r';
    }
    // Left axis deviation & authentic appropriate discordance (ST & T opposite main QRS polarity)
    if (leadName === 'III') {
      b.rAmp = -1.15;
      b.sAmp = -0.18;
      b.tMult = 0.58;
      stMm = 0.6;
    } else if (leadName === 'I' || leadName === 'V5' || leadName === 'V6') {
      b.tMult = -0.78;
      stMm = -0.9;
    } else if (leadName === 'V4') {
      b.tMult = -0.55;
      stMm = -0.65;
    } else if (leadName === 'V1' || leadName === 'V2') {
      b.tMult = 0.78;
      stMm = 1.4;
    } else if (leadName === 'V3') {
      b.tMult = 0.50;
      stMm = 0.85;
    }
  }

  let pAmpOverrideMv: number | undefined = undefined;
  let tAmpOverrideMv: number | undefined = undefined;

  if (override) {
    const hasDirectMm =
      typeof override.rMm === 'number' ||
      typeof override.sMm === 'number' ||
      typeof override.tMm === 'number' ||
      typeof override.pMm === 'number';

    if (typeof override.stMm === 'number' && Number.isFinite(override.stMm)) {
      stMm = roundToTenthMm(Math.max(-6, Math.min(8, override.stMm)));
    }

    // T-wave: direct tMm takes precedence over legacy tScale
    if (typeof override.tMm === 'number' && Number.isFinite(override.tMm)) {
      tAmpOverrideMv = roundToTenthMm(Math.max(-18, Math.min(22, override.tMm))) / 10;
    } else if (typeof override.tScale === 'number' && Number.isFinite(override.tScale)) {
      const clampedT = Math.max(-2.5, Math.min(3.0, override.tScale));
      b.tMult = Math.abs(b.tMult || 0.8) * clampedT;
    }

    // Q-wave: always downward (-mV); explicit 0 clears base physiological q when direct mm mode is active
    if (typeof override.qDepthMm === 'number' && Number.isFinite(override.qDepthMm)) {
      if (override.qDepthMm > 0) {
        b.qAmp = -Math.min(1.5, Math.abs(override.qDepthMm) / 10);
      } else if (hasDirectMm) {
        b.qAmp = 0;
      }
    }

    // R & S waves: direct rMm/sMm take precedence; rescue legacy aVR (rScale < 0.5 + sScale >= 0.7)
    const hasDirectR = typeof override.rMm === 'number' && Number.isFinite(override.rMm);
    const hasDirectS = typeof override.sMm === 'number' && Number.isFinite(override.sMm);
    const isLegacyAvrRs =
      !hasDirectR &&
      !hasDirectS &&
      leadName === 'aVR' &&
      typeof override.rScale === 'number' &&
      override.rScale > 0 &&
      override.rScale < 0.5 &&
      typeof override.sScale === 'number' &&
      override.sScale >= 0.7;

    if (isLegacyAvrRs) {
      b.rAmp = 0.2 * Math.max(0, Math.min(2.0, override.rScale!));
      b.sAmp = -1.05 * Math.max(0, Math.min(2.5, override.sScale!));
    } else {
      if (hasDirectR) {
        b.rAmp = roundToTenthMm(Math.max(-35, Math.min(35, override.rMm!))) / 10;
      } else if (typeof override.rScale === 'number' && Number.isFinite(override.rScale)) {
        b.rAmp = b.rAmp * Math.max(-2.8, Math.min(2.8, override.rScale));
      }

      if (hasDirectS) {
        b.sAmp = -roundToTenthMm(Math.min(35, Math.abs(override.sMm!))) / 10;
      } else if (typeof override.sScale === 'number' && Number.isFinite(override.sScale)) {
        b.sAmp = b.sAmp * Math.max(-2.8, Math.min(2.8, override.sScale));
      }
    }

    // P-wave: direct pMm takes precedence over legacy pScale
    if (typeof override.pMm === 'number' && Number.isFinite(override.pMm)) {
      pAmpOverrideMv = roundToTenthMm(Math.max(-6, Math.min(6, override.pMm))) / 10;
    } else if (typeof override.pScale === 'number' && Number.isFinite(override.pScale)) {
      b.pMult = b.pMult * Math.max(-2.5, Math.min(3.0, override.pScale));
    }

    if (override.pPresent === false) {
      b.pMult = 0;
      pAmpOverrideMv = 0;
    }
  }

  return {
    leadName,
    gridCol,
    gridRow,
    ...b,
    stMm,
    prDepMv,
    rbbbShape,
    lbbbShape,
    pNotched: Boolean(override?.pNotched),
    pacerSpike: Boolean(override?.pacerSpike),
    pAmpOverrideMv,
    tAmpOverrideMv,
    vfibScale: typeof override?.rScale === 'number' ? Math.max(0.18, Math.min(1.5, Math.abs(override.rScale))) : 1.0
  };
}

function samplePWaveMv(
  dtMs: number,
  cond: EcgConditionDefinition,
  prof: LeadProfile,
  isPacBeat: boolean,
  beatIdx: number = 0,
  multifocalP: boolean = false
): number {
  if (typeof prof.pAmpOverrideMv === 'number') {
    if (Math.abs(prof.pAmpOverrideMv) < 0.005) return 0;
    if (cond.id === 'wpw') return gaussian(dtMs, 30, 11, prof.pAmpOverrideMv);
    return gaussian(dtMs, 45, 18, prof.pAmpOverrideMv);
  }
  if (Math.abs(prof.pMult) < 0.01) return 0;
  // Multifocal Atrial Ectopy (MAT): >= 3 distinct P-wave morphologies across consecutive beats
  if (multifocalP) {
    const m = beatIdx % 4;
    if (m === 0) return gaussian(dtMs, 42, 13, 0.21 * prof.pMult);
    if (m === 1) return gaussian(dtMs, 28, 12, 0.14 * prof.pMult) + gaussian(dtMs, 66, 13, 0.15 * prof.pMult);
    if (m === 2) return gaussian(dtMs, 48, 20, 0.085 * prof.pMult);
    return gaussian(dtMs, 44, 14, -0.14 * prof.pMult);
  }
  // WPW: crisp upright P-wave centered cleanly at 30 ms so it finishes before the slurred Delta wave (PR ~95-105 ms)
  if (cond.id === 'wpw') {
    if (prof.leadName === 'V1' && prof.pMult > 0.05) {
      const v1Scale = prof.pMult / 0.52;
      return gaussian(dtMs, 24, 9, 0.10 * v1Scale) + gaussian(dtMs, 46, 10, -0.065 * v1Scale);
    }
    return gaussian(dtMs, 30, 11, 0.175 * prof.pMult);
  }
  const pBase = cond.id === 'hyperkalemia' ? 0.06 : isPacBeat ? -0.14 : 0.16;
  // P Mitrale (Left Atrial Enlargement): broad bifid M-shaped P (>120 ms / >3 small boxes) in II & deep wide terminal negative P in V1
  if (prof.pNotched && !isPacBeat && cond.id !== 'hyperkalemia') {
    if (prof.leadName === 'V1') {
      return (
        gaussian(dtMs, 30, 11, pBase * 0.45) +
        gaussian(dtMs, 78, 19, -pBase * 1.25)
      );
    }
    return (
      gaussian(dtMs, 28, 13, pBase * prof.pMult * 0.96) +
      gaussian(dtMs, 86, 15, pBase * prof.pMult * 1.08)
    );
  }
  // Physiological biphasic P-wave in V1 (initial positive right-atrial + terminal negative left-atrial)
  if (prof.leadName === 'V1' && !isPacBeat && cond.id !== 'hyperkalemia' && prof.pMult > 0.05) {
    const v1Scale = prof.pMult / 0.52;
    return (
      gaussian(dtMs, 36, 12, pBase * 0.56 * v1Scale) +
      gaussian(dtMs, 64, 13, -pBase * 0.38 * v1Scale)
    );
  }
  return gaussian(dtMs, 45, 18, pBase * prof.pMult);
}

function sampleBeatVoltageMv(
  dtMs: number,
  cond: EcgConditionDefinition,
  prMs: number,
  qrsMs: number,
  prof: LeadProfile,
  isPvcBeat: boolean,
  isDroppedQrs: boolean,
  isPacBeat: boolean,
  ampMod: number,
  qtShiftMs: number = 0,
  globalPacerSpike: boolean = false,
  beatIdx: number = 0,
  multifocalP: boolean = false
): number {
  if (dtMs < 0) return 0;
  const polarity = prof.leadName === 'aVR' ? -1 : 1;

  if (cond.id === 'vtach' || isPvcBeat) {
    const w = isPvcBeat ? 165 : qrsMs;
    const rPeak = w * 0.38;
    // Lead-specific VTach/PVC axis so Einthoven limb leads remain physically consistent
    const leadGain =
      prof.leadName === 'I'
        ? -0.65
        : prof.leadName === 'III'
          ? 1.15
          : prof.leadName === 'V1'
            ? 1.1
            : prof.leadName === 'V2'
              ? 1.25
              : prof.leadName === 'V3'
                ? 1.15
                : prof.leadName === 'V4'
                  ? 0.95
                  : prof.leadName === 'V5'
                    ? 0.78
                    : prof.leadName === 'V6'
                      ? 0.62
                      : polarity;
    const v =
      gaussian(dtMs, rPeak, w * 0.16, 1.28) +
      gaussian(dtMs, rPeak + w * 0.28, w * 0.14, -0.72) +
      asymmetricGaussian(dtMs, w * 1.15, 62, 42, -0.44);
    return v * leadGain * ampMod;
  }

  let v = 0;

  // P wave
  if (cond.pWavePresent && cond.id !== 'av_block_3') {
    v += samplePWaveMv(dtMs, cond, prof, isPacBeat, beatIdx, multifocalP);
    if (Math.abs(prof.prDepMv) > 0.005 && dtMs > 68 && dtMs < prMs - 4) {
      const prSpan = Math.max(20, prMs - 72);
      const u = (dtMs - 68) / prSpan;
      const smoothWin = Math.sin(Math.PI * Math.max(0, Math.min(1, u)));
      v += prof.prDepMv * Math.pow(smoothWin, 0.55);
    }
  }

  if (isDroppedQrs) {
    return v;
  }

  const qrsStart = cond.pWavePresent && cond.id !== 'av_block_3' && prMs > 0 ? prMs : 70;
  const qrsScale = qrsMs / 90;

  // Ventricular pacing spike (sharp vertical needle immediately preceding QRS onset)
  if (prof.pacerSpike || globalPacerSpike) {
    const spikeSign = prof.leadName === 'aVR' ? -1 : 1;
    v += gaussian(dtMs, qrsStart - 6, 2.4, 1.05 * spikeSign * ampMod);
  }

  if (prof.rbbbShape === 'rsr_prime') {
    // Classic M-shaped rSR' rabbit ears in V1-V2
    v += gaussian(dtMs, qrsStart + 16, 8, 0.45 * ampMod);
    v += gaussian(dtMs, qrsStart + 38, 10, -0.42 * ampMod);
    v += gaussian(dtMs, qrsStart + 70, 14, 1.12 * ampMod);
    v += gaussian(dtMs, qrsStart + 104, 15, -0.22 * ampMod);
  } else if (prof.rbbbShape === 'slurred_s') {
    v += gaussian(dtMs, qrsStart + 26, 10, prof.rAmp * ampMod);
    v += gaussian(dtMs, qrsStart + 74, 24, -0.68 * ampMod);
  } else if (prof.lbbbShape === 'deep_qs') {
    // Wide deep W-shaped QS in V1-V2
    v += gaussian(dtMs, qrsStart + 14, 8, 0.12 * ampMod);
    v += gaussian(dtMs, qrsStart + 58, 24, -1.35 * ampMod);
  } else if (prof.lbbbShape === 'broad_notched_r') {
    // Broad notched monophasic R (M shape) in I, V5-V6
    v += gaussian(dtMs, qrsStart + 32, 18, 0.95 * ampMod);
    v += gaussian(dtMs, qrsStart + 68, 20, 1.12 * ampMod);
  } else if (cond.id === 'wpw') {
    const deltaSign = prof.rAmp < 0 ? -1 : polarity;
    // Asymmetric Delta ramp anchored cleanly at qrsStart so the preceding P wave is never swallowed
    v += asymmetricGaussian(dtMs, qrsStart + 10, 10, 16, 0.44 * deltaSign * ampMod);
    v += gaussian(dtMs, qrsStart + 28, 11, prof.rAmp * ampMod);
    v += gaussian(dtMs, qrsStart + 50, 10, prof.sAmp * ampMod);
    // Subtle secondary ST-T discordance opposite dominant delta polarity
    if (Math.abs(prof.rAmp) >= 0.65) {
      v += gaussian(dtMs, qrsStart + 105, 36, -0.055 * deltaSign * ampMod);
    }
  } else {
    v += gaussian(dtMs, qrsStart + 10 * qrsScale, 7 * qrsScale, prof.qAmp * ampMod);
    v += gaussian(dtMs, qrsStart + 28 * qrsScale, 10 * qrsScale, prof.rAmp * ampMod);
    v += gaussian(dtMs, qrsStart + 46 * qrsScale, 9 * qrsScale, prof.sAmp * ampMod);
  }

  // ST segment deviation — anchored smoothly at J-point into T-wave onset
  if (Math.abs(prof.stMm) > 0.05) {
    const stMv = prof.stMm / 10;
    const jPoint = qrsStart + 52 * qrsScale;
    if (cond.id === 'pericarditis') {
      // Authentic concave-upward ("saddle-shaped") ST elevation: elevated at J-point, gently sagging mid-ST, rising into upright T
      const stLen = 115 * qrsScale;
      if (dtMs >= jPoint - 8 && dtMs <= jPoint + stLen) {
        const u = Math.max(0, Math.min(1, (dtMs - jPoint) / stLen));
        const edgeFade = dtMs < jPoint ? Math.max(0, 1 - (jPoint - dtMs) / 8) : (u > 0.85 ? (1 - u) / 0.15 : 1);
        const saddle = 0.86 - 0.34 * Math.sin(Math.PI * u) + 0.16 * u * u;
        v += stMv * saddle * edgeFade;
      }
    } else if (stMv > 0) {
      // Authentic convex ("tombstone") STEMI elevation anchored directly at J-point (~90% stMv at J-point)
      const stW = 46 * qrsScale;
      v += gaussian(dtMs, jPoint + 10 * qrsScale, 22 * qrsScale, stMv * 0.58) +
           gaussian(dtMs, jPoint + 48 * qrsScale, stW, stMv * 0.78);
    } else {
      // Horizontal / downsloping reciprocal ST depression calibrated accurately to stMv mm
      v += gaussian(dtMs, jPoint + 50 * qrsScale, 42 * qrsScale, stMv * 0.95);
    }
  }

  // Physiological Asymmetric T-wave (slower upslope 46ms, steeper downslope 28ms)
  // vs. Symmetrically peaked ("tented") T-wave in Hyperkalemia (22ms / 22ms)
  const tCenter = qrsStart + Math.max(110, 202 * qrsScale + qtShiftMs);
  const tAmp =
    typeof prof.tAmpOverrideMv === 'number'
      ? prof.tAmpOverrideMv * ampMod
      : 0.32 * cond.tWaveScale * (cond.id === 'wpw' ? 0.55 : 1.0) * prof.tMult * ampMod;
  if (cond.id === 'hyperkalemia') {
    v += gaussian(dtMs, tCenter, 22, tAmp);
  } else {
    v += asymmetricGaussian(dtMs, tCenter, 46, 28, tAmp);
  }

  // Prominent U wave for Hypokalemia
  if (cond.id === 'hypokalemia' && prof.leadName !== 'aVR') {
    const uScale = prof.leadName === 'I' ? 0.55 : prof.leadName === 'III' ? 0.45 : 1.0;
    v += asymmetricGaussian(dtMs, tCenter + 115, 36, 28, 0.22 * uScale);
  }

  return v;
}

function buildCalibrationPulsePath(baselineMm: number): string {
  return `M 0 ${baselineMm.toFixed(2)} L 2 ${baselineMm.toFixed(2)} L 2 ${(baselineMm - 10).toFixed(2)} L 7 ${(baselineMm - 10).toFixed(2)} L 7 ${baselineMm.toFixed(2)} L 10 ${baselineMm.toFixed(2)}`;
}


export interface EcgCaseMorphologyHint {
  conditionId?: EcgConditionId;
  titleEn?: string;
  titleAr?: string;
  explanationEn?: string;
  highYieldEn?: string;
  sevenStepNotes?: Array<{ stepNumber: number; summary?: string; rationaleEn?: string }>;
  perLeadOverrides?: Partial<Record<StandardLeadName, EcgLeadMorphologyOverride>>;
}

/**
 * Resolves effective per-lead morphology overrides for any saved/imported ECG case.
 * Preserves all explicit per-lead overrides and safely infers physiological P-wave
 * or lead-reversal morphology for custom cases anchored on the `nsr` base engine.
 */
export function resolveEffectivePerLeadOverrides(
  input: EcgCaseMorphologyHint
): Partial<Record<StandardLeadName, EcgLeadMorphologyOverride>> | undefined {
  const merged: Partial<Record<StandardLeadName, EcgLeadMorphologyOverride>> = {};
  if (input.perLeadOverrides) {
    for (const [k, v] of Object.entries(input.perLeadOverrides)) {
      if (v) merged[k as StandardLeadName] = { ...v };
    }
  }

  const baseId = input.conditionId;
  const allowAtrialInference = !baseId || baseId === 'nsr' || baseId === 'sinus_tachy' || baseId === 'sinus_brady';
  if (allowAtrialInference) {
    const step4 = input.sevenStepNotes?.find((s) => s.stepNumber === 4);
    const corpus = [
      input.titleEn || '',
      input.titleAr || '',
      step4?.summary || '',
      step4?.rationaleEn || '',
      input.explanationEn || '',
      input.highYieldEn || ''
    ]
      .join(' ')
      .toLowerCase();

    const isPMitrale =
      /p[\s-]*mitrale|left atrial enlargement|lae|bifid\s+p|notched\s*\(?m-shaped\)?\s*p|m-shaped\s+p/.test(corpus);
    const isPPulmonale =
      /p[\s-]*pulmonale|right atrial enlargement|rae|tall\s*,?\s*peaked\s+p/.test(corpus);
    const isJunctional =
      /junctional\s+(rhythm|escape|tachycardia)|retrograde\s+p|inverted\s+p\s+in\s+(ii|inferior)/.test(corpus);
    const isLeadReversal =
      /dextrocardia|limb\s+lead\s+reversal|la[\s/-]*ra\s+reversal/.test(corpus);

    if (isPMitrale) {
      merged.II = {
        abnormal: true,
        findingEn: 'Broad, notched (M-shaped) P wave (> 120 ms) — P-Mitrale',
        findingAr: 'موجة P عريضة ومشقوقة (> 120 ms) — P-Mitrale',
        ...merged.II,
        pNotched: merged.II?.pNotched ?? true,
        pScale: merged.II?.pScale ?? 1.15
      };
      merged.V1 = {
        abnormal: true,
        findingEn: 'Deep, wide terminal negative P deflection in V1 (LAE)',
        findingAr: 'انحراف سالب نهائي عميق وعريض لموجة P في V1',
        ...merged.V1,
        pNotched: merged.V1?.pNotched ?? true
      };
    } else if (isPPulmonale) {
      const leads: Array<[StandardLeadName, number]> = [
        ['II', 2.15],
        ['III', 2.2],
        ['aVF', 2.15]
      ];
      for (const [ln, scale] of leads) {
        merged[ln] = {
          abnormal: true,
          findingEn: 'Tall, peaked P wave (> 2.5 mm) — P-Pulmonale',
          findingAr: 'موجة P عالية ومؤتفة (> 2.5 ملم) — P-Pulmonale',
          ...merged[ln],
          pScale: merged[ln]?.pScale ?? scale
        };
      }
    } else if (isJunctional) {
      const leads: StandardLeadName[] = ['II', 'III', 'aVF'];
      for (const ln of leads) {
        merged[ln] = {
          abnormal: true,
          findingEn: 'Inverted (retrograde) P wave in inferior leads',
          findingAr: 'موجة P مقلوبة (رجعية) في الليدات السفلية',
          ...merged[ln],
          pScale: merged[ln]?.pScale ?? -1.0
        };
      }
    }

    if (isLeadReversal) {
      merged.I = {
        pScale: -1.0,
        rScale: -1.0,
        tScale: -1.0,
        abnormal: true,
        findingEn: 'Inverted P, QRS & T in Lead I',
        ...merged.I
      };
      merged.aVR = {
        pScale: -1.0,
        rScale: -1.0,
        tScale: 1.0,
        abnormal: true,
        findingEn: 'Positive P, QRS & T in aVR',
        ...merged.aVR
      };
    }
  }

  return Object.keys(merged).length > 0 ? merged : undefined;
}

export function generateEcgStrip(
  conditionId: EcgConditionId,
  options?: {
    seed?: number;
    layout?: EcgLeadLayout;
    durationSec?: number;
    overrideHr?: number;
    overridePrMs?: number;
    overrideQrsMs?: number;
    overrideAxisLabel?: string;
    overrideAxisMode?: 'normal' | 'lad' | 'rad' | 'extreme';
    overrideQtcMs?: number;
    pacerSpike?: boolean;
    multifocalP?: boolean;
    paperSpeedMmPerSec?: 25 | 50;
    perLeadOverrides?: Partial<Record<StandardLeadName, EcgLeadMorphologyOverride>>;
  }
): EcgGeneratedStrip {
  const baseCond = ECG_CONDITIONS.find((c) => c.id === conditionId) || ECG_CONDITIONS[0];
  const condition: EcgConditionDefinition = options?.overrideAxisLabel
    ? { ...baseCond, axisLabelEn: options.overrideAxisLabel }
    : baseCond;
  const seed = options?.seed ?? Math.floor(Date.now() % 1000000) + Math.floor(Math.random() * 9999);
  const rand = createPrng(seed);
  const layout: EcgLeadLayout = options?.layout || '12lead';
  const patientDemographic = buildDefaultPatientDemographic(condition.id, rand);

  // Standard 12-Lead Hospital Sheet: 10 seconds total (4 columns x 2.5s = 62.5mm each + 10mm cal = 260mm wide)
  // Rhythm II single strip: 6 seconds (150mm + 10mm cal = 160mm wide)
  const paperSpeed: 25 | 50 = options?.paperSpeedMmPerSec === 50 ? 50 : 25;
  const durationSec = options?.durationSec ?? (layout === '12lead' ? (250 / paperSpeed) : (150 / paperSpeed));
  const calOffsetMm = 10;
  const widthMm = calOffsetMm + durationSec * paperSpeed;
  const rowHeightMm = layout === '12lead' ? 38 : 42;
  const heightMm = layout === '12lead' ? rowHeightMm * 4 : rowHeightMm;

  const [hrMin, hrMax] = condition.hrRange;
  const heartRateBpm =
    options?.overrideHr ??
    (condition.id === 'aflutter'
      ? rand() > 0.45
        ? 150
        : 75
      : Math.round(hrMin + rand() * (hrMax - hrMin)));

  const prMs =
    typeof options?.overridePrMs === 'number' && options.overridePrMs >= 0
      ? Math.round(options.overridePrMs)
      : condition.prMsRange[1] > 0
        ? Math.round(condition.prMsRange[0] + rand() * (condition.prMsRange[1] - condition.prMsRange[0]))
        : 0;
  const qrsMs =
    typeof options?.overrideQrsMs === 'number' && options.overrideQrsMs >= 50
      ? Math.round(Math.min(220, options.overrideQrsMs))
      : Math.round(
          condition.qrsMsRange[0] + rand() * (condition.qrsMsRange[1] - condition.qrsMsRange[0])
        );

  const totalMs = durationSec * 1000;
  const baseRrMs = 60000 / Math.max(30, heartRateBpm);
  const respPhase0 = rand() * Math.PI * 2;
  const beats: Array<{
    onsetMs: number;
    isPvc: boolean;
    isPac: boolean;
    isDroppedQrs: boolean;
    beatPrMs: number;
    ampMod: number;
    beatIdx: number;
  }> = [];

  let cursorMs = 140 + Math.round(rand() * 120);
  let beatIdx = 0;

  if (condition.id !== 'vfib' && condition.id !== 'torsades') {
    while (cursorMs < totalMs - 160) {
      const isPvc = condition.id === 'pvc' && (beatIdx === 2 || beatIdx === 7);
      const isPac = condition.id === 'pac' && (beatIdx === 2 || beatIdx === 7);
      let isDroppedQrs = false;
      let beatPrMs = prMs;

      if (condition.id === 'av_block_2_mobitz1') {
        const cyclePos = beatIdx % 4;
        if (cyclePos === 3) isDroppedQrs = true;
        else {
          // v3.4.9: Classic Wenckebach periodicity — progressive PR prolongation with decreasing increments
          // (160 -> 240 [+80 ms] -> 285 [+45 ms] -> dropped QRS), producing hallmark R-R shortening before pause
          const wenckebachPrSteps = [160, 240, 285];
          beatPrMs = wenckebachPrSteps[cyclePos] ?? 160;
        }
      } else if (condition.id === 'av_block_2_mobitz2') {
        if (beatIdx % 3 === 2) isDroppedQrs = true;
      } else if (options?.multifocalP) {
        const matPrs = [125, 165, 190, 140];
        beatPrMs = matPrs[beatIdx % 4] ?? 155;
      }

      // Subtle physiological respiratory amplitude modulation (~±4%)
      const respWave = Math.sin((cursorMs / 4500) * Math.PI * 2 + respPhase0);
      const ampMod = 1 + 0.038 * respWave + (rand() - 0.5) * 0.016;

      beats.push({ onsetMs: cursorMs, isPvc, isPac, isDroppedQrs, beatPrMs, ampMod, beatIdx });

      if (condition.id === 'afib') {
        cursorMs += baseRrMs * (0.6 + rand() * 0.88);
      } else if (condition.id === 'sinus_arrhythmia') {
        const phase = Math.sin((cursorMs / 3600) * Math.PI * 2);
        cursorMs += baseRrMs * (1 + 0.24 * phase);
      } else if ((condition.id === 'pvc' || condition.id === 'pac') && (beatIdx === 1 || beatIdx === 6)) {
        cursorMs += baseRrMs * 0.62;
      } else if (condition.id === 'pvc' && (beatIdx === 2 || beatIdx === 7)) {
        cursorMs += baseRrMs * 1.38;
      } else if (condition.id === 'pac' && (beatIdx === 2 || beatIdx === 7)) {
        cursorMs += baseRrMs * 1.12;
      } else {
        // Subtle physiological HRV (20–36 ms respiratory range + tiny jitter) while preserving Regular Rhythm
        const hrvMs = 13 * respWave + (rand() - 0.5) * 8;
        cursorMs += Math.max(240, baseRrMs + hrvMs);
      }
      beatIdx += 1;
    }
  }

  const independentPOnsets: number[] = [];
  if (condition.id === 'av_block_3') {
    let pCursor = 90;
    while (pCursor < totalMs - 80) {
      independentPOnsets.push(pCursor);
      pCursor += 800;
    }
  }

  // Subtle respiratory baseline wander (~0.008 mV) + whisper-quiet thermal paper micro-texture (<=0.0015 mV)
  const sampleBiologicalNoise = (tSec: number, channelSeed: number): number => {
    const wander =
      0.0065 * Math.sin(tSec * 1.25 + channelSeed * 1.7) +
      0.0028 * Math.cos(tSec * 0.68 + channelSeed * 2.3);
    const microEmg =
      0.0009 * Math.sin(tSec * 73.1 + channelSeed * 3.1) +
      0.0005 * Math.cos(tSec * 131.7 + channelSeed * 1.9);
    return wander + microEmg;
  };

  // Lead-specific flutter wave (counter-clockwise typical atrial flutter):
  // - Inferior (III, and via Einthoven: II & aVF): prominent NEGATIVE sawtooth
  // - Lead I: very weak/flat
  // - Lead V1: distinct POSITIVE peaked upright flutter waves; V2 mild; V3-V6 very faint
  const sampleFlutterMv = (tMs: number, leadName: StandardLeadName): number => {
    const phase = (tMs % 200) / 200; // 300/min atrial rate
    // Negative sawtooth: gradual downward slope + steep upward return
    const negSawtooth = phase < 0.76 ? -1.0 * (phase / 0.76) + 0.35 : -0.65 + 1.0 * ((phase - 0.76) / 0.24);
    if (leadName === 'III') return negSawtooth * 0.24;
    if (leadName === 'I') return negSawtooth * 0.025;
    if (leadName === 'V1') {
      // Discrete positive upright peaked F-waves in V1
      return gaussian(phase * 200, 95, 22, 0.16) - 0.03;
    }
    if (leadName === 'V2') return gaussian(phase * 200, 95, 25, 0.065) - 0.015;
    if (leadName === 'V3') return negSawtooth * 0.03;
    if (leadName === 'V4') return negSawtooth * 0.022;
    if (leadName === 'V5' || leadName === 'V6') return negSawtooth * 0.016;
    return negSawtooth * 0.04;
  };

  // Lead-specific AFib fibrillatory f-waves (prominent in V1 & inferior, subtler laterally)
  const sampleAfibMv = (tSec: number, leadName: StandardLeadName): number => {
    const raw =
      0.048 * Math.sin(tSec * 34 + seed) +
      0.034 * Math.sin(tSec * 53 + seed * 0.3) +
      0.022 * Math.cos(tSec * 77 + seed * 0.9);
    if (leadName === 'V1') return raw * 1.35;
    if (leadName === 'III') return raw * 0.95;
    if (leadName === 'I') return raw * 0.35;
    if (leadName === 'V2') return raw * 0.85;
    if (leadName === 'V5' || leadName === 'V6') return raw * 0.35;
    return raw * 0.55;
  };

  const sampleDirectLeadAt = (tMs: number, prof: LeadProfile, channelSeed: number): number => {
    const tSec = tMs / 1000;
    const pol = prof.leadName === 'aVR' ? -1 : 1;

    if (condition.id === 'vfib') {
      const leadScale = prof.leadName === 'I' ? 0.65 : prof.leadName === 'III' ? 0.85 : 1.0;
      const vfAmp = prof.vfibScale ?? 1.0;
      const rawVf =
        (0.38 * Math.sin(tSec * 29 + seed + channelSeed * 0.2) +
          0.26 * Math.sin(tSec * 47 + seed * 0.7) +
          0.18 * Math.cos(tSec * 19 + seed * 1.3)) *
        pol *
        leadScale *
        vfAmp;
      return Math.max(-0.78, Math.min(0.78, rawVf));
    }
    if (condition.id === 'torsades') {
      const leadScale = prof.leadName === 'I' ? 0.62 : prof.leadName === 'III' ? 0.88 : 1.0;
      const envelope = 0.25 + 0.65 * Math.abs(Math.sin(tSec * 1.85 + seed * 0.1));
      const carrier = Math.sin(tSec * 22.5 + 0.5 * Math.sin(tSec * 3.1));
      const rawTdp = envelope * carrier * 0.86 * pol * leadScale;
      return Math.max(-0.82, Math.min(0.82, rawTdp));
    }

    let mv = sampleBiologicalNoise(tSec, channelSeed);
    if (condition.id === 'afib') {
      mv += sampleAfibMv(tSec, prof.leadName);
    }
    if (condition.id === 'aflutter') {
      // True algebraic superposition: flutter waves persist continuously under QRS and T-waves
      mv += sampleFlutterMv(tMs, prof.leadName);
    }
    if (condition.id === 'av_block_3') {
      for (const pOnset of independentPOnsets) {
        const dp = tMs - pOnset;
        if (dp >= 0 && dp < 115) {
          mv += samplePWaveMv(dp, condition, prof, false);
        }
      }
    }
    const rrSec = Math.max(0.3, baseRrMs / 1000);
    const baselineQtMs = 385 * Math.cbrt(rrSec);
    const qtShiftMs =
      typeof options?.overrideQtcMs === 'number' && Number.isFinite(options.overrideQtcMs)
        ? Math.max(-95, Math.min(180, options.overrideQtcMs * Math.cbrt(rrSec) - baselineQtMs))
        : 0;
    const globalPacerSpike = Boolean(options?.pacerSpike);
    for (const b of beats) {
      const dt = tMs - b.onsetMs;
      if (dt >= 0 && dt < 860) {
        mv += sampleBeatVoltageMv(
          dt,
          condition,
          b.beatPrMs,
          qrsMs,
          prof,
          b.isPvc,
          b.isDroppedQrs,
          b.isPac,
          b.ampMod,
          qtShiftMs,
          globalPacerSpike,
          b.beatIdx,
          Boolean(options?.multifocalP)
        );
      }
    }
    return mv;
  };

  const ov = options?.perLeadOverrides;
  const deriveAxisMode = (label?: string): 'normal' | 'lad' | 'rad' | 'extreme' | undefined => {
    if (!label) return undefined;
    const l = label.toLowerCase();
    if (l.includes('extreme') || l.includes('northwest') || l.includes('indeterminate')) return 'extreme';
    if (l.includes('left axis') || l.includes('lad')) return 'lad';
    if (l.includes('right axis') || l.includes('rad')) return 'rad';
    return undefined;
  };
  const ax = options?.overrideAxisMode ?? deriveAxisMode(options?.overrideAxisLabel);

  // Primary Einthoven limb profiles (Lead I and Lead III)
  // If user imported explicit per-lead overrides for II/aVR/aVL/aVF, respect them only when present;
  // otherwise derive II, Rhythm II, aVR, aVL, aVF mathematically via Einthoven's Law & Goldberger equations!
  const profI = buildLeadProfile('I', 0, 0, condition, ov?.I, ax);
  const profIII = buildLeadProfile('III', 0, 2, condition, ov?.III, ax);
  const hasExplicitLimbOverride = Boolean(ov?.II || ov?.aVR || ov?.aVL || ov?.aVF);

  const sampleAt = (tMs: number, prof: LeadProfile): number => {
    const ln = prof.leadName;
    if (!hasExplicitLimbOverride) {
      if (ln === 'I') return sampleDirectLeadAt(tMs, profI, 1);
      if (ln === 'III') return sampleDirectLeadAt(tMs, profIII, 3);
      if (ln === 'II' || ln === 'Rhythm II') {
        return sampleDirectLeadAt(tMs, profI, 1) + sampleDirectLeadAt(tMs, profIII, 3);
      }
      if (ln === 'aVR') {
        const vI = sampleDirectLeadAt(tMs, profI, 1);
        const vII = vI + sampleDirectLeadAt(tMs, profIII, 3);
        return -(vI + vII) / 2;
      }
      if (ln === 'aVL') {
        const vI = sampleDirectLeadAt(tMs, profI, 1);
        const vIII = sampleDirectLeadAt(tMs, profIII, 3);
        return (vI - vIII) / 2;
      }
      if (ln === 'aVF') {
        const vI = sampleDirectLeadAt(tMs, profI, 1);
        const vIII = sampleDirectLeadAt(tMs, profIII, 3);
        const vII = vI + vIII;
        return (vII + vIII) / 2;
      }
    }
    const chSeed =
      ln === 'V1' ? 11 : ln === 'V2' ? 12 : ln === 'V3' ? 13 : ln === 'V4' ? 14 : ln === 'V5' ? 15 : ln === 'V6' ? 16 : 2;
    return sampleDirectLeadAt(tMs, prof, chSeed);
  };

  const leadProfiles: LeadProfile[] =
    layout === '12lead'
      ? [
          // Row 0: I | aVR | V1 | V4
          profI,
          buildLeadProfile('aVR', 1, 0, condition, ov?.aVR, ax),
          buildLeadProfile('V1', 2, 0, condition, ov?.V1, ax),
          buildLeadProfile('V4', 3, 0, condition, ov?.V4, ax),
          // Row 1: II | aVL | V2 | V5
          buildLeadProfile('II', 0, 1, condition, ov?.II, ax),
          buildLeadProfile('aVL', 1, 1, condition, ov?.aVL, ax),
          buildLeadProfile('V2', 2, 1, condition, ov?.V2, ax),
          buildLeadProfile('V5', 3, 1, condition, ov?.V5, ax),
          // Row 2: III | aVF | V3 | V6
          profIII,
          buildLeadProfile('aVF', 1, 2, condition, ov?.aVF, ax),
          buildLeadProfile('V3', 2, 2, condition, ov?.V3, ax),
          buildLeadProfile('V6', 3, 2, condition, ov?.V6, ax),
          // Row 3: Full-width Rhythm Strip (Lead II)
          buildLeadProfile('Rhythm II', -1, 3, condition, ov?.['Rhythm II'] || ov?.II, ax)
        ]
      : [buildLeadProfile('Rhythm II', -1, 0, condition, ov?.['Rhythm II'] || ov?.II, ax)];

  const colSpanSec = durationSec / 4; // 2.5 s per column in 12-lead
  const leads: EcgLeadTrace[] = leadProfiles.map((prof) => {
    const isFullStrip = prof.gridCol === -1;
    const tStartMs = isFullStrip ? 0 : prof.gridCol * colSpanSec * 1000;
    const tEndMs = isFullStrip ? totalMs : (prof.gridCol + 1) * colSpanSec * 1000;
    const rowTopMm = prof.gridRow * rowHeightMm;
    const baselineMm = rowTopMm + rowHeightMm * 0.55;
    const stepMs = computeCanonicalStepMs(paperSpeed); // v3.5.14: exact 0.10 mm canonical step (4 ms @ 25 mm/s, 2 ms @ 50 mm/s)

    const segs: string[] = [];
    if (isFullStrip || prof.gridCol === 0) {
      segs.push(buildCalibrationPulsePath(baselineMm));
    }

    let started = isFullStrip || prof.gridCol === 0;
    for (let tMs = tStartMs; tMs <= tEndMs; tMs += stepMs) {
      const mv = sampleAt(tMs, prof);
      const xMm = calOffsetMm + (tMs / 1000) * paperSpeed;
      const rawYMm = baselineMm - mv * 10;
      const softTop = Math.max(1.2, baselineMm - rowHeightMm * 0.85);
      const softBot = Math.min(heightMm - 1.2, baselineMm + rowHeightMm * 0.85);
      const yMm = Math.max(softTop, Math.min(softBot, rawYMm));
      if (!started) {
        segs.push(`M ${xMm.toFixed(2)} ${yMm.toFixed(2)}`);
        started = true;
      } else {
        segs.push(`L ${xMm.toFixed(2)} ${yMm.toFixed(2)}`);
      }
    }

    const rPeaksMm: number[] = [];
    if (isFullStrip) {
      for (const b of beats) {
        if (b.isDroppedQrs) continue;
        const qrsStart = condition.pWavePresent && condition.id !== 'av_block_3' ? b.beatPrMs : 70;
        const rOff =
          b.isPvc || condition.id === 'vtach'
            ? b.isPvc
              ? 62
              : qrsMs * 0.38
            : qrsStart + 28 * (qrsMs / 90);
        const pkX = calOffsetMm + ((b.onsetMs + rOff) / 1000) * paperSpeed;
        if (pkX > calOffsetMm && pkX < widthMm - 2) rPeaksMm.push(Number(pkX.toFixed(2)));
      }
    }

    return {
      leadName: prof.leadName,
      gridCol: prof.gridCol,
      gridRow: prof.gridRow,
      pathD: segs.join(' '),
      rPeaksMm
    };
  });

  const rhythmTrace = leads.find((l) => l.gridCol === -1) || leads[0];
  const primaryPeaks = rhythmTrace?.rPeaksMm || [];
  let rrMmAvg = (60000 / Math.max(30, heartRateBpm) / 1000) * paperSpeed;
  if (primaryPeaks.length >= 2) {
    let sum = 0;
    for (let i = 1; i < primaryPeaks.length; i += 1) sum += primaryPeaks[i] - primaryPeaks[i - 1];
    rrMmAvg = sum / (primaryPeaks.length - 1);
  }

  const minClueX = layout === '12lead' ? 30 : 28;
  const targetPeak =
    primaryPeaks.find((pk) => pk >= minClueX + 6) ??
    (primaryPeaks.length >= 2 ? primaryPeaks[1] : minClueX + 10);
  const clueStart = Math.max(minClueX, targetPeak - 8);
  const clueEnd = Math.min(widthMm - 4, clueStart + Math.max(22, Math.min(48, rrMmAvg + 8)));

  return {
    seed,
    condition,
    heartRateBpm,
    prMs,
    qrsMs,
    rrMmAvg: Number(rrMmAvg.toFixed(2)),
    durationSec,
    paperSpeedMmPerSec: paperSpeed,
    widthMm,
    heightMm,
    layout,
    leads,
    clueRangeMm: [Number(clueStart.toFixed(1)), Number(clueEnd.toFixed(1))],
    patientDemographic
  };
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const AXIS_AND_LEADS_POOL: Array<{
  promptEn: string;
  conditionId: EcgConditionId;
  axisMode?: 'normal' | 'lad' | 'rad' | 'extreme';
  correct: { en: string; sub: string };
  distractors: Array<{ en: string; sub: string }>;
  explanation: string;
  highYield: string;
}> = [
  {
    promptEn: 'Where is precordial electrode V4 accurately placed on the chest wall?',
    conditionId: 'nsr',
    axisMode: 'normal',
    correct: { en: 'Left 5th ICS, Midclavicular Line', sub: 'Standard precordial landmark' },
    distractors: [
      { en: 'Right 4th ICS, Sternal Border', sub: 'V1 landmark' },
      { en: 'Left 6th ICS, Midaxillary Line', sub: 'Incorrect intercostal space' },
      { en: 'Right 5th ICS, Anterior Axillary Line', sub: 'Incorrect side' }
    ],
    explanation:
      'Description: Standard 12-Lead precordial placement: 1. V1–V2 at 4th ICS (right & left sternal borders). 2. V4 at Left 5th ICS midclavicular line. 3. V3 midway between V2 and V4. 4. V5–V6 horizontal with V4 on Left 5th ICS (anterior & midaxillary lines).',
    highYield:
      '★ HIGH-YIELD: V4, V5, and V6 are all placed on the LEFT 5th intercostal space (LT 5th ICS).'
  },
  {
    promptEn: 'Inspect Leads I, II, and aVF on this 12-Lead ECG: what is the electrical axis?',
    conditionId: 'nsr',
    axisMode: 'normal',
    correct: { en: 'Normal Axis (-30° to +90°)', sub: 'Lead I (+) and aVF (+)' },
    distractors: [
      { en: 'Left Axis Deviation (-30° to -90°)', sub: 'Lead I (+) and aVF (-)' },
      { en: 'Right Axis Deviation (+90° to +180°)', sub: 'Lead I (-) and aVF (+)' },
      { en: 'Extreme Axis Deviation (-90° to ±180°)', sub: 'Lead I (-) and aVF (-)' }
    ],
    explanation:
      'Description: Two-Lead Axis Rule: 1. Lead I (+) and aVF (+) = Normal Axis. 2. Lead I (+) and aVF (-) = Left Axis Deviation (confirm with Lead II negative). 3. Lead I (-) and aVF (+) = Right Axis Deviation. 4. Both negative = Extreme Axis.',
    highYield: '★ HIGH-YIELD: "Both thumbs up" in Lead I and aVF immediately confirms a Normal Axis.'
  },
  {
    promptEn: 'Inspect Leads I, II, and aVF on this 12-Lead ECG: what is the electrical axis?',
    conditionId: 'nsr',
    axisMode: 'lad',
    correct: { en: 'Left Axis Deviation (-30° to -90°)', sub: 'Lead I (+) and II/aVF (-)' },
    distractors: [
      { en: 'Normal Axis (-30° to +90°)', sub: 'Lead I (+) and aVF (+)' },
      { en: 'Right Axis Deviation (+90° to +180°)', sub: 'Lead I (-) and aVF (+)' },
      { en: 'Extreme Axis Deviation (-90° to ±180°)', sub: 'Lead I (-) and aVF (-)' }
    ],
    explanation:
      'Description: Lead I is predominantly positive while both Lead II and aVF are predominantly negative ("leaving" each other), diagnostic of true Left Axis Deviation (-30° to -90°). Common causes: LAFB, LVH, LBBB, inferior MI.',
    highYield: '★ HIGH-YIELD: Lead I (+) and aVF (-) requires checking Lead II — if Lead II is negative, it is true LAD.'
  },
  {
    promptEn: 'Inspect Leads I, II, and aVF on this 12-Lead ECG: what is the electrical axis?',
    conditionId: 'nsr',
    axisMode: 'rad',
    correct: { en: 'Right Axis Deviation (+90° to +180°)', sub: 'Lead I (-) and aVF (+)' },
    distractors: [
      { en: 'Normal Axis (-30° to +90°)', sub: 'Lead I (+) and aVF (+)' },
      { en: 'Left Axis Deviation (-30° to -90°)', sub: 'Lead I (+) and aVF (-)' },
      { en: 'Extreme Axis Deviation (-90° to ±180°)', sub: 'Lead I (-) and aVF (-)' }
    ],
    explanation:
      'Description: Lead I is predominantly negative while Leads II and aVF are predominantly positive ("reaching" toward each other), indicating Right Axis Deviation (+90° to +180°). Common causes: RVH, PE, LPFB, lateral MI, limb lead reversal.',
    highYield: '★ HIGH-YIELD: "RAD = Leads I & aVF Reach toward each other" (I negative, aVF positive).'
  },
  {
    promptEn: 'Inspect Leads I, aVF, and aVR on this 12-Lead ECG: what is the electrical axis?',
    conditionId: 'nsr',
    axisMode: 'extreme',
    correct: { en: 'Extreme Axis Deviation (-90° to ±180°)', sub: 'Lead I (-) and aVF (-), aVR (+)' },
    distractors: [
      { en: 'Normal Axis (-30° to +90°)', sub: 'Lead I (+) and aVF (+)' },
      { en: 'Left Axis Deviation (-30° to -90°)', sub: 'Lead I (+) and aVF (-)' },
      { en: 'Right Axis Deviation (+90° to +180°)', sub: 'Lead I (-) and aVF (+)' }
    ],
    explanation:
      'Description: Both Lead I and aVF are predominantly negative while aVR is positive ("Northwest" axis). Seen in VTach, severe hyperkalemia, severe RVH, or misplaced limb electrodes.',
    highYield: '★ HIGH-YIELD: Both Lead I (-) and aVF (-) = Extreme / Northwest Axis — always exclude VTach or lead reversal.'
  },
  {
    promptEn: 'Inspect Leads V1–V4 and II, III, aVF on this 12-Lead ECG: which coronary territory is affected?',
    conditionId: 'stemi_anterior',
    correct: { en: 'Anterior Wall (LAD — V1–V4)', sub: 'With reciprocal depression in II, III, aVF' },
    distractors: [
      { en: 'Inferior Wall (RCA — II, III, aVF)', sub: 'With reciprocal depression in I, aVL' },
      { en: 'High Lateral Wall (LCx — I, aVL)', sub: 'Isolated lateral leads' },
      { en: 'Diffuse Acute Pericarditis', sub: 'Non-territorial concave elevation' }
    ],
    explanation:
      'Description: Contiguous convex ST elevation in V1–V4 with reciprocal ST depression in inferior leads (II, III, aVF) localizes to an Acute Anterior STEMI (Left Anterior Descending artery).',
    highYield:
      '★ HIGH-YIELD: Contiguous ST elevation in V1–V4 = Anterior STEMI (LAD). Activate cath lab immediately.'
  },
  {
    promptEn: 'Inspect Leads II, III, aVF and I, aVL on this 12-Lead ECG: which territory is affected?',
    conditionId: 'stemi_inferior',
    correct: { en: 'Inferior Wall (RCA — II, III, aVF)', sub: 'With reciprocal depression in I, aVL' },
    distractors: [
      { en: 'Anterior Wall (LAD — V1–V4)', sub: 'Precordial territory' },
      { en: 'Diffuse Acute Pericarditis', sub: 'No reciprocal depression' },
      { en: 'Normal Early Repolarization', sub: 'Benign variant' }
    ],
    explanation:
      'Description: ST elevation in II, III, aVF with reciprocal ST depression in I & aVL localizes to the Inferior wall (Right Coronary Artery in ~80% of patients).',
    highYield:
      '★ HIGH-YIELD: Reciprocal ST depression in I & aVL confirms Inferior STEMI and rules out Pericarditis. Check V4R before Nitrates.'
  },
  {
    promptEn: 'At standard 25 mm/s paper speed, what duration do 1 large box (5 mm) and 1 small box (1 mm) represent?',
    conditionId: 'av_block_1',
    correct: { en: '0.20 s (large) & 0.04 s (small)', sub: '200 ms and 40 ms' },
    distractors: [
      { en: '0.40 s (large) & 0.08 s (small)', sub: 'Double standard duration' },
      { en: '0.10 s (large) & 0.02 s (small)', sub: '50 mm/s speed' },
      { en: '1.00 s (large) & 0.20 s (small)', sub: '5 large boxes = 1.0 s' }
    ],
    explanation:
      'Description: At 25 mm/s: 1. 1 small box (1 mm) = 0.04 s (40 ms). 2. 1 large box (5 mm) = 0.20 s (200 ms). 3. 5 large boxes = 1.0 second. 4. Vertical calibration: 10 mm = 1.0 mV.',
    highYield: '★ HIGH-YIELD: 1 large box = 200 ms, which is the exact upper normal limit of the PR interval.'
  }
];

export function generateDynamicEcgQuestion(
  mode: EcgQuestionMode,
  allowedIds?: EcgConditionId[]
): EcgDynamicQuestion {
  const pool =
    allowedIds && allowedIds.length > 0
      ? ECG_CONDITIONS.filter((c) => allowedIds.includes(c.id))
      : [...ECG_CONDITIONS];

  if (mode === 'axis_leads') {
    const item = AXIS_AND_LEADS_POOL[Math.floor(Math.random() * AXIS_AND_LEADS_POOL.length)];
    const strip = generateEcgStrip(item.conditionId, {
      layout: '12lead',
      overrideAxisMode: item.axisMode,
      overrideAxisLabel:
        item.axisMode === 'lad'
          ? 'Left Axis Deviation (-30° to -90°)'
          : item.axisMode === 'rad'
            ? 'Right Axis Deviation (+90° to +180°)'
            : item.axisMode === 'extreme'
              ? 'Extreme Axis Deviation (-90° to ±180°)'
              : undefined
    });
    const options = shuffleArray([
      { id: 'opt-correct', labelEn: item.correct.en, sublabelEn: item.correct.sub, isCorrect: true },
      ...item.distractors.map((d, idx) => ({
        id: `opt-d-${idx}`,
        labelEn: d.en,
        sublabelEn: d.sub,
        isCorrect: false
      }))
    ]);
    return {
      id: `ecg-q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      mode,
      strip,
      promptEn: item.promptEn,
      options,
      correctAnswerLabel: item.correct.en,
      explanationText: item.explanation,
      highYieldNote: item.highYield
    };
  }

  if (mode === 'rate_calc') {
    const regularPool = pool.filter(
      (c) => c.regular && c.id !== 'av_block_3' && c.id !== 'vfib' && c.id !== 'torsades'
    );
    const target = regularPool[Math.floor(Math.random() * regularPool.length)] || ECG_CONDITIONS[0];
    const strip = generateEcgStrip(target.id, { layout: 'rhythm_ii' });
    const trueHr = strip.heartRateBpm;
    const largeBoxes = Number((strip.rrMmAvg / 5).toFixed(1));

    const offsets = shuffleArray([-32, -18, 22, 38, -24, 28]);
    const distractorHrs: number[] = [];
    for (const off of offsets) {
      const candidate = Math.max(28, Math.min(230, trueHr + off));
      if (Math.abs(candidate - trueHr) >= 12 && !distractorHrs.includes(candidate)) {
        distractorHrs.push(candidate);
      }
      if (distractorHrs.length === 3) break;
    }

    const options = shuffleArray([
      {
        id: 'hr-correct',
        labelEn: `~${trueHr} bpm`,
        isCorrect: true
      },
      ...distractorHrs.map((hr, idx) => ({
        id: `hr-d-${idx}`,
        labelEn: `~${hr} bpm`,
        isCorrect: false
      }))
    ]);

    return {
      id: `ecg-q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      mode,
      strip,
      promptEn: 'Use Digital Calipers or grid boxes to measure the R-R interval and calculate Heart Rate:',
      options,
      correctAnswerLabel: `~${trueHr} bpm (${target.nameEn})`,
      explanationText: `Description: Regular rhythm measurement: 1. Average R-R interval ≈ ${strip.rrMmAvg} mm (${largeBoxes} large boxes). 2. Formula: 1500 ÷ ${strip.rrMmAvg} ≈ ${trueHr} bpm (or 300 ÷ ${largeBoxes} large boxes). 3. Underlying rhythm: ${target.nameEn}.`,
      highYieldNote:
        '★ HIGH-YIELD: For regular rhythms, divide 1500 by small boxes (mm) between R-R, or 300 by large boxes.'
    };
  }

  // rhythm_id, guided_steps, rapid_osce — FULL 12-Lead Hospital ECG by default!
  const target = pool[Math.floor(Math.random() * pool.length)] || ECG_CONDITIONS[0];
  const strip = generateEcgStrip(target.id, { layout: '12lead' });

  let distractors: EcgConditionDefinition[] = [];
  if (mode === 'rapid_osce' && target.differentialPairIds?.length) {
    distractors = target.differentialPairIds
      .map((id) => ECG_CONDITIONS.find((c) => c.id === id))
      .filter((c): c is EcgConditionDefinition => Boolean(c && c.id !== target.id))
      .slice(0, 3);
  }
  if (distractors.length < 3) {
    const remaining = shuffleArray(
      ECG_CONDITIONS.filter(
        (c) => c.id !== target.id && !distractors.some((d) => d.id === c.id)
      )
    );
    distractors = [...distractors, ...remaining.slice(0, 3 - distractors.length)];
  }

  const options = shuffleArray([
    { id: target.id, labelEn: target.nameEn, sublabelEn: target.subtitleEn, isCorrect: true },
    ...distractors.map((o) => ({
      id: o.id,
      labelEn: o.nameEn,
      sublabelEn: o.subtitleEn,
      isCorrect: false
    }))
  ]);

  const stSummary =
    Math.abs(target.stElevationMm) >= 1.5
      ? 'ST Elevated'
      : target.stElevationMm <= -0.5
        ? 'ST Depressed'
        : target.tWaveScale >= 2.0
          ? 'Tall Peaked T'
          : target.tWaveScale <= 0.4
            ? 'Flattened T / U'
            : 'Baseline';
  const guidedStepsText = `Follow the 7-Step Order: 1. Calibration (${strip.paperSpeedMmPerSec || 25} mm/s) • 2. Rate • 3. Rhythm • 4. P/PR • 5. QRS/Axis • 6. ST-T/QTc • 7. Final Diagnosis`;

  const promptEn =
    mode === 'guided_steps'
      ? `7-Step Systematic 12-Lead Readout — inspect the strip with calipers and determine the exact diagnosis:\n${guidedStepsText}`
      : mode === 'rapid_osce'
        ? 'Rapid OSCE Differential — identify the exact 12-Lead diagnosis before time expires:'
        : 'Identify the primary diagnosis on this standard 12-Lead ECG:';

  const findingsBullet = target.keyFindingsEn.map((f, i) => `${i + 1}. ${f}`).join(' ');

  return {
    id: `ecg-q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    mode,
    strip,
    promptEn,
    options,
    correctAnswerLabel: target.nameEn,
    explanationText: `Description: ${target.nameEn} — HR ~${strip.heartRateBpm} bpm, QRS ${strip.qrsMs} ms${strip.prMs > 0 ? `, PR ${strip.prMs} ms` : ''}. Key findings: ${findingsBullet}`,
    highYieldNote: `★ HIGH-YIELD: ${target.highYieldEn}`,
    timeLimitSec: mode === 'rapid_osce' ? 25 : undefined
  };
}

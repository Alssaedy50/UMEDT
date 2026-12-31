import type { EcgConditionId, EcgLeadMorphologyOverride, StandardLeadName } from '../services/ecgGeneratorService';

export type AtlasTrackId =
  | 'sinus_basics'
  | 'supraventricular'
  | 'ventricular_emergency'
  | 'av_blocks'
  | 'bundle_branches'
  | 'stemi_omi'
  | 'pericarditis_hypertrophy'
  | 'electrolytes_drugs'
  | 'channelopathies_special'
  | 'mixed_clinical';

export type AtlasDifficulty = 'Basic' | 'Intermediate' | 'Advanced';
export type AtlasActionTag =
  | 'Routine / Reassure'
  | 'Monitor & Treat Cause'
  | 'Activate Cath Lab (Urgent)'
  | 'Immediate Defib / ACLS'
  | 'Urgent Pacing / Cardiology';

export interface Top100AtlasTrack {
  id: AtlasTrackId;
  number: number;
  titleEn: string;
  titleAr: string;
  shortLabel: string;
}

export interface Top100EcgCase {
  id: string; // ECG-001 .. ECG-100
  caseNumber: number;
  trackId: AtlasTrackId;
  conditionId: EcgConditionId;
  seed: number;
  difficulty: AtlasDifficulty;
  titleEn: string;
  titleAr: string;
  patientInfo: string; // e.g. "58M • Crushing chest pain x 2h"
  clinicalPearlEn: string;
  clinicalPearlAr: string;
  actionTag: AtlasActionTag;
  /** Optional calibration/speed note for technical edge cases */
  paperSpeedMmPerSec?: 25 | 50;
  overrideHr?: number;
  overridePrMs?: number;
  overrideQrsMs?: number;
  overrideAxisLabel?: string;
  overrideQtcMs?: number;
  pacerSpike?: boolean;
  multifocalP?: boolean;
  perLeadOverrides?: Partial<Record<StandardLeadName, EcgLeadMorphologyOverride>>;
}

export const TOP_100_TRACKS: Top100AtlasTrack[] = [
  { id: 'sinus_basics', number: 1, titleEn: 'Sinus Rhythms & Ectopy', titleAr: 'الإيقاعات الجيبية والنبضات الهاجرة', shortLabel: 'Sinus' },
  { id: 'supraventricular', number: 2, titleEn: 'Supraventricular Arrhythmias', titleAr: 'اضطرابات النظم فوق البطينية', shortLabel: 'SVT/AFib' },
  { id: 'ventricular_emergency', number: 3, titleEn: 'Ventricular Emergencies', titleAr: 'طوارئ النظم البطينية', shortLabel: 'VT/VF' },
  { id: 'av_blocks', number: 4, titleEn: 'AV Conduction Blocks', titleAr: 'إحصارات التوصيل الأذيني البطيني', shortLabel: 'AV Block' },
  { id: 'bundle_branches', number: 5, titleEn: 'Bundle Branch & Axis Blocks', titleAr: 'إحصارات الغصون والمحور', shortLabel: 'BBB' },
  { id: 'stemi_omi', number: 6, titleEn: 'Acute STEMI & OMI Equivalents', titleAr: 'الجلطات الحادة ومكافئاتها', shortLabel: 'STEMI' },
  { id: 'pericarditis_hypertrophy', number: 7, titleEn: 'Pericarditis & Hypertrophy', titleAr: 'التهاب التامور والتضخم', shortLabel: 'Pericard' },
  { id: 'electrolytes_drugs', number: 8, titleEn: 'Electrolytes & Toxicology', titleAr: 'الشوارد والسموم الدوائية', shortLabel: 'Electrolytes' },
  { id: 'channelopathies_special', number: 9, titleEn: 'Pre-Excitation & Channelopathies', titleAr: 'التحفيز المسبق والمتلازمات', shortLabel: 'WPW/LQT' },
  { id: 'mixed_clinical', number: 10, titleEn: 'OSCE Mixed Clinical Challenges', titleAr: 'تحديات الامتحان العملي المختلطة', shortLabel: 'OSCE Mix' }
];

type RawCaseTuple = [
  AtlasTrackId,
  EcgConditionId,
  AtlasDifficulty,
  string, // titleEn
  string, // titleAr
  string, // patientInfo
  string, // pearlEn
  string, // pearlAr
  AtlasActionTag,
  (25 | 50)?,
  number? // optional explicit overrideHr
];

const RAW_100_CASES: RawCaseTuple[] = [
  // ================= TRACK 1: SINUS RHYTHMS & ECTOPY (10) =================
  ['sinus_basics', 'nsr', 'Basic', 'Normal Sinus Rhythm (72 bpm)', 'نظم جيبي طبيعي (72 نبضة)', '24M • Routine pre-employment physical', 'Upright P in II before every narrow QRS; PR 120-200 ms, normal axis, isoelectric ST.', 'موجة P موجبة في II قبل كل QRS ضيق؛ PR طبيعي ومحور طبيعي و ST مستقر.', 'Routine / Reassure'],
  ['sinus_basics', 'nsr', 'Basic', 'Normal Sinus Rhythm — Healthy Female', 'نظم جيبي طبيعي — شابة سليمة', '29F • Pre-operative clearance for elective surgery', 'Regular R-R intervals (~4 large boxes = 75 bpm), normal R-wave progression V1-V6.', 'مسافات R-R منتظمة (~4 مربعات كبيرة = 75 نبضة) وتدرج R طبيعي.', 'Routine / Reassure'],
  ['sinus_basics', 'sinus_brady', 'Basic', 'Athletic Sinus Bradycardia (48 bpm)', 'تباطؤ جيبي رياضي (48 نبضة)', '22M • Marathon runner, asymptomatic', 'Regular sinus P waves with HR < 60 bpm; benign in well-conditioned athletes.', 'موجات P جيبية منتظمة بنبض أقل من 60؛ طبيعي تماماً لدى الرياضيين.', 'Routine / Reassure'],
  ['sinus_basics', 'sinus_brady', 'Basic', 'Beta-Blocker Induced Sinus Bradycardia', 'تباطؤ جيبي بسبب حاصرات بيتا', '67F • Mild dizziness after metoprolol dose increase', 'Every P wave conducts with constant PR; check medications and hemodynamics.', 'كل موجة P تُوصل بمسافة PR ثابتة؛ راجع الأدوية والضغط.', 'Monitor & Treat Cause'],
  ['sinus_basics', 'sinus_tachy', 'Basic', 'Sinus Tachycardia — Acute Fever / Dehydration', 'تسارع جيبي — حمى وجفاف', '31F • Fever 39.2°C, dry mucous membranes', 'Regular narrow-complex tachycardia > 100 bpm with visible upright P waves in II.', 'تسارع منتظم بـ QRS ضيق فوق 100 مع موجات P واضحة؛ عالج السبب.', 'Monitor & Treat Cause'],
  ['sinus_basics', 'sinus_tachy', 'Intermediate', 'Sinus Tachycardia — Suspect Pulmonary Embolism', 'تسارع جيبي — اشتباه جلطة رئوية', '46M • Sudden dyspnea & pleuritic pain after flight', 'Sinus tachycardia is the most common ECG finding in acute PE; always correlate clinically.', 'التسارع الجيبي هو أكثر علامة شيوعاً في الجلطة الرئوية الحادة.', 'Monitor & Treat Cause'],
  ['sinus_basics', 'sinus_arrhythmia', 'Basic', 'Respiratory Sinus Arrhythmia', 'لاانتظام جيبي تنفسي', '18M • Healthy student, incidental finding', 'Phasic R-R variation (>120 ms) with identical P-wave morphology; accelerates on inspiration.', 'تغير دوري في R-R مع تشابه كامل لموجات P؛ ظاهرة فسيولوجية طبيعية.', 'Routine / Reassure'],
  ['sinus_basics', 'pac', 'Basic', 'Premature Atrial Contractions (PACs)', 'انقباضات أذينية مبكرة (PAC)', '36F • Palpitations after heavy coffee intake', 'Early narrow QRS preceded by an abnormal P wave with non-compensatory pause.', 'نبضة مبكرة بـ QRS ضيق تسبقها موجة P مختلفة الشكل.', 'Routine / Reassure'],
  ['sinus_basics', 'pvc', 'Basic', 'Unifocal Premature Ventricular Contractions', 'انقباضات بطينية مبكرة أحادية البؤرة', '54M • Occasional skipped-beat sensation', 'Premature wide bizarre QRS (>=120 ms) without preceding P wave and discordant T wave.', 'مركب QRS مبكر عريض وشاذ دون موجة P سابقة مع موجة T معاكسة.', 'Monitor & Treat Cause'],
  ['sinus_basics', 'nsr', 'Intermediate', 'Double-Speed Technical Artifact (50 mm/s)', 'خطأ فني — سرعة ورق مضاعفة (50 ملم/ث)', '40M • Routine clinic ECG appearing falsely slow', 'Always verify Step 3 (Speed): at 50 mm/s, standard 300/RR halves the true heart rate!', 'تحقق دائماً من سرعة الورقة: عند 50 ملم/ثانية تنقسم القراءة الظاهرية للنصف.', 'Routine / Reassure', 50],

  // ================= TRACK 2: SUPRAVENTRICULAR ARRHYTHMIAS (10) =================
  ['supraventricular', 'afib', 'Basic', 'Atrial Fibrillation with RVR', 'رجفان أذيني سريع الاستجابة (RVR)', '68M • Palpitations & mild dyspnea x 6 hours', 'Irregularly irregular R-R intervals with absent discrete P waves and fibrillatory baseline.', 'مسافات R-R غير منتظمة إطلاقاً مع غياب موجات P وخط أساس مرتجف.', 'Monitor & Treat Cause', 25, 132],
  ['supraventricular', 'afib', 'Basic', 'Rate-Controlled Atrial Fibrillation', 'رجفان أذيني مضبوط المعدل', '74F • Known chronic AFib on apixaban & bisoprolol', 'Irregularly irregular rhythm with ventricular rate 60-100 bpm; assess anticoagulation.', 'إيقاع غير منتظم بمعدل مضبوط؛ راجع مانعات التجلط.', 'Routine / Reassure', 25, 78],
  ['supraventricular', 'afib', 'Intermediate', 'New-Onset AFib — Thyrotoxicosis', 'رجفان أذيني حديث — فرط نشاط الدرقية', '44F • Weight loss, tremor, heat intolerance', 'Always check TSH, electrolytes, and echo in new-onset AFib.', 'اطلب دائماً فحص TSH والشوارد في الرجفان الأذيني الجديد.', 'Monitor & Treat Cause'],
  ['supraventricular', 'aflutter', 'Basic', 'Typical Atrial Flutter (2:1 Block • 150 bpm)', 'رفرفة أذينية نموذجية (إحصار 2:1 • 150 نبضة)', '62M • Sudden regular rapid palpitations', 'Classic sawtooth F-waves (~300/min) in II, III, aVF; whenever regular HR is ~150 bpm, think 2:1 flutter!', 'موجات منشارية (~300/دقيقة) في الليدات السفلية؛ النبض المنتظم ~150 يوجّه فوراً للرفرفة 2:1.', 'Monitor & Treat Cause', 25, 150],
  ['supraventricular', 'aflutter', 'Intermediate', 'Atrial Flutter with Variable AV Block', 'رفرفة أذينية بإحصار متغير', '70M • COPD exacerbation with irregular pulse', 'Sawtooth baseline F-waves with alternating 2:1 and 4:1 ventricular conduction.', 'موجات F منشارية واضحة مع توصيل بطيني متغير 2:1 و 4:1.', 'Monitor & Treat Cause', 25, 100],
  ['supraventricular', 'aflutter', 'Intermediate', 'Atrial Flutter (4:1 Controlled Rate)', 'رفرفة أذينية بإحصار 4:1 مضبوط', '65F • Follow-up after diltiazem loading', 'Clear negative sawtooth flutter waves in inferior leads at 300/min with 75 bpm ventricular rate.', 'موجات رفرفة سفلية واضحة مع معدل بطيني 75 نبضة/دقيقة.', 'Monitor & Treat Cause', 25, 75],
  ['supraventricular', 'svt', 'Basic', 'AVNRT — Classic Narrow-Complex SVT', 'تسارع فوق بطيني ضيق المركب (AVNRT)', '26F • Abrupt pounding heart rate 180 bpm', 'Regular narrow-complex tachycardia (>150 bpm) with hidden/retrograde P waves; vagal maneuvers or adenosine.', 'تسارع منتظم ضيق المركب فوق 150 مع اختفاء P؛ مناورات العصب الحائر أو الأدينوزين.', 'Monitor & Treat Cause'],
  ['supraventricular', 'svt', 'Intermediate', 'Recurrent Paroxysmal SVT in Young Adult', 'تسارع فوق بطيني نوبي متكرر', '33M • Episodes start and stop abruptly', 'Check baseline ECG after conversion for WPW delta waves.', 'افحص التخطيط بعد العودة للنظم الجيبي لاستبعاد متلازمة WPW.', 'Monitor & Treat Cause'],
  ['supraventricular', 'pac', 'Intermediate', 'Frequent Multifocal Atrial Ectopy', 'نبضات أذينية متعددة البؤر متكررة', '71M • Severe COPD on nebulized albuterol', 'Multiple premature narrow beats with varying P-wave shapes; treat underlying hypoxia.', 'نبضات ضيقة مبكرة بأشكال P متعددة؛ عالج نقص الأكسجة الأساسي.', 'Monitor & Treat Cause'],
  ['supraventricular', 'afib', 'Advanced', 'Rapid AFib in Acute Heart Failure', 'رجفان أذيني سريع مع فشل قلب حاد', '76M • Orthopnea, crackles, HR > 130 bpm', 'Irregularly irregular rapid narrow-complex rhythm; avoid aggressive negative inotropes if hypotensive.', 'رجفان أذيني سريع مع احتقان رئوي؛ تحكم بالمعدل بحذر دون خفض الضغط.', 'Monitor & Treat Cause', 25, 136],

  // ================= TRACK 3: VENTRICULAR EMERGENCIES (10) =================
  ['ventricular_emergency', 'vtach', 'Basic', 'Monomorphic Ventricular Tachycardia', 'تسارع بطيني أحادي الشكل (VTach)', '66M • Prior MI, sudden lightheadedness, BP 88/54', 'Regular wide-complex tachycardia (>135 bpm, QRS >=120 ms); assume VTach until proven otherwise!', 'تسارع منتظم عريض المركب؛ يُعامل دائماً كـ VTach حتى يثبت العكس.', 'Immediate Defib / ACLS'],
  ['ventricular_emergency', 'vtach', 'Intermediate', 'Scar-Related Monomorphic VTach (170 bpm)', 'تسارع بطيني ناتج عن ندبة جلطة سابقة', '72M • Ischemic cardiomyopathy, diaphoretic', 'Uniform broad QRS complexes with AV dissociation; synchronized cardioversion if unstable.', 'مركبات QRS عريضة متماثلة؛ تقويم كهربائي متزامن فوراً إذا كان المريض غير مستقر.', 'Immediate Defib / ACLS'],
  ['ventricular_emergency', 'vtach', 'Advanced', 'Sustained Stable Monomorphic VTach', 'تسارع بطيني مستقر مؤقتاً', '61M • Palpitations, BP 112/70, wide regular QRS', 'Regular wide QRS > 140 ms; amiodarone/procainamide or synchronized cardioversion.', 'مركب عريض منتظم؛ أميودارون أو تقويم كهربائي متزامن.', 'Immediate Defib / ACLS'],
  ['ventricular_emergency', 'torsades', 'Basic', 'Torsades de Pointes (Polymorphic VT)', 'التواء الذروة (Torsades de Pointes)', '52F • Syncope on azithromycin + hypokalemia', 'Polymorphic wide complexes twisting around the isoelectric line; give IV Magnesium Sulfate 2g!', 'مركبات بطينية متعددة الأشكال تلتف حول خط الأساس؛ العلاج الفوري مغنيسيوم وريدي 2 جم.', 'Immediate Defib / ACLS'],
  ['ventricular_emergency', 'torsades', 'Intermediate', 'Drug-Induced Torsades de Pointes', 'التواء الذروة الدوائي (استطالة QT)', '48M • Haloperidol + low Mg2+, recurrent syncope', 'Spindle-shaped waxing and waning amplitude; stop QT-prolonging drugs & defibrillate if pulseless.', 'تذبذب مغزلي السعة؛ أوقف الأدوية المطيلة لـ QT وصدمة كهربائية عند غياب النبض.', 'Immediate Defib / ACLS'],
  ['ventricular_emergency', 'vfib', 'Basic', 'Coarse Ventricular Fibrillation (V-Fib)', 'رجفان بطيني خشن (V-Fib)', '64M • Collapsed in ER, unresponsive, pulseless', 'Chaotic disorganized undulating baseline with zero discrete QRS; immediate unsynchronized defibrillation + CPR!', 'موجات فوضوية بلا أي QRS واضح؛ صدمة كهربائية فورية غير متزامنة مع إنعاش قلبي!', 'Immediate Defib / ACLS'],
  ['ventricular_emergency', 'vfib', 'Basic', 'Fine Ventricular Fibrillation', 'رجفان بطيني ناعم', '70M • Witnessed cardiac arrest, no pulse', 'Low-amplitude chaotic ventricular oscillations; check lead connections & shock immediately.', 'تذبذبات فوضوية منخفضة السعة؛ تأكد من الأقطاب وابدأ الصدمة والإنعاش فوراً.', 'Immediate Defib / ACLS'],
  ['ventricular_emergency', 'pvc', 'Intermediate', 'Frequent PVCs — Acute Ischemia Warning', 'انقباضات بطينية مبكرة متكررة', '59M • Post-MI telemetry monitoring', 'Wide premature ectopic beats with full compensatory pause; check K+ and Mg2+.', 'نبضات بطينية مبكرة عريضة مع فترة تعويض كاملة؛ افحص البوتاسيوم والمغنيسيوم.', 'Monitor & Treat Cause'],
  ['ventricular_emergency', 'vtach', 'Advanced', 'Fast Monomorphic VTach — Hemodynamic Collapse', 'تسارع بطيني سريع مع هبوط ضغط', '69M • Chest pain, altered mental status, HR 185', 'Unstable wide-complex tachycardia requires immediate synchronized DC cardioversion.', 'تسارع عريض غير مستقر يستدعي تقويماً كهربائياً متزامناً فورياً.', 'Immediate Defib / ACLS'],
  ['ventricular_emergency', 'torsades', 'Advanced', 'Congenital Long-QT Triggered Torsades', 'التواء الذروة مع متلازمة QT الطويلة الخلقية', '19F • Exertional syncope, family history of sudden death', 'Classic twisting-of-points polymorphic rhythm; urgent IV MgSO4 and cardiology consult.', 'التفاف الذروة الكلاسيكي؛ مغنيسيوم وريدي واستشارة قلب عاجلة.', 'Immediate Defib / ACLS'],

  // ================= TRACK 4: AV CONDUCTION BLOCKS (10) =================
  ['av_blocks', 'av_block_1', 'Basic', 'First-Degree AV Block (PR > 200 ms)', 'إحصار أذيني بطيني درجة أولى', '63M • Asymptomatic routine ECG, PR 260 ms', 'Constant prolonged PR interval (> 1 large box / 200 ms) with every P wave conducting a QRS.', 'مسافة PR ثابتة وممتدة فوق 200 مللي ثانية مع توصيل كل موجة P.', 'Routine / Reassure'],
  ['av_blocks', 'av_block_1', 'Basic', 'Marked First-Degree AV Block (PR 300 ms)', 'إحصار درجة أولى شديد (PR 300 ms)', '72F • On verapamil, mild fatigue', 'Review AV-nodal blocking agents; watch closely for progression to higher-grade block.', 'راجع الأدوية المثبطة للعقدة الأذينية البطينية وراقب تطور الإحصار.', 'Monitor & Treat Cause'],
  ['av_blocks', 'av_block_2_mobitz1', 'Basic', 'Second-Degree AV Block — Mobitz I (Wenckebach)', 'إحصار درجة ثانية — موبيتز 1 (وينكباخ)', '56M • Inferior MI recovery, mild bradycardia', 'Progressive PR prolongation ("longer, longer, longer, drop!") with grouped beating; usually AV nodal & benign.', 'استطالة تدريجية لـ PR حتى سقوط نبضة QRS؛ غالباً في العقدة الأذينية البطينية.', 'Monitor & Treat Cause'],
  ['av_blocks', 'av_block_2_mobitz1', 'Intermediate', 'Wenckebach 4:3 Grouped Beating', 'وينكباخ بنمط مجموعات 4:3', '49M • Vagotonic nocturnal bradycardia', 'Notice R-R intervals shorten slightly before the dropped beat; P-P interval remains constant.', 'تقصر مسافة R-R قليلاً قبل النبضة الساقطة بينما تبقى P-P ثابتة.', 'Monitor & Treat Cause'],
  ['av_blocks', 'av_block_2_mobitz2', 'Basic', 'Second-Degree AV Block — Mobitz II', 'إحصار درجة ثانية — موبيتز 2', '75M • Recurrent presyncope, HR 48 bpm', 'Constant PR intervals with sudden unexpected dropped QRS beats; high risk of Complete Heart Block!', 'مسافة PR ثابتة تماماً مع سقوط مفاجئ لمركب QRS؛ خطر عالٍ للتحول لإحصار كامل.', 'Urgent Pacing / Cardiology'],
  ['av_blocks', 'av_block_2_mobitz2', 'Intermediate', 'Mobitz II with Wide QRS (Infrano-dal)', 'موبيتز 2 مع QRS عريض', '78F • Dizziness and exertional dyspnea', 'Infrano-dal His-Purkinje disease; requires transcutaneous pacing standby and permanent pacemaker.', 'إصابة تحت العقدة تتطلب استعداداً للتحفيز الكهربائي ومنظماً دائماً.', 'Urgent Pacing / Cardiology'],
  ['av_blocks', 'av_block_3', 'Basic', 'Complete Heart Block (3rd-Degree AV Block)', 'إحصار قلب كامل (درجة ثالثة)', '79M • Syncope, HR 34 bpm, BP 90/50', 'Complete AV dissociation: P waves march independently at ~75 bpm while slow escape QRS marches at ~34 bpm.', 'انفصال أذيني بطيني كامل: موجات P تسير وحدها بانتظام والبطين ينبض بهروب بطيء مستقل.', 'Urgent Pacing / Cardiology'],
  ['av_blocks', 'av_block_3', 'Intermediate', 'Complete Heart Block — Inferior STEMI Complication', 'إحصار قلب كامل مرافق لجلطة سفلية', '65M • Acute chest pain, HR 38 bpm', 'Atropine may help transiently if junctional escape, but prepare pacing and urgent reperfusion.', 'الأتروبين قد يفيد مؤقتاً مع التجهيز للتحفيز وإعادة التروية العاجلة.', 'Urgent Pacing / Cardiology'],
  ['av_blocks', 'av_block_3', 'Advanced', 'Complete Heart Block with Ventricular Escape', 'إحصار كامل مع إيقاع هروب بطيني', '82F • Fatigue, confusion, HR 30 bpm', 'Very slow wide escape rhythm (<40 bpm) completely independent of atrial P waves.', 'إيقاع هروب بطيني بطيء جداً وعريض منفصل تماماً عن موجات P.', 'Urgent Pacing / Cardiology'],
  ['av_blocks', 'av_block_2_mobitz2', 'Advanced', 'High-Grade 2nd-Degree AV Block', 'إحصار أذيني بطيني عالي الدرجة', '73M • Near-syncope on standing', 'Multiple consecutive non-conducted P waves with fixed PR on conducted beats; urgent pacing evaluation.', 'عدة موجات P غير موصلة مع PR ثابت؛ تقييم عاجل لمنظم ضربات القلب.', 'Urgent Pacing / Cardiology'],

  // ================= TRACK 5: BUNDLE BRANCH & AXIS BLOCKS (10) =================
  ['bundle_branches', 'rbbb', 'Basic', 'Complete Right Bundle Branch Block (RBBB)', 'إحصار الغصن الأيمن الكامل (RBBB)', '61M • Asymptomatic pre-op ECG', 'QRS >= 120 ms, classic rSR prime ("rabbit ears" / M-shape) in V1-V2, and wide slurred S wave in I & V6.', 'مركب QRS عريض (>=120 ms) مع شكل rSR في V1 وموجة S عريضة في I و V6.', 'Routine / Reassure'],
  ['bundle_branches', 'rbbb', 'Basic', 'RBBB with Secondary T-Inversion in V1-V3', 'إحصار غصن أيمن مع انقلاب T ثانوي', '66F • Chronic RBBB, no chest pain', 'Discordant T-wave inversion in V1-V3 is expected in RBBB (appropriate discordance).', 'انقلاب موجة T في V1-V3 متوقع وثانوي في إحصار الغصن الأيمن.', 'Routine / Reassure'],
  ['bundle_branches', 'rbbb', 'Intermediate', 'New RBBB in Acute Chest Pain', 'إحصار غصن أيمن جديد مع ألم صدري', '58M • Severe substernal chest pain x 1h', 'New RBBB in acute ischemia carries high mortality (proximal LAD); evaluate urgently for OMI!', 'إحصار الغصن الأيمن الجديد مع ألم صدري علامة خطرة لانسداد LAD القريب.', 'Activate Cath Lab (Urgent)'],
  ['bundle_branches', 'lbbb', 'Basic', 'Complete Left Bundle Branch Block (LBBB)', 'إحصار الغصن الأيسر الكامل (LBBB)', '70M • Hypertensive heart disease, chronic LBBB', 'QRS >= 120 ms, deep broad QS/rS in V1-V2 ("W"), broad notched monophasic R in I/aVL/V5-V6 ("M"), absent septal Q.', 'مركب QRS عريض مع S عميقة في V1-V2 و R عريضة مشقوقة في I و V6 دون Q حاجزية.', 'Monitor & Treat Cause'],
  ['bundle_branches', 'lbbb', 'Basic', 'LBBB — Appropriate ST-T Discordance', 'إحصار غصن أيسر — تباين ST-T طبيعي', '68F • Stable chronic LBBB on routine check', 'ST and T normally point OPPOSITE to the main QRS deflection in LBBB — do NOT overcall routine STEMI!', 'قطعة ST وموجة T تتجهان عكس QRS بشكل طبيعي في LBBB — استخدم معايير Sgarbossa.', 'Routine / Reassure'],
  ['bundle_branches', 'lbbb', 'Intermediate', 'LBBB with Left Axis Deviation', 'إحصار غصن أيسر مع انحراف محور أيسر', '74M • Dilated cardiomyopathy, EF 35%', 'Wide QRS > 150 ms with LAD; candidate for cardiac resynchronization therapy (CRT) evaluation.', 'مركب عريض مع انحراف محور أيسر؛ يُقيّم لعلاج إعادة التزامن القلبي.', 'Monitor & Treat Cause'],
  ['bundle_branches', 'lbbb', 'Advanced', 'LBBB + Chest Pain (Check Modified Sgarbossa!)', 'إحصار غصن أيسر مع ألم صدري (معايير سغاربوسا)', '64M • Acute diaphoretic chest pain', 'Apply Smith-Modified Sgarbossa: concordant ST >= 1 mm OR discordant ST/|S| > 0.25 indicates acute OMI.', 'طبّق سغاربوسا المعدّلة: ارتفاع ST متوافق >= 1 ملم أو نسبة ST/|S| > 0.25 تعني جلطة حادة.', 'Activate Cath Lab (Urgent)'],
  ['bundle_branches', 'rbbb', 'Intermediate', 'RBBB + Left Axis (Bifascicular Pattern)', 'إحصار ثنائي الحزم (RBBB + LAD)', '77M • Occasional lightheadedness', 'RBBB + Left Anterior Fascicular Block (LAD); watch for PR prolongation (trifascicular disease).', 'اجتماع إحصار الغصن الأيمن مع انحراف المحور الأيسر يستدعي متابعة التوصيل.', 'Monitor & Treat Cause'],
  ['bundle_branches', 'lbbb', 'Intermediate', 'LBBB in Elderly Syncope Workup', 'إحصار غصن أيسر في تقييم إغماء', '80F • Transient syncope, HR 64 bpm', 'Conduction system disease in syncope warrants telemetry monitoring for intermittent high-grade AV block.', 'إحصار الغصن الأيسر مع الإغماء يتطلب مراقبة قلبية لاستبعاد إحصار متقطع.', 'Monitor & Treat Cause'],
  ['bundle_branches', 'rbbb', 'Advanced', 'RBBB with Right Ventricular Strain', 'إحصار غصن أيمن مع إجهاد البطين الأيمن', '55M • Pulmonary hypertension, exertional dyspnea', 'Wide rSR prime in V1 with prominent terminal R; correlate with echocardiography.', 'مركب rSR عريض مع إجهاد أيمن؛ اربطه بصورة الإيكو.', 'Monitor & Treat Cause'],

  // ================= TRACK 6: ACUTE STEMI & OMI EQUIVALENTS (15) =================
  ['stemi_omi', 'stemi_anterior', 'Basic', 'Acute Anterior STEMI (LAD Occlusion)', 'جلطة أمامية حادة (انسداد LAD)', '57M • Crushing chest pain radiating to left arm x 90m', 'Convex tombstone ST elevation in V1-V4 with reciprocal ST depression in II, III, aVF.', 'ارتفاع ST محدّب في V1-V4 مع هبوط انعكاسي في الليدات السفلية II و III و aVF.', 'Activate Cath Lab (Urgent)'],
  ['stemi_omi', 'stemi_anterior', 'Basic', 'Hyperacute Anterior STEMI (Early LAD)', 'جلطة أمامية فائقة الحدة (مبكرة)', '51M • Severe chest tightness x 35 minutes', 'Broad towering hyperacute T waves and rising ST in V2-V4; do not wait for Q waves — activate cath lab!', 'موجات T ضخمة وارتفاع ST مبكر في V2-V4؛ فعّل القسطرة فوراً دون انتظار موجات Q.', 'Activate Cath Lab (Urgent)'],
  ['stemi_omi', 'stemi_anterior', 'Intermediate', 'Extensive Anterolateral STEMI (Proximal LAD)', 'جلطة أمامية جانبية واسعة (LAD القريب)', '63M • Cardiogenic shock, diaphoresis, BP 85/55', 'Contiguous ST elevation across V1-V6 plus I and aVL with deep inferior reciprocal depression.', 'ارتفاع ST واسع في V1-V6 مع I و aVL وهبوط انعكاسي سفلي عميق.', 'Activate Cath Lab (Urgent)'],
  ['stemi_omi', 'stemi_inferior', 'Basic', 'Acute Inferior STEMI (RCA Occlusion)', 'جلطة سفلية حادة (انسداد RCA)', '60M • Epigastric pain, nausea, sweating x 2h', 'Convex ST elevation in II, III, aVF (III > II favors RCA) with reciprocal ST depression in I & aVL.', 'ارتفاع ST في II و III و aVF (III أعلى من II يرجّح RCA) مع هبوط انعكاسي في I و aVL.', 'Activate Cath Lab (Urgent)'],
  ['stemi_omi', 'stemi_inferior', 'Basic', 'Inferior STEMI — Check Right-Sided V4R!', 'جلطة سفلية — افحص ليد V4R الأيمن', '64F • Chest pain, hypotension after nitroglycerin', 'Always obtain V4R in inferior STEMI; avoid nitrates if RV infarction is present!', 'اطلب V4R دائماً في الجلطة السفلية وتجنّب النيترات عند وجود احتشاء البطين الأيمن.', 'Activate Cath Lab (Urgent)'],
  ['stemi_omi', 'stemi_inferior', 'Intermediate', 'Inferior STEMI with Reciprocal aVL Depression', 'جلطة سفلية مع هبوط انعكاسي حاد في aVL', '55M • Acute substernal pressure x 1h', 'Reciprocal ST depression in aVL is the earliest and most sensitive marker separating inferior STEMI from pericarditis.', 'هبوط ST في aVL هو أدق علامة تفرّق الجلطة السفلية عن التهاب التامور.', 'Activate Cath Lab (Urgent)'],
  ['stemi_omi', 'stemi_anterior', 'Intermediate', 'High Lateral STEMI (LCx / Diagonal)', 'جلطة جانبية عليا (LCx / Diagonal)', '59F • Left shoulder & jaw pain x 2h', 'ST elevation in I and aVL with prominent reciprocal depression in III and aVF ("South African Flag" pattern).', 'ارتفاع ST في I و aVL مع هبوط انعكاسي واضح في III و aVF.', 'Activate Cath Lab (Urgent)'],
  ['stemi_omi', 'stemi_inferior', 'Intermediate', 'Inferoposterior STEMI (RCA / LCx)', 'جلطة سفلية خلفية حادة', '62M • Severe chest pain, ST elevation II/III/aVF + V1-V3 depr', 'Inferior ST elevation paired with horizontal ST depression in V1-V3 signals posterior wall involvement (get V7-V9).', 'ارتفاع سفلي مع هبوط أفقي في V1-V3 يعني امتداد الجلطة للجدار الخلفي (اطلب V7-V9).', 'Activate Cath Lab (Urgent)'],
  ['stemi_omi', 'stemi_anterior', 'Advanced', 'Wellens Syndrome Pattern (Critical LAD)', 'متلازمة ويلنز (تضيق حرج في LAD)', '54M • Pain-free now after severe chest pain 2h ago', 'Deep symmetric T-wave inversions in V2-V3 during pain-free window; NEVER perform stress test — urgent angiography!', 'انقلاب T عميق متماثل في V2-V3 بعد زوال الألم؛ يمنع اختبار الجهد وتُجرى قسطرة عاجلة.', 'Activate Cath Lab (Urgent)'],
  ['stemi_omi', 'stemi_anterior', 'Advanced', 'De Winter T-Wave Equivalent (Proximal LAD)', 'مكافئ دي وينتر (انسداد LAD القريب)', '47M • Crushing chest pain, upsloping ST depr V1-V4', 'Upsloping ST depression at J-point with tall symmetric peaked T waves in V1-V4 — treat as STEMI equivalent!', 'هبوط ST صاعد مع موجات T عالية متماثلة في V1-V4 — يُعامل كجلطة STEMI فورية.', 'Activate Cath Lab (Urgent)'],
  ['stemi_omi', 'stemi_anterior', 'Advanced', 'Isolated Posterior STEMI (Obtain V7-V9)', 'جلطة خلفية معزولة (اطلب V7-V9)', '61M • Acute chest pain, horizontal ST depr V1-V3', 'Tall R waves and horizontal ST depression in V1-V3 are mirror-image ST elevation of the posterior wall.', 'هبوط ST أفقي مع موجة R عالية في V1-V3 هو الصورة المرآوية لجلطة الجدار الخلفي.', 'Activate Cath Lab (Urgent)'],
  ['stemi_omi', 'stemi_anterior', 'Advanced', 'Left Main / 3-Vessel Pattern (aVR Elevation)', 'انسداد الجذع الأيسر / 3 شرايين (ارتفاع aVR)', '69M • Severe angina, diaphoretic, BP 96/60', 'ST elevation in aVR >= 1 mm with diffuse ST depression across >= 6 leads indicates severe subendocardial ischemia.', 'ارتفاع ST في aVR مع هبوط منتشر في أكثر من 6 ليدات ينذر بانسداد الجذع الأيسر.', 'Activate Cath Lab (Urgent)'],
  ['stemi_omi', 'stemi_inferior', 'Intermediate', 'Acute Inferior STEMI + 1st-Degree AV Block', 'جلطة سفلية حادة مع إحصار درجة أولى', '66M • Chest pain & nausea, PR 240 ms', 'RCA supplies the AV node in ~90% of patients; monitor closely for Wenckebach or Complete Heart Block.', 'الشريان RCA يغذي العقدة الأذينية البطينية؛ راقب تطور إحصار القلب.', 'Activate Cath Lab (Urgent)'],
  ['stemi_omi', 'stemi_anterior', 'Intermediate', 'Subacute Anterior STEMI (Developing Q-Waves)', 'جلطة أمامية تحت حادة مع موجات Q', '68F • Delayed presentation 10 hours after chest pain', 'Persistent ST elevation with developing pathological Q waves and T-wave inversion in V1-V4.', 'استمرار ارتفاع ST مع تشكل موجات Q مرضية وانقلاب T في الليدات الأمامية.', 'Activate Cath Lab (Urgent)'],
  ['stemi_omi', 'stemi_inferior', 'Advanced', 'Inferior STEMI + Bradycardia (Bezold-Jarisch)', 'جلطة سفلية مع تباطؤ نبض شديد', '58M • Acute inferior MI, HR 46 bpm, diaphoretic', 'High vagal tone in inferior MI causes sinus bradycardia and hypotension; treat ischemia & give atropine if symptomatic.', 'تنبيه العصب الحائر في الجلطة السفلية يسبب تباطؤاً وهبوط ضغط؛ فعّل القسطرة.', 'Activate Cath Lab (Urgent)', 25, 46],

  // ================= TRACK 7: PERICARDITIS & HYPERTROPHY (10) =================
  ['pericarditis_hypertrophy', 'pericarditis', 'Basic', 'Acute Pericarditis (Diffuse Concave ST)', 'التهاب التامور الحاد (ارتفاع ST مقعّر منتشر)', '28M • Sharp pleuritic chest pain better leaning forward', 'Diffuse concave ("smiley") ST elevation across multiple territories with PR depression & aVR ST depression.', 'ارتفاع ST مقعّر منتشر عبر عدة مناطق مع هبوط PR وهبوط ST في aVR دون هبوط انعكاسي.', 'Monitor & Treat Cause'],
  ['pericarditis_hypertrophy', 'pericarditis', 'Basic', 'Viral Pericarditis — Classic Stage 1', 'التهاب تامور فيروسي — المرحلة الأولى', '34F • Fever & chest pain 1 week after URI', 'Check ST/T ratio in V6 (> 0.25 favors pericarditis over benign early repolarization).', 'نسبة ST/T في V6 أكبر من 0.25 ترجّح التهاب التامور على إعادة الاستقطاب المبكرة.', 'Monitor & Treat Cause'],
  ['pericarditis_hypertrophy', 'pericarditis', 'Intermediate', 'Pericarditis vs STEMI Differentiation', 'التفريق بين التهاب التامور والجلطة الحادة', '39M • Positional chest pain, friction rub heard', 'No reciprocal ST depression (except aVR/V1) and concave morphology distinguish pericarditis from OMI.', 'غياب الهبوط الانعكاسي والشكل المقعّر يميزان التهاب التامور عن الجلطة.', 'Monitor & Treat Cause'],
  ['pericarditis_hypertrophy', 'nsr', 'Basic', 'Benign Early Repolarization (BER)', 'إعادة استقطاب مبكرة حميدة', '23M • Asymptomatic athlete, notched J-point V3-V5', 'Concave ST elevation with J-point notching ("fish-hook") and tall T waves; ST/T in V6 < 0.25.', 'ارتفاع ST مقعّر مع ثلمة في نقطة J ونسبة ST/T في V6 أقل من 0.25 — طبيعي حميد.', 'Routine / Reassure'],
  ['pericarditis_hypertrophy', 'nsr', 'Intermediate', 'Left Ventricular Hypertrophy (LVH) Voltage', 'تضخم البطين الأيسر (معايير الفولتية)', '64M • Longstanding uncontrolled hypertension', 'Tall R waves in V5-V6 / aVL + deep S in V1-V3 (Sokolow-Lyon >= 35 mm or Cornell >= 28 mm).', 'موجات R طويلة في V5-V6 و S عميقة في V1-V3 تحقق معايير سوكولو-ليون أو كورنيل.', 'Monitor & Treat Cause'],
  ['pericarditis_hypertrophy', 'nsr', 'Intermediate', 'LVH with Secondary Lateral Strain Pattern', 'تضخم البطين الأيسر مع إجهاد جانبي', '69F • Severe aortic stenosis, exertional dyspnea', 'High left ventricular voltage with asymmetric downsloping ST depression & T inversion in I, aVL, V5, V6.', 'فولتية عالية مع هبوط ST مائل وانقلاب T غير متماثل في الليدات الجانبية.', 'Monitor & Treat Cause'],
  ['pericarditis_hypertrophy', 'pericarditis', 'Intermediate', 'Post-MI Pericarditis (Dressler Pattern)', 'التهاب تامور تالٍ للجلطة (دريسلر)', '62M • Pleuritic pain 3 weeks post-MI', 'Diffuse concave ST elevation without new focal reciprocal changes; treat with NSAIDs/colchicine.', 'ارتفاع ST مقعّر منتشر بعد أسابيع من الجلطة؛ يعالج بمضادات الالتهاب والكولشيسين.', 'Monitor & Treat Cause'],
  ['pericarditis_hypertrophy', 'nsr', 'Intermediate', 'Right Ventricular Hypertrophy (RVH) + RAD', 'تضخم البطين الأيمن مع انحراف محور أيمن', '45F • Pulmonary arterial hypertension', 'Right Axis Deviation with dominant R wave in V1 and deep S in V5-V6; correlate with echo.', 'انحراف محور أيمن مع موجة R سائدة في V1 و S عميقة في V5-V6.', 'Monitor & Treat Cause'],
  ['pericarditis_hypertrophy', 'nsr', 'Intermediate', 'Right Atrial Enlargement (P Pulmonale)', 'تضخم الأذين الأيمن (P Pulmonale)', '67M • Severe COPD / cor pulmonale', 'Tall peaked P waves > 2.5 mm in leads II, III, aVF.', 'موجات P عالية ومؤتّفة (> 2.5 ملم) في الليدات السفلية II و III و aVF.', 'Monitor & Treat Cause'],
  ['pericarditis_hypertrophy', 'nsr', 'Intermediate', 'Left Atrial Enlargement (P Mitrale)', 'تضخم الأذين الأيسر (P Mitrale)', '52F • Mitral stenosis, exertional dyspnea', 'Broad notched ("M-shaped") P wave > 120 ms in Lead II with deep negative terminal P in V1.', 'موجة P عريضة مشقوقة (> 120 ms) في الليد II مع جزء نهائي سالب عميق في V1.', 'Monitor & Treat Cause'],

  // ================= TRACK 8: ELECTROLYTES & TOXICOLOGY (10) =================
  ['electrolytes_drugs', 'hyperkalemia', 'Basic', 'Mild-Moderate Hyperkalemia (Peaked T Waves)', 'فرط البوتاسيوم المتوسط (موجات T مؤتّفة)', '62M • Missed dialysis, K+ 6.4 mmol/L', 'Tall, narrow, symmetrically peaked ("tented") T waves — earliest ECG sign of hyperkalemia!', 'موجات T عالية وضيقة ومؤتّفة متماثلة — أبكر علامة لفرط البوتاسيوم.', 'Immediate Defib / ACLS'],
  ['electrolytes_drugs', 'hyperkalemia', 'Intermediate', 'Severe Hyperkalemia (Flat P + Wide QRS)', 'فرط بوتاسيوم شديد (تسطّح P وعرض QRS)', '71M • Acute kidney injury, K+ 7.6 mmol/L', 'Flattening P waves, prolonged PR, widening QRS; give IV Calcium Gluconate immediately to stabilize myocardium!', 'تسطّح P وعرض QRS — أعطِ غلوكونات الكالسيوم وريدياً فوراً لحماية القلب!', 'Immediate Defib / ACLS'],
  ['electrolytes_drugs', 'hyperkalemia', 'Advanced', 'Life-Threatening Hyperkalemia (Sine-Wave Risk)', 'فرط بوتاسيوم مهدد للحياة', '58F • Crush injury / rhabdomyolysis, K+ 8.2 mmol/L', 'Extreme QRS widening merging into T wave; immediate IV Calcium + Insulin/Dextrose + dialysis.', 'اتساع شديد لـ QRS يندمج مع T؛ كالسيوم وريدي وأنسولين وغسيل كلوي عاجل.', 'Immediate Defib / ACLS'],
  ['electrolytes_drugs', 'hypokalemia', 'Basic', 'Hypokalemia — Classic Prominent U Waves', 'نقص البوتاسيوم — موجات U بارزة واضحة', '42F • Persistent vomiting & diuretics, K+ 2.5 mmol/L', 'Step 12 (U-wave): flattened T waves, ST depression, and prominent U waves in V2-V4 causing pseudo-long QT!', 'الخطوة 12 (موجة U): تسطّح T وظهور موجات U واضحة في V2-V4 مع خطر Torsades.', 'Monitor & Treat Cause'],
  ['electrolytes_drugs', 'hypokalemia', 'Basic', 'Moderate Hypokalemia — Loop Diuretic Effect', 'نقص بوتاسيوم متوسط (مدرّات البول)', '68M • Heart failure on high-dose furosemide, K+ 2.8', 'Look carefully after the T wave in precordial leads for a positive U wave; replace K+ and Mg2+.', 'ابحث بعد موجة T في الليدات الصدرية عن موجة U موجبة؛ عوّض البوتاسيوم والمغنيسيوم.', 'Monitor & Treat Cause'],
  ['electrolytes_drugs', 'hypokalemia', 'Intermediate', 'Severe Hypokalemia — High Torsades Risk', 'نقص بوتاسيوم شديد — خطر التواء الذروة', '35F • Eating disorder, K+ 2.1 mmol/L, palpitations', 'T-U fusion creates prolonged QU interval risking R-on-T Torsades; urgent IV potassium replacement.', 'اندماج T و U يطيل الفترة ويعرض المريض لـ Torsades؛ تعويض وريدي عاجل.', 'Monitor & Treat Cause'],
  ['electrolytes_drugs', 'nsr', 'Intermediate', 'Hypocalcemia — Prolonged QTc (Long ST)', 'نقص الكالسيوم — استطالة QTc', '47F • Post-thyroidectomy tingling & carpopedal spasm', 'Prolonged QTc due to lengthening of the flat ST segment while T-wave duration stays normal.', 'استطالة QTc بسبب تطاول قطعة ST المسطحة مع بقاء موجة T طبيعية.', 'Monitor & Treat Cause'],
  ['electrolytes_drugs', 'nsr', 'Intermediate', 'Hypercalcemia — Shortened QTc', 'فرط الكالسيوم — قصر QTc', '64M • Metastatic malignancy, confusion, Ca2+ 13.8', 'Shortened QTc (< 350 ms) with virtually absent ST segment; hydrate and treat underlying cause.', 'قصر واضح في QTc مع شبه اختفاء لقطعة ST؛ سوائل وريدية وعلاج السبب.', 'Monitor & Treat Cause'],
  ['electrolytes_drugs', 'nsr', 'Intermediate', 'Digoxin Effect ("Salvador Dali" ST Scoop)', 'تأثير الديجوكسين (تقعّر ST الملعقي)', '78F • Chronic AFib on digoxin, mild nausea', 'Downsloping scooped ("hockey-stick") ST depression with flattened T waves; check digoxin level & K+.', 'هبوط ST مقعّر يشبه الملعقة؛ افحص مستوى الديجوكسين والبوتاسيوم.', 'Monitor & Treat Cause'],
  ['electrolytes_drugs', 'sinus_tachy', 'Advanced', 'TCA Overdose (Wide QRS + Terminal R in aVR)', 'تسمم مضادات الاكتئاب ثلاثية الحلقات (TCA)', '27M • Amitriptyline overdose, drowsy, HR 132', 'QRS > 100 ms + terminal R wave > 3 mm in aVR = sodium channel blockade; give IV Sodium Bicarbonate!', 'عرض QRS > 100 ms مع R نهائية في aVR تعني انغلاق قنوات الصوديوم — أعطِ بيكربونات الصوديوم.', 'Immediate Defib / ACLS'],

  // ================= TRACK 9: PRE-EXCITATION & CHANNELOPATHIES (10) =================
  ['channelopathies_special', 'wpw', 'Basic', 'Wolff-Parkinson-White (WPW) Pattern', 'متلازمة وولف باركنسون وايت (WPW)', '24M • Intermittent rapid palpitations since age 18', 'Classic triad: Short PR (< 120 ms), slurred QRS upstroke (Delta wave), and widened QRS.', 'الثلاثي الكلاسيكي: PR قصير (< 120 ms)، موجة دلتا مائلة في بداية QRS، وعرض QRS.', 'Monitor & Treat Cause'],
  ['channelopathies_special', 'wpw', 'Intermediate', 'WPW Pre-Excitation Mimicking Inferior Q-Waves', 'متلازمة WPW تحاكي جلطة قديمة', '31F • Asymptomatic, negative delta waves in III/aVF', 'Negative delta waves in inferior leads create pseudo-infarct Q waves — check PR interval first!', 'موجات دلتا السالبة قد توحي بجلطة قديمة كاذبة — افحص قصر PR أولاً.', 'Routine / Reassure'],
  ['channelopathies_special', 'wpw', 'Advanced', 'WPW — Avoid AV Nodal Blockers in AFib!', 'متلازمة WPW — تحذير حرج مع الرجفان الأذيني', '29M • Known WPW presenting with irregular wide tachycardia', 'In pre-excited AFib, adenosine/verapamil/beta-blockers can precipitate V-Fib; use procainamide or DC shock!', 'في الرجفان الأذيني مع WPW يُمنع الأدينوزين وحاصرات بيتا والكالسيوم لأنها قد تحفز V-Fib.', 'Immediate Defib / ACLS'],
  ['channelopathies_special', 'stemi_anterior', 'Advanced', 'Brugada Type 1 Pattern (Coved V1-V2)', 'متلازمة بروغادا النوع الأول (V1-V2)', '38M • Nocturnal syncope during high fever', 'Coved ST elevation >= 2 mm descending into an inverted T wave in V1-V2; treat fever aggressively & refer to EP!', 'ارتفاع ST مقوّس (>= 2 ملم) ينحدر لموجة T مقلوبة في V1-V2؛ عالج الحمى واستشارة كهربية القلب.', 'Urgent Pacing / Cardiology'],
  ['channelopathies_special', 'nsr', 'Intermediate', 'Acquired Long QT Syndrome (QTc > 500 ms)', 'متلازمة QT الطويلة المكتسبة (> 500 ms)', '56F • On sotalol & fluoroquinolone, QTc 520 ms', 'QTc > 500 ms markedly increases Torsades risk; stop offending drugs and normalize K+/Mg2+.', 'تجاوز QTc حاجز 500 ms يرفع خطر التواء الذروة؛ أوقف الأدوية المسببة.', 'Monitor & Treat Cause'],
  ['channelopathies_special', 'nsr', 'Advanced', 'Congenital Long QT Syndrome (LQTS)', 'متلازمة QT الطويلة الخلقية', '16M • Syncope while swimming', 'Prolonged QTc (> 470 ms) with broad T waves; refer to cardiology for beta-blocker & genetic testing.', 'استطالة QTc خلقية مع إغماء أثناء السباحة؛ تحال لطب القلب فوراً.', 'Urgent Pacing / Cardiology'],
  ['channelopathies_special', 'nsr', 'Intermediate', 'LA-RA Limb Lead Reversal (Check aVR!)', 'تبديل أقطاب الأطراف (تحقق من aVR)', '45M • Asymptomatic, positive P & QRS in aVR, inverted I', 'Step 1 Technical Check: inverted P & QRS in Lead I + positive aVR with normal V1-V6 = limb lead reversal!', 'انقلاب P و QRS في الليد I مع إيجابية aVR وبقاء V1-V6 طبيعية يعني تبديل أسلاك الأطراف.', 'Routine / Reassure'],
  ['channelopathies_special', 'nsr', 'Advanced', 'Dextrocardia (Inverted I + Reverse V1-V6)', 'القلب اليميني (Dextrocardia)', '27F • Situs inversus totalis on routine exam', 'Unlike lead reversal, dextrocardia ALSO shows decreasing R-wave amplitude from V1 to V6!', 'بخلاف تبديل الأسلاك، يُظهر القلب اليميني تناقصاً في R من V1 إلى V6.', 'Routine / Reassure'],

  // ================= TRACK 10: OSCE MIXED CLINICAL CHALLENGES (10) =================
  ['mixed_clinical', 'sinus_tachy', 'Intermediate', 'Acute Pulmonary Embolism (S1Q3T3 + Tachy)', 'جلطة رئوية حادة (S1Q3T3 مع تسارع)', '53F • Post-op day 5, sudden hypoxia & HR 118', 'Sinus tachycardia + deep S in I, Q wave & inverted T in III + T-inversion V1-V3 = acute RV strain.', 'تسارع جيبي مع S عميقة في I و Q و T مقلوبة في III وإجهاد أيمن.', 'Monitor & Treat Cause'],
  ['mixed_clinical', 'lbbb', 'Intermediate', 'Ventricular Paced Rhythm (VVI Pacemaker)', 'إيقاع منظم ضربات القلب البطيني (VVI)', '81M • Permanent pacemaker for CHB, HR 70 bpm', 'Regular pacing spikes preceding broad LBBB-like QRS complexes; use Modified Sgarbossa for ischemia.', 'شوكات تحفيز تسبق مركبات QRS عريضة تشبه LBBB؛ استخدم سغاربوسا للإقفار.', 'Routine / Reassure'],
  ['mixed_clinical', 'sinus_brady', 'Intermediate', 'Hypothermia — Osborn (J) Waves & Bradycardia', 'انخفاض الحرارة — موجات أوزبورن وتباطؤ', '65M • Found outdoors in winter, core temp 31°C', 'Sinus bradycardia with prominent positive J-point deflection (Osborn wave) and baseline shiver artifact.', 'تباطؤ جيبي مع موجة J إيجابية بارزة (موجة أوزبورن) ورعشة عضلية على الخط.', 'Monitor & Treat Cause'],
  ['mixed_clinical', 'stemi_anterior', 'Intermediate', 'Old Anterior MI (Pathological Q Waves)', 'جلطة أمامية قديمة (موجات Q مرضية)', '71M • History of MI 4 years ago, asymptomatic now', 'Deep broad Q waves (> 40 ms, > 25% R height) in V1-V4 with isoelectric ST segment.', 'موجات Q عميقة وعريضة في V1-V4 مع عودة قطعة ST لخط الأساس.', 'Routine / Reassure'],
  ['mixed_clinical', 'av_block_3', 'Advanced', 'OSCE Final Trap: Regularized AFib = Digoxin Toxicity!', 'فخ الامتحان: انتظام الرجفان الأذيني = تسمم ديجوكسين!', '79F • Known AFib now suddenly REGULAR at 42 bpm', 'When chronic AFib becomes completely REGULAR and slow, suspect Complete Heart Block from digoxin toxicity!', 'عندما يصبح الرجفان الأذيني المزمن منتظماً وبطيئاً فجأة، اشتبه بإحصار كامل بسبب تسمم الديجوكسين.', 'Urgent Pacing / Cardiology'],
  ['mixed_clinical', 'hyperkalemia', 'Advanced', 'OSCE Final Trap: Pseudonormalization / Sine Wave', 'فخ الامتحان: فرط بوتاسيوم مقلّد لـ VTach', '63M • Dialysis patient, very wide slow rhythm HR 110', 'Very wide QRS (> 160 ms) in a renal failure patient: always rule out hyperkalemia before giving amiodarone!', 'مركب QRS شديد العرض في مريض فشل كلوي: استبعد فرط البوتاسيوم وأعطِ الكالسيوم أولاً.', 'Immediate Defib / ACLS'],
  ['mixed_clinical', 'nsr', 'Basic', 'OSCE Final Check: Truly Normal 12-Lead ECG', 'اختبار الثقة: تخطيط طبيعي 100%', '30M • Healthy checkup, all 12 steps normal', 'One of the hardest skills in OSCE exams is confidently calling a completely normal ECG normal!', 'من أهم مهارات الامتحان العملي الثقة في تأكيد أن التخطيط سليم تماماً عند سلامة جميع الخطوات.', 'Routine / Reassure']
];


interface AtlasPhysiologicalOverride {
  overrideHr?: number;
  overridePrMs?: number;
  overrideQrsMs?: number;
  overrideAxisLabel?: string;
  overrideQtcMs?: number;
  pacerSpike?: boolean;
  multifocalP?: boolean;
  perLeadOverrides?: Partial<Record<StandardLeadName, EcgLeadMorphologyOverride>>;
}

// v3.5.0: True 12-lead physiological templates for all proxy cases in Top 100 Atlas
export const ATLAS_PROXY_MORPHOLOGY: Record<string, AtlasPhysiologicalOverride> = {
  'Frequent Multifocal Atrial Ectopy': {
    overrideHr: 96,
    multifocalP: true
  },
  'Fine Ventricular Fibrillation': {
    perLeadOverrides: {
      I: { rScale: 0.26 },
      II: { rScale: 0.28 },
      III: { rScale: 0.26 },
      aVR: { rScale: 0.26 },
      aVL: { rScale: 0.26 },
      aVF: { rScale: 0.28 },
      V1: { rScale: 0.28 },
      V2: { rScale: 0.28 },
      V3: { rScale: 0.28 },
      V4: { rScale: 0.28 },
      V5: { rScale: 0.28 },
      V6: { rScale: 0.26 }
    }
  },
  'Sinus Tachycardia — Suspect Pulmonary Embolism': {
    overrideHr: 118,
    perLeadOverrides: {
      I: { sScale: 2.3, abnormal: true, findingEn: 'Deep S wave (S1)', findingAr: 'موجة S عميقة في I' },
      III: { qDepthMm: 2.8, tScale: -1.5, abnormal: true, findingEn: 'Q3 + T3 inversion', findingAr: 'موجة Q وانقلاب T في III' },
      V1: { tScale: -1.3, abnormal: true, findingEn: 'RV strain T-inversion', findingAr: 'انقلاب T لإجهاد أيمن' },
      V2: { tScale: -1.2, abnormal: true, findingEn: 'RV strain T-inversion', findingAr: 'انقلاب T لإجهاد أيمن' }
    }
  },
  'Marked First-Degree AV Block (PR 300 ms)': { overridePrMs: 300 },
  'Complete Heart Block — Inferior STEMI Complication': {
    overrideHr: 38,
    perLeadOverrides: {
      II: { stMm: 2.6, abnormal: true, findingEn: 'Inferior ST elevation', findingAr: 'ارتفاع ST سفلي' },
      III: { stMm: 3.2, abnormal: true, findingEn: 'Inferior ST elevation (III > II)', findingAr: 'ارتفاع ST سفلي واضح' },
      aVF: { stMm: 2.8, abnormal: true, findingEn: 'Inferior ST elevation', findingAr: 'ارتفاع ST سفلي' },
      I: { stMm: -1.2, abnormal: true, findingEn: 'Reciprocal ST depression', findingAr: 'هبوط انعكاسي' },
      aVL: { stMm: -1.8, abnormal: true, findingEn: 'Reciprocal ST depression', findingAr: 'هبوط انعكاسي في aVL' }
    }
  },
  'Complete Heart Block with Ventricular Escape': { overrideHr: 32, overrideQrsMs: 148 },
  'LBBB with Left Axis Deviation': { overrideAxisLabel: 'Left Axis Deviation (-30° to -90°)', overrideQrsMs: 158 },
  'LBBB + Chest Pain (Check Modified Sgarbossa!)': {
    overrideQrsMs: 146,
    perLeadOverrides: {
      I: { stMm: 2.0, abnormal: true, findingEn: 'Concordant ST elevation (+2.0 mm)', findingAr: 'ارتفاع ST متوافق (+2.0 ملم)' },
      V5: { stMm: 2.2, abnormal: true, findingEn: 'Concordant ST elevation (+2.2 mm)', findingAr: 'ارتفاع ST متوافق' },
      V6: { stMm: 2.0, abnormal: true, findingEn: 'Concordant ST elevation (+2.0 mm)', findingAr: 'ارتفاع ST متوافق' },
      V2: { stMm: 4.4, abnormal: true, findingEn: 'Excessive discordant ST/|S| > 0.25', findingAr: 'ارتفاع ST غير متناسب > 0.25' },
      V3: { stMm: 4.2, abnormal: true, findingEn: 'Excessive discordant ST/|S| > 0.25', findingAr: 'ارتفاع ST غير متناسب > 0.25' }
    }
  },
  'RBBB + Left Axis (Bifascicular Pattern)': { overrideAxisLabel: 'Left Axis Deviation (-30° to -90°)' },
  'RBBB with Right Ventricular Strain': {
    overrideAxisLabel: 'Right Axis Deviation (+90° to +180°)',
    perLeadOverrides: {
      V1: { rScale: 2.2, tScale: -1.7, abnormal: true, findingEn: 'Prominent R prime + deep T inversion', findingAr: 'موجة R بارزة مع انقلاب T عميق' },
      V2: { tScale: -1.6, abnormal: true, findingEn: 'RV strain T-inversion', findingAr: 'انقلاب T إجهاد أيمن' },
      V3: { tScale: -1.3, abnormal: true, findingEn: 'RV strain T-inversion', findingAr: 'انقلاب T إجهاد أيمن' }
    }
  },
  'Hyperacute Anterior STEMI (Early LAD)': {
    perLeadOverrides: {
      V2: { stMm: 1.8, tScale: 2.6, abnormal: true, findingEn: 'Towering hyperacute T wave', findingAr: 'موجة T فائقة الحدة' },
      V3: { stMm: 2.0, tScale: 2.8, abnormal: true, findingEn: 'Towering hyperacute T wave', findingAr: 'موجة T فائقة الحدة' },
      V4: { stMm: 1.6, tScale: 2.4, abnormal: true, findingEn: 'Hyperacute T wave', findingAr: 'موجة T فائقة الحدة' }
    }
  },
  'Extensive Anterolateral STEMI (Proximal LAD)': {
    perLeadOverrides: {
      I: { stMm: 2.2, abnormal: true, findingEn: 'High lateral ST elevation', findingAr: 'ارتفاع ST جانبي علوي' },
      aVL: { stMm: 2.6, abnormal: true, findingEn: 'High lateral ST elevation', findingAr: 'ارتفاع ST جانبي علوي' },
      V1: { stMm: 2.4, abnormal: true, findingEn: 'Septal ST elevation', findingAr: 'ارتفاع ST حاجزي' },
      V2: { stMm: 3.8, abnormal: true, findingEn: 'Anterior ST elevation', findingAr: 'ارتفاع ST أمامي' },
      V3: { stMm: 4.0, abnormal: true, findingEn: 'Anterior ST elevation', findingAr: 'ارتفاع ST أمامي' },
      V4: { stMm: 3.6, abnormal: true, findingEn: 'Anterior ST elevation', findingAr: 'ارتفاع ST أمامي' },
      V5: { stMm: 2.8, abnormal: true, findingEn: 'Lateral ST elevation', findingAr: 'ارتفاع ST جانبي' },
      V6: { stMm: 2.4, abnormal: true, findingEn: 'Lateral ST elevation', findingAr: 'ارتفاع ST جانبي' },
      II: { stMm: -1.4, abnormal: true, findingEn: 'Reciprocal inferior depression', findingAr: 'هبوط انعكاسي سفلي' },
      III: { stMm: -2.2, abnormal: true, findingEn: 'Reciprocal inferior depression', findingAr: 'هبوط انعكاسي سفلي' },
      aVF: { stMm: -1.8, abnormal: true, findingEn: 'Reciprocal inferior depression', findingAr: 'هبوط انعكاسي سفلي' }
    }
  },
  'Inferior STEMI with Reciprocal aVL Depression': {
    perLeadOverrides: {
      II: { stMm: 2.2, abnormal: true, findingEn: 'Inferior ST elevation', findingAr: 'ارتفاع ST سفلي' },
      III: { stMm: 3.4, abnormal: true, findingEn: 'Inferior ST elevation (III > II)', findingAr: 'ارتفاع ST سفلي (III > II)' },
      aVF: { stMm: 2.8, abnormal: true, findingEn: 'Inferior ST elevation', findingAr: 'ارتفاع ST سفلي' },
      I: { stMm: -1.4, abnormal: true, findingEn: 'Reciprocal depression', findingAr: 'هبوط انعكاسي' },
      aVL: { stMm: -2.4, abnormal: true, findingEn: 'Deep reciprocal aVL depression', findingAr: 'هبوط انعكاسي عميق في aVL' }
    }
  },
  'High Lateral STEMI (LCx / Diagonal)': {
    perLeadOverrides: {
      I: { stMm: 2.6, abnormal: true, findingEn: 'High lateral ST elevation', findingAr: 'ارتفاع ST جانبي علوي' },
      aVL: { stMm: 3.0, abnormal: true, findingEn: 'High lateral ST elevation', findingAr: 'ارتفاع ST جانبي علوي' },
      V1: { stMm: 0, abnormal: false },
      V2: { stMm: 0, abnormal: false },
      V3: { stMm: 0, abnormal: false },
      V4: { stMm: 0, abnormal: false },
      III: { stMm: -2.4, abnormal: true, findingEn: 'Reciprocal III depression', findingAr: 'هبوط انعكاسي في III' },
      aVF: { stMm: -1.8, abnormal: true, findingEn: 'Reciprocal aVF depression', findingAr: 'هبوط انعكاسي في aVF' }
    }
  },
  'Inferoposterior STEMI (RCA / LCx)': {
    perLeadOverrides: {
      II: { stMm: 2.6, abnormal: true, findingEn: 'Inferior ST elevation', findingAr: 'ارتفاع ST سفلي' },
      III: { stMm: 3.2, abnormal: true, findingEn: 'Inferior ST elevation', findingAr: 'ارتفاع ST سفلي' },
      aVF: { stMm: 2.8, abnormal: true, findingEn: 'Inferior ST elevation', findingAr: 'ارتفاع ST سفلي' },
      V1: { stMm: -1.8, rScale: 1.9, abnormal: true, findingEn: 'Posterior mirror depression + tall R', findingAr: 'هبوط مرآوي خلفي مع R عالية' },
      V2: { stMm: -2.4, rScale: 2.0, abnormal: true, findingEn: 'Posterior mirror depression + tall R', findingAr: 'هبوط مرآوي خلفي مع R عالية' },
      V3: { stMm: -2.0, rScale: 1.6, abnormal: true, findingEn: 'Posterior mirror depression', findingAr: 'هبوط مرآوي خلفي' }
    }
  },
  'Wellens Syndrome Pattern (Critical LAD)': {
    perLeadOverrides: {
      V1: { stMm: 0, tScale: -0.6, abnormal: false },
      V2: { stMm: 0.2, tScale: -2.4, abnormal: true, findingEn: 'Deep symmetric Wellens T inversion', findingAr: 'انقلاب T عميق متماثل (ويلنز)' },
      V3: { stMm: 0.2, tScale: -2.6, abnormal: true, findingEn: 'Deep symmetric Wellens T inversion', findingAr: 'انقلاب T عميق متماثل (ويلنز)' },
      V4: { stMm: 0, tScale: -1.5, abnormal: true, findingEn: 'Symmetric T inversion', findingAr: 'انقلاب T متماثل' },
      II: { stMm: 0, abnormal: false },
      III: { stMm: 0, abnormal: false },
      aVF: { stMm: 0, abnormal: false }
    }
  },
  'De Winter T-Wave Equivalent (Proximal LAD)': {
    perLeadOverrides: {
      aVR: { stMm: 1.2, abnormal: true, findingEn: 'Reciprocal aVR ST elevation', findingAr: 'ارتفاع ST في aVR' },
      V1: { stMm: -1.6, tScale: 2.2, abnormal: true, findingEn: 'Upsloping ST depr + peaked T', findingAr: 'هبوط ST صاعد مع T عالية' },
      V2: { stMm: -2.4, tScale: 2.8, abnormal: true, findingEn: 'De Winter upsloping ST depr + tall T', findingAr: 'مكافئ دي وينتر في V2' },
      V3: { stMm: -2.4, tScale: 2.8, abnormal: true, findingEn: 'De Winter upsloping ST depr + tall T', findingAr: 'مكافئ دي وينتر في V3' },
      V4: { stMm: -1.8, tScale: 2.3, abnormal: true, findingEn: 'Upsloping ST depr + tall T', findingAr: 'هبوط ST صاعد مع T عالية' },
      II: { stMm: 0, abnormal: false },
      III: { stMm: 0, abnormal: false },
      aVF: { stMm: 0, abnormal: false }
    }
  },
  'Isolated Posterior STEMI (Obtain V7-V9)': {
    perLeadOverrides: {
      V1: { stMm: -2.0, rScale: 2.2, sScale: 0.35, tScale: 1.4, abnormal: true, findingEn: 'Tall R + horizontal ST depression', findingAr: 'R عالية + هبوط ST أفقي' },
      V2: { stMm: -2.6, rScale: 2.3, sScale: 0.35, tScale: 1.5, abnormal: true, findingEn: 'Tall R + horizontal ST depression', findingAr: 'R عالية + هبوط ST أفقي' },
      V3: { stMm: -2.2, rScale: 1.8, tScale: 1.3, abnormal: true, findingEn: 'Horizontal ST depression', findingAr: 'هبوط ST أفقي' },
      V4: { stMm: 0, abnormal: false },
      II: { stMm: 0, abnormal: false },
      III: { stMm: 0, abnormal: false },
      aVF: { stMm: 0, abnormal: false }
    }
  },
  'Left Main / 3-Vessel Pattern (aVR Elevation)': {
    perLeadOverrides: {
      aVR: { stMm: 2.2, abnormal: true, findingEn: 'Marked aVR ST elevation (+2.2 mm)', findingAr: 'ارتفاع ST بارز في aVR' },
      V1: { stMm: 1.0, abnormal: true, findingEn: 'Mild V1 ST elevation (< aVR)', findingAr: 'ارتفاع خفيف في V1 أقل من aVR' },
      I: { stMm: -1.6, abnormal: true, findingEn: 'Diffuse subendocardial depression', findingAr: 'هبوط إقفاري منتشر' },
      II: { stMm: -1.8, abnormal: true, findingEn: 'Diffuse subendocardial depression', findingAr: 'هبوط إقفاري منتشر' },
      aVF: { stMm: -1.6, abnormal: true, findingEn: 'Diffuse subendocardial depression', findingAr: 'هبوط إقفاري منتشر' },
      V2: { stMm: -1.4, abnormal: true },
      V3: { stMm: -2.0, abnormal: true },
      V4: { stMm: -2.2, abnormal: true },
      V5: { stMm: -2.2, abnormal: true },
      V6: { stMm: -1.8, abnormal: true }
    }
  },
  'Acute Inferior STEMI + 1st-Degree AV Block': { overridePrMs: 245 },
  'Subacute Anterior STEMI (Developing Q-Waves)': {
    perLeadOverrides: {
      V1: { stMm: 1.5, qDepthMm: 3.5, tScale: -1.3, abnormal: true, findingEn: 'Pathological Q + persistent ST + inverted T', findingAr: 'Q مرضية + ST مرتفع + انقلاب T' },
      V2: { stMm: 2.0, qDepthMm: 4.5, tScale: -1.5, abnormal: true, findingEn: 'Pathological Q + inverted T', findingAr: 'Q مرضية + انقلاب T' },
      V3: { stMm: 1.8, qDepthMm: 4.0, tScale: -1.4, abnormal: true, findingEn: 'Pathological Q + inverted T', findingAr: 'Q مرضية + انقلاب T' },
      V4: { stMm: 1.2, qDepthMm: 3.0, tScale: -1.2, abnormal: true, findingEn: 'Developing Q wave', findingAr: 'موجة Q مرضية' }
    }
  },
  'Benign Early Repolarization (BER)': {
    overrideHr: 62,
    perLeadOverrides: {
      V3: { stMm: 1.4, tScale: 1.7, abnormal: true, findingEn: 'Concave J-point elevation + tall T', findingAr: 'ارتفاع نقطة J مقعر مع T عالية' },
      V4: { stMm: 1.5, tScale: 1.8, abnormal: true, findingEn: 'J-point elevation (BER)', findingAr: 'إعادة استقطاب مبكرة حميدة' },
      V5: { stMm: 1.0, tScale: 1.6, abnormal: true, findingEn: 'ST/T < 0.25 (benign)', findingAr: 'نسبة ST/T أقل من 0.25' },
      V6: { stMm: 0.5, tScale: 1.5, abnormal: false }
    }
  },
  'Left Ventricular Hypertrophy (LVH) Voltage': {
    overrideQrsMs: 96,
    overrideAxisLabel: 'Left Axis Deviation (-30° to -90°)',
    perLeadOverrides: {
      V1: { sScale: 2.3, rScale: 0.5, stMm: 0.4, tScale: 0.8, abnormal: true, findingEn: 'Deep S wave (LVH voltage)', findingAr: 'موجة S عميقة (فولتية LVH)' },
      V2: { sScale: 2.4, rScale: 0.6, stMm: 0.6, tScale: 0.9, abnormal: true, findingEn: 'Deep S wave', findingAr: 'موجة S عميقة' },
      aVL: { rScale: 2.1, abnormal: true, findingEn: 'Tall R in aVL (>=11 mm)', findingAr: 'موجة R عالية في aVL' },
      V5: { rScale: 2.3, stMm: 0, tScale: 0.8, abnormal: true, findingEn: 'Tall R wave (Sokolow-Lyon >=35 mm)', findingAr: 'موجة R طويلة (سوكولو-ليون >=35)' },
      V6: { rScale: 2.1, stMm: 0, tScale: 0.8, abnormal: true, findingEn: 'Tall R wave', findingAr: 'موجة R طويلة' }
    }
  },
  'LVH with Secondary Lateral Strain Pattern': {
    overrideQrsMs: 100,
    overrideAxisLabel: 'Left Axis Deviation (-30° to -90°)',
    perLeadOverrides: {
      V1: { sScale: 2.3, rScale: 0.5, stMm: 0.6, tScale: 0.9, abnormal: true },
      V2: { sScale: 2.4, rScale: 0.6, stMm: 0.8, tScale: 1.0, abnormal: true },
      I: { rScale: 1.8, stMm: -1.4, tScale: -1.5, abnormal: true, findingEn: 'Lateral strain ST depr + T inv', findingAr: 'إجهاد جانبي في I' },
      aVL: { rScale: 2.1, stMm: -1.6, tScale: -1.6, abnormal: true, findingEn: 'Lateral strain ST depr + T inv', findingAr: 'إجهاد جانبي في aVL' },
      V5: { rScale: 2.3, stMm: -1.6, tScale: -1.7, abnormal: true, findingEn: 'Tall R + asymmetric strain T inv', findingAr: 'R طويلة مع إجهاد جانبي' },
      V6: { rScale: 2.1, stMm: -1.5, tScale: -1.6, abnormal: true, findingEn: 'Tall R + asymmetric strain T inv', findingAr: 'R طويلة مع إجهاد جانبي' }
    }
  },
  'Right Ventricular Hypertrophy (RVH) + RAD': {
    overrideQrsMs: 94,
    overrideAxisLabel: 'Right Axis Deviation (+90° to +180°)',
    perLeadOverrides: {
      V1: { rScale: 2.6, sScale: 0.2, tScale: -1.5, stMm: -0.9, abnormal: true, findingEn: 'Dominant R in V1 + RV strain', findingAr: 'موجة R سائدة في V1 مع إجهاد أيمن' },
      V2: { rScale: 1.6, tScale: -1.3, stMm: -0.8, abnormal: true },
      V5: { sScale: 2.2, rScale: 0.7, abnormal: true, findingEn: 'Deep lateral S wave', findingAr: 'موجة S جانبية عميقة' },
      V6: { sScale: 2.3, rScale: 0.6, abnormal: true, findingEn: 'Deep lateral S wave', findingAr: 'موجة S جانبية عميقة' }
    }
  },
  'Right Atrial Enlargement (P Pulmonale)': {
    overrideAxisLabel: 'Right Axis Deviation (+90° to +180°)',
    perLeadOverrides: {
      II: { pScale: 2.1, abnormal: true, findingEn: 'Tall peaked P wave (> 2.5 mm)', findingAr: 'موجة P عالية ومؤتفة (> 2.5 ملم)' },
      III: { pScale: 2.2, abnormal: true, findingEn: 'Tall peaked P wave', findingAr: 'موجة P عالية ومؤتفة' },
      aVF: { pScale: 2.1, abnormal: true, findingEn: 'Tall peaked P wave', findingAr: 'موجة P عالية ومؤتفة' }
    }
  },
  'Left Atrial Enlargement (P Mitrale)': {
    overridePrMs: 185,
    perLeadOverrides: {
      II: { pNotched: true, pScale: 1.15, abnormal: true, findingEn: 'Broad notched P wave (> 120 ms)', findingAr: 'موجة P عريضة مشقوقة (> 120 ms)' },
      V1: { pNotched: true, abnormal: true, findingEn: 'Deep negative terminal P in V1', findingAr: 'جزء نهائي سالب عميق في V1' }
    }
  },
  'Severe Hyperkalemia (Flat P + Wide QRS)': {
    overrideQrsMs: 146,
    overridePrMs: 230,
    perLeadOverrides: {
      V2: { tScale: 2.4, abnormal: true, findingEn: 'Wide QRS + towering peaked T', findingAr: 'QRS عريض + T مؤتفة ضخمة' },
      V3: { tScale: 2.5, abnormal: true, findingEn: 'Wide QRS + towering peaked T', findingAr: 'QRS عريض + T مؤتفة ضخمة' },
      V4: { tScale: 2.2, abnormal: true }
    }
  },
  'Life-Threatening Hyperkalemia (Sine-Wave Risk)': {
    overrideQrsMs: 182,
    perLeadOverrides: {
      V2: { tScale: 2.8, pPresent: false, abnormal: true, findingEn: 'Absent P + sine-wave widening', findingAr: 'غياب P واتساع شديد نحو الموجة الجيبية' },
      V3: { tScale: 2.8, pPresent: false, abnormal: true },
      II: { pPresent: false, abnormal: true }
    }
  },
  'Hypocalcemia — Prolonged QTc (Long ST)': {
    overrideQtcMs: 515,
    perLeadOverrides: {
      V2: { stMm: 0, tScale: 0.9, abnormal: true, findingEn: 'Prolonged flat ST segment (QTc ~515 ms)', findingAr: 'تطاول قطعة ST المسطحة (QTc ~515 ms)' },
      V3: { stMm: 0, tScale: 0.9, abnormal: true },
      V4: { stMm: 0, tScale: 0.9, abnormal: true }
    }
  },
  'Hypercalcemia — Shortened QTc': {
    overrideHr: 78,
    overrideQtcMs: 315,
    perLeadOverrides: {
      V2: { stMm: 0.2, tScale: 1.1, abnormal: true, findingEn: 'Shortened QTc (~315 ms)', findingAr: 'قصر واضح في QTc (~315 ms)' }
    }
  },
  'Digoxin Effect ("Salvador Dali" ST Scoop)': {
    overrideQtcMs: 345,
    perLeadOverrides: {
      II: { stMm: -1.4, tScale: 0.3, abnormal: true, findingEn: 'Scooped ST depression + short QT', findingAr: 'تقعر ST الملعقي مع قصر QT' },
      V4: { stMm: -1.8, tScale: 0.3, abnormal: true, findingEn: 'Downsloping ST scoop', findingAr: 'هبوط ST ملعقي (ديجوكسين)' },
      V5: { stMm: -2.0, tScale: 0.25, abnormal: true, findingEn: 'Downsloping ST scoop', findingAr: 'هبوط ST ملعقي (ديجوكسين)' },
      V6: { stMm: -1.8, tScale: 0.25, abnormal: true, findingEn: 'Downsloping ST scoop', findingAr: 'هبوط ST ملعقي (ديجوكسين)' }
    }
  },
  'TCA Overdose (Wide QRS + Terminal R in aVR)': {
    overrideHr: 132,
    overrideQrsMs: 144,
    overrideQtcMs: 505,
    overrideAxisLabel: 'Right Axis Deviation (+90° to +180°)',
    perLeadOverrides: {
      aVR: { rScale: -0.95, sScale: 0.2, abnormal: true, findingEn: 'Prominent positive terminal R > 3 mm in aVR', findingAr: 'موجة R موجبة نهائية بارزة > 3 ملم في aVR' }
    }
  },
  'Acquired Long QT Syndrome (QTc > 500 ms)': {
    overrideHr: 64,
    overrideQtcMs: 530,
    perLeadOverrides: {
      V2: { stMm: 0, tScale: 1.0, abnormal: true, findingEn: 'Markedly prolonged QTc (~530 ms)', findingAr: 'استطالة شديدة في QTc (~530 ms)' },
      V3: { stMm: 0, tScale: 1.0, abnormal: true },
      V4: { stMm: 0, tScale: 1.0, abnormal: true }
    }
  },
  'Congenital Long QT Syndrome (LQTS)': {
    overrideHr: 62,
    overrideQtcMs: 540,
    perLeadOverrides: {
      V2: { stMm: 0, tScale: 1.15, abnormal: true, findingEn: 'Congenital prolonged QTc (~540 ms)', findingAr: 'استطالة خلقية في QTc (~540 ms)' },
      V3: { stMm: 0, tScale: 1.15, abnormal: true },
      V4: { stMm: 0, tScale: 1.1, abnormal: true }
    }
  },
  'Brugada Type 1 Pattern (Coved V1-V2)': {
    perLeadOverrides: {
      V1: { stMm: 2.8, tScale: -1.7, abnormal: true, findingEn: 'Coved ST >= 2 mm + inverted T', findingAr: 'ارتفاع ST مقوّس >= 2 ملم مع T مقلوبة' },
      V2: { stMm: 2.6, tScale: -1.6, abnormal: true, findingEn: 'Coved ST >= 2 mm + inverted T', findingAr: 'ارتفاع ST مقوّس >= 2 ملم مع T مقلوبة' },
      V3: { stMm: 0, tScale: 1.0, abnormal: false },
      V4: { stMm: 0, tScale: 1.0, abnormal: false },
      II: { stMm: 0, abnormal: false },
      III: { stMm: 0, abnormal: false },
      aVF: { stMm: 0, abnormal: false }
    }
  },
  'LA-RA Limb Lead Reversal (Check aVR!)': {
    perLeadOverrides: {
      I: { pScale: -1.0, rScale: -1.0, tScale: -1.0, abnormal: true, findingEn: 'Inverted P, QRS & T in Lead I', findingAr: 'انقلاب كامل (P و QRS و T) في الليد I' },
      aVR: { pScale: -1.0, rScale: -1.0, tScale: 1.0, abnormal: true, findingEn: 'Positive P, QRS & T in aVR (Lead Reversal!)', findingAr: 'إيجابية غير طبيعية في aVR (تبديل أقطاب)' }
    }
  },
  'Dextrocardia (Inverted I + Reverse V1-V6)': {
    perLeadOverrides: {
      I: { pScale: -1.0, rScale: -1.0, tScale: -1.0, abnormal: true, findingEn: 'Inverted P, QRS & T in Lead I', findingAr: 'انقلاب كامل في الليد I' },
      aVR: { pScale: -1.0, rScale: -1.0, tScale: 1.0, abnormal: true, findingEn: 'Positive P, QRS & T in aVR', findingAr: 'إيجابية aVR' },
      V1: { rScale: 1.6, sScale: 0.4, abnormal: true, findingEn: 'Reverse R progression (tallest in V1)', findingAr: 'تدرج R معكوس' },
      V4: { rScale: 0.5, abnormal: true },
      V5: { rScale: 0.3, abnormal: true },
      V6: { rScale: 0.2, abnormal: true, findingEn: 'Tiny QRS in V6 (Dextrocardia)', findingAr: 'ضآلة QRS في V6 (قلب يميني)' }
    }
  },
  'OSCE Final Trap: Regularized AFib = Digoxin Toxicity!': {
    overrideHr: 42,
    perLeadOverrides: {
      II: { stMm: -1.4, tScale: -0.45, abnormal: true, findingEn: 'Scooped ST depression (Digoxin effect)', findingAr: 'انخفاض ST مقعر (أثر الديجوكسين)' },
      V4: { stMm: -1.5, tScale: -0.5, abnormal: true, findingEn: 'Scooped ST depression (Digoxin effect)', findingAr: 'انخفاض ST مقعر (أثر الديجوكسين)' },
      V5: { stMm: -1.6, tScale: -0.55, abnormal: true, findingEn: 'Scooped ST depression (Digoxin effect)', findingAr: 'انخفاض ST مقعر (أثر الديجوكسين)' },
      V6: { stMm: -1.5, tScale: -0.5, abnormal: true, findingEn: 'Scooped ST depression (Digoxin effect)', findingAr: 'انخفاض ST مقعر (أثر الديجوكسين)' }
    }
  },
  'Acute Pulmonary Embolism (S1Q3T3 + Tachy)': {
    overrideHr: 118,
    overrideAxisLabel: 'Right Axis Deviation (+90° to +180°)',
    perLeadOverrides: {
      I: { sScale: 2.5, abnormal: true, findingEn: 'Deep S in Lead I (S1)', findingAr: 'S عميقة في I' },
      III: { qDepthMm: 3.2, tScale: -1.7, abnormal: true, findingEn: 'Q3 + inverted T3', findingAr: 'Q3 مع انقلاب T3' },
      V1: { tScale: -1.4, abnormal: true, findingEn: 'RV strain T-inversion', findingAr: 'إجهاد بطين أيمن' },
      V2: { tScale: -1.3, abnormal: true },
      V3: { tScale: -1.2, abnormal: true }
    }
  },
  'Ventricular Paced Rhythm (VVI Pacemaker)': {
    overrideHr: 70,
    overridePrMs: 0,
    overrideQrsMs: 160,
    pacerSpike: true,
    perLeadOverrides: {
      I: { pPresent: false, pacerSpike: true },
      II: { pPresent: false, pacerSpike: true, abnormal: true, findingEn: 'Vertical pacing spikes before every QRS', findingAr: 'أشواك تحفيز عمودية قبل كل مركب QRS' },
      III: { pPresent: false, pacerSpike: true },
      aVR: { pPresent: false, pacerSpike: true },
      aVL: { pPresent: false, pacerSpike: true },
      aVF: { pPresent: false, pacerSpike: true },
      V1: { sScale: 1.4, pPresent: false, pacerSpike: true, abnormal: true, findingEn: 'Pacing spike + wide LBBB-like QS', findingAr: 'شوكة تحفيز + مركب عريض يشبه LBBB' },
      V2: { pPresent: false, pacerSpike: true },
      V3: { pPresent: false, pacerSpike: true },
      V4: { pPresent: false, pacerSpike: true },
      V5: { pPresent: false, pacerSpike: true },
      V6: { rScale: 1.2, pPresent: false, pacerSpike: true, abnormal: true }
    }
  },
  'Hypothermia — Osborn (J) Waves & Bradycardia': {
    overrideHr: 42,
    perLeadOverrides: {
      V3: { stMm: 2.0, tScale: 1.2, abnormal: true, findingEn: 'Osborn (J) wave elevation', findingAr: 'موجة أوزبورن (J)' },
      V4: { stMm: 2.2, tScale: 1.2, abnormal: true, findingEn: 'Osborn (J) wave elevation', findingAr: 'موجة أوزبورن (J)' },
      V5: { stMm: 1.8, tScale: 1.1, abnormal: true, findingEn: 'Osborn (J) wave', findingAr: 'موجة أوزبورن (J)' },
      II: { stMm: 1.4, abnormal: true }
    }
  },
  'Old Anterior MI (Pathological Q Waves)': {
    perLeadOverrides: {
      V1: { stMm: 0, qDepthMm: 4.0, rScale: 0.25, tScale: -0.6, abnormal: true, findingEn: 'Pathological Q + isoelectric ST', findingAr: 'موجة Q مرضية مع ST مستقر' },
      V2: { stMm: 0, qDepthMm: 4.8, rScale: 0.25, tScale: -0.8, abnormal: true, findingEn: 'Pathological Q + isoelectric ST', findingAr: 'موجة Q مرضية مع ST مستقر' },
      V3: { stMm: 0, qDepthMm: 4.5, rScale: 0.3, tScale: -0.8, abnormal: true, findingEn: 'Pathological Q + isoelectric ST', findingAr: 'موجة Q مرضية مع ST مستقر' },
      V4: { stMm: 0, qDepthMm: 3.4, rScale: 0.4, abnormal: true, findingEn: 'Pathological Q wave', findingAr: 'موجة Q مرضية' },
      II: { stMm: 0, abnormal: false },
      III: { stMm: 0, abnormal: false },
      aVF: { stMm: 0, abnormal: false }
    }
  },
  'OSCE Final Trap: Pseudonormalization / Sine Wave': {
    overrideHr: 110,
    overrideQrsMs: 175,
    perLeadOverrides: {
      V2: { tScale: 2.6, pPresent: false, abnormal: true, findingEn: 'Extreme QRS widening (hyperkalemia mimic)', findingAr: 'اتساع شديد لـ QRS يحاكي VTach' },
      V3: { tScale: 2.6, pPresent: false, abnormal: true }
    }
  }
};

export const TOP_100_ECG_CASES: Top100EcgCase[] = RAW_100_CASES.map((row, idx) => {
  const phys = ATLAS_PROXY_MORPHOLOGY[row[3]];
  const resolvedHr = typeof row[10] === 'number' ? row[10] : phys?.overrideHr;
  return {
    id: `ECG-${String(idx + 1).padStart(3, '0')}`,
    caseNumber: idx + 1,
    trackId: row[0],
    conditionId: row[1],
    seed: 10000 + (idx + 1) * 7919,
    difficulty: row[2],
    titleEn: row[3],
    titleAr: row[4],
    patientInfo: row[5],
    clinicalPearlEn: row[6],
    clinicalPearlAr: row[7],
    actionTag: row[8],
    paperSpeedMmPerSec: row[9] ?? 25,
    ...(typeof resolvedHr === 'number' ? { overrideHr: resolvedHr } : {}),
    ...(typeof phys?.overridePrMs === 'number' ? { overridePrMs: phys.overridePrMs } : {}),
    ...(typeof phys?.overrideQrsMs === 'number' ? { overrideQrsMs: phys.overrideQrsMs } : {}),
    ...(phys?.overrideAxisLabel ? { overrideAxisLabel: phys.overrideAxisLabel } : {}),
    ...(typeof phys?.overrideQtcMs === 'number' ? { overrideQtcMs: phys.overrideQtcMs } : {}),
    ...(phys?.pacerSpike ? { pacerSpike: true } : {}),
    ...(phys?.multifocalP ? { multifocalP: true } : {}),
    ...(phys?.perLeadOverrides ? { perLeadOverrides: phys.perLeadOverrides } : {})
  };
});

const ATLAS_PROGRESS_KEY = 'umedt_top100_progress_v1';

export interface EcgCaseSpacedStats {
  attempts: number;
  correct: number;
  streak: number;
  intervalDays: number;
  lastReviewedAt: string;
  nextReviewAt: string;
}

export interface Top100ProgressState {
  masteredIds: string[];
  missedIds: string[];
  caseStats?: Record<string, EcgCaseSpacedStats>;
}

const SM2_INTERVALS_DAYS = [1, 3, 7, 14, 30];

export function computeNextSpacedStats(
  prev: EcgCaseSpacedStats | undefined,
  passed: boolean,
  nowMs: number = Date.now()
): EcgCaseSpacedStats {
  const attempts = (prev?.attempts ?? 0) + 1;
  const correct = (prev?.correct ?? 0) + (passed ? 1 : 0);
  const streak = passed ? (prev?.streak ?? 0) + 1 : 0;
  const intervalDays = passed
    ? SM2_INTERVALS_DAYS[Math.min(streak - 1, SM2_INTERVALS_DAYS.length - 1)]
    : 0;
  const nowIso = new Date(nowMs).toISOString();
  const nextMs = passed ? nowMs + intervalDays * 86_400_000 : nowMs;
  return {
    attempts,
    correct,
    streak,
    intervalDays,
    lastReviewedAt: nowIso,
    nextReviewAt: new Date(nextMs).toISOString()
  };
}

export function getDueAtlasCases(
  progress: Top100ProgressState,
  nowMs: number = Date.now()
): Top100EcgCase[] {
  const missedSet = new Set(progress.missedIds);
  const stats = progress.caseStats || {};
  return TOP_100_ECG_CASES.filter((c) => {
    if (missedSet.has(c.id)) return true;
    const st = stats[c.id];
    if (!st) return false;
    const dueMs = Date.parse(st.nextReviewAt);
    return Number.isFinite(dueMs) && dueMs <= nowMs;
  });
}

export function getStudentAccuracyStats(progress: Top100ProgressState): {
  totalAttempts: number;
  totalCorrect: number;
  accuracyPct: number | null;
  dueCount: number;
} {
  const stats = Object.values(progress.caseStats || {});
  const totalAttempts = stats.reduce((s, x) => s + (x.attempts || 0), 0);
  const totalCorrect = stats.reduce((s, x) => s + (x.correct || 0), 0);
  const accuracyPct = totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 100) : null;
  return {
    totalAttempts,
    totalCorrect,
    accuracyPct,
    dueCount: getDueAtlasCases(progress).length
  };
}

export function loadTop100Progress(): Top100ProgressState {
  try {
    const raw = window.localStorage.getItem(ATLAS_PROGRESS_KEY);
    if (!raw) return { masteredIds: [], missedIds: [], caseStats: {} };
    const parsed = JSON.parse(raw) as Partial<Top100ProgressState>;
    return {
      masteredIds: Array.isArray(parsed.masteredIds) ? parsed.masteredIds : [],
      missedIds: Array.isArray(parsed.missedIds) ? parsed.missedIds : [],
      caseStats: parsed.caseStats && typeof parsed.caseStats === 'object' ? parsed.caseStats : {}
    };
  } catch {
    return { masteredIds: [], missedIds: [], caseStats: {} };
  }
}

export function recordTop100Outcome(caseId: string, passed: boolean): Top100ProgressState {
  const cur = loadTop100Progress();
  const mastered = new Set(cur.masteredIds);
  const missed = new Set(cur.missedIds);
  if (passed) {
    mastered.add(caseId);
    missed.delete(caseId);
  } else {
    missed.add(caseId);
  }
  const nextStats: Record<string, EcgCaseSpacedStats> = {
    ...(cur.caseStats || {}),
    [caseId]: computeNextSpacedStats(cur.caseStats?.[caseId], passed)
  };
  const next: Top100ProgressState = {
    masteredIds: Array.from(mastered),
    missedIds: Array.from(missed),
    caseStats: nextStats
  };
  try {
    window.localStorage.setItem(ATLAS_PROGRESS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}

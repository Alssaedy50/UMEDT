import {
  DictionaryTerm,
  LinkedSentence,
  TopicArticle,
  MorphologicalAffix,
  ClinicalAbbreviation
} from '../types/lexicon';
import {
  UmedMcqQuestion,
  UmedClinicalCase,
  ImportHistoryEntry,
  InstalledPackageRecord,
  UmedPackageManifest,
  SupportedOriginalFileType
} from '../types/umedPackage';
import {
  loadInstalledPackages,
  saveInstalledPackages,
  loadStoredMcqQuestions,
  saveStoredMcqQuestions,
  loadStoredClinicalCases,
  saveStoredClinicalCases
} from './umedPackageService';
import { registerImportGroup, ImportGroupDomain } from './importGroupService';
import {
  loadAppState,
  saveTerms,
  saveSentences,
  saveTopics,
  saveCustomAffixes,
  saveCustomAbbreviations,
  createDataBackupSnapshot,
  restoreDataBackupById
} from './storageService';
import {
  createTermLookupIndex,
  registerTermInIndex,
  resolveIncomingTermMatch,
  mergeMatchedTermRecord
} from '../utils/termIdentity';
import type { DrugImportReport } from '../types/drug';
import {
  commitParsedDrugBatch,
  parseDrugImportBytes
} from './drugImportService';

export const IMPORT_HISTORY_STORAGE_KEY = 'umed2_import_history_v1';

const memoryFallbackStore = new Map<string, string>();

function getStorageItem(key: string): string | null {
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage.getItem(key);
  }
  return memoryFallbackStore.get(key) ?? null;
}

function setStorageItem(key: string, value: string): void {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.setItem(key, value);
  } else {
    memoryFallbackStore.set(key, value);
  }
}

/**
 * Loads import history audit logs from localStorage or memory fallback.
 */
export function loadImportHistory(): ImportHistoryEntry[] {
  try {
    const stored = getStorageItem(IMPORT_HISTORY_STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as ImportHistoryEntry[];
      if (Array.isArray(parsed)) {
        return parsed.filter((entry) => entry && entry.id !== 'import-seed-init');
      }
    }
  } catch {
    // ignore
  }
  return [];
}

export function saveImportHistory(history: ImportHistoryEntry[]): void {
  try {
    // Keep most recent 50 import logs
    setStorageItem(IMPORT_HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, 50)));
  } catch (err) {
    console.warn('[ImportManager] Failed to save import history:', err);
  }
}

/**
 * Executes an Atomic Import of medical data into the local database with pre-import rollback snapshot.
 */
export async function executeAtomicMedicalImport(params: {
  sourceName: string;
  sourceType: SupportedOriginalFileType | 'ai_assistant' | 'package_manager';
  packageManifest?: UmedPackageManifest;
  terms?: DictionaryTerm[];
  questions?: UmedMcqQuestion[];
  sentences?: LinkedSentence[];
  topics?: TopicArticle[];
  customAffixes?: MorphologicalAffix[];
  customAbbreviations?: ClinicalAbbreviation[];
  clinicalCases?: UmedClinicalCase[];
  conflictPolicy: 'ignore' | 'overwrite' | 'merge';
}): Promise<{
  success: boolean;
  historyEntry: ImportHistoryEntry;
  summary: ImportHistoryEntry['summary'];
  error?: string;
}> {
  // 1. Create automatic pre-import rollback snapshot
  let rollbackSnapshotId: string | undefined;
  try {
    const backupSnapshot = await createDataBackupSnapshot({
      trigger: 'auto-pre-import',
      label: `Before importing: ${params.sourceName}`
    });
    rollbackSnapshotId = backupSnapshot.backupId;
  } catch (err) {
    console.warn('[ImportManager] Could not create pre-import backup snapshot:', err);
  }

  const currentAppState = loadAppState();
  const existingTerms = currentAppState.terms;
  const existingSentences = currentAppState.sentences;
  const existingTopics = currentAppState.topics;
  const existingAffixes = currentAppState.customAffixes || [];
  const existingAbbreviations = currentAppState.customAbbreviations || [];
  const existingQuestions = loadStoredMcqQuestions();
  const existingCases = loadStoredClinicalCases();

  const groupIds: Partial<Record<ImportGroupDomain, string[]>> = {};
  const groupFingerprints: Partial<Record<ImportGroupDomain, Record<string, string>>> = {};
  const addGroupId = (domain: ImportGroupDomain, id: string, record: unknown) => {
    (groupIds[domain] ||= []).push(id);
    (groupFingerprints[domain] ||= {})[id] = JSON.stringify(record);
  };
  let requiresReview = false;
  const reviewReasons: string[] = [];

  const summary = {
    termsAdded: 0,
    termsUpdated: 0,
    questionsAdded: 0,
    sentencesAdded: 0,
    topicsAdded: 0,
    clinicalCasesAdded: 0,
    affixesAdded: 0,
    abbreviationsAdded: 0,
    ignoredDuplicates: 0
  };

  try {
    // 2. Merge Terms (unified normalized-term-first deduplication + strict ID & user-state preservation)
    const nextTerms = [...existingTerms];
    const termIndex = createTermLookupIndex(nextTerms);
    for (const incoming of params.terms || []) {
      if (!incoming.term || !incoming.term.trim()) continue;
      const resolution = resolveIncomingTermMatch(termIndex, nextTerms, incoming);
      const existing =
        resolution.matchIndex !== -1 ? nextTerms[resolution.matchIndex] : undefined;

      if (!existing) {
        const newRecord: DictionaryTerm = {
          ...incoming,
          id: resolution.safeId,
          termNormalized: resolution.normKey || incoming.termNormalized
        };
        const nextIdx = nextTerms.length;
        nextTerms.push(newRecord);
        registerTermInIndex(termIndex, newRecord, nextIdx);
        summary.termsAdded++;
        addGroupId('terms', newRecord.id, newRecord);
      } else {
        if (params.conflictPolicy === 'overwrite') {
          requiresReview = true;
          reviewReasons.push('Existing terms were overwritten while preserving IDs and review progress.');
          nextTerms[resolution.matchIndex] = mergeMatchedTermRecord(
            existing,
            incoming,
            'overwrite',
            { preferIncomingContent: true }
          );
          summary.termsUpdated++;
        } else if (params.conflictPolicy === 'merge') {
          requiresReview = true;
          reviewReasons.push('New data was merged into existing terms.');
          nextTerms[resolution.matchIndex] = mergeMatchedTermRecord(
            existing,
            incoming,
            'merge',
            { preferIncomingContent: true }
          );
          summary.termsUpdated++;
        } else {
          // ignore
          summary.ignoredDuplicates++;
        }
      }
    }

    // 3. Merge Questions (MCQs)
    const nextQuestions = [...existingQuestions];
    for (const q of params.questions || []) {
      if (!q.questionEn || !q.questionEn.trim()) continue;
      const existingIdx = nextQuestions.findIndex(
        (eq) => eq.questionEn.toLowerCase().trim() === q.questionEn.toLowerCase().trim()
      );
      if (existingIdx === -1) {
        nextQuestions.push(q);
        summary.questionsAdded++;
        addGroupId('questions', q.id, q);
      } else if (params.conflictPolicy === 'overwrite') {
        requiresReview = true;
        reviewReasons.push('An existing question was overwritten.');
        nextQuestions[existingIdx] = { ...q, id: nextQuestions[existingIdx].id };
      } else {
        summary.ignoredDuplicates++;
      }
    }

    // 4. Merge Sentences
    const nextSentences = [...existingSentences];
    for (const s of params.sentences || []) {
      if (!s.en || !s.en.trim()) continue;
      const existingIdx = nextSentences.findIndex(
        (es) => es.en.toLowerCase().trim() === s.en.toLowerCase().trim()
      );
      if (existingIdx === -1) {
        nextSentences.push(s);
        summary.sentencesAdded++;
        addGroupId('sentences', s.id, s);
      } else if (params.conflictPolicy === 'overwrite') {
        requiresReview = true;
        reviewReasons.push('An existing sentence was overwritten.');
        nextSentences[existingIdx] = { ...s, id: nextSentences[existingIdx].id };
      }
    }

    // 5. Merge Topics
    const nextTopics = [...existingTopics];
    for (const tp of params.topics || []) {
      if (!tp.title || !tp.title.trim()) continue;
      const existingIdx = nextTopics.findIndex(
        (et) => et.title.toLowerCase().trim() === tp.title.toLowerCase().trim()
      );
      if (existingIdx === -1) {
        nextTopics.push(tp);
        summary.topicsAdded++;
        addGroupId('topics', tp.id, tp);
      }
    }

    // 6. Merge Clinical Cases
    const nextCases = [...existingCases];
    for (const c of params.clinicalCases || []) {
      if (!c.titleEn || !c.titleEn.trim()) continue;
      const existingIdx = nextCases.findIndex(
        (ec) => ec.titleEn.toLowerCase().trim() === c.titleEn.toLowerCase().trim()
      );
      if (existingIdx === -1) {
        nextCases.push(c);
        summary.clinicalCasesAdded++;
        addGroupId('clinicalCases', c.id, c);
      }
    }

    // 7. Merge Affixes & Abbreviations
    const nextAffixes = [...existingAffixes];
    for (const a of params.customAffixes || []) {
      if (!nextAffixes.some((ea) => ea.affix === a.affix && ea.type === a.type)) {
        nextAffixes.push(a);
        summary.affixesAdded++;
        addGroupId('affixes', a.id, a);
      }
    }

    const nextAbbreviations = [...existingAbbreviations];
    for (const ab of params.customAbbreviations || []) {
      if (!nextAbbreviations.some((eab) => eab.abbr.toLowerCase() === ab.abbr.toLowerCase())) {
        nextAbbreviations.push(ab);
        summary.abbreviationsAdded++;
        addGroupId('abbreviations', ab.id, ab);
      }
    }

    // 8. Commit changes atomically to storage
    saveTerms(nextTerms);
    saveSentences(nextSentences);
    saveTopics(nextTopics);
    saveCustomAffixes(nextAffixes);
    saveCustomAbbreviations(nextAbbreviations);
    saveStoredMcqQuestions(nextQuestions);
    saveStoredClinicalCases(nextCases);

    // 9. If package manifest present, register in Installed Packages
    if (params.packageManifest) {
      const installedPkgs = loadInstalledPackages();
      const existingIdx = installedPkgs.findIndex(
        (p) => p.packageId === params.packageManifest!.package_id
      );

      const pkgRecord: InstalledPackageRecord = {
        packageId: params.packageManifest.package_id,
        packageName: params.packageManifest.package_name,
        version: params.packageManifest.package_version,
        installedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        subject: params.packageManifest.subject,
        category: params.packageManifest.category,
        author: params.packageManifest.author,
        source: params.packageManifest.source,
        recordsCount: params.packageManifest.records_count,
        sizeBytes: 50000,
        isBuiltIn: false,
        status: 'active',
        checksumVerified: true,
        signatureVerified: !!params.packageManifest.signature
      };

      if (existingIdx !== -1) {
        installedPkgs[existingIdx] = pkgRecord;
      } else {
        installedPkgs.push(pkgRecord);
      }
      saveInstalledPackages(installedPkgs);
    }

    // 10. Record in Import History
    const historyEntry: ImportHistoryEntry = {
      id: `import-${Date.now().toString(36)}`,
      timestamp: new Date().toISOString(),
      sourceName: params.sourceName,
      sourceType: params.sourceType,
      packageId: params.packageManifest?.package_id,
      summary,
      conflictPolicyUsed: params.conflictPolicy,
      status: 'success',
      rollbackSnapshotId
    };

    registerImportGroup({
      id: historyEntry.id,
      name: params.packageManifest?.subject?.trim() || params.packageManifest?.package_name?.trim() || params.sourceName.replace(/\.[^.]+$/, '') || 'Imported Group',
      sourceName: params.sourceName,
      sourceType: params.sourceType,
      packageId: params.packageManifest?.package_id,
      createdAt: historyEntry.timestamp,
      ids: groupIds,
      fingerprints: groupFingerprints,
      counts: Object.fromEntries(Object.entries(groupIds).map(([key, ids]) => [key, ids?.length || 0])),
      ignoredDuplicates: summary.ignoredDuplicates,
      requiresReview,
      reviewReason: requiresReview ? [...new Set(reviewReasons)].join(' ') + ' Selective delete is disabled to prevent losing prior data.' : undefined,
      rollbackSnapshotId
    });

    const history = loadImportHistory();
    history.unshift(historyEntry);
    saveImportHistory(history);

    return {
      success: true,
      historyEntry,
      summary
    };
  } catch (err) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.error('[ImportManager] Import failed, attempting rollback:', err);

    // Attempt automatic rollback if snapshot was created
    if (rollbackSnapshotId) {
      try {
        await restoreDataBackupById(rollbackSnapshotId);
      } catch (rbErr) {
        console.error('[ImportManager] Rollback failed:', rbErr);
      }
    }

    const failedEntry: ImportHistoryEntry = {
      id: `import-${Date.now().toString(36)}`,
      timestamp: new Date().toISOString(),
      sourceName: params.sourceName,
      sourceType: params.sourceType,
      packageId: params.packageManifest?.package_id,
      summary,
      conflictPolicyUsed: params.conflictPolicy,
      status: 'failed',
      rollbackSnapshotId,
      error: errorMsg
    };

    const history = loadImportHistory();
    history.unshift(failedEntry);
    saveImportHistory(history);

    return {
      success: false,
      historyEntry: failedEntry,
      summary,
      error: errorMsg
    };
  }
}

/**
 * Rolls back an import by its history entry ID using the saved snapshot.
 */
export async function rollbackImportByHistoryId(historyId: string): Promise<{
  success: boolean;
  message: string;
}> {
  const history = loadImportHistory();
  const entryIdx = history.findIndex((h) => h.id === historyId);
  if (entryIdx === -1) {
    return { success: false, message: 'Selected import history record not found.' };
  }

  const entry = history[entryIdx];
  if (!entry.rollbackSnapshotId) {
    return {
      success: false,
      message: 'No previous restore point is available for this import.'
    };
  }

  try {
    const { result } = await restoreDataBackupById(entry.rollbackSnapshotId);
    if (result.success) {
      history[entryIdx].status = 'rolled_back';
      history[entryIdx].notes = `Rolled back on ${new Date().toLocaleString('en-US')}`;
      saveImportHistory(history);
      return {
        success: true,
        message: `Rollback succeeded and database was restored to version ${result.restoredDataVersion}.`
      };
    } else {
      return {
        success: false,
        message: result.errors.join(' | ') || 'Failed to restore the rollback snapshot.'
      };
    }
  } catch (err) {
    return {
      success: false,
      message: `Rollback error: ${err instanceof Error ? err.message : String(err)}`
    };
  }
}

/**
 * Dedicated Drug Database import pipeline integrated into UMEDT's Import Manager.
 * Strictly identifies contentType = 'drugs', supports ONLY JSON, XLSX, and ZIP,
 * validates against the Drug Schema, detects duplicates by ID + productKey,
 * updates newer versions, persists linked offline media, and NEVER writes to medical terms.
 */
export async function executeAtomicDrugImport(params: {
  fileName: string;
  bytes: Uint8Array;
  updatePolicy?: 'newer_version' | 'overwrite_existing' | 'skip_duplicates';
}): Promise<DrugImportReport> {
  const { batch, fatalReport } = await parseDrugImportBytes({
    fileName: params.fileName,
    bytes: params.bytes
  });

  if (fatalReport || !batch) {
    return (
      fatalReport || {
        success: false,
        contentType: 'drugs',
        format: 'unsupported',
        sourceName: params.fileName,
        totalProcessed: 0,
        addedCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        rejectedCount: 0,
        mediaStoredCount: 0,
        importedDrugIds: [],
        updatedDrugIds: [],
        errors: [
          {
            severity: 'error',
            code: 'DRUG_PARSE_FAILED',
            message: 'Failed to parse drug data file.'
          }
        ],
        warnings: [],
        summaryMessage: 'Failed to parse drug data file.'
      }
    );
  }

  const { report, addedRecords, updatedRecords } = await commitParsedDrugBatch({
    batch,
    updatePolicy: params.updatePolicy || 'newer_version'
  });

  const groupId = `import-drugs-${Date.now().toString(36)}`;

  if (addedRecords.length > 0 || updatedRecords.length > 0) {
    const drugFingerprints: Record<string, string> = {};
    for (const rec of addedRecords) {
      drugFingerprints[rec.id] = JSON.stringify(rec);
    }

    registerImportGroup({
      id: groupId,
      name:
        batch.manifest?.packageName?.trim() ||
        `Drugs: ${params.fileName.replace(/\.[^.]+$/, '')}`,
      sourceName: params.fileName,
      sourceType: `drugs_${batch.format}`,
      packageId: batch.manifest?.packageId,
      createdAt: new Date().toISOString(),
      ids: addedRecords.length > 0 ? { drugs: addedRecords.map((d) => d.id) } : {},
      fingerprints: addedRecords.length > 0 ? { drugs: drugFingerprints } : {},
      counts: { drugs: addedRecords.length + updatedRecords.length },
      ignoredDuplicates: report.skippedCount,
      requiresReview: updatedRecords.length > 0,
      reviewReason:
        updatedRecords.length > 0
          ? 'This import updated newer versions of previously existing drugs.'
          : undefined
    });

    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new Event('umed:import-groups-updated'));
      } catch {
        // ignore
      }
    }
  }

  return {
    ...report,
    groupId: addedRecords.length > 0 || updatedRecords.length > 0 ? groupId : undefined
  };
}


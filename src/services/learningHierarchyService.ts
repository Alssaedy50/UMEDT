import {
  TopicArticle,
  TopicSection,
  TopicImageItem,
  TopicLinkItem,
  TopicAttachmentItem,
  MedicalBlock,
  MedicalSubject,
  TopicContentBlock,
  RecentLearningItem,
  StudiedTermLogEntry,
  AcademicBookResource,
  AcademicExamPackage,
  MediaAssetRecord,
  UserStudyNoteRecord
} from '../types/lexicon';
import {
  detectExternalMediaKind,
  normalizeMediaMimeType
} from './mediaStorageService';

export const LEARNING_STORAGE_KEYS = {
  BLOCKS: 'dictengine_umd_blocks_v2',
  SUBJECTS: 'dictengine_umd_subjects_v2',
  QUIZ_QUESTIONS: 'dictengine_umd_quiz_questions_v2',
  QUIZ_ATTEMPTS: 'dictengine_umd_quiz_attempts_v2',
  RECENT_LEARNING: 'dictengine_umd_recent_learning_v2',
  STUDIED_TERMS_LOG: 'dictengine_umd_studied_terms_log_v2',
  BOOKS: 'dictengine_umd_books_v2',
  EXAMS: 'dictengine_umd_exams_v2',
  MEDIA_ASSETS: 'dictengine_umd_media_assets_v1',
  USER_NOTES: 'dictengine_umd_user_notes_v1'
} as const;

export const INITIAL_MEDICAL_BLOCKS: MedicalBlock[] = [];

export const INITIAL_MEDICAL_SUBJECTS: MedicalSubject[] = [];


/**
 * Builds a lookup from remote/custom subjects to their parent blocks.
 * Academic records are intentionally not bundled in this application repository.
 */
function buildSubjectBlockLookup(subjects?: MedicalSubject[]): Map<string, string> {
  const lookup = new Map<string, string>();
  if (!Array.isArray(subjects)) return lookup;

  for (const subject of subjects) {
    const subjectId = typeof subject?.id === 'string' ? subject.id.trim() : '';
    const blockId = typeof subject?.blockId === 'string' ? subject.blockId.trim() : '';
    if (subjectId && blockId) lookup.set(subjectId, blockId);
  }
  return lookup;
}

/**
 * Curated academic titles are supplied by UMEDT-DATA, not bundled with the app.
 * Keep an empty typed lookup for backward-compatible enrichment logic.
 */
const CURATED_TOPIC_ENGLISH_TITLES: Record<string, { titleEn?: string; titleAr?: string }> = {};

interface UmedNativeHierarchyBridge {
  resolveEffectiveTopicHierarchyNative?: (topicJson: string, availableSubjectsJson: string) => string;
  splitBilingualHeadingNative?: (rawHeading: string) => string;
  normalizeAcademicBookResourceNative?: (rawJson: string) => string;
  normalizeAcademicExamPackageNative?: (rawJson: string) => string;
  normalizeMediaAssetRecordNative?: (rawJson: string) => string;
}

function getNativeHierarchyBridge(): UmedNativeHierarchyBridge | null {
  // Intentionally disabled on hot UI/loop paths to avoid synchronous JSON-over-JNI freezes
  // on Android WebView; native Kotlin engines remain available for native-side callers.
  return null;
}

export function resolveEffectiveTopicHierarchy(
  topic: TopicArticle,
  availableSubjects?: MedicalSubject[]
): { blockId: string; subjectId: string } {
  try {
    const bridge = getNativeHierarchyBridge();
    if (typeof bridge?.resolveEffectiveTopicHierarchyNative === 'function') {
      const parsed = JSON.parse(
        bridge.resolveEffectiveTopicHierarchyNative(
          JSON.stringify(topic || {}),
          JSON.stringify(availableSubjects || [])
        )
      );
      if (parsed && typeof parsed.blockId === 'string' && typeof parsed.subjectId === 'string') {
        return { blockId: parsed.blockId, subjectId: parsed.subjectId };
      }
    }
  } catch {
    // fall back to JS implementation
  }
  const subjectBlockMap = buildSubjectBlockLookup(availableSubjects);
  const rawSubjectId = (topic.subjectId || '').trim();
  const rawBlockId = (topic.blockId || '').trim();
  const healedBlockId =
    rawBlockId || (rawSubjectId ? subjectBlockMap.get(rawSubjectId) || '' : '');
  return {
    blockId: healedBlockId,
    subjectId: rawSubjectId
  };
}

function inferBlockAndSubjectForTopic(
  topic: TopicArticle,
  availableBlocks?: MedicalBlock[],
  availableSubjects?: MedicalSubject[]
): {
  blockId: string;
  subjectId: string;
} {
  const activeBlockIds = new Set([
    ...INITIAL_MEDICAL_BLOCKS.map((b) => b.id),
    ...loadMedicalBlocks().map((b) => b.id),
    ...(Array.isArray(availableBlocks) ? availableBlocks.map((b) => b.id) : [])
  ]);
  const subjectBlockMap = buildSubjectBlockLookup(availableSubjects);

  const explicitBlockId = typeof topic.blockId === 'string' ? topic.blockId.trim() : '';
  const explicitSubjectId = typeof topic.subjectId === 'string' ? topic.subjectId.trim() : '';

  if (topic.blockId !== undefined && topic.subjectId !== undefined) {
    // Preserve non-empty remote/custom blockId even before local download,
    // and auto-heal empty blockId from its parent Subject when available.
    const healedFromSubject = explicitSubjectId
      ? subjectBlockMap.get(explicitSubjectId) || ''
      : '';
    return {
      blockId: explicitBlockId || healedFromSubject,
      subjectId: explicitSubjectId
    };
  }

  if (explicitSubjectId && subjectBlockMap.has(explicitSubjectId)) {
    return {
      blockId: explicitBlockId || subjectBlockMap.get(explicitSubjectId) || '',
      subjectId: explicitSubjectId
    };
  }

  const idLower = topic.id.toLowerCase();
  const titleCombined = `${topic.title} ${topic.subtitle || ''} ${topic.author || ''}`.toLowerCase();

  let inferredBlock = 'block-informatics';
  let inferredSubj = 'subj-medical-ai';

  if (idLower.startsWith('topic-heme') || titleCombined.includes('hematology') || titleCombined.includes('anemia') || titleCombined.includes('leukemia')) {
    inferredBlock = 'block-hematology';
    inferredSubj = 'subj-hematology';
  } else if (idLower.startsWith('pt-parasito') || titleCombined.includes('parasitol') || titleCombined.includes('helminth') || titleCombined.includes('nematode') || titleCombined.includes('cestode') || titleCombined.includes('trematode')) {
    inferredBlock = 'block-infectious';
    inferredSubj = 'subj-parasitology';
  } else if (topic.category === 'Medical') {
    inferredBlock = 'block-clinical-medicine';
    inferredSubj = 'subj-cardiology';
  }

  return {
    blockId:
      explicitBlockId ||
      (activeBlockIds.has(inferredBlock) ? inferredBlock : ''),
    subjectId: explicitSubjectId || inferredSubj
  };
}

function splitBilingualHeading(rawHeading?: string): { headingEn: string; headingAr: string } {
  try {
    const bridge = getNativeHierarchyBridge();
    if (typeof bridge?.splitBilingualHeadingNative === 'function') {
      const parsed = JSON.parse(bridge.splitBilingualHeadingNative(String(rawHeading || '')));
      if (parsed && typeof parsed.headingEn === 'string' && typeof parsed.headingAr === 'string') {
        return { headingEn: parsed.headingEn, headingAr: parsed.headingAr };
      }
    }
  } catch {
    // fall back to JS implementation
  }
  const clean = (rawHeading || '').trim();
  if (!clean) {
    return { headingEn: 'Section Overview', headingAr: 'Section Overview' };
  }
  if (clean.includes('—')) {
    const [left, right] = clean.split('—').map((s) => s.trim());
    const leftHasLatin = /[A-Za-z]/.test(left);
    const rightHasArabic = /[\u0600-\u06FF]/.test(right);
    if (leftHasLatin && rightHasArabic) {
      return { headingEn: left, headingAr: right };
    }
    if (/[\u0600-\u06FF]/.test(left) && /[A-Za-z]/.test(right)) {
      return { headingEn: right, headingAr: left };
    }
  }
  const hasArabic = /[\u0600-\u06FF]/.test(clean);
  const hasEnglish = /[A-Za-z]{3,}/.test(clean);
  if (hasEnglish && !hasArabic) {
    return { headingEn: clean, headingAr: clean };
  }
  if (hasArabic && !hasEnglish) {
    return { headingEn: clean, headingAr: clean };
  }
  return { headingEn: clean, headingAr: clean };
}

/**
 * Builds contextual inline ContentBlocks for a topic so images, links, notes, and attachments
 * appear in their relevant section during reading/editing rather than all dumped at the bottom.
 */
export function buildContextualContentBlocksForTopic(topic: TopicArticle): TopicSection[] {
  const sections = topic.sections || [];
  if (sections.length === 0) return [];

  // Check if all sections already have explicit contentBlocks
  const alreadyPopulated = sections.every(
    (s) => Array.isArray(s.contentBlocks) && s.contentBlocks.length > 0
  );
  if (alreadyPopulated) {
    return sections.map((s) => {
      const { headingEn, headingAr } = splitBilingualHeading(s.heading);
      return {
        ...s,
        headingEn: s.headingEn || headingEn,
        headingAr: s.headingAr || headingAr
      };
    });
  }

  // Match topic-level images to their most relevant section by keyword or distribute evenly
  const usedImageIds = new Set<string>();
  const imagesBySectionIndex = new Map<number, TopicImageItem[]>();

  for (const img of topic.images || []) {
    const capLower = (img.caption || '').toLowerCase();
    let bestSecIdx = -1;
    let bestScore = 0;

    sections.forEach((sec, idx) => {
      const secText = `${sec.heading || ''} ${(sec.paragraphs || []).join(' ')}`.toLowerCase();
      const keywords = capLower
        .split(/[^a-z0-9\u0600-\u06FF]+/)
        .filter((w) => w.length >= 4);
      let score = 0;
      for (const kw of keywords) {
        if (secText.includes(kw)) score += 1;
      }
      if (score > bestScore) {
        bestScore = score;
        bestSecIdx = idx;
      }
    });

    if (bestSecIdx === -1) {
      bestSecIdx = Math.min(sections.length - 1, usedImageIds.size % sections.length);
    }
    const current = imagesBySectionIndex.get(bestSecIdx) || [];
    current.push(img);
    imagesBySectionIndex.set(bestSecIdx, current);
    usedImageIds.add(img.id);
  }

  return sections.map((sec, secIdx) => {
    const { headingEn, headingAr } = splitBilingualHeading(sec.heading);
    if (Array.isArray(sec.contentBlocks) && sec.contentBlocks.length > 0) {
      return {
        ...sec,
        headingEn: sec.headingEn || headingEn,
        headingAr: sec.headingAr || headingAr
      };
    }

    const blocks: TopicContentBlock[] = [];
    let orderCounter = 1;

    for (const para of sec.paragraphs || []) {
      const trimmed = para.trim();
      if (!trimmed) continue;

      const isHighYieldNote =
        /^(Remember:|Important trap:|MCQ trap:|Exam clues:|High-yield|تمييز مهم:|لا تخلط بين|ملاحظة هامة)/i.test(
          trimmed
        ) ||
        (sec.heading || '').toLowerCase().includes('exam') ||
        (sec.heading || '').includes('امتحانية');

      if (isHighYieldNote) {
        blocks.push({
          id: `${sec.id}-blk-${orderCounter}`,
          type: 'clinical_note',
          order: orderCounter++,
          titleEn: 'High-Yield Clinical & Exam Correlation',
          titleAr: 'High-Yield Clinical & Exam Correlation',
          text: trimmed,
          noteSeverity: 'high-yield'
        });
      } else {
        blocks.push({
          id: `${sec.id}-blk-${orderCounter}`,
          type: 'paragraph',
          order: orderCounter++,
          text: trimmed
        });
      }
    }

    // Insert matched inline images right inside this section
    const sectionImages = imagesBySectionIndex.get(secIdx) || [];
    for (const img of sectionImages) {
      blocks.push({
        id: `${sec.id}-img-${img.id}`,
        type: 'image',
        order: orderCounter++,
        mediaUrl: img.mediaIdbKey && !img.url ? `idb://${img.mediaIdbKey}` : img.url,
        externalUrl:
          img.externalUrl ||
          (/^https?:\/\//i.test(img.url || '') ? img.url : undefined),
        mediaIdbKey: img.mediaIdbKey,
        mediaFileName: img.fileName,
        mediaMimeType: img.mimeType
          ? normalizeMediaMimeType(img.mimeType, img.fileName, img.url)
          : undefined,
        mediaSizeBytes: img.sizeBytes,
        captionEn: img.caption,
        captionAr: img.caption
      });
    }

    // Attach external links & attachments to the final section if not already placed inline
    if (secIdx === sections.length - 1) {
      for (const lnk of topic.links || []) {
        const hintMime =
          lnk.mediaType === 'audio'
            ? 'audio/mpeg'
            : lnk.mediaType === 'pdf'
              ? 'application/pdf'
              : lnk.mediaType === 'image'
                ? 'image/png'
                : undefined;
        const detected = detectExternalMediaKind(lnk.url, hintMime, lnk.title);
        if (lnk.mediaType === 'audio' || detected.kind === 'audio') {
          blocks.push({
            id: `${sec.id}-lnk-${lnk.id}`,
            type: 'audio',
            order: orderCounter++,
            titleEn: lnk.title,
            titleAr: lnk.description || lnk.title,
            mediaUrl: lnk.mediaIdbKey ? `idb://${lnk.mediaIdbKey}` : lnk.url,
            externalUrl: lnk.url,
            mediaIdbKey: lnk.mediaIdbKey,
            mediaFileName: detected.suggestedFileName,
            mediaMimeType: detected.mimeType,
            text: lnk.description || lnk.title
          });
        } else if (lnk.mediaType === 'pdf' || detected.kind === 'pdf') {
          blocks.push({
            id: `${sec.id}-lnk-${lnk.id}`,
            type: 'pdf_viewer',
            order: orderCounter++,
            titleEn: lnk.title,
            titleAr: lnk.description || lnk.title,
            mediaUrl: lnk.mediaIdbKey ? `idb://${lnk.mediaIdbKey}` : lnk.url,
            externalUrl: lnk.url,
            mediaIdbKey: lnk.mediaIdbKey,
            mediaFileName: detected.suggestedFileName,
            mediaMimeType: 'application/pdf',
            text: lnk.description || lnk.title
          });
        } else if (lnk.mediaType === 'image' || detected.kind === 'image') {
          blocks.push({
            id: `${sec.id}-lnk-${lnk.id}`,
            type: 'image',
            order: orderCounter++,
            mediaUrl: lnk.mediaIdbKey ? `idb://${lnk.mediaIdbKey}` : lnk.url,
            externalUrl: lnk.url,
            mediaIdbKey: lnk.mediaIdbKey,
            mediaFileName: detected.suggestedFileName,
            mediaMimeType: detected.mimeType,
            captionEn: lnk.title,
            captionAr: lnk.description || lnk.title
          });
        } else {
          blocks.push({
            id: `${sec.id}-lnk-${lnk.id}`,
            type: 'video_link',
            order: orderCounter++,
            titleEn: lnk.title,
            titleAr: lnk.description || lnk.title,
            externalUrl: lnk.url,
            mediaIdbKey: lnk.mediaIdbKey,
            mediaMimeType: detected.mimeType,
            text: lnk.description || lnk.title
          });
        }
      }
      for (const att of topic.attachments || []) {
        const normalizedMime = normalizeMediaMimeType(
          att.mimeType || att.fileType,
          att.fileName,
          att.contentDataUrlOrText || att.externalUrl
        );
        blocks.push({
          id: `${sec.id}-att-${att.id}`,
          type: 'attachment',
          order: orderCounter++,
          titleEn: att.fileName,
          titleAr: att.fileType,
          mediaFileName: att.fileName,
          mediaMimeType: normalizedMime,
          mediaSizeBytes: att.sizeBytes,
          mediaUrl: att.contentDataUrlOrText || (att.mediaIdbKey ? `idb://${att.mediaIdbKey}` : ''),
          externalUrl: att.externalUrl,
          mediaIdbKey: att.mediaIdbKey,
          text: att.fileSizeLabel
        });
      }
    }

    return {
      ...sec,
      headingEn: sec.headingEn || headingEn,
      headingAr: sec.headingAr || headingAr,
      contentBlocks: blocks
    };
  });
}

/**
 * Synchronizes rich `contentBlocks` back to legacy `paragraphs`, `images`, `links`, and `attachments`
 * so backward compatibility with existing verification scripts and OTA bundles is 100% preserved.
 */
export function syncContentBlocksToLegacyTopicFields(
  sections: TopicSection[],
  existingImages: TopicImageItem[] = [],
  existingLinks: TopicLinkItem[] = [],
  existingAttachments: TopicAttachmentItem[] = []
): {
  sections: TopicSection[];
  images: TopicImageItem[];
  links: TopicLinkItem[];
  attachments: TopicAttachmentItem[];
} {
  const collectedImages: TopicImageItem[] = [];
  const collectedLinks: TopicLinkItem[] = [];
  const collectedAttachments: TopicAttachmentItem[] = [];
  const seenImgUrls = new Set<string>();
  const seenLinkUrls = new Set<string>();
  const seenAttachmentNames = new Set<string>();

  const normalizedSections: TopicSection[] = sections.map((sec, idx) => {
    const blocks = Array.isArray(sec.contentBlocks)
      ? [...sec.contentBlocks].sort((a, b) => a.order - b.order)
      : [];

    if (blocks.length === 0) {
      return {
        ...sec,
        heading: sec.heading || sec.headingEn || sec.headingAr || `Section ${idx + 1}`,
        paragraphs:
          sec.paragraphs && sec.paragraphs.length > 0 ? sec.paragraphs : ['']
      };
    }

    const derivedParagraphs: string[] = [];

    for (const blk of blocks) {
      if (blk.type === 'heading') {
        const hText = [blk.titleEn, blk.titleAr].filter(Boolean).join(' — ');
        if (hText) derivedParagraphs.push(hText);
      } else if (blk.type === 'paragraph' || blk.type === 'clinical_note') {
        const pText = (blk.text || blk.textAr || '').trim();
        if (pText) derivedParagraphs.push(pText);
      } else if (blk.type === 'table' && blk.tableHeaders && blk.tableHeaders.length > 0) {
        const headerLine = blk.tableHeaders.join(' | ');
        const rowLines = (blk.tableRows || []).map((r) => r.join(' | ')).join('\n');
        derivedParagraphs.push(`${blk.titleEn || 'Table'}:\n${headerLine}\n${rowLines}`);
      } else if (blk.type === 'question' && blk.inlineQuestion) {
        derivedParagraphs.push(
          `Q: ${blk.inlineQuestion.questionEn} — Answer: ${blk.inlineQuestion.correctOptionKeys.join(', ')}`
        );
      } else if ((blk.type === 'image' || blk.type === 'diagram') && (blk.mediaUrl || blk.externalUrl)) {
        const canonicalImgUrl = blk.mediaUrl || blk.externalUrl || '';
        if (canonicalImgUrl && !seenImgUrls.has(canonicalImgUrl)) {
          seenImgUrls.add(canonicalImgUrl);
          collectedImages.push({
            id: blk.id,
            url: canonicalImgUrl,
            externalUrl: blk.externalUrl,
            mediaIdbKey: blk.mediaIdbKey,
            fileName: blk.mediaFileName,
            mimeType: blk.mediaMimeType,
            sizeBytes: blk.mediaSizeBytes,
            caption: blk.captionEn || blk.captionAr || blk.titleEn || 'Illustration'
          });
        }
      } else if (blk.type === 'video_link' && blk.externalUrl) {
        if (!seenLinkUrls.has(blk.externalUrl)) {
          seenLinkUrls.add(blk.externalUrl);
          collectedLinks.push({
            id: blk.id,
            title: blk.titleEn || blk.titleAr || blk.externalUrl,
            url: blk.externalUrl,
            description: blk.text || blk.titleAr
          });
        }
      } else if ((blk.type === 'attachment' || blk.type === 'pdf_viewer') && (blk.mediaFileName || blk.mediaUrl || blk.externalUrl)) {
        const fname = blk.mediaFileName || blk.titleEn || `${blk.id}.pdf`;
        if (!seenAttachmentNames.has(fname)) {
          seenAttachmentNames.add(fname);
          collectedAttachments.push({
            id: blk.id,
            fileName: fname,
            fileType: blk.mediaMimeType || (blk.type === 'pdf_viewer' ? 'application/pdf' : 'FILE'),
            fileSizeLabel: blk.text || (blk.type === 'pdf_viewer' ? 'PDF Document' : 'Attachment'),
            contentDataUrlOrText: blk.mediaUrl || blk.externalUrl || '',
            externalUrl: blk.externalUrl,
            mediaIdbKey: blk.mediaIdbKey
          });
        }
      } else if (blk.type === 'book_reference' || blk.type === 'exam_link') {
        const refLabel = [blk.titleEn, blk.titleAr, blk.text].filter(Boolean).join(' — ');
        if (refLabel) derivedParagraphs.push(refLabel);
      }
    }

    // Preserve original paragraphs if derivedParagraphs is empty
    const finalParagraphs =
      derivedParagraphs.length > 0
        ? derivedParagraphs
        : sec.paragraphs && sec.paragraphs.length > 0
          ? sec.paragraphs
          : [sec.headingEn || sec.heading || 'Content'];

    return {
      ...sec,
      heading: sec.heading || sec.headingEn || sec.headingAr || `Section ${idx + 1}`,
      paragraphs: finalParagraphs,
      contentBlocks: blocks
    };
  });

  // Merge with any existing images/links/attachments so nothing is ever lost
  for (const img of existingImages) {
    if (!seenImgUrls.has(img.url)) {
      seenImgUrls.add(img.url);
      collectedImages.push(img);
    }
  }
  for (const lnk of existingLinks) {
    if (!seenLinkUrls.has(lnk.url)) {
      seenLinkUrls.add(lnk.url);
      collectedLinks.push(lnk);
    }
  }
  for (const att of existingAttachments) {
    if (!seenAttachmentNames.has(att.fileName)) {
      seenAttachmentNames.add(att.fileName);
      collectedAttachments.push(att);
    }
  }

  return {
    sections: normalizedSections,
    images: collectedImages,
    links: collectedLinks,
    attachments: collectedAttachments
  };
}

export function enrichTopicWithHierarchyAndContentBlocks(
  topic: TopicArticle,
  allTopics: TopicArticle[] = [],
  availableBlocks?: MedicalBlock[],
  availableSubjects?: MedicalSubject[]
): TopicArticle {
  const curated = CURATED_TOPIC_ENGLISH_TITLES[topic.id];
  const { blockId, subjectId } = inferBlockAndSubjectForTopic(
    topic,
    availableBlocks,
    availableSubjects
  );

  let titleEn = topic.titleEn || curated?.titleEn || '';
  let titleAr = topic.titleAr || curated?.titleAr || '';

  if (!titleEn || !titleAr) {
    const rawTitle = (topic.title || '').trim();
    const rawSub = (topic.subtitle || '').trim();
    const titleHasArabic = /[\u0600-\u06FF]/.test(rawTitle);
    const subHasEnglish = /[A-Za-z]{3,}/.test(rawSub);

    if (titleHasArabic && subHasEnglish) {
      titleEn = titleEn || rawSub;
      titleAr = titleAr || rawTitle;
    } else if (!titleHasArabic && /[A-Za-z]/.test(rawTitle)) {
      titleEn = titleEn || rawTitle;
      titleAr = titleAr || (/[\u0600-\u06FF]/.test(rawSub) ? rawSub : rawTitle);
    } else {
      titleEn = titleEn || rawSub || rawTitle;
      titleAr = titleAr || rawTitle;
    }
  }

  // Compute related topics within the same subject if not already specified
  const relatedTopicIds =
    topic.relatedTopicIds && topic.relatedTopicIds.length > 0
      ? topic.relatedTopicIds
      : allTopics
          .filter((other) => {
            if (other.id === topic.id) return false;
            const otherHierarchy = inferBlockAndSubjectForTopic(
              other,
              availableBlocks,
              availableSubjects
            );
            return otherHierarchy.subjectId === subjectId;
          })
          .slice(0, 4)
          .map((t) => t.id);

  const enrichedSections = buildContextualContentBlocksForTopic(topic);

  return {
    ...topic,
    titleEn,
    titleAr,
    blockId,
    subjectId,
    relatedTopicIds,
    sections: enrichedSections
  };
}

export function enrichAllTopicsWithHierarchy(
  topics: TopicArticle[],
  availableBlocks?: MedicalBlock[],
  availableSubjects?: MedicalSubject[]
): TopicArticle[] {
  return topics.map((t) =>
    enrichTopicWithHierarchyAndContentBlocks(
      t,
      topics,
      availableBlocks,
      availableSubjects
    )
  );
}

function sanitizeEntityTitleAr(
  titleAr: string | undefined,
  titleEn: string | undefined,
  code: string | undefined,
  entityId?: string
): string {
  const trimmed = String(titleAr || '').trim();

  // Always preserve any valid title typed by the user verbatim (letters or digits)
  if (trimmed && /[\p{L}\p{N}]/u.test(trimmed)) {
    return trimmed;
  }

  // Fallback only when titleAr is empty or contains punctuation-only placeholders (e.g. ".")
  if (entityId) {
    const builtInBlock = INITIAL_MEDICAL_BLOCKS.find((b) => b.id === entityId);
    if (builtInBlock?.titleAr) {
      return builtInBlock.titleAr;
    }
    const builtInSubj = INITIAL_MEDICAL_SUBJECTS.find((s) => s.id === entityId);
    if (builtInSubj?.titleAr) {
      return builtInSubj.titleAr;
    }
  }

  const upperCode = (code || '').toUpperCase();
  if (upperCode === 'BLD' || upperCode.includes('HEME')) {
    return 'Hematology & Lymphatic System Block';
  }
  if (upperCode.includes('CVS') || upperCode.includes('CARD')) {
    return 'Cardiovascular System Block';
  }
  if (upperCode.includes('PARA') || upperCode.includes('INF')) {
    return 'Infectious Diseases, Microbiology & Parasitology Block';
  }
  return (titleEn || code || 'General Medical Course').trim();
}

const hierarchyMemoryStore = ((
  globalThis as unknown as { __UMED_SHARED_MEMORY_STORAGE__?: Map<string, string> }
).__UMED_SHARED_MEMORY_STORAGE__ ??= new Map<string, string>());

function getHierarchyStorage() {
  if (typeof window !== 'undefined' && window.localStorage) {
    return {
      getItem: (k: string) => window.localStorage.getItem(k),
      setItem: (k: string, v: string) => window.localStorage.setItem(k, v)
    };
  }
  return {
    getItem: (k: string) => hierarchyMemoryStore.get(k) ?? null,
    setItem: (k: string, v: string) => {
      hierarchyMemoryStore.set(k, v);
    }
  };
}

function getLocallyRemovedHierarchyIds(): {
  blocks: Set<string>;
  subjects: Set<string>;
  books: Set<string>;
  exams: Set<string>;
} {
  try {
    const raw = getHierarchyStorage().getItem('umed_locally_removed_cloud_ids_v1');
    if (!raw) return { blocks: new Set(), subjects: new Set(), books: new Set(), exams: new Set() };
    const parsed = JSON.parse(raw) as {
      blocks?: string[];
      subjects?: string[];
      books?: string[];
      exams?: string[];
    };
    return {
      blocks: new Set(Array.isArray(parsed?.blocks) ? parsed.blocks : []),
      subjects: new Set(Array.isArray(parsed?.subjects) ? parsed.subjects : []),
      books: new Set(Array.isArray(parsed?.books) ? parsed.books : []),
      exams: new Set(Array.isArray(parsed?.exams) ? parsed.exams : [])
    };
  } catch {
    return { blocks: new Set(), subjects: new Set(), books: new Set(), exams: new Set() };
  }
}

const POST_INSTALL_CLEAN_FLAG_KEY = 'umed_post_install_clean_topics_blocks_v3';

export function ensurePostInstallLocalTopicsAndBlocksCleaned(): void {
  try {
    const store = getHierarchyStorage();
    if (store.getItem(POST_INSTALL_CLEAN_FLAG_KEY) === 'done') {
      return;
    }
    // Never wipe user/imported topics if topics already exist in storage
    const existingTopicsRaw = store.getItem('dictengine_umd_topics_v2');
    let hasExistingTopics = false;
    if (existingTopicsRaw) {
      try {
        const parsedTopics = JSON.parse(existingTopicsRaw);
        hasExistingTopics = Array.isArray(parsedTopics) && parsedTopics.length > 0;
      } catch {
        hasExistingTopics = false;
      }
    }
    if (!hasExistingTopics) {
      store.setItem(LEARNING_STORAGE_KEYS.BLOCKS, '[]');
      store.setItem(LEARNING_STORAGE_KEYS.SUBJECTS, '[]');
      store.setItem(LEARNING_STORAGE_KEYS.QUIZ_QUESTIONS, '[]');
      store.setItem(LEARNING_STORAGE_KEYS.BOOKS, '[]');
      store.setItem(LEARNING_STORAGE_KEYS.EXAMS, '[]');
      store.setItem('dictengine_umd_topics_v2', '[]');
      store.setItem('umed_unified_cloud_mirror_v1', '');
    }
    store.setItem(POST_INSTALL_CLEAN_FLAG_KEY, 'done');
  } catch {
    // ignore storage errors
  }
}

export function loadMedicalBlocks(): MedicalBlock[] {
  ensurePostInstallLocalTopicsAndBlocksCleaned();
  const removed = getLocallyRemovedHierarchyIds().blocks;
  try {
    const raw = getHierarchyStorage().getItem(LEARNING_STORAGE_KEYS.BLOCKS);
    if (raw === null) {
      return [];
    }
    const parsed = JSON.parse(raw) as MedicalBlock[];
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter((b) => !removed.has(b.id))
      .map((b) => ({
        ...b,
        titleAr: sanitizeEntityTitleAr(b.titleAr, b.titleEn, b.code, b.id)
      }))
      .sort((a, b) => a.order - b.order);
  } catch {
    return [];
  }
}

export function saveMedicalBlocks(blocks: MedicalBlock[]): void {
  try {
    ensurePostInstallLocalTopicsAndBlocksCleaned();
    const normalized = blocks.map((b) => ({
      ...b,
      titleEn: String(b.titleEn || '').trim(),
      titleAr: sanitizeEntityTitleAr(b.titleAr, b.titleEn, b.code, b.id)
    }));
    getHierarchyStorage().setItem(
      LEARNING_STORAGE_KEYS.BLOCKS,
      JSON.stringify(normalized)
    );
  } catch {
    // ignore storage quota errors
  }
}

export function loadMedicalSubjects(): MedicalSubject[] {
  ensurePostInstallLocalTopicsAndBlocksCleaned();
  const removed = getLocallyRemovedHierarchyIds();
  try {
    const raw = getHierarchyStorage().getItem(LEARNING_STORAGE_KEYS.SUBJECTS);
    if (raw === null) {
      return [];
    }
    const parsed = JSON.parse(raw) as MedicalSubject[];
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed
      .filter((s) => !removed.subjects.has(s.id) && !removed.blocks.has(s.blockId || ''))
      .map((s) => ({
        ...s,
        titleAr: sanitizeEntityTitleAr(s.titleAr, s.titleEn, s.code, s.id)
      }))
      .sort((a, b) => a.order - b.order);
  } catch {
    return [];
  }
}

export function saveMedicalSubjects(subjects: MedicalSubject[]): void {
  try {
    ensurePostInstallLocalTopicsAndBlocksCleaned();
    const normalized = subjects.map((s) => ({
      ...s,
      titleEn: String(s.titleEn || '').trim(),
      titleAr: sanitizeEntityTitleAr(s.titleAr, s.titleEn, s.code, s.id)
    }));
    getHierarchyStorage().setItem(
      LEARNING_STORAGE_KEYS.SUBJECTS,
      JSON.stringify(normalized)
    );
  } catch {
    // ignore
  }
}

export function normalizeAcademicBookResource(
  raw: Partial<AcademicBookResource> & Record<string, unknown>
): AcademicBookResource {
  try {
    const bridge = getNativeHierarchyBridge();
    if (typeof bridge?.normalizeAcademicBookResourceNative === 'function') {
      const parsed = JSON.parse(bridge.normalizeAcademicBookResourceNative(JSON.stringify(raw || {})));
      if (parsed && typeof parsed.id === 'string') {
        return parsed as AcademicBookResource;
      }
    }
  } catch {
    // fall back to JS implementation
  }
  const downloadUrl =
    (raw.downloadUrl as string | undefined) ||
    (raw.pdfUrl as string | undefined) ||
    (raw.mediaUrl as string | undefined) ||
    (raw.externalUrl as string | undefined) ||
    (raw.rawUrl as string | undefined) ||
    (raw.url as string | undefined) ||
    '';
  const format =
    (raw.format as string | undefined) ||
    (raw.fileFormat as string | undefined) ||
    (downloadUrl.toLowerCase().includes('.epub') ? 'epub' : 'pdf');
  return {
    ...(raw as AcademicBookResource),
    id: String(raw.id || ''),
    titleEn: String(raw.titleEn || raw.titleAr || raw.id || 'Medical Book'),
    titleAr: String(raw.titleAr || raw.titleEn || raw.id || 'Medical Book'),
    year:
      typeof raw.year === 'number'
        ? raw.year
        : typeof raw.publicationYear === 'number'
          ? raw.publicationYear
          : undefined,
    publicationYear:
      typeof raw.publicationYear === 'number'
        ? raw.publicationYear
        : typeof raw.year === 'number'
          ? raw.year
          : undefined,
    format,
    fileFormat: (raw.fileFormat as string | undefined) || format,
    downloadUrl: downloadUrl || undefined,
    pdfUrl: (raw.pdfUrl as string | undefined) || downloadUrl || undefined,
    bookmarks: Array.isArray(raw.bookmarks) ? raw.bookmarks : undefined
  };
}

export function normalizeAcademicExamPackage(
  raw: Partial<AcademicExamPackage> & Record<string, unknown>
): AcademicExamPackage {
  try {
    const bridge = getNativeHierarchyBridge();
    if (typeof bridge?.normalizeAcademicExamPackageNative === 'function') {
      const parsed = JSON.parse(bridge.normalizeAcademicExamPackageNative(JSON.stringify(raw || {})));
      if (parsed && typeof parsed.id === 'string') {
        return parsed as AcademicExamPackage;
      }
    }
  } catch {
    // fall back to JS implementation
  }
  const passing =
    typeof raw.passingScorePercent === 'number'
      ? raw.passingScorePercent
      : typeof raw.passingPercent === 'number'
        ? raw.passingPercent
        : undefined;
  return {
    ...(raw as AcademicExamPackage),
    id: String(raw.id || ''),
    titleEn: String(raw.titleEn || raw.titleAr || raw.id || 'Exam Package'),
    titleAr: String(raw.titleAr || raw.titleEn || raw.id || 'Assessment Exam'),
    passingScorePercent: passing,
    passingPercent: passing
  };
}

export function normalizeMediaAssetRecord(
  raw: Partial<MediaAssetRecord> & Record<string, unknown>
): MediaAssetRecord {
  try {
    const bridge = getNativeHierarchyBridge();
    if (typeof bridge?.normalizeMediaAssetRecordNative === 'function') {
      const parsed = JSON.parse(bridge.normalizeMediaAssetRecordNative(JSON.stringify(raw || {})));
      if (parsed && typeof parsed.id === 'string') {
        return parsed as MediaAssetRecord;
      }
    }
  } catch {
    // fall back to JS implementation
  }
  const resolvedUrl =
    (raw.url as string | undefined) ||
    (raw.rawUrl as string | undefined) ||
    (raw.downloadUrl as string | undefined) ||
    (raw.fileUrl as string | undefined) ||
    (raw.externalUrl as string | undefined) ||
    (raw.mediaUrl as string | undefined) ||
    (raw.src as string | undefined) ||
    '';
  const linkedType = (raw.linkedEntityType as string | undefined)?.toLowerCase();
  const linkedId = (raw.linkedEntityId as string | undefined) || '';
  const mimeLower = String(raw.mimeType || '').toLowerCase();
  const fileOrUrlLower = String(raw.fileName || raw.relativePath || resolvedUrl).toLowerCase();
  const inferredKind = (() => {
    const rawKind = String(raw.kind || raw.mediaType || '').trim().toLowerCase();
    if (rawKind) return rawKind;
    if (mimeLower.includes('svg') || fileOrUrlLower.endsWith('.svg')) return 'diagram';
    if (mimeLower.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(fileOrUrlLower)) return 'image';
    if (mimeLower === 'application/pdf' || fileOrUrlLower.endsWith('.pdf')) return 'pdf';
    if (mimeLower.startsWith('audio/') || /\.(mp3|wav|ogg|m4a)$/i.test(fileOrUrlLower)) return 'audio';
    if (mimeLower.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(fileOrUrlLower)) return 'video';
    return 'attachment';
  })();

  const inferredFormat = (() => {
    const rawFmt = String(raw.format || '').trim().toLowerCase();
    if (rawFmt) return rawFmt;
    const match = fileOrUrlLower.match(/\.([a-z0-9]{2,6})(?:[?#].*)?$/i);
    if (match?.[1]) return match[1].toLowerCase();
    if (mimeLower.includes('/')) return mimeLower.split('/')[1].split('+')[0];
    return inferredKind;
  })();

  const titleEn =
    (raw.titleEn as string | undefined) ||
    (raw.captionEn as string | undefined) ||
    (raw.fileName as string | undefined) ||
    String(raw.id || '');
  const titleAr =
    (raw.titleAr as string | undefined) ||
    (raw.captionAr as string | undefined) ||
    titleEn ||
    String(raw.id || '');

  return {
    ...(raw as MediaAssetRecord),
    id: String(raw.id || ''),
    mediaType: (raw.mediaType as string | undefined) || inferredKind,
    kind: (raw.kind as string | undefined) || inferredKind,
    format: inferredFormat,
    titleEn,
    titleAr,
    url: resolvedUrl,
    rawUrl: (raw.rawUrl as string | undefined) || resolvedUrl,
    topicId:
      (raw.topicId as string | undefined) ||
      (linkedType === 'topic' && linkedId ? linkedId : undefined),
    bookId:
      (raw.bookId as string | undefined) ||
      (linkedType === 'book' && linkedId ? linkedId : undefined),
    subjectId:
      (raw.subjectId as string | undefined) ||
      (linkedType === 'subject' && linkedId ? linkedId : undefined),
    blockId:
      (raw.blockId as string | undefined) ||
      (linkedType === 'block' && linkedId ? linkedId : undefined)
  };
}

export function normalizeQuizQuestionRecord(
  raw: Record<string, unknown>,
  index: number = 0
): import('../types/lexicon').UnifiedQuizQuestion {
  const options = Array.isArray(raw.options)
    ? (raw.options as Array<Record<string, unknown>>).map((opt, optIdx) => ({
        key: String(opt?.key || String.fromCharCode(65 + optIdx)).trim().toUpperCase(),
        textEn: String(opt?.textEn || opt?.text || '').trim(),
        textAr: typeof opt?.textAr === 'string' ? opt.textAr.trim() : undefined
      }))
    : [];
  const correctOptionKeys = Array.isArray(raw.correctOptionKeys)
    ? raw.correctOptionKeys.map((k) => String(k).trim().toUpperCase()).filter(Boolean)
    : typeof raw.correctAnswer === 'string' && raw.correctAnswer.trim()
      ? [raw.correctAnswer.trim().toUpperCase()]
      : [];
  const type = (
    typeof raw.type === 'string' && raw.type.trim() ? raw.type.trim() : 'single_choice'
  ) as import('../types/lexicon').UnifiedQuestionType;

  return {
    ...(raw as unknown as import('../types/lexicon').UnifiedQuizQuestion),
    id: String(raw.id || `umed-q-${index + 1}`),
    type,
    questionEn: String(raw.questionEn || raw.stemEn || raw.question || '').trim(),
    questionAr: typeof raw.questionAr === 'string' ? raw.questionAr.trim() : undefined,
    imageUrl: typeof raw.imageUrl === 'string' ? raw.imageUrl.trim() : undefined,
    imageCaption: typeof raw.imageCaption === 'string' ? raw.imageCaption.trim() : undefined,
    options,
    correctOptionKeys,
    matchingPairs: Array.isArray(raw.matchingPairs)
      ? (raw.matchingPairs as import('../types/lexicon').UnifiedMatchingPair[])
      : undefined,
    acceptableAnswers: Array.isArray(raw.acceptableAnswers)
      ? raw.acceptableAnswers.map(String)
      : undefined,
    explanationEn: String(raw.explanationEn || raw.explanationAr || '').trim(),
    explanationAr: typeof raw.explanationAr === 'string' ? raw.explanationAr.trim() : undefined,
    blockId: typeof raw.blockId === 'string' ? raw.blockId : undefined,
    subjectId: typeof raw.subjectId === 'string' ? raw.subjectId : undefined,
    topicId: typeof raw.topicId === 'string' ? raw.topicId : undefined,
    sectionId: typeof raw.sectionId === 'string' ? raw.sectionId : undefined,
    linkedTermIds: Array.isArray(raw.linkedTermIds) ? raw.linkedTermIds.map(String) : [],
    difficulty:
      raw.difficulty === 'easy' || raw.difficulty === 'medium' || raw.difficulty === 'hard'
        ? raw.difficulty
        : 'medium',
    sourceLabel: typeof raw.sourceLabel === 'string' ? raw.sourceLabel : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString()
  };
}

export function loadAcademicBooks(): AcademicBookResource[] {
  ensurePostInstallLocalTopicsAndBlocksCleaned();
  const removed = getLocallyRemovedHierarchyIds().books;
  try {
    const raw = getHierarchyStorage().getItem(LEARNING_STORAGE_KEYS.BOOKS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Array<Partial<AcademicBookResource> & Record<string, unknown>>;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((b) => b && b.id && !removed.has(String(b.id)))
      .map((b) => normalizeAcademicBookResource(b));
  } catch {
    return [];
  }
}

export function saveAcademicBooks(books: AcademicBookResource[]): void {
  try {
    ensurePostInstallLocalTopicsAndBlocksCleaned();
    const normalized = books.map((b) =>
      normalizeAcademicBookResource(b as Partial<AcademicBookResource> & Record<string, unknown>)
    );
    getHierarchyStorage().setItem(LEARNING_STORAGE_KEYS.BOOKS, JSON.stringify(normalized));
  } catch {
    // ignore
  }
}

export function toggleBookFavorite(bookId: string): AcademicBookResource[] {
  const books = loadAcademicBooks();
  const updated = books.map((b) =>
    b.id === bookId ? { ...b, favorite: !b.favorite } : b
  );
  saveAcademicBooks(updated);
  return updated;
}

export function saveBookReadingProgress(
  bookId: string,
  progress: {
    lastReadPage?: number;
    readingProgressPercent?: number;
    bookmarks?: number[];
    notes?: string;
    favorite?: boolean;
  }
): AcademicBookResource[] {
  const books = loadAcademicBooks();
  const updated = books.map((b) => {
    if (b.id !== bookId) return b;
    return {
      ...b,
      ...(progress.lastReadPage !== undefined ? { lastReadPage: progress.lastReadPage } : {}),
      ...(progress.readingProgressPercent !== undefined
        ? { readingProgressPercent: progress.readingProgressPercent }
        : {}),
      ...(progress.bookmarks !== undefined ? { bookmarks: progress.bookmarks } : {}),
      ...(progress.notes !== undefined ? { notes: progress.notes } : {}),
      ...(progress.favorite !== undefined ? { favorite: progress.favorite } : {}),
      updatedAt: new Date().toISOString()
    };
  });
  saveAcademicBooks(updated);
  return updated;
}

export function loadAcademicExams(): AcademicExamPackage[] {
  ensurePostInstallLocalTopicsAndBlocksCleaned();
  const removed = getLocallyRemovedHierarchyIds().exams;
  try {
    const raw = getHierarchyStorage().getItem(LEARNING_STORAGE_KEYS.EXAMS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Array<Partial<AcademicExamPackage> & Record<string, unknown>>;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((e) => e && e.id && !removed.has(String(e.id)))
      .map((e) => normalizeAcademicExamPackage(e));
  } catch {
    return [];
  }
}

export function saveAcademicExams(exams: AcademicExamPackage[]): void {
  try {
    ensurePostInstallLocalTopicsAndBlocksCleaned();
    const normalized = exams.map((e) =>
      normalizeAcademicExamPackage(e as Partial<AcademicExamPackage> & Record<string, unknown>)
    );
    getHierarchyStorage().setItem(LEARNING_STORAGE_KEYS.EXAMS, JSON.stringify(normalized));
  } catch {
    // ignore
  }
}

export function loadMediaAssetsIndex(): MediaAssetRecord[] {
  try {
    const raw = getHierarchyStorage().getItem(LEARNING_STORAGE_KEYS.MEDIA_ASSETS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Array<Partial<MediaAssetRecord> & Record<string, unknown>>;
    return Array.isArray(parsed) ? parsed.map((m) => normalizeMediaAssetRecord(m)) : [];
  } catch {
    return [];
  }
}

export function saveMediaAssetsIndex(assets: MediaAssetRecord[]): void {
  try {
    const normalized = assets.map((m) =>
      normalizeMediaAssetRecord(m as Partial<MediaAssetRecord> & Record<string, unknown>)
    );
    getHierarchyStorage().setItem(LEARNING_STORAGE_KEYS.MEDIA_ASSETS, JSON.stringify(normalized));
  } catch {
    // ignore
  }
}

export function loadUserStudyNotes(): UserStudyNoteRecord[] {
  try {
    const raw = getHierarchyStorage().getItem(LEARNING_STORAGE_KEYS.USER_NOTES);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as UserStudyNoteRecord[];
    return Array.isArray(parsed) ? parsed.filter((n) => n && n.id) : [];
  } catch {
    return [];
  }
}

export function saveUserStudyNotes(notes: UserStudyNoteRecord[]): void {
  try {
    getHierarchyStorage().setItem(LEARNING_STORAGE_KEYS.USER_NOTES, JSON.stringify(notes));
  } catch {
    // ignore
  }
}

export function upsertUserStudyNote(
  note: Omit<UserStudyNoteRecord, 'id' | 'createdAt' | 'updatedAt'> & {
    id?: string;
    createdAt?: string;
  }
): UserStudyNoteRecord[] {
  const current = loadUserStudyNotes();
  const now = new Date().toISOString();
  const targetId = note.id || `note-${note.entityType}-${note.entityId}-${Date.now()}`;
  const existingIdx = current.findIndex((n) => n.id === targetId);
  const record: UserStudyNoteRecord = {
    id: targetId,
    entityType: note.entityType,
    entityId: note.entityId,
    title: note.title,
    content: note.content,
    createdAt: note.createdAt || (existingIdx >= 0 ? current[existingIdx].createdAt : now),
    updatedAt: now
  };
  const updated =
    existingIdx >= 0
      ? current.map((n, i) => (i === existingIdx ? record : n))
      : [record, ...current];
  saveUserStudyNotes(updated);
  return updated;
}

export function deleteUserStudyNote(noteId: string): UserStudyNoteRecord[] {
  const updated = loadUserStudyNotes().filter((n) => n.id !== noteId);
  saveUserStudyNotes(updated);
  return updated;
}

export function loadRecentLearningItems(): RecentLearningItem[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(LEARNING_STORAGE_KEYS.RECENT_LEARNING);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordRecentLearningItem(
  item: Omit<RecentLearningItem, 'id' | 'accessedAt'>
): RecentLearningItem[] {
  const current = loadRecentLearningItems();
  const filtered = current.filter(
    (entry) => !(entry.entityType === item.entityType && entry.entityId === item.entityId)
  );
  const nextItem: RecentLearningItem = {
    ...item,
    id: `rec-${item.entityType}-${item.entityId}`,
    accessedAt: new Date().toISOString()
  };
  const updated = [nextItem, ...filtered].slice(0, 25);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        LEARNING_STORAGE_KEYS.RECENT_LEARNING,
        JSON.stringify(updated)
      );
    }
  } catch {
    // ignore
  }
  return updated;
}

export function loadStudiedTermsLog(): StudiedTermLogEntry[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(LEARNING_STORAGE_KEYS.STUDIED_TERMS_LOG);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function recordStudiedTermEvent(
  entry: Omit<StudiedTermLogEntry, 'id' | 'studiedAt'>
): StudiedTermLogEntry[] {
  const current = loadStudiedTermsLog();
  const nextEntry: StudiedTermLogEntry = {
    ...entry,
    id: `study-${entry.termId}-${Date.now()}`,
    studiedAt: new Date().toISOString()
  };
  // Deduplicate rapid consecutive views of the same term while keeping history
  const deduplicated = current.filter(
    (item) => !(item.termId === entry.termId && item.action === entry.action && item.topicId === entry.topicId)
  );
  const updated = [nextEntry, ...deduplicated].slice(0, 200);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(
        LEARNING_STORAGE_KEYS.STUDIED_TERMS_LOG,
        JSON.stringify(updated)
      );
    }
  } catch {
    // ignore
  }
  return updated;
}

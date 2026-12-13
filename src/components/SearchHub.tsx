import React, { useMemo } from 'react';
import {
  Search,
  Star,
  Shuffle,
  X,
  AlertCircle,
  SlidersHorizontal,
  ChevronDown,
  Clock,
  Trash2,
  Mic,
  MicOff,
  Volume2,
  BookOpen,
  Pill,
  Plus,
  Check
} from 'lucide-react';
import { DictionaryTerm, LinkedSentence, TopicArticle, VocabularyCategory } from '../types/lexicon';
import { resolveTermVocabCategory, VOCABULARY_CATEGORIES } from '../utils/studyStudioEngine';
import { OFFLINE_TOTAL_COUNT, OfflineDictionaryEntry, browseOfflineDictionary, normalizeArabicForSearch, searchOfflineDictionaries } from '../services/offlineDictionaryService';
import { deriveCompoundTermMorphology } from '../engine/hybridTranslator';
import { DrugsDictionaryView } from './DrugsDictionaryView';
import { DRUGS_UPDATED_EVENT, hydrateDrugsFromIndexedDb, loadDrugs } from '../services/drugStorageService';

interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface SearchHubProps {
  terms: DictionaryTerm[];
  sentences: LinkedSentence[];
  recentTermIds?: string[];
  onRemoveRecentTerm?: (termId: string, e?: React.MouseEvent) => void;
  onClearRecentTerms?: () => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  searchScope: 'all' | 'terms' | 'definitions' | 'examples';
  selectedCategory: string;
  onResetFilters: () => void;
  onOpenFilterMenu: () => void;
  activeFilterSummary: string;
  categoryMeta: Record<
    string,
    { label: string; icon: React.ComponentType<{ className?: string }> }
  >;
  termOfDay: DictionaryTerm;
  onShuffleTermOfDay: () => void;
  selectedDesktopTermId: string;
  activeDetailTerm: DictionaryTerm;
  onOpenTermDetail: (termId: string) => void;
  onToggleFavoriteTerm: (termId: string, e?: React.MouseEvent) => void;
  onToggleFavoriteSentence: (sentenceId: string, e?: React.MouseEvent) => void;
  onTriggerTTS: (text: string, key: string, lang?: string, rate?: number) => void;
  speakingKey?: string | null;
  onCopyToClipboard: (text: string, key: string, label?: string) => void;
  copiedId: string | null;
  renderAutoLinkedText: (text: string, currentTermId?: string) => React.ReactNode;
  onGraphChipClick: (label: string) => void;
  onInspectMorphologyForQuery: (word: string) => void;
  onAddNewTermFromQuery: (queryText: string) => void;
  onQuickAddOfflineTerm?: (entry: OfflineDictionaryEntry) => void;
  dictionaryCategory?: 'terms' | 'drugs';
  onDictionaryCategoryChange?: (cat: 'terms' | 'drugs') => void;
  topics?: TopicArticle[];
  initialSelectedDrugId?: string | null;
  onInitialDrugConsumed?: () => void;
  onOpenTopic?: (topicId: string) => void;
  onToggleDrugTopicLink?: (drugId: string, topicId: string) => Promise<void> | void;
  onOpenDrugImport?: () => void;
  onSubPageOpenChange?: (isOpen: boolean) => void;
  showToast: (message: string, type?: string) => void;
}

export const SearchHub: React.FC<SearchHubProps> = ({
  terms,
  recentTermIds = [],
  onRemoveRecentTerm,
  onClearRecentTerms,
  searchQuery,
  onSearchQueryChange,
  searchScope,
  selectedCategory,
  onResetFilters,
  onOpenFilterMenu,
  activeFilterSummary,
  termOfDay,
  onShuffleTermOfDay,
  onOpenTermDetail,
  onToggleFavoriteTerm,
  onTriggerTTS,
  speakingKey = null,
  onCopyToClipboard,
  copiedId = null,
  onInspectMorphologyForQuery,
  onAddNewTermFromQuery,
  onQuickAddOfflineTerm,
  dictionaryCategory,
  onDictionaryCategoryChange,
  topics = [],
  initialSelectedDrugId = null,
  onInitialDrugConsumed,
  onOpenTopic,
  onToggleDrugTopicLink,
  onOpenDrugImport,
  onSubPageOpenChange,
  showToast
}) => {
  const [internalDictionaryCategory, setInternalDictionaryCategory] = React.useState<'terms' | 'drugs'>(
    dictionaryCategory || 'terms'
  );
  const activeDictionaryCategory = dictionaryCategory ?? internalDictionaryCategory;
  const setActiveDictionaryCategory = (next: 'terms' | 'drugs') => {
    setInternalDictionaryCategory(next);
    onDictionaryCategoryChange?.(next);
  };
  const [drugsCount, setDrugsCount] = React.useState<number>(() => loadDrugs().length);

  React.useEffect(() => {
    let mounted = true;
    void hydrateDrugsFromIndexedDb().then((list) => {
      if (mounted) setDrugsCount(list.length);
    });
    const refreshCount = () => setDrugsCount(loadDrugs().length);
    window.addEventListener(DRUGS_UPDATED_EVENT, refreshCount);
    return () => {
      mounted = false;
      window.removeEventListener(DRUGS_UPDATED_EVENT, refreshCount);
    };
  }, []);

  const [visibleLimit, setVisibleLimit] = React.useState<number>(60);
  const [selectedVocabCategory, setSelectedVocabCategory] = React.useState<VocabularyCategory | 'All'>('All');
  const [offlineResults, setOfflineResults] = React.useState<OfflineDictionaryEntry[]>([]);
  const [offlineLoading, setOfflineLoading] = React.useState(false);
  const savedTermKeys = useMemo(
    () => new Set(terms.map((t) => (t.termNormalized || t.term).trim().toLowerCase())),
    [terms]
  );

  React.useEffect(() => {
    const q = searchQuery.trim();
    const effectiveScope: 'all' | 'Medical' | 'General' =
      selectedCategory === 'Medical' || selectedVocabCategory === 'Medical'
        ? 'Medical'
        : selectedCategory === 'General' || selectedVocabCategory === 'General'
          ? 'General'
          : 'all';

    if (q.length < 2 && effectiveScope === 'all') {
      setOfflineResults([]);
      setOfflineLoading(false);
      return;
    }
    let cancelled = false;
    setOfflineLoading(true);
    const timer = window.setTimeout(() => {
      const task =
        q.length >= 2
          ? searchOfflineDictionaries(q, effectiveScope, 25)
          : browseOfflineDictionary(effectiveScope, 60);
      task
        .then((res) => {
          if (!cancelled) {
            setOfflineResults(res);
            setOfflineLoading(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setOfflineResults([]);
            setOfflineLoading(false);
          }
        });
    }, q.length >= 2 ? 140 : 40);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchQuery, selectedCategory, selectedVocabCategory]);

  const [draftQuery, setDraftQuery] = React.useState(searchQuery);
  const deferredDraftQuery = React.useDeferredValue(draftQuery);
  const [isSearchFocused, setIsSearchFocused] = React.useState(false);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = React.useState(-1);
  const [isVoiceListening, setIsVoiceListening] = React.useState(false);
  const [voiceLang, setVoiceLang] = React.useState<'en-US' | 'ar-SA'>('en-US');
  const [voiceInterimText, setVoiceInterimText] = React.useState('');
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const isComposingRef = React.useRef(false);
  const lastPushedQueryRef = React.useRef(searchQuery);
  const blurTimeoutRef = React.useRef<number | null>(null);
  const recognitionRef = React.useRef<SpeechRecognitionInstanceLike | null>(null);

  const applySpokenQuery = React.useCallback(
    (rawSpoken: string) => {
      const cleaned = (rawSpoken || '')
        .replace(/[\r\n]+/g, ' ')
        .replace(/[.,،؟?!؛;:]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!cleaned) return;
      isComposingRef.current = false;
      lastPushedQueryRef.current = cleaned;
      setDraftQuery(cleaned);
      onSearchQueryChange(cleaned);
      setActiveSuggestionIndex(-1);
      setIsSearchFocused(false);
      showToast(`Voice search for "${cleaned}"`);
    },
    [onSearchQueryChange, showToast]
  );

  React.useEffect(() => {
    if (searchQuery !== lastPushedQueryRef.current) {
      lastPushedQueryRef.current = searchQuery;
      if (!isComposingRef.current) {
        setDraftQuery(searchQuery);
      }
      setActiveSuggestionIndex(-1);
    }
  }, [searchQuery]);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleNativeVoiceStarted = () => {
      setIsVoiceListening(true);
      setVoiceInterimText('');
    };

    const handleNativeVoicePartial = (event: Event) => {
      const custom = event as CustomEvent<{ text?: string }>;
      if (custom?.detail?.text) {
        setIsVoiceListening(true);
        setVoiceInterimText(custom.detail.text);
      }
    };

    const handleNativeVoiceResult = (event: Event) => {
      const custom = event as CustomEvent<{ text?: string }>;
      setIsVoiceListening(false);
      setVoiceInterimText('');
      if (custom?.detail?.text) {
        applySpokenQuery(custom.detail.text);
      }
    };

    const handleNativeVoiceError = (event: Event) => {
      const custom = event as CustomEvent<{ code?: string; message?: string }>;
      setIsVoiceListening(false);
      setVoiceInterimText('');
      const code = custom?.detail?.code;
      if (code && code !== 'cancelled') {
        const customMessage = custom?.detail?.message;
        if (customMessage) {
          showToast(customMessage, 'info');
        } else if (code === 'permission_denied') {
          showToast('Please allow microphone permission in app settings to use voice search.', 'info');
        } else if (code === 'no_speech') {
          showToast('No speech detected. Tap the microphone and speak clearly.', 'info');
        } else if (code === 'network') {
          showToast('Voice recognition failed. Check your internet connection or device speech pack.', 'info');
        } else if (code === 'not_available') {
          showToast('No speech recognition service is enabled on this device.', 'info');
        } else {
          showToast('Could not capture audio. Check microphone permissions and try again.', 'info');
        }
      }
    };

    window.addEventListener('umed-voice-search-started', handleNativeVoiceStarted);
    window.addEventListener('umed-voice-search-partial', handleNativeVoicePartial);
    window.addEventListener('umed-voice-search-result', handleNativeVoiceResult);
    window.addEventListener('umed-voice-search-error', handleNativeVoiceError);

    return () => {
      window.removeEventListener('umed-voice-search-started', handleNativeVoiceStarted);
      window.removeEventListener('umed-voice-search-partial', handleNativeVoicePartial);
      window.removeEventListener('umed-voice-search-result', handleNativeVoiceResult);
      window.removeEventListener('umed-voice-search-error', handleNativeVoiceError);
      if (blurTimeoutRef.current !== null) {
        window.clearTimeout(blurTimeoutRef.current);
      }
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
    };
  }, [applySpokenQuery, showToast]);

  const getNativeVoiceBridge = () => {
    if (typeof window === 'undefined') return undefined;
    const win = window as unknown as {
      UMEDAndroidBridge?: {
        isVoiceSearchAvailable?: () => boolean;
        startVoiceSearch?: (lang: string) => string;
        stopVoiceSearch?: () => void;
        hasMicrophonePermission?: () => boolean;
        requestMicrophonePermission?: () => boolean;
      };
      UMEDNativeDownloader?: {
        isVoiceSearchAvailable?: () => boolean;
        startVoiceSearch?: (lang: string) => string;
        stopVoiceSearch?: () => void;
      };
    };
    return win.UMEDAndroidBridge || win.UMEDNativeDownloader;
  };

  const stopVoiceSearch = () => {
    try {
      const nativeBridge = getNativeVoiceBridge();
      if (nativeBridge && typeof nativeBridge.stopVoiceSearch === 'function') {
        nativeBridge.stopVoiceSearch();
      }
    } catch {
      // ignore
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }
    setIsVoiceListening(false);
    setVoiceInterimText('');
  };

  const handleToggleVoiceSearch = () => {
    if (isVoiceListening) {
      stopVoiceSearch();
      return;
    }
    if (typeof window === 'undefined') return;

    // 1. Native Android dual-engine bridge (in-app SpeechRecognizer + RecognizerIntent fallback)
    const nativeBridge = getNativeVoiceBridge();
    if (nativeBridge && typeof nativeBridge.startVoiceSearch === 'function') {
      try {
        const raw = nativeBridge.startVoiceSearch(voiceLang);
        const parsed = raw ? JSON.parse(raw) : { ok: false };
        if (parsed?.permissionRequested) {
          showToast(
            parsed.message || 'Please allow microphone access to start voice search automatically.',
            'info'
          );
          return;
        }
        if (parsed?.ok) {
          setIsVoiceListening(true);
          setVoiceInterimText('');
          return;
        }
        showToast(
          parsed?.error || 'Could not start voice input on this device. Check audio and microphone settings.',
          'info'
        );
        return;
      } catch {
        showToast('Could not start voice input on Android. Please try again.', 'info');
        return;
      }
    }

    // 2. Web Speech API (Chrome / Edge / Safari / Mobile Browsers)
    const SpeechRecCtor = (
      window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionInstanceLike;
        webkitSpeechRecognition?: new () => SpeechRecognitionInstanceLike;
      }
    ).SpeechRecognition || (
      window as unknown as {
        webkitSpeechRecognition?: new () => SpeechRecognitionInstanceLike;
      }
    ).webkitSpeechRecognition;

    if (!SpeechRecCtor) {
      showToast('Voice input is not supported in this browser. Try Chrome or the Android app.', 'info');
      return;
    }

    try {
      const recognition = new SpeechRecCtor();
      recognition.lang = voiceLang;
      recognition.interimResults = true;
      recognition.continuous = false;
      recognition.maxAlternatives = 1;

      recognition.onstart = () => {
        setIsVoiceListening(true);
        setVoiceInterimText('');
      };

      recognition.onresult = (event: SpeechRecognitionEventLike) => {
        let finalTranscript = '';
        let interimTranscript = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const res = event.results[i];
          const text = res?.[0]?.transcript || '';
          if (res?.isFinal) {
            finalTranscript += text;
          } else {
            interimTranscript += text;
          }
        }
        const live = (finalTranscript || interimTranscript).trim();
        if (live) {
          setVoiceInterimText(live);
        }
        if (finalTranscript.trim()) {
          applySpokenQuery(finalTranscript);
        }
      };

      recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
        setIsVoiceListening(false);
        setVoiceInterimText('');
        recognitionRef.current = null;
        const code = event?.error || '';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          showToast('Microphone permission denied. Enable microphone access in browser settings.', 'info');
        } else if (code === 'no-speech') {
          showToast('No speech detected. Tap the microphone and speak clearly.', 'info');
        } else if (code === 'network') {
          showToast('Browser voice input requires an internet connection.', 'info');
        } else if (code !== 'aborted') {
          showToast('Voice recognition failed. Please try again.', 'info');
        }
      };

      recognition.onend = () => {
        setIsVoiceListening(false);
        setVoiceInterimText('');
        recognitionRef.current = null;
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsVoiceListening(false);
      setVoiceInterimText('');
      recognitionRef.current = null;
      showToast('Could not start voice listening. Check microphone permissions.', 'info');
    }
  };

  React.useEffect(() => {
    setVisibleLimit(60);
  }, [searchQuery, searchScope, selectedCategory]);

  const indexedTerms = useMemo(
    () =>
      terms.map((item) => {
        const termLower = (item.term || '').toLowerCase();
        const transLower = (item.translation || '').toLowerCase();
        const transArNorm = normalizeArabicForSearch(item.translation || '');
        const metaLower = `${item.umdCode || ''} ${item.specialty || ''}`.toLowerCase();
        const defRaw = `${item.definitionAr || ''} ${item.definitionEn || ''} ${item.clinicalNote || ''}`;
        const defLower = defRaw.toLowerCase();
        const defArNorm = normalizeArabicForSearch(defRaw);
        const exRaw = (Array.isArray(item.examples) ? item.examples : [])
          .map((ex) => `${ex.en || ''} ${ex.ar || ''}`)
          .join(' ');
        const exLower = exRaw.toLowerCase();
        const exArNorm = normalizeArabicForSearch(exRaw);
        const synLowers = (item.relations?.synonyms || []).map((v) => v.toLowerCase());
        return {
          item,
          termLower,
          transLower,
          transArNorm,
          metaLower,
          defLower,
          defArNorm,
          exLower,
          exArNorm,
          synLowers
        };
      }),
    [terms]
  );

  const filteredTerms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const qAr = normalizeArabicForSearch(searchQuery);
    const hasAr = /[\u0600-\u06FF]/.test(qAr);
    const results: DictionaryTerm[] = [];
    for (let i = 0; i < indexedTerms.length; i += 1) {
      const entry = indexedTerms[i];
      if (selectedCategory !== 'All' && resolveTermVocabCategory(entry.item) !== selectedCategory) {
        continue;
      }
      if (selectedVocabCategory !== 'All' && resolveTermVocabCategory(entry.item) !== selectedVocabCategory) continue;
      if (!q) {
        results.push(entry.item);
        continue;
      }

      const inTerm =
        entry.termLower.includes(q) ||
        entry.transLower.includes(q) ||
        (hasAr && qAr.length > 0 && entry.transArNorm.includes(qAr)) ||
        entry.metaLower.includes(q);
      if (searchScope === 'terms') {
        if (inTerm) results.push(entry.item);
        continue;
      }
      const inDef =
        entry.defLower.includes(q) ||
        (hasAr && qAr.length > 0 && entry.defArNorm.includes(qAr));
      if (searchScope === 'definitions') {
        if (inDef) results.push(entry.item);
        continue;
      }
      const inExamples =
        entry.exLower.includes(q) ||
        (hasAr && qAr.length > 0 && entry.exArNorm.includes(qAr));
      if (searchScope === 'examples') {
        if (inExamples) results.push(entry.item);
        continue;
      }
      if (inTerm || inDef || inExamples) {
        results.push(entry.item);
      }
    }
    return results;
  }, [indexedTerms, searchQuery, searchScope, selectedCategory, selectedVocabCategory]);

  const uniqueOfflineResults = useMemo(() => {
    if (offlineResults.length === 0) return offlineResults;
    const shownKeys = new Set(
      filteredTerms.map((t) => (t.termNormalized || t.term).trim().toLowerCase())
    );
    return offlineResults.filter(
      (entry) => !shownKeys.has(entry.term.trim().toLowerCase())
    );
  }, [offlineResults, filteredTerms]);

  const recentTerms = useMemo(() => {
    const termMap = new Map(terms.map((t) => [t.id, t]));
    return recentTermIds
      .map((id) => termMap.get(id))
      .filter((t): t is DictionaryTerm => Boolean(t));
  }, [terms, recentTermIds]);

  const suggestedTerms = useMemo(() => {
    const query = deferredDraftQuery.trim().toLowerCase();
    if (!query) return [];

    const scored: { item: DictionaryTerm; score: number }[] = [];
    for (let i = 0; i < indexedTerms.length; i += 1) {
      const entry = indexedTerms[i];
      if (selectedCategory !== 'All' && resolveTermVocabCategory(entry.item) !== selectedCategory) {
        continue;
      }
      if (selectedVocabCategory !== 'All' && resolveTermVocabCategory(entry.item) !== selectedVocabCategory) continue;
      let score = Number.POSITIVE_INFINITY;

      if (entry.termLower === query) score = 0;
      else if (entry.termLower.startsWith(query)) score = 1;
      else if (entry.synLowers.some((value) => value === query)) score = 2;
      else if (entry.synLowers.some((value) => value.startsWith(query))) score = 3;
      else if (entry.transLower.startsWith(query)) score = 4;
      else if (entry.termLower.includes(query) || entry.synLowers.some((value) => value.includes(query))) score = 5;
      else if (entry.transLower.includes(query)) score = 6;

      if (Number.isFinite(score)) {
        scored.push({ item: entry.item, score });
      }
    }

    return scored
      .sort(
        (a, b) =>
          a.score - b.score ||
          a.item.term.localeCompare(b.item.term, undefined, { sensitivity: 'base' })
      )
      .slice(0, 6)
      .map((entry) => entry.item);
  }, [indexedTerms, deferredDraftQuery, selectedCategory, selectedVocabCategory]);

  const handleSearchSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const query = draftQuery.trim();
    if (!query) {
      searchInputRef.current?.focus();
      return;
    }

    const selectedSuggestion =
      activeSuggestionIndex >= 0 ? suggestedTerms[activeSuggestionIndex] : undefined;
    if (selectedSuggestion) {
      handleSelectSuggestion(selectedSuggestion);
      return;
    }

    lastPushedQueryRef.current = query;
    setDraftQuery(query);
    onSearchQueryChange(query);
    setIsSearchFocused(false);
    setActiveSuggestionIndex(-1);
  };

  const handleSelectSuggestion = (item: DictionaryTerm) => {
    lastPushedQueryRef.current = item.term;
    setDraftQuery(item.term);
    onSearchQueryChange(item.term);
    setIsSearchFocused(false);
    setActiveSuggestionIndex(-1);
    onOpenTermDetail(item.id);
  };

  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    // Android WebView keyboards do not consistently dispatch the form submit event
    // for the IME Search/Enter action. Explicitly submit after text composition ends.
    if (
      event.key === 'Enter' &&
      !event.nativeEvent.isComposing &&
      !isComposingRef.current
    ) {
      event.preventDefault();
      const form = event.currentTarget.form;
      if (form) {
        if (typeof form.requestSubmit === 'function') {
          form.requestSubmit();
        } else {
          form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        }
      }
      return;
    }
    if (event.key === 'ArrowDown' && suggestedTerms.length > 0) {
      event.preventDefault();
      setActiveSuggestionIndex((current) =>
        current < suggestedTerms.length - 1 ? current + 1 : 0
      );
    } else if (event.key === 'ArrowUp' && suggestedTerms.length > 0) {
      event.preventDefault();
      setActiveSuggestionIndex((current) =>
        current > 0 ? current - 1 : suggestedTerms.length - 1
      );
    } else if (event.key === 'Escape') {
      setIsSearchFocused(false);
      setActiveSuggestionIndex(-1);
    }
  };

  const highlightMatch = (text: string, query: string) => {
    if (!query || !query.trim()) return text;
    const trimmed = query.trim();
    const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
    const lowerTarget = trimmed.toLowerCase();
    return parts.map((part, idx) =>
      part.toLowerCase() === lowerTarget ? (
        <mark
          key={idx}
          className="bg-emerald-500/25 text-emerald-900 dark:text-emerald-200 px-0 rounded-[2px] font-semibold"
        >
          {part}
        </mark>
      ) : (
        part
      )
    );
  };

  const isDefaultView = searchQuery.trim() === '' && selectedCategory === 'All';
  const displayedFilteredTerms = useMemo(
    () => filteredTerms.slice(0, visibleLimit),
    [filteredTerms, visibleLimit]
  );

  return (
    <div className="max-w-4xl mx-auto space-y-3 w-full overflow-x-clip box-border">
      {/* Two Completely Separated Dictionary Categories: Medical Terms vs Drugs */}
      <div
        role="tablist"
        aria-label="Dictionary categories"
        className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeDictionaryCategory === 'terms'}
          onClick={() => setActiveDictionaryCategory('terms')}
          className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
            activeDictionaryCategory === 'terms'
              ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5 shrink-0" />
          <span>Terms</span>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
            {(terms.length + OFFLINE_TOTAL_COUNT).toLocaleString()}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeDictionaryCategory === 'drugs'}
          onClick={() => setActiveDictionaryCategory('drugs')}
          className={`min-h-[38px] px-2.5 py-1.5 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
            activeDictionaryCategory === 'drugs'
              ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs'
              : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Pill className="w-3.5 h-3.5 shrink-0" />
          <span>Drugs</span>
          {drugsCount > 0 && (
            <span className="text-[10px] font-mono px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
              {drugsCount.toLocaleString()}
            </span>
          )}
        </button>
      </div>

      {activeDictionaryCategory === 'drugs' ? (
        <DrugsDictionaryView
          topics={topics}
          initialSelectedDrugId={initialSelectedDrugId}
          onInitialDrugConsumed={onInitialDrugConsumed}
          onOpenTopic={onOpenTopic}
          onToggleDrugTopicLink={onToggleDrugTopicLink}
          onTriggerTTS={onTriggerTTS}
          speakingKey={speakingKey}
          onCopyToClipboard={onCopyToClipboard}
          copiedId={copiedId}
          onOpenDrugImport={onOpenDrugImport}
          onSubPageOpenChange={onSubPageOpenChange}
          showToast={showToast}
        />
      ) : (
        <div className="space-y-5 w-full">
      {/* Search Bar, Submit Action, and Live Suggestions */}
      <div className="space-y-2 w-full">
        <form
          onSubmit={handleSearchSubmit}
          className="relative w-full"
          role="search"
        >
          <div className="relative flex-1 min-w-0">
            <Search className="w-5 h-5 text-emerald-600 dark:text-emerald-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={draftQuery}
              onChange={(event) => {
                const nextValue = event.target.value;
                setDraftQuery(nextValue);
                setActiveSuggestionIndex(-1);
                setIsSearchFocused(true);
                lastPushedQueryRef.current = nextValue;
                React.startTransition(() => {
                  onSearchQueryChange(nextValue);
                });
              }}
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={(event) => {
                isComposingRef.current = false;
                const committed = event.currentTarget.value;
                lastPushedQueryRef.current = committed;
                setDraftQuery(committed);
                onSearchQueryChange(committed);
              }}
              onFocus={() => {
                if (blurTimeoutRef.current !== null) {
                  window.clearTimeout(blurTimeoutRef.current);
                  blurTimeoutRef.current = null;
                }
                setIsSearchFocused(true);
              }}
              onPaste={(event) => {
                const pastedText = event.clipboardData?.getData('text/plain') || '';
                const inputEl = event.currentTarget;
                // Do not call preventDefault(): keep Android WebView InputConnection synchronized
                // so dismissing the soft keyboard never reverts or clears the pasted word.
                window.setTimeout(() => {
                  const domValue = inputEl?.value || '';
                  const resolved =
                    domValue || pastedText.replace(/[\r\n]+/g, ' ').trim();
                  if (!resolved) return;
                  isComposingRef.current = false;
                  lastPushedQueryRef.current = resolved;
                  setDraftQuery(resolved);
                  onSearchQueryChange(resolved);
                  setActiveSuggestionIndex(-1);
                  setIsSearchFocused(true);
                }, 0);
              }}
              onBlur={(event) => {
                isComposingRef.current = false;
                const latestValue = event.currentTarget.value ?? '';
                if (latestValue !== lastPushedQueryRef.current) {
                  lastPushedQueryRef.current = latestValue;
                  setDraftQuery(latestValue);
                  onSearchQueryChange(latestValue);
                }
                if (blurTimeoutRef.current !== null) {
                  window.clearTimeout(blurTimeoutRef.current);
                }
                blurTimeoutRef.current = window.setTimeout(() => {
                  setIsSearchFocused(false);
                  blurTimeoutRef.current = null;
                }, 220);
              }}
              onKeyDown={handleSearchKeyDown}
              dir="auto"
              autoComplete="on"
              autoCorrect="on"
              autoCapitalize="none"
              spellCheck={true}
              enterKeyHint="search"
              aria-label="Search terms"
              aria-autocomplete="list"
              aria-controls="dictionary-search-suggestions"
              aria-expanded={isSearchFocused && suggestedTerms.length > 0}
              placeholder="Search terms (English or Arabic)..."
              className="w-full min-h-[46px] pl-10 pr-20 py-2.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 text-sm text-slate-900 dark:text-white placeholder-slate-400 outline-none transition-colors shadow-sm [user-select:text] [-webkit-user-select:text]"
            />
            <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
              {draftQuery && (
                <button
                  type="button"
                  onClick={() => {
                    isComposingRef.current = false;
                    lastPushedQueryRef.current = '';
                    setDraftQuery('');
                    onSearchQueryChange('');
                    setActiveSuggestionIndex(-1);
                    searchInputRef.current?.focus();
                  }}
                  className="h-8 w-8 flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  title="Clear"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}

              <button
                type="button"
                onClick={handleToggleVoiceSearch}
                className={`h-8 w-8 flex items-center justify-center rounded-xl transition-all ${
                  isVoiceListening
                    ? 'bg-rose-600 text-white animate-pulse shadow-sm'
                    : 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                }`}
                title={isVoiceListening ? 'Stop voice input' : 'Voice search'}
                aria-label={isVoiceListening ? 'Stop voice input' : 'Start voice search'}
              >
                {isVoiceListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            </div>

            {isSearchFocused && suggestedTerms.length > 0 && (
              <div
                id="dictionary-search-suggestions"
                role="listbox"
                aria-label="Search suggestions"
                className="absolute top-full right-0 left-0 z-40 mt-2 overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl"
              >
                <div className="px-3.5 py-2 border-b border-slate-100 dark:border-slate-800 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  Matching suggestions · Select a term to view details
                </div>
                {suggestedTerms.map((item, index) => (
                  <div
                    key={item.id}
                    role="option"
                    aria-selected={activeSuggestionIndex === index}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => handleSelectSuggestion(item)}
                    className={`w-full min-h-[54px] px-3.5 py-2 flex items-center justify-between gap-2.5 text-left border-b last:border-b-0 border-slate-100 dark:border-slate-800 transition-colors cursor-pointer ${
                      activeSuggestionIndex === index
                        ? 'bg-emerald-500/10'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={(event) => {
                        event.stopPropagation();
                        onTriggerTTS(item.term, `search-sugg-${item.id}`, 'en-US');
                      }}
                      className={`min-h-[34px] min-w-[34px] flex items-center justify-center rounded-xl shrink-0 transition-colors ${
                        speakingKey === `search-sugg-${item.id}`
                          ? 'bg-emerald-600 text-white'
                          : 'text-slate-400 hover:bg-emerald-500/10 hover:text-emerald-600 dark:hover:text-emerald-400'
                      }`}
                      title="Pronounce term"
                      aria-label={`Pronounce ${item.term}`}
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                    <span className="min-w-0 flex-1">
                      <span dir="ltr" className="block text-left text-sm font-bold text-slate-900 dark:text-white truncate">
                        {item.term}
                      </span>
                      <span dir="auto" className="block text-xs text-emerald-700 dark:text-emerald-300 truncate mt-0.5">
                        {item.translation}
                      </span>
                    </span>
                    <span className="shrink-0 text-[10px] text-slate-400">
                      {item.category}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

        </form>

        {isVoiceListening && (
          <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping shrink-0" />
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-rose-700 dark:text-rose-300">
                  Listening ({voiceLang === 'en-US' ? 'English' : 'Arabic'})... Speak the word or term
                </div>
                {voiceInterimText ? (
                  <div dir="auto" className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate mt-0.5">
                    {voiceInterimText}
                  </div>
                ) : null}
              </div>
            </div>
            <button
              type="button"
              onClick={stopVoiceSearch}
              className="min-h-[34px] px-3 rounded-xl bg-rose-600 text-white text-xs font-extrabold shrink-0"
            >
              Stop
            </button>
          </div>
        )}

        <div className="flex items-center justify-start gap-1.5 pt-0.5 flex-wrap">
          <button
            type="button"
            onClick={onOpenFilterMenu}
            className={`h-8 px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap transition-colors ${
              selectedCategory !== 'All' || searchScope !== 'all'
                ? 'bg-emerald-600 text-white border-emerald-600 dark:bg-emerald-500 dark:text-slate-950 dark:border-emerald-400'
                : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-emerald-500/40'
            }`}
            aria-label="Filter"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
            <span>{selectedCategory === 'All' && searchScope === 'all' ? 'Filter' : activeFilterSummary}</span>
            <ChevronDown className="w-3 h-3 shrink-0 opacity-75" />
          </button>

          <button
            type="button"
            onClick={() => setVoiceLang((prev) => (prev === 'en-US' ? 'ar-SA' : 'en-US'))}
            className="h-8 px-2.5 rounded-lg border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-emerald-500/40 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 shrink-0 whitespace-nowrap transition-colors"
            title="Voice language"
            aria-label="Voice"
          >
            <Mic className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Voice: {voiceLang === 'en-US' ? 'EN' : 'AR'}</span>
          </button>
        </div>
      </div>

      {/* Dynamic Content Area */}
      {isDefaultView ? (
        <div className="space-y-3.5">
          {/* Sleek Single-Line Term of the Day Strip */}
          {termOfDay && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 px-3.5 py-2.5 flex items-center justify-between gap-2.5 shadow-xs">
              <button
                type="button"
                onClick={() => onOpenTermDetail(termOfDay.id)}
                className="min-w-0 flex-1 text-left group"
              >
                <span className="text-[10px] font-extrabold text-emerald-600 dark:text-emerald-400 block leading-none mb-1">
                  Featured
                </span>
                <span
                  dir="ltr"
                  className="block text-sm font-bold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 break-words leading-snug transition-colors"
                >
                  {termOfDay.term}
                </span>
              </button>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onTriggerTTS(termOfDay.term, `tod-tts-${termOfDay.id}`, 'en-US')}
                  className={`min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl transition-colors ${
                    speakingKey === `tod-tts-${termOfDay.id}`
                      ? 'bg-emerald-600 text-white'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-emerald-600 dark:text-emerald-400'
                  }`}
                  title="Pronounce featured term"
                  aria-label="Pronounce featured term"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onShuffleTermOfDay}
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 transition-colors"
                  title="Shuffle term"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={(e) => onToggleFavoriteTerm(termOfDay.id, e)}
                  className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-amber-500"
                  title="Favorite"
                >
                  <Star
                    className={`w-3.5 h-3.5 ${
                      termOfDay.favorite ? 'fill-amber-400' : ''
                    }`}
                  />
                </button>
              </div>
            </div>
          )}

          {/* Recently Searched Terms List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2 px-1">
              <h3 className="text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5 min-w-0">
                <Clock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="truncate">Recent</span>
                <span className="text-[11px] px-1.5 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-mono tabular-nums shrink-0">
                  {recentTerms.length}
                </span>
              </h3>
              {recentTerms.length > 0 && onClearRecentTerms && (
                <button
                  type="button"
                  onClick={onClearRecentTerms}
                  className="text-[11px] font-bold text-slate-400 hover:text-rose-500 dark:hover:text-rose-400 flex items-center gap-1 shrink-0 whitespace-nowrap transition-colors"
                  title="Clear recent search history"
                >
                  <Trash2 className="w-3 h-3 shrink-0" />
                  <span>Clear History</span>
                </button>
              )}
            </div>

            {recentTerms.length > 0 ? (
              <div className="divide-y divide-slate-200/75 dark:divide-slate-800/80 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-xs">
                {recentTerms.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => onOpenTermDetail(item.id)}
                    className="px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 active:bg-emerald-500/10 transition-colors cursor-pointer flex items-center justify-between gap-2.5 group"
                  >
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onTriggerTTS(item.term, `recent-tts-${item.id}`, 'en-US');
                        }}
                        className={`min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl transition-colors ${
                          speakingKey === `recent-tts-${item.id}`
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-400 hover:bg-emerald-500/10 hover:text-emerald-600 dark:hover:text-emerald-400'
                        }`}
                        title="Pronounce term"
                        aria-label={`Pronounce ${item.term}`}
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => onToggleFavoriteTerm(item.id, e)}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-amber-500"
                        title="Favorite"
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            item.favorite ? 'fill-amber-400 text-amber-400' : ''
                          }`}
                        />
                      </button>
                      {onRemoveRecentTerm && (
                        <button
                          type="button"
                          onClick={(e) => onRemoveRecentTerm(item.id, e)}
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-300 hover:text-rose-500 dark:text-slate-600 dark:hover:text-rose-400 transition-colors"
                          title="Remove from recent"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-left">
                      <span
                        dir="ltr"
                        className="text-sm sm:text-[15px] font-bold text-slate-900 dark:text-slate-100 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors break-words"
                      >
                        {item.term}
                      </span>
                      <span dir="auto" className="text-xs sm:text-sm font-bold text-emerald-700 dark:text-emerald-400 break-words">
                        {item.translation}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 text-center space-y-2 shadow-xs">
                <Clock className="w-6 h-6 text-slate-400 mx-auto" />
                <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                  No recently searched terms yet
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Search in English or Arabic across your saved vocabulary and the built-in offline dictionary.
                </p>
                <div className="pt-1 flex items-center justify-center">
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">
                    <BookOpen className="w-3 h-3" />
                    <span>189,788 offline terms ready</span>
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* Filtered Search Results View — Compact English Terms */
        <div className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <span className="text-xs text-slate-600 dark:text-slate-300 font-medium">
              Matching terms:{' '}
              <strong className="text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
                {(filteredTerms.length + uniqueOfflineResults.length).toLocaleString()}
              </strong>
            </span>
            <div className="flex items-center gap-2">
              <select
                value={selectedVocabCategory}
                onChange={(e) => setSelectedVocabCategory(e.target.value as VocabularyCategory | 'All')}
                aria-label="Vocabulary category"
                className="min-h-[30px] px-2 py-1 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[10px] font-bold"
              >
                <option value="All">All vocabulary</option>
                {VOCABULARY_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
              <button
                type="button"
                onClick={() => { setSelectedVocabCategory('All'); onResetFilters(); }}
                className="text-xs text-emerald-600 dark:text-emerald-400 hover:underline font-bold"
              >
                Reset Filters
              </button>
            </div>
          </div>

          {filteredTerms.length === 0 ? (
            !offlineLoading && uniqueOfflineResults.length === 0 ? (
              <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3">
                <AlertCircle className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-200">
                  No translation found for "<bdi>{searchQuery}</bdi>"
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  You can add it manually to your personal dictionary and study pool:
                </p>
                <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                  <button
                    type="button"
                    onClick={() => onAddNewTermFromQuery(searchQuery)}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold shadow-xs inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>Add "<bdi>{searchQuery}</bdi>" to Library</span>
                  </button>
                </div>
              </div>
            ) : null
          ) : (
            <>
              <div className="divide-y divide-slate-200/75 dark:divide-slate-800/80 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-xs">
                {displayedFilteredTerms.map((item) => (
                  <div
                    key={item.id}
                    onClick={() => onOpenTermDetail(item.id)}
                    className="px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 active:bg-emerald-500/10 transition-colors cursor-pointer flex items-center justify-between gap-2.5 group"
                  >
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onTriggerTTS(item.term, `search-res-${item.id}`, 'en-US');
                        }}
                        className={`min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl transition-colors ${
                          speakingKey === `search-res-${item.id}`
                            ? 'bg-emerald-600 text-white'
                            : 'text-slate-400 hover:bg-emerald-500/10 hover:text-emerald-600 dark:hover:text-emerald-400'
                        }`}
                        title="Pronounce term"
                        aria-label={`Pronounce ${item.term}`}
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => onToggleFavoriteTerm(item.id, e)}
                        className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-400 hover:text-amber-500 shrink-0"
                        title="Favorite"
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            item.favorite ? 'fill-amber-400 text-amber-400' : ''
                          }`}
                        />
                      </button>
                    </div>

                    <div className="flex-1 min-w-0 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-left">
                      <span
                        dir="ltr"
                        className="text-sm sm:text-[15px] font-bold text-slate-900 dark:text-slate-100 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors break-words"
                      >
                        {highlightMatch(item.term, searchQuery)}
                      </span>
                      <span dir="auto" className="text-xs sm:text-sm font-bold text-emerald-700 dark:text-emerald-400 break-words">
                        {highlightMatch(item.translation, searchQuery)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {filteredTerms.length > visibleLimit && (
                <div className="flex items-center justify-center pt-2">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((prev) => prev + 80)}
                    className="min-h-[42px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold transition-colors shadow-xs"
                  >
                    Show {Math.min(80, filteredTerms.length - visibleLimit).toLocaleString()} more ({(filteredTerms.length - visibleLimit).toLocaleString()} left)
                  </button>
                </div>
              )}
            </>
          )}

          {/* Built-in Offline Dictionary (WHO Medical + General English) */}
          {(searchQuery.trim().length >= 2 || selectedCategory !== 'All' || selectedVocabCategory !== 'All') && (offlineLoading || uniqueOfflineResults.length > 0) && (
            <div className="pt-1 space-y-2">
              <div className="flex items-center justify-between gap-2 px-1">
                <h3 className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 shrink-0" />
                  <span>Built-in Offline Dictionary</span>
                </h3>
                <span className="text-[11px] font-bold text-slate-400 font-mono tabular-nums">
                  {offlineLoading ? 'Searching...' : `${uniqueOfflineResults.length} results`}
                </span>
              </div>
              {uniqueOfflineResults.length > 0 && (
                <div className="divide-y divide-slate-200/75 dark:divide-slate-800/80 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-500/25 overflow-hidden shadow-xs">
                  {uniqueOfflineResults.map((entry, idx) => {
                    const isMed = entry.vocabCategory === 'Medical';
                    const isSaved = savedTermKeys.has(entry.term.trim().toLowerCase());
                    const morph = isMed ? deriveCompoundTermMorphology(entry.term) : null;
                    return (
                      <div
                        key={`${entry.source}-${entry.term}-${idx}`}
                        onClick={() => onQuickAddOfflineTerm?.(entry)}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onTriggerTTS(entry.term, `off-tts-${idx}`, 'en-US', 0.94);
                            }}
                            className={`min-h-[34px] min-w-[34px] flex items-center justify-center rounded-xl transition-colors ${
                              speakingKey === `off-tts-${idx}`
                                ? 'bg-emerald-600 text-white'
                                : 'text-slate-400 hover:bg-emerald-500/10 hover:text-emerald-600'
                            }`}
                            title="Pronounce"
                            aria-label={`Pronounce ${entry.term}`}
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                          {onQuickAddOfflineTerm && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onQuickAddOfflineTerm(entry);
                              }}
                              className={`min-h-[32px] px-2.5 py-1 rounded-xl text-[11px] font-extrabold transition-colors inline-flex items-center gap-1 ${
                                isSaved
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-emerald-600/10 hover:bg-emerald-600 text-emerald-700 dark:text-emerald-300 hover:text-white'
                              }`}
                              title={isSaved ? 'Open saved term' : 'Save & add to Study Pool'}
                            >
                              {isSaved ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                              <span>{isSaved ? 'Saved' : 'Add'}</span>
                            </button>
                          )}
                        </div>
                        <div className="flex-1 min-w-0 space-y-0.5 text-left">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span dir="ltr" className="text-sm font-bold text-slate-900 dark:text-slate-100 break-words">
                                {entry.term}
                              </span>
                              <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold ${
                                isMed
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                              }`}>
                                {isMed ? 'Medical · WHO' : 'General'}
                              </span>
                            </div>
                            <span dir="auto" className="text-xs sm:text-sm font-bold text-emerald-700 dark:text-emerald-400 break-words">
                              {entry.translation}
                            </span>
                          </div>
                          {morph && morph.parts && morph.parts.length >= 2 && (
                            <div className="flex items-center gap-1 flex-wrap text-[10px] text-slate-500 dark:text-slate-400 pt-0.5">
                              {morph.parts.map((part, pIdx) => (
                                <span key={`${part.affix}-${pIdx}`} className="inline-flex items-center gap-0.5">
                                  {pIdx > 0 && <span>+</span>}
                                  <b dir="ltr" className="font-mono text-emerald-600 dark:text-emerald-400">{part.affix}</b>
                                  <span>({part.meaningAr})</span>
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}
        </div>
      )}
    </div>
  );
};

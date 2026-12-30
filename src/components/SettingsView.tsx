import { StorageAndReleaseCard } from './StorageAndReleaseCard';
import { usePracticalArabicEnabled } from '../services/ecgLanguagePref';
import {
  PublicExportNoticeConfig,
  loadPublicExportNoticeConfig,
  savePublicExportNoticeConfig,
  resetPublicExportNoticeConfig
} from '../services/exportNoticeService';
import React, { useEffect, useRef, useState } from 'react';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import {
  Sun,
  Moon,
  Wifi,
  WifiOff,
  FolderSync,
  FolderOpen,
  Download,
  Upload,
  RotateCcw,
  Trash2,
  ChevronRight,
  Share2,
  RefreshCw,
  Smartphone,
  Copy,
  Check,
  Layers,
  X,
  Send,
  Type,
  Palette,
  Sparkles,
  Key,
  Eye,
  EyeOff,
  ChevronDown,
  Search,
  Volume2,
  FileText
} from 'lucide-react';
import {
  DataBackupRecord,
  VersionMetadata,
  OnlineUpdateConfig,
  OnlineUpdateStatus,
  AppFontFamily,
  AppFontSizeScale,
  AppFontColor,
  AppColorTheme
} from '../types/lexicon';
import {
  APP_FONT_COLORS,
  APP_FONT_FAMILIES,
  APP_FONT_MAX_PERCENT,
  APP_FONT_MIN_PERCENT,
  APP_FONT_SIZE_PRESETS,
  APP_FONT_STEP,
  clampFontScalePercent,
  percentToScaleId,
  resolveAppFontCss,
  scaleIdToPercent
} from '../utils/typographyConfig';
import { usePWAInstall, useOnlineStatus } from '../hooks/usePWAInstall';
import { ImportGroupsPanel } from './ImportGroupsPanel';
import {
  TelegramBackupConfig,
  TelegramBackupSchedule,
  TelegramBackupMode,
  TelegramBackupFileFormat,
  ConciseDataSummary,
  loadTelegramBackupConfig,
  saveTelegramBackupConfig,
  testTelegramConnection,
  uploadPendingMediaToTelegramChannel
} from '../services/telegramBackupService';
import {
  AiExplanationConfig,
  AiProviderProfileId,
  ProviderProfileConfig,
  ExplanationSourceMode,
  AvailableAiModel,
  PROVIDER_PRESETS,
  loadAiExplanationConfig,
  saveAiExplanationConfig,
  getCachedAvailableAiModels,
  fetchAvailableAiModels,
  testAiExplanationConnection,
  getCachedExplanationsCount,
  clearCachedTermExplanations,
  getConfiguredProvidersCount,
  getAvailableVoiceOptions,
  testAiVoiceConnection
} from '../services/termExplanationService';
import {
  LocalDownloadRecord,
  verifyLocalStoragePersistence,
  getDownloadedFilesHistory,
  openSavedDownloadFile,
  shareSavedDownloadFile
} from '../utils/downloadHelper';
import { MobileSafeInput, MobileSafeNumericInput } from './MobileSafeInput';

interface SettingsViewProps {
  isDark: boolean;
  onToggleDark: (nextDark: boolean) => void;
  fontFamily: AppFontFamily;
  onChangeFontFamily: (next: AppFontFamily) => void;
  fontSizeScale: AppFontSizeScale;
  onChangeFontSizeScale: (next: AppFontSizeScale) => void;
  fontScalePercent?: number;
  onChangeFontScalePercent?: (nextPercent: number) => void;
  fontColor: AppFontColor;
  onChangeFontColor: (next: AppFontColor) => void;
  colorTheme: AppColorTheme;
  onChangeColorTheme: (next: AppColorTheme) => void;
  conflictPolicy: 'ignore' | 'overwrite' | 'merge';
  onChangeConflictPolicy: (nextPolicy: 'ignore' | 'overwrite' | 'merge') => void;
  simulatedOffline: boolean;
  onToggleSimulatedOffline: () => void;
  recentTermsCount: number;
  onClearRecentTerms: () => void;
  dbMetrics: {
    totalTerms: number;
    localLoadedTerms: number;
    totalSentences: number;
    totalTopics?: number;
    totalGraphEdges: number;
    actualSizeKb: number;
  };
  versionMetadata: VersionMetadata;
  onlineUpdateConfig: OnlineUpdateConfig;
  onlineUpdateStatus: OnlineUpdateStatus;
  onUpdateOnlineConfig: (nextConfig: OnlineUpdateConfig) => void;
  onCheckForUpdates: (options?: { isStartup?: boolean; forceInstall?: boolean }) => Promise<void>;
  onRunLiveServerOtaTest: () => Promise<void>;
  onRollbackToPreviousVersion: () => Promise<void>;
  backupHistory: DataBackupRecord[];
  onCreateManualBackup: () => void;
  onRestoreBackupById: (backupId: string) => void;
  onDeleteBackupById: (backupId: string) => void;
  onExportBackup: () => void;
  onExportZipPackage: () => void;
  onImportPackageFile: (file: File) => void;
  onShareDataFile: () => void;
  onResetDefaults: () => void;
  lastBackupTime: string;
  telegramConfig?: TelegramBackupConfig;
  onUpdateTelegramConfig?: (nextConfig: TelegramBackupConfig) => void;
  onTriggerTelegramBackupNow?: (
    overrideConfig?: TelegramBackupConfig,
    onProgress?: (progress: { percent: number; stage: string }) => void
  ) => Promise<{
    ok: boolean;
    message: string;
    summary?: ConciseDataSummary;
  }>;
  onRestoreFromTelegramNow?: (
    overrideConfig?: TelegramBackupConfig,
    onProgress?: (progress: { percent: number; stage: string }) => void
  ) => Promise<{
    ok: boolean;
    message: string;
  }>;
  currentDataSummary?: ConciseDataSummary;
  lastImportedOrCopiedSummary?: ConciseDataSummary | null;
  onSubPageOpenChange?: (isOpen: boolean) => void;
}

type SettingsModalType =
  | null
  | 'typography'
  | 'theme'
  | 'conflict'
  | 'backup'
  | 'telegram'
  | 'ai_explanation'
  | 'export_notice'
  | 'imports'
  | 'reset';

const COLOR_THEME_OPTIONS: Array<{
  id: AppColorTheme;
  label: string;
  swatchClass: string;
  surfacePreviewClass: string;
}> = [
  {
    id: 'emerald',
    label: 'Emerald',
    swatchClass: 'bg-emerald-500',
    surfacePreviewClass: 'bg-[#0c211b] border-emerald-500/40'
  },
  {
    id: 'blue',
    label: 'Blue',
    swatchClass: 'bg-blue-500',
    surfacePreviewClass: 'bg-[#0b192e] border-blue-500/40'
  },
  {
    id: 'indigo',
    label: 'Indigo',
    swatchClass: 'bg-indigo-500',
    surfacePreviewClass: 'bg-[#12132e] border-indigo-500/40'
  },
  {
    id: 'teal',
    label: 'Teal',
    swatchClass: 'bg-teal-500',
    surfacePreviewClass: 'bg-[#0a2124] border-teal-500/40'
  },
  {
    id: 'violet',
    label: 'Violet',
    swatchClass: 'bg-violet-500',
    surfacePreviewClass: 'bg-[#1a112e] border-violet-500/40'
  },
  {
    id: 'amber',
    label: 'Amber',
    swatchClass: 'bg-amber-500',
    surfacePreviewClass: 'bg-[#241a0b] border-amber-500/40'
  },
  {
    id: 'rose',
    label: 'Rose',
    swatchClass: 'bg-rose-500',
    surfacePreviewClass: 'bg-[#260e16] border-rose-500/40'
  }
];

const CONFLICT_LABELS: Record<'merge' | 'overwrite' | 'ignore', string> = {
  merge: 'Merge',
  overwrite: 'Overwrite',
  ignore: 'Ignore'
};

const TELEGRAM_SCHEDULE_LABELS: Record<TelegramBackupSchedule, string> = {
  off: 'Off',
  '1h': 'Every Hour',
  '6h': 'Every 6 Hours',
  '12h': 'Every 12 Hours',
  daily: 'Daily',
  weekly: 'Weekly',
  custom_hours: 'Custom (Hours)',
  on_change: 'On Change'
};

const TELEGRAM_BACKUP_MODE_LABELS: Record<TelegramBackupMode, string> = {
  single_complete_file: 'Single Complete Backup File',
  notes_and_scheduled_full: 'Instant Change Notes + Scheduled Full Backup',
  with_separate_media: 'Full Backup + Separate Media Upload'
};

export const SettingsView: React.FC<SettingsViewProps> = ({
  isDark,
  onToggleDark,
  fontFamily,
  onChangeFontFamily,
  fontSizeScale,
  onChangeFontSizeScale,
  fontScalePercent,
  onChangeFontScalePercent,
  fontColor,
  onChangeFontColor,
  colorTheme,
  onChangeColorTheme,
  conflictPolicy,
  onChangeConflictPolicy,
  simulatedOffline,
  onToggleSimulatedOffline,
  recentTermsCount,
  onClearRecentTerms,
  dbMetrics,
  backupHistory,
  onCreateManualBackup,
  onRestoreBackupById,
  onDeleteBackupById,
  onExportBackup,
  onExportZipPackage,
  onImportPackageFile,
  onShareDataFile,
  onResetDefaults,
  telegramConfig,
  onUpdateTelegramConfig,
  onTriggerTelegramBackupNow,
  onRestoreFromTelegramNow,
  currentDataSummary,
  lastImportedOrCopiedSummary,
  onSubPageOpenChange
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const botTokenInputRef = useRef<HTMLInputElement | null>(null);
  const chatIdInputRef = useRef<HTMLInputElement | null>(null);
  const [practicalArabic, setPracticalArabic] = usePracticalArabicEnabled();
  const [activeModal, setActiveModal] = useState<SettingsModalType>(null);
  const [exportNotice, setExportNotice] = useState<PublicExportNoticeConfig>(() => loadPublicExportNoticeConfig());
  const [draftNotice, setDraftNotice] = useState<PublicExportNoticeConfig>(() => loadPublicExportNoticeConfig());
  const [noticeSavedFlash, setNoticeSavedFlash] = useState<boolean>(false);
  const [aiConfig, setAiConfig] = useState<AiExplanationConfig>(() => loadAiExplanationConfig());
  const [draftAiProfile, setDraftAiProfile] = useState<AiProviderProfileId>(() => loadAiExplanationConfig().activeProfile);
  const [draftAiProfiles, setDraftAiProfiles] = useState<Record<AiProviderProfileId, ProviderProfileConfig>>(() => loadAiExplanationConfig().profiles);
  const [draftAiSourceMode, setDraftAiSourceMode] = useState<ExplanationSourceMode>(() => loadAiExplanationConfig().sourceMode);
  const [draftAiVoiceEnabled, setDraftAiVoiceEnabled] = useState<boolean>(() => loadAiExplanationConfig().aiVoiceEnabled);
  const [draftAiVoiceModel, setDraftAiVoiceModel] = useState<string>(() => loadAiExplanationConfig().aiVoiceModel);
  const [draftAiVoiceProvider, setDraftAiVoiceProvider] = useState<AiProviderProfileId | 'auto'>(() => loadAiExplanationConfig().aiVoiceProvider || 'auto');
  const [draftAutoFailover, setDraftAutoFailover] = useState<boolean>(() => loadAiExplanationConfig().autoFailoverEnabled !== false);
  const [aiVoiceTesting, setAiVoiceTesting] = useState<boolean>(false);
  const [aiVoiceFeedback, setAiVoiceFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [showAiApiKey, setShowAiApiKey] = useState<boolean>(false);
  const [aiTesting, setAiTesting] = useState<boolean>(false);
  const [aiFeedback, setAiFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [cachedExplanationsCount, setCachedExplanationsCount] = useState<number>(() => getCachedExplanationsCount());
  const [availableAiModels, setAvailableAiModels] = useState<AvailableAiModel[]>([]);
  const [availableTtsModels, setAvailableTtsModels] = useState<AvailableAiModel[]>([]);
  const [isLoadingModels, setIsLoadingModels] = useState<boolean>(false);
  const [modelsProbeProgress, setModelsProbeProgress] = useState<{ checked: number; total: number; working: number } | null>(null);
  const [modelsPopupOpen, setModelsPopupOpen] = useState<boolean>(false);
  const [modelSearchQuery, setModelSearchQuery] = useState<string>('');

  const activeDraftProfile = draftAiProfiles[draftAiProfile];
  const activePreset = PROVIDER_PRESETS[draftAiProfile];

  const updateActiveDraftProfile = (patch: Partial<ProviderProfileConfig>) => {
    setDraftAiProfiles((prev) => ({
      ...prev,
      [draftAiProfile]: {
        ...prev[draftAiProfile],
        ...patch
      }
    }));
  };

  const buildCurrentDraftConfig = (): AiExplanationConfig => {
    const prof = draftAiProfiles[draftAiProfile];
    return {
      activeProfile: draftAiProfile,
      provider: activePreset.provider,
      apiKey: prof.apiKey,
      model: prof.model,
      baseUrl: prof.baseUrl || activePreset.baseUrl,
      sourceMode: draftAiSourceMode,
      aiVoiceEnabled: draftAiVoiceEnabled,
      aiVoiceModel: draftAiVoiceModel || prof.ttsModel || activePreset.defaultTtsModel,
      aiVoiceProvider: draftAiVoiceProvider,
      autoFailoverEnabled: draftAutoFailover,
      profiles: draftAiProfiles
    };
  };

  const handleLoadVerifiedModels = async (forceRefresh = false, openPopupAfter = false) => {
    const prof = draftAiProfiles[draftAiProfile];
    const apiKey = (prof.apiKey || '').trim();
    const baseUrl = prof.baseUrl || activePreset.baseUrl;
    if (!apiKey) {
      setAvailableAiModels([]);
      setAvailableTtsModels([]);
      return;
    }

    if (!forceRefresh) {
      const cached = getCachedAvailableAiModels({
        provider: activePreset.provider,
        apiKey,
        baseUrl
      });
      if (cached && cached.models.length > 0) {
        setAvailableAiModels(cached.models);
        setAvailableTtsModels(cached.ttsModels);
        if (openPopupAfter) {
          setModelSearchQuery('');
          setModelsPopupOpen(true);
        }
        return;
      }
    }

    setIsLoadingModels(true);
    setModelsProbeProgress(null);
    setAiFeedback(null);
    try {
      const res = await fetchAvailableAiModels(
        { provider: activePreset.provider, apiKey, baseUrl },
        {
          forceRefresh,
          verifyLive: true,
          onProgress: (checked, total, working) => {
            setModelsProbeProgress({ checked, total, working });
          }
        }
      );
      if (res.ok && res.models.length > 0) {
        setAvailableAiModels(res.models);
        setAvailableTtsModels(res.ttsModels || []);
        const currentModel = (prof.model || '').trim();
        if (!res.models.some((m) => m.id === currentModel)) {
          updateActiveDraftProfile({ model: res.models[0].id });
        }
        if (res.ttsModels && res.ttsModels.length > 0 && !draftAiVoiceModel) {
          setDraftAiVoiceModel(res.ttsModels[0].id);
        }
        setAiFeedback({
          ok: true,
          text: `تم العثور على ${res.models.length} نموذج يعمل فعلياً (مرتبة من الأسرع).`
        });
        if (openPopupAfter) {
          setModelSearchQuery('');
          setModelsPopupOpen(true);
        }
      } else {
        setAvailableAiModels([]);
        setAvailableTtsModels(res.ttsModels || []);
        if (res.errorMessage) {
          setAiFeedback({ ok: false, text: res.errorMessage });
        }
      }
    } finally {
      setIsLoadingModels(false);
      setModelsProbeProgress(null);
    }
  };

  useEffect(() => {
    onSubPageOpenChange?.(activeModal !== null);
    return () => onSubPageOpenChange?.(false);
  }, [activeModal, onSubPageOpenChange]);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);
  const [isSendingTelegram, setIsSendingTelegram] = useState<boolean>(false);
  const [isTestingTelegram, setIsTestingTelegram] = useState<boolean>(false);
  const [isSyncingTelegramMedia, setIsSyncingTelegramMedia] = useState<boolean>(false);
  const [isRestoringTelegram, setIsRestoringTelegram] = useState<boolean>(false);
  const [telegramProgress, setTelegramProgress] = useState<{
    percent: number;
    stage: string;
    mode: 'upload' | 'restore';
  } | null>(null);
  const [telegramFeedback, setTelegramFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [draftBotToken, setDraftBotToken] = useState<string>(
    () => telegramConfig?.botToken || loadTelegramBackupConfig().botToken || ''
  );
  const [draftChatId, setDraftChatId] = useState<string>(
    () => telegramConfig?.chatId || loadTelegramBackupConfig().chatId || ''
  );
  const [customIntervalText, setCustomIntervalText] = useState<string>(
    () => String(telegramConfig?.customIntervalHours ?? 4)
  );
  const [showBotTokenPlain, setShowBotTokenPlain] = useState<boolean>(false);
  const [localVerifyFeedback, setLocalVerifyFeedback] = useState<string | null>(null);
  const [downloadedFilesList, setDownloadedFilesList] = useState<LocalDownloadRecord[]>(
    () => getDownloadedFilesHistory()
  );
  const [previewDownloadedFile, setPreviewDownloadedFile] =
    useState<LocalDownloadRecord | null>(null);

  useAndroidBackHandler(
    Boolean(modelsPopupOpen || previewDownloadedFile),
    () => {
      if (modelsPopupOpen) {
        setModelsPopupOpen(false);
        return true;
      }
      if (previewDownloadedFile) {
        setPreviewDownloadedFile(null);
        return true;
      }
      return false;
    },
    BACK_PRIORITY.POPUP
  );

  useAndroidBackHandler(
    Boolean(activeModal),
    () => {
      setActiveModal(null);
      return true;
    },
    BACK_PRIORITY.MODAL
  );

  const isAutoFontScale = fontSizeScale === 'auto';
  const effectiveScalePercent = clampFontScalePercent(
    typeof fontScalePercent === 'number'
      ? fontScalePercent
      : scaleIdToPercent(fontSizeScale)
  );

  const applyDynamicScalePercent = (nextPct: number) => {
    const clamped = clampFontScalePercent(nextPct);
    onChangeFontScalePercent?.(clamped);
    onChangeFontSizeScale(percentToScaleId(clamped));
  };

  const activeFontOption =
    APP_FONT_FAMILIES.find((f) => f.id === fontFamily) || APP_FONT_FAMILIES[0];
  const activeFontColorOption =
    APP_FONT_COLORS.find((c) => c.id === fontColor) || APP_FONT_COLORS[0];
  const activeThemeOption =
    COLOR_THEME_OPTIONS.find((th) => th.id === colorTheme) || COLOR_THEME_OPTIONS[0];
  const conflictLabel = CONFLICT_LABELS[conflictPolicy];

  useEffect(() => {
    const refreshDownloads = () => {
      setDownloadedFilesList(getDownloadedFilesHistory());
    };
    window.addEventListener('umed:download-recorded', refreshDownloads);
    return () => window.removeEventListener('umed:download-recorded', refreshDownloads);
  }, []);

  // Sync draft credentials from persisted config only if draft is empty and persisted has values
  useEffect(() => {
    const stored = loadTelegramBackupConfig();
    const incomingToken = telegramConfig?.botToken || stored.botToken || '';
    const incomingChatId = telegramConfig?.chatId || stored.chatId || '';
    if (incomingToken && !draftBotToken) {
      setDraftBotToken(incomingToken);
    }
    if (incomingChatId && !draftChatId) {
      setDraftChatId(incomingChatId);
    }
  }, [telegramConfig?.botToken, telegramConfig?.chatId, draftBotToken, draftChatId]);

  const syncAndPersistTelegramDraft = (overrides?: Partial<TelegramBackupConfig>): TelegramBackupConfig => {
    const stored = loadTelegramBackupConfig();
    const base = telegramConfig || stored;
    const liveToken =
      overrides?.botToken !== undefined
        ? overrides.botToken
        : botTokenInputRef.current?.value ?? draftBotToken ?? base.botToken ?? '';
    const liveChatId =
      overrides?.chatId !== undefined
        ? overrides.chatId
        : chatIdInputRef.current?.value ?? draftChatId ?? base.chatId ?? '';
    const nextSchedule = overrides?.schedule ?? base.schedule ?? 'daily';
    const hasCreds = Boolean(liveToken.trim() && liveChatId.trim());

    const nextCfg: TelegramBackupConfig = {
      ...stored,
      ...base,
      ...overrides,
      botToken: liveToken,
      chatId: liveChatId,
      schedule: nextSchedule,
      enabled:
        nextSchedule === 'off'
          ? false
          : hasCreds
          ? true
          : Boolean(overrides?.enabled ?? base.enabled)
    };

    const saved = saveTelegramBackupConfig(nextCfg);
    onUpdateTelegramConfig?.(saved);
    return saved;
  };

  const { isInstallable, isCapacitorNative, install } = usePWAInstall();
  const browserOnline = useOnlineStatus();
  const effectiveOnline = browserOnline && !simulatedOffline;

  const shareableAppUrl =
    typeof window !== 'undefined'
      ? window.location.origin.replace('//ais-dev-', '//ais-pre-')
      : '';

  const handleCopyAppUrl = () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(shareableAppUrl);
      } else {
        const area = document.createElement('textarea');
        area.value = shareableAppUrl;
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
      }
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onImportPackageFile(file);
    e.target.value = '';
    setActiveModal(null);
  };

  const handleTestTelegram = async () => {
    const currentToken = (
      botTokenInputRef.current?.value ??
      draftBotToken ??
      telegramConfig?.botToken ??
      ''
    ).trim();
    const currentChatId = (
      chatIdInputRef.current?.value ??
      draftChatId ??
      telegramConfig?.chatId ??
      ''
    ).trim();

    setDraftBotToken(currentToken);
    setDraftChatId(currentChatId);
    const savedBeforeTest = syncAndPersistTelegramDraft({
      botToken: currentToken,
      chatId: currentChatId
    });

    setIsTestingTelegram(true);
    setTelegramFeedback(null);
    const res = await testTelegramConnection(
      savedBeforeTest.botToken,
      savedBeforeTest.chatId
    );
    syncAndPersistTelegramDraft({
      botToken: currentToken,
      chatId: currentChatId
    });
    setTelegramFeedback(res);
    setIsTestingTelegram(false);
  };

  const handleSendTelegramNow = async () => {
    if (!onTriggerTelegramBackupNow) return;
    const currentToken = (
      botTokenInputRef.current?.value ??
      draftBotToken ??
      telegramConfig?.botToken ??
      ''
    ).trim();
    const currentChatId = (
      chatIdInputRef.current?.value ??
      draftChatId ??
      telegramConfig?.chatId ??
      ''
    ).trim();

    setDraftBotToken(currentToken);
    setDraftChatId(currentChatId);
    const savedCfg = syncAndPersistTelegramDraft({
      botToken: currentToken,
      chatId: currentChatId
    });

    setIsSendingTelegram(true);
    setTelegramFeedback(null);
    setTelegramProgress({ percent: 5, stage: 'Preparing backup package...', mode: 'upload' });
    try {
      const res = await onTriggerTelegramBackupNow(savedCfg, (prog) => {
        setTelegramProgress({ ...prog, mode: 'upload' });
      });
      syncAndPersistTelegramDraft({
        botToken: currentToken,
        chatId: currentChatId
      });
      setTelegramFeedback({ ok: res.ok, message: res.message });
    } finally {
      setIsSendingTelegram(false);
      setTelegramProgress(null);
    }
  };

  const handleSyncTelegramMediaNow = async () => {
    const currentToken = (
      botTokenInputRef.current?.value ??
      draftBotToken ??
      telegramConfig?.botToken ??
      ''
    ).trim();
    const currentChatId = (
      chatIdInputRef.current?.value ??
      draftChatId ??
      telegramConfig?.chatId ??
      ''
    ).trim();

    setDraftBotToken(currentToken);
    setDraftChatId(currentChatId);
    const savedCfg = syncAndPersistTelegramDraft({
      botToken: currentToken,
      chatId: currentChatId
    });

    setIsSyncingTelegramMedia(true);
    setTelegramFeedback(null);
    const mediaRes = await uploadPendingMediaToTelegramChannel(savedCfg, {
      skipIfSimulatedOffline: simulatedOffline
    });
    const fresh = loadTelegramBackupConfig();
    onUpdateTelegramConfig?.(fresh);
    setTelegramFeedback({ ok: mediaRes.ok, message: mediaRes.message });
    setIsSyncingTelegramMedia(false);
  };

  const handleRestoreTelegramNow = async () => {
    if (!onRestoreFromTelegramNow) return;
    const currentToken = (
      botTokenInputRef.current?.value ??
      draftBotToken ??
      telegramConfig?.botToken ??
      ''
    ).trim();
    const currentChatId = (
      chatIdInputRef.current?.value ??
      draftChatId ??
      telegramConfig?.chatId ??
      ''
    ).trim();

    setDraftBotToken(currentToken);
    setDraftChatId(currentChatId);
    const savedCfg = syncAndPersistTelegramDraft({
      botToken: currentToken,
      chatId: currentChatId
    });

    setIsRestoringTelegram(true);
    setTelegramFeedback(null);
    setTelegramProgress({ percent: 10, stage: 'Connecting to Telegram...', mode: 'restore' });
    try {
      const res = await onRestoreFromTelegramNow(savedCfg, (prog) => {
        setTelegramProgress({ ...prog, mode: 'restore' });
      });
      setTelegramFeedback({ ok: res.ok, message: res.message });
    } finally {
      setIsRestoringTelegram(false);
      setTelegramProgress(null);
    }
  };

  const summaryToShow =
    currentDataSummary ||
    lastImportedOrCopiedSummary ||
    telegramConfig?.lastBackupSummary;

  return (
    <div className="max-w-3xl mx-auto w-full pb-6 space-y-3">
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.zip,application/json,application/zip,application/x-zip-compressed,application/octet-stream,*/*"
        onChange={handleFileChange}
        className="hidden"
      />

      {/* Concise Data Definition Strip */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400">
            Storage
          </div>
          <div className="text-xs font-bold text-slate-700 dark:text-slate-200 mt-0.5 leading-relaxed break-words">
            {summaryToShow
              ? summaryToShow.shortText
              : `${dbMetrics.totalTerms} Terms · ${dbMetrics.totalTopics || 0} Topics · ${dbMetrics.totalSentences} Sentences`}
          </div>
        </div>
        <span className="px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-[11px] font-mono font-bold text-slate-600 dark:text-slate-300 shrink-0">
          {summaryToShow ? `${summaryToShow.sizeKB} KB` : `${dbMetrics.actualSizeKb} KB`}
        </span>
      </div>


      {/* Compact Settings List Card */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800/80 overflow-hidden">
        {/* 1. Dark / Light Appearance */}
        <div className="px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-white">
            {isDark ? (
              <Moon className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <Sun className="w-4 h-4 text-amber-500 shrink-0" />
            )}
            <span>Theme</span>
          </div>

          <button
            type="button"
            onClick={() => onToggleDark(!isDark)}
            className="min-h-[34px] px-3 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-slate-800 dark:text-slate-200 transition-colors"
          >
            {isDark ? 'Dark' : 'Light'}
          </button>
        </div>

        {/* 1a. Global Practical Lab Language (Default: English Only) */}
        <div className="px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              Practical Lab Language
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {practicalArabic ? 'English + Arabic study hints across ECG Lab' : 'English Only (CVS / OSCE exam standard)'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setPracticalArabic(!practicalArabic)}
            className={`min-h-[34px] px-3 py-1 rounded-xl text-xs font-extrabold transition-colors shrink-0 ${
              practicalArabic
                ? 'bg-emerald-600 text-white hover:bg-emerald-500'
                : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200'
            }`}
          >
            {practicalArabic ? 'EN + AR' : 'English Only'}
          </button>
        </div>

        {/* 1b. Font Family, Font Size (up to 125%), & Font Color */}
        <button
          type="button"
          onClick={() => setActiveModal('typography')}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left"
        >
          <div className="flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-white">
            <Type className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>Font</span>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500 dark:text-slate-400 min-w-0">
            <span
              className="w-2.5 h-2.5 rounded-full border border-slate-300 dark:border-slate-600 shrink-0"
              style={{
                backgroundColor: isDark
                  ? activeFontColorOption.swatchDark
                  : activeFontColorOption.swatchLight
              }}
            />
            <span className="truncate font-mono">
              {activeFontOption.label} · {isAutoFontScale ? 'Auto' : `${effectiveScalePercent}%`}
            </span>
            <ChevronRight className="w-4 h-4 shrink-0" />
          </div>
        </button>

        {/* 1c. Color Theme */}
        <button
          type="button"
          onClick={() => setActiveModal('theme')}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left"
        >
          <div className="flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-white">
            <Palette className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>Color</span>
          </div>

          <div className="flex items-center gap-2 text-xs font-bold text-slate-500 dark:text-slate-400">
            <span
              className={`w-3 h-3 rounded-full shrink-0 ${activeThemeOption.swatchClass}`}
            />
            <span>{activeThemeOption.label}</span>
            <ChevronRight className="w-4 h-4 shrink-0" />
          </div>
        </button>

        {/* 3. Telegram Backup */}
        <button
          type="button"
          onClick={() => {
            setTelegramFeedback(null);
            const latestCfg = telegramConfig || loadTelegramBackupConfig();
            if (latestCfg.botToken && !draftBotToken) {
              setDraftBotToken(latestCfg.botToken);
            }
            if (latestCfg.chatId && !draftChatId) {
              setDraftChatId(latestCfg.chatId);
            }
            setActiveModal('telegram');
          }}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left"
        >
          <div className="flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-white">
            <Send className="w-4 h-4 text-sky-500 shrink-0" />
            <span>Telegram</span>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500 dark:text-slate-400">
            <span
              className={
                (telegramConfig?.botToken || draftBotToken).trim() &&
                (telegramConfig?.chatId || draftChatId).trim()
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : ''
              }
            >
              {(telegramConfig?.botToken || draftBotToken).trim() &&
              (telegramConfig?.chatId || draftChatId).trim()
                ? TELEGRAM_SCHEDULE_LABELS[telegramConfig?.schedule || 'daily']
                : 'Setup'}
            </span>
            <ChevronRight className="w-4 h-4" />
          </div>
        </button>

        {/* 3b. AI & Term Explanations */}
        <button
          type="button"
          onClick={() => {
            const latestAi = loadAiExplanationConfig();
            setAiConfig(latestAi);
            setDraftAiProfile(latestAi.activeProfile);
            setDraftAiProfiles(latestAi.profiles);
            setDraftAiSourceMode(latestAi.sourceMode);
            setDraftAiVoiceEnabled(latestAi.aiVoiceEnabled);
            setDraftAiVoiceModel(latestAi.aiVoiceModel);
            setDraftAiVoiceProvider(latestAi.aiVoiceProvider || 'auto');
            setDraftAutoFailover(latestAi.autoFailoverEnabled !== false);
            setAiVoiceFeedback(null);
            setAiFeedback(null);
            setCachedExplanationsCount(getCachedExplanationsCount());
            const cached = getCachedAvailableAiModels({
              provider: PROVIDER_PRESETS[latestAi.activeProfile].provider,
              apiKey: latestAi.apiKey,
              baseUrl: latestAi.baseUrl
            });
            setAvailableAiModels(cached?.models || []);
            setAvailableTtsModels(cached?.ttsModels || []);
            setActiveModal('ai_explanation');
          }}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left"
        >
          <div className="flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-white">
            <Sparkles className="w-4 h-4 text-violet-500 shrink-0" />
            <span>AI Explanations</span>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500 dark:text-slate-400">
            <span
              className={
                aiConfig.sourceMode === 'ai_then_web' && aiConfig.apiKey.trim()
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : ''
              }
            >
              {aiConfig.sourceMode === 'web_only'
                ? 'Web Only'
                : aiConfig.apiKey.trim()
                ? PROVIDER_PRESETS[aiConfig.activeProfile]?.label || 'AI'
                : 'Setup'}
            </span>
            <ChevronRight className="w-4 h-4" />
          </div>
        </button>

        {/* 3b. Public Export Notice & Attribution */}
        <button
          type="button"
          onClick={() => {
            const latest = loadPublicExportNoticeConfig();
            setExportNotice(latest);
            setDraftNotice(latest);
            setNoticeSavedFlash(false);
            setActiveModal('export_notice');
          }}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left"
        >
          <div className="flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-white">
            <FileText className="w-4 h-4 text-sky-500 shrink-0" />
            <span>Public Export Notice &amp; Attribution</span>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500 dark:text-slate-400">
            <span className={exportNotice.enabled ? 'text-emerald-600 dark:text-emerald-400' : ''}>
              {exportNotice.enabled ? 'Active' : 'Off'}
            </span>
            <ChevronRight className="w-4 h-4" />
          </div>
        </button>

        {/* 4. Backup & Restore */}
        <button
          type="button"
          onClick={() => setActiveModal('backup')}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left"
        >
          <div className="flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-white">
            <FolderSync className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>Backup</span>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-500 dark:text-slate-400">
            <span>{backupHistory.length}</span>
            <ChevronRight className="w-4 h-4" />
          </div>
        </button>

        {/* 7. Search History */}
        <div className="px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-white">
            <Trash2 className="w-4 h-4 text-slate-400 shrink-0" />
            <span>History</span>
          </div>

          <button
            type="button"
            disabled={recentTermsCount === 0}
            onClick={onClearRecentTerms}
            className="min-h-[34px] px-3 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-40 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors"
          >
            Clear ({recentTermsCount})
          </button>
        </div>

        {/* 8. App Install / Link */}
        {!isCapacitorNative && (
          <div className="px-4 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-white">
              <Smartphone className="w-4 h-4 text-emerald-500 shrink-0" />
              <span>Install</span>
            </div>

            <div className="flex items-center gap-1.5">
              {isInstallable && (
                <button
                  type="button"
                  onClick={() => void install()}
                  className="min-h-[34px] px-3 py-1 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-bold"
                >
                  Install
                </button>
              )}
              <button
                type="button"
                onClick={handleCopyAppUrl}
                className="min-h-[34px] px-3 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Link</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* 8b. Import Groups (Secondary Popup) */}
        <button
          type="button"
          onClick={() => setActiveModal('imports')}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors text-left"
        >
          <div className="flex items-center gap-2.5 text-sm font-bold text-slate-900 dark:text-white">
            <FolderOpen className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>Import Groups</span>
          </div>

          <ChevronRight className="w-4 h-4 text-slate-400" />
        </button>

        {/* 9. Factory Reset */}
        <button
          type="button"
          onClick={() => setActiveModal('reset')}
          className="w-full px-4 py-3.5 flex items-center justify-between gap-3 hover:bg-rose-500/5 transition-colors text-left"
        >
          <div className="flex items-center gap-2.5 text-sm font-bold text-rose-600 dark:text-rose-400">
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>Reset</span>
          </div>

          <ChevronRight className="w-4 h-4 text-rose-400" />
        </button>
      </div>

      <StorageAndReleaseCard />

      {/* ====================================================================
          POP-UP MODALS FOR MULTI-OPTION SETTINGS
         ==================================================================== */}
      {activeModal && (
        <div
          onClick={() => {
            if (isSendingTelegram || isRestoringTelegram) return;
            setActiveModal(null);
          }}
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={
              activeModal === 'ai_explanation'
                ? 'w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl max-h-[88dvh] flex flex-col overflow-hidden'
                : 'w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl max-h-[86dvh] overflow-y-auto'
            }
          >
            {/* Modal 0: Public Export Welcome, Disclaimer & Attribution */}
            {activeModal === 'export_notice' && (
              <>
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-sky-500" />
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                      Public Export Notice &amp; Attribution
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveModal(null)}
                    aria-label="Close"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-3 text-xs">
                  <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                    Applies automatically to all exported standalone HTML files (Study, Exam, Mind Maps, ECG), HD PNG footers, and public XML/UMED packages — without cluttering internal app screens.
                  </p>

                  <label className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 cursor-pointer">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">Show Welcome &amp; Disclaimer Card</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">Shown once per browser session on opened HTML exports</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={draftNotice.enabled}
                      onChange={(e) => setDraftNotice((prev) => ({ ...prev, enabled: e.target.checked }))}
                      className="w-4 h-4 accent-emerald-500"
                    />
                  </label>

                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 dark:text-slate-300">Brand / Badge Name</label>
                    <input
                      type="text"
                      value={draftNotice.brandName}
                      onChange={(e) => setDraftNotice((prev) => ({ ...prev, brandName: e.target.value }))}
                      maxLength={90}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-2">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-300">Title (Arabic)</label>
                      <input
                        type="text"
                        dir="rtl"
                        value={draftNotice.titleAr}
                        onChange={(e) => setDraftNotice((prev) => ({ ...prev, titleAr: e.target.value }))}
                        maxLength={120}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-slate-700 dark:text-slate-300">Title (English)</label>
                      <input
                        type="text"
                        dir="ltr"
                        value={draftNotice.titleEn}
                        onChange={(e) => setDraftNotice((prev) => ({ ...prev, titleEn: e.target.value }))}
                        maxLength={120}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 dark:text-slate-300">Educational Notice / Disclaimer (Arabic)</label>
                    <textarea
                      dir="rtl"
                      rows={3}
                      value={draftNotice.disclaimerAr}
                      onChange={(e) => setDraftNotice((prev) => ({ ...prev, disclaimerAr: e.target.value }))}
                      maxLength={700}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white resize-y"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 dark:text-slate-300">Educational Notice / Disclaimer (English)</label>
                    <textarea
                      dir="ltr"
                      rows={3}
                      value={draftNotice.disclaimerEn}
                      onChange={(e) => setDraftNotice((prev) => ({ ...prev, disclaimerEn: e.target.value }))}
                      maxLength={700}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white resize-y"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="font-bold text-slate-700 dark:text-slate-300">Build &amp; Design Attribution Footer</label>
                    <input
                      type="text"
                      value={draftNotice.attributionLine}
                      onChange={(e) => setDraftNotice((prev) => ({ ...prev, attributionLine: e.target.value }))}
                      maxLength={180}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white"
                    />
                  </div>

                  {/* Live Compact Preview */}
                  <div className="rounded-2xl p-3 bg-slate-950 border border-slate-700 space-y-1.5 text-slate-100">
                    <div className="inline-block text-[10px] font-extrabold text-sky-400 bg-sky-500/15 border border-sky-400/30 rounded-full px-2 py-0.5">
                      {draftNotice.brandName || 'UMEDT'}
                    </div>
                    {draftNotice.titleAr && <div dir="rtl" className="text-xs font-extrabold">{draftNotice.titleAr}</div>}
                    {draftNotice.titleEn && <div dir="ltr" className="text-[11px] font-bold text-slate-400">{draftNotice.titleEn}</div>}
                    {draftNotice.disclaimerAr && <p dir="rtl" className="text-[11px] text-slate-200 leading-relaxed">{draftNotice.disclaimerAr}</p>}
                    {draftNotice.attributionLine && (
                      <div className="text-[10px] font-bold text-emerald-300 bg-emerald-500/10 border border-emerald-400/25 rounded-lg px-2 py-1 text-center">
                        {draftNotice.attributionLine}
                      </div>
                    )}
                  </div>

                  {noticeSavedFlash && (
                    <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 text-center">
                      Saved — all future public exports will use this notice.
                    </div>
                  )}

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        const def = resetPublicExportNoticeConfig();
                        setExportNotice(def);
                        setDraftNotice(def);
                        setNoticeSavedFlash(true);
                      }}
                      className="px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Reset Default
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const saved = savePublicExportNoticeConfig(draftNotice);
                        setExportNotice(saved);
                        setDraftNotice(saved);
                        setNoticeSavedFlash(true);
                      }}
                      className="flex-1 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold"
                    >
                      Save Notice
                    </button>
                  </div>
                </div>
              </>
            )}

            {/* Modal A: Typography (Font Size up to 125%, Font Family & Font Color) */}
            {activeModal === 'typography' && (
              <>
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <Type className="w-4 h-4 text-emerald-500" />
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                      Font
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveModal(null)}
                    aria-label="Close"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-4 text-xs">
                  {/* Live Preview Card */}
                  <div
                    className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5"
                    style={{ fontFamily: resolveAppFontCss(fontFamily) }}
                  >
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      <span>Live Preview</span>
                      <span className="font-mono tabular-nums">
                        {isAutoFontScale ? 'Auto' : `${effectiveScalePercent}%`} ·{' '}
                        {activeFontColorOption.label}
                      </span>
                    </div>
                    <p className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
                      Myocardial Infarction — Clinical Reference
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      Clear clinical typography scaled smoothly across all screens.
                    </p>
                  </div>

                  {/* Dynamic Font Scale Slider (75% - 125%) + Auto Option */}
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-slate-800 dark:text-slate-100">
                        Font Size
                      </span>
                      <span className="px-2.5 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-mono font-extrabold tabular-nums">
                        {isAutoFontScale
                          ? 'Auto (100%)'
                          : `${effectiveScalePercent}% (${Math.round((16 * effectiveScalePercent) / 100)}px)`}
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => applyDynamicScalePercent(effectiveScalePercent - APP_FONT_STEP)}
                        disabled={!isAutoFontScale && effectiveScalePercent <= APP_FONT_MIN_PERCENT}
                        className="min-h-[38px] min-w-[38px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-extrabold text-sm flex items-center justify-center hover:border-emerald-500 disabled:opacity-40"
                        aria-label="Decrease"
                      >
                        A-
                      </button>

                      <input
                        type="range"
                        min={APP_FONT_MIN_PERCENT}
                        max={APP_FONT_MAX_PERCENT}
                        step={APP_FONT_STEP}
                        value={effectiveScalePercent}
                        onChange={(e) => applyDynamicScalePercent(Number(e.target.value))}
                        className="flex-1 accent-emerald-600 cursor-pointer h-2 rounded-lg"
                        aria-label="Font Size"
                      />

                      <button
                        type="button"
                        onClick={() => applyDynamicScalePercent(effectiveScalePercent + APP_FONT_STEP)}
                        disabled={!isAutoFontScale && effectiveScalePercent >= APP_FONT_MAX_PERCENT}
                        className="min-h-[38px] min-w-[38px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-extrabold text-base flex items-center justify-center hover:border-emerald-500 disabled:opacity-40"
                        aria-label="Increase"
                      >
                        A+
                      </button>
                    </div>

                    {/* Quick Presets up to 125% */}
                    <div className="grid grid-cols-5 gap-1.5">
                      {APP_FONT_SIZE_PRESETS.map((sizeOpt) => {
                        const active =
                          sizeOpt.id === 'auto'
                            ? isAutoFontScale
                            : !isAutoFontScale && Math.abs(effectiveScalePercent - sizeOpt.percent) <= 2;
                        return (
                          <button
                            key={sizeOpt.id}
                            type="button"
                            onClick={() => {
                              if (sizeOpt.id === 'auto') {
                                onChangeFontSizeScale('auto');
                              } else {
                                applyDynamicScalePercent(sizeOpt.percent);
                              }
                            }}
                            className={`min-h-[40px] px-1.5 py-1.5 rounded-xl border font-bold flex flex-col items-center justify-center transition-colors ${
                              active
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            <span className="text-[11px] leading-tight">{sizeOpt.label}</span>
                            <span className="font-mono text-[9px] opacity-85 tabular-nums">
                              {sizeOpt.badge}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Font Color */}
                  <div className="space-y-2">
                    <span className="font-extrabold text-slate-700 dark:text-slate-200 block">
                      Font Color
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {APP_FONT_COLORS.map((colorOpt) => {
                        const active = fontColor === colorOpt.id;
                        return (
                          <button
                            key={colorOpt.id}
                            type="button"
                            onClick={() => onChangeFontColor(colorOpt.id)}
                            className={`min-h-[40px] px-2.5 py-1.5 rounded-xl border text-left flex items-center justify-between gap-1.5 transition-colors ${
                              active
                                ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <span
                                className="w-4 h-4 rounded-full border border-slate-300 dark:border-slate-600 shrink-0"
                                style={{
                                  backgroundColor: isDark ? colorOpt.swatchDark : colorOpt.swatchLight
                                }}
                              />
                              <span className="font-bold text-[11px] truncate">
                                {colorOpt.label}
                              </span>
                            </span>
                            {active && <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Font Family */}
                  <div className="space-y-2">
                    <span className="font-extrabold text-slate-700 dark:text-slate-200 block">
                      Font Family
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {APP_FONT_FAMILIES.map((fontOpt) => {
                        const active = fontFamily === fontOpt.id;
                        return (
                          <button
                            key={fontOpt.id}
                            type="button"
                            onClick={() => onChangeFontFamily(fontOpt.id)}
                            style={{ fontFamily: fontOpt.cssFamily }}
                            className={`min-h-[44px] px-3 py-1.5 rounded-xl border text-left flex items-center justify-between gap-1.5 transition-colors ${
                              active
                                ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            <div className="min-w-0">
                              <span className="font-extrabold text-xs block truncate">
                                {fontOpt.label}
                              </span>
                              <span className="text-[10px] opacity-70 block truncate">
                                {fontOpt.preview}
                              </span>
                            </div>
                            {active && <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* Modal B: App Color Theme */}
            {activeModal === 'theme' && (
              <>
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <Palette className="w-4 h-4 text-emerald-500" />
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                      Color
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveModal(null)}
                    aria-label="Close"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  {COLOR_THEME_OPTIONS.map((themeOpt) => {
                    const active = colorTheme === themeOpt.id;
                    return (
                      <button
                        key={themeOpt.id}
                        type="button"
                        onClick={() => {
                          onChangeColorTheme(themeOpt.id);
                          setActiveModal(null);
                        }}
                        className={`min-h-[52px] px-3 py-2.5 rounded-xl border font-bold flex items-center justify-between gap-2 transition-colors ${
                          active
                            ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 ${themeOpt.surfacePreviewClass}`}
                          >
                            <span className={`w-3 h-3 rounded-full ${themeOpt.swatchClass}`} />
                          </span>
                          <span className="truncate">{themeOpt.label}</span>
                        </div>
                        {active && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            {/* Modal 0: Telegram Backup & Periodic Schedule */}
            {activeModal === 'telegram' && telegramConfig && onUpdateTelegramConfig && (
              <>
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <Send className="w-4 h-4 text-sky-500" />
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                      Telegram
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={isSendingTelegram || isRestoringTelegram}
                    onClick={() => setActiveModal(null)}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white disabled:opacity-40"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Concise Data Summary Box */}
                {currentDataSummary && (
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1 text-xs">
                    <div className="flex items-center justify-between font-bold text-emerald-600 dark:text-emerald-400">
                      <span>Data:</span>
                      <span className="font-mono">{currentDataSummary.sizeKB} KB</span>
                    </div>
                    <div className="text-slate-700 dark:text-slate-300 font-bold">
                      {currentDataSummary.shortText} · Favorites: {currentDataSummary.favoritesCount}
                    </div>
                    {telegramConfig.lastBackupAt && (
                      <div className="text-[11px] text-slate-400">
                        Last backup: {new Date(telegramConfig.lastBackupAt).toLocaleString('en-US')}
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-3 text-xs">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="font-extrabold text-slate-700 dark:text-slate-200 block">
                        Bot Token *
                      </label>
                      <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                        Protected
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <MobileSafeInput
                        ref={botTokenInputRef}
                        type={showBotTokenPlain ? 'text' : 'password'}
                        dir="ltr"
                        value={draftBotToken}
                        onValueChange={(val) => {
                          setDraftBotToken(val);
                          syncAndPersistTelegramDraft({ botToken: val });
                        }}
                        onBlur={(e) => {
                          const val = e.currentTarget.value;
                          setDraftBotToken(val);
                          syncAndPersistTelegramDraft({ botToken: val });
                        }}
                        placeholder="123456789:ABCdefGHIjklMNOpqrsTUVwxyz"
                        className="flex-1 min-w-0 min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-left focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowBotTokenPlain((prev) => !prev)}
                        className="min-h-[40px] px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-300 shrink-0"
                      >
                        {showBotTokenPlain ? 'Hide' : 'Show'}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="font-extrabold text-slate-700 dark:text-slate-200 block">
                      Channel ID *
                    </label>
                    <MobileSafeInput
                      ref={chatIdInputRef}
                      type="text"
                      dir="ltr"
                      value={draftChatId}
                      onValueChange={(val) => {
                        setDraftChatId(val);
                        syncAndPersistTelegramDraft({ chatId: val });
                      }}
                      onBlur={(e) => {
                        const val = e.currentTarget.value;
                        setDraftChatId(val);
                        syncAndPersistTelegramDraft({ chatId: val });
                      }}
                      placeholder="e.g., 987654321 or -100123456789"
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-left focus:outline-none focus:border-emerald-500"
                    />
                  </div>

                  {/* Backup Mode Selection */}
                  <div className="space-y-1.5">
                    <label className="font-extrabold text-slate-700 dark:text-slate-200 block">
                      Backup Mode:
                    </label>
                    <div className="space-y-1.5">
                      {(
                        [
                          'single_complete_file',
                          'notes_and_scheduled_full',
                          'with_separate_media'
                        ] as TelegramBackupMode[]
                      ).map((modeKey) => {
                        const activeMode =
                          (telegramConfig.backupMode || 'single_complete_file') === modeKey;
                        return (
                          <button
                            key={modeKey}
                            type="button"
                            onClick={() =>
                              syncAndPersistTelegramDraft({
                                backupMode: modeKey,
                                sendInstantChangeNotes: modeKey === 'notes_and_scheduled_full',
                                includeMediaFilesOnSync: modeKey === 'with_separate_media',
                                includeDictionaryAndTerms: true,
                                includeTopicsAndHierarchy: true
                              })
                            }
                            className={`w-full min-h-[42px] px-3 py-2 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 ${
                              activeMode
                                ? 'bg-emerald-500/10 border-emerald-500 text-emerald-800 dark:text-emerald-200'
                                : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            <span className="font-extrabold text-xs">
                              {TELEGRAM_BACKUP_MODE_LABELS[modeKey]}
                            </span>
                            {activeMode && (
                              <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Backup File Format */}
                  <div className="space-y-1.5">
                    <label className="font-extrabold text-slate-700 dark:text-slate-200 block">
                      Format:
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { key: 'json', label: 'JSON' },
                          { key: 'zip', label: 'ZIP' }
                        ] as Array<{ key: TelegramBackupFileFormat; label: string }>
                      ).map((fmt) => {
                        const activeFmt =
                          (telegramConfig.backupFileFormat || 'json') === fmt.key;
                        return (
                          <button
                            key={fmt.key}
                            type="button"
                            onClick={() =>
                              syncAndPersistTelegramDraft({ backupFileFormat: fmt.key })
                            }
                            className={`min-h-[40px] px-3 py-2 rounded-xl border font-bold text-center transition-colors ${
                              activeFmt
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {fmt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Periodic Schedule Selector */}
                  <div className="space-y-1.5">
                    <label className="font-extrabold text-slate-700 dark:text-slate-200 block">
                      Schedule:
                    </label>
                    <select
                      value={telegramConfig.schedule}
                      onChange={(e) => {
                        const nextSched = e.target.value as TelegramBackupSchedule;
                        syncAndPersistTelegramDraft({
                          schedule: nextSched,
                          enabled: nextSched !== 'off'
                        });
                      }}
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-bold"
                    >
                      {(Object.keys(TELEGRAM_SCHEDULE_LABELS) as TelegramBackupSchedule[]).map(
                        (schedKey) => (
                          <option key={schedKey} value={schedKey}>
                            {TELEGRAM_SCHEDULE_LABELS[schedKey]}
                          </option>
                        )
                      )}
                    </select>

                    {telegramConfig.schedule === 'custom_hours' && (
                      <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                        <span className="font-bold text-slate-700 dark:text-slate-300 shrink-0">
                          Interval:
                        </span>
                        <MobileSafeNumericInput
                          allowDecimal
                          min={0.25}
                          max={720}
                          fallbackOnBlur={4}
                          value={customIntervalText}
                          onRawChange={setCustomIntervalText}
                          onNumberChange={(v) => {
                            if (v !== null && v >= 0.25) {
                              syncAndPersistTelegramDraft({
                                customIntervalHours: Math.max(0.25, Math.min(720, v))
                              });
                            }
                          }}
                          placeholder="4"
                          className="w-24 min-h-[38px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-center font-bold focus:outline-none focus:border-emerald-500"
                        />
                        <span className="text-[11px] text-slate-500">hours</span>
                      </div>
                    )}
                  </div>

                  {telegramProgress && (isSendingTelegram || isRestoringTelegram) && (
                    <div className="p-3 rounded-xl border border-sky-500/35 bg-sky-500/10 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-sky-700 dark:text-sky-300">
                        <span className="truncate">{telegramProgress.stage}</span>
                        <span className="font-mono shrink-0">{telegramProgress.percent}%</span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            telegramProgress.mode === 'restore' ? 'bg-emerald-500' : 'bg-sky-500'
                          }`}
                          style={{ width: `${Math.max(4, Math.min(100, telegramProgress.percent))}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {telegramFeedback && (
                    <div
                      className={`p-3 rounded-xl border font-bold leading-relaxed ${
                        telegramFeedback.ok
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                          : 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                      }`}
                    >
                      {telegramFeedback.message}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      disabled={
                        isTestingTelegram ||
                        isSendingTelegram ||
                        isSyncingTelegramMedia ||
                        isRestoringTelegram
                      }
                      onClick={() => void handleTestTelegram()}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${isTestingTelegram ? 'animate-spin' : ''}`}
                      />
                      <span>Test</span>
                    </button>

                    <button
                      type="button"
                      disabled={
                        isSendingTelegram ||
                        isTestingTelegram ||
                        isSyncingTelegramMedia ||
                        isRestoringTelegram
                      }
                      onClick={() => void handleSendTelegramNow()}
                      className="min-h-[38px] px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{isSendingTelegram ? 'Sending...' : 'Sync'}</span>
                    </button>
                  </div>

                  {onRestoreFromTelegramNow && (
                    <button
                      type="button"
                      disabled={
                        isRestoringTelegram ||
                        isSendingTelegram ||
                        isTestingTelegram ||
                        isSyncingTelegramMedia
                      }
                      onClick={() => void handleRestoreTelegramNow()}
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <Download
                        className={`w-3.5 h-3.5 ${isRestoringTelegram ? 'animate-bounce' : ''}`}
                      />
                      <span>
                        {isRestoringTelegram ? 'Restoring...' : 'Restore'}
                      </span>
                    </button>
                  )}

                  {telegramConfig.backupMode === 'with_separate_media' && (
                    <button
                      type="button"
                      disabled={
                        isSyncingTelegramMedia ||
                        isSendingTelegram ||
                        isTestingTelegram ||
                        isRestoringTelegram
                      }
                      onClick={() => void handleSyncTelegramMediaNow()}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 font-bold flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <Upload
                        className={`w-3.5 h-3.5 ${isSyncingTelegramMedia ? 'animate-pulse' : ''}`}
                      />
                      <span>
                        {isSyncingTelegramMedia ? 'Syncing media...' : 'Sync Media'}
                      </span>
                    </button>
                  )}
                </div>
              </>
            )}

            {/* Modal 1: Conflict Policy */}
            {activeModal === 'conflict' && (
              <>
                <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Duplicates
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveModal(null)}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="space-y-1.5">
                  {(['merge', 'overwrite', 'ignore'] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        onChangeConflictPolicy(opt);
                        setActiveModal(null);
                      }}
                      className={`w-full min-h-[38px] px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center justify-between border ${
                        conflictPolicy === opt
                          ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span>{CONFLICT_LABELS[opt]}</span>
                      {conflictPolicy === opt && (
                        <Check className="w-4 h-4 text-emerald-500" />
                      )}
                    </button>
                  ))}
                </div>
              </>
            )}

            {/* Modal 3: Backup & Restore Offline */}
            {activeModal === 'backup' && (
              <>
                <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Backup
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveModal(null)}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Concise Data Summary inside Backup Modal */}
                {currentDataSummary && (
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1 text-xs">
                    <div className="flex items-center justify-between font-bold text-emerald-600 dark:text-emerald-400">
                      <span>Data</span>
                      <span className="font-mono">{currentDataSummary.sizeKB} KB</span>
                    </div>
                    <div className="text-slate-700 dark:text-slate-300 font-bold">
                      {currentDataSummary.shortText}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      onExportBackup();
                      setTimeout(() => {
                        const check = verifyLocalStoragePersistence();
                        const dl = check.lastDownload;
                        setDownloadedFilesList(getDownloadedFilesHistory());
                        if (dl && dl.verified) {
                          setLocalVerifyFeedback(
                            dl.verifiedOnDisk
                              ? `Verified JSON file saved at: ${dl.savedPath} (${dl.sizeKB} KB)`
                              : `JSON file (${dl.sizeKB} KB) sent to browser downloads.`
                          );
                        }
                      }, 300);
                    }}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 font-extrabold flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>JSON</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onExportZipPackage();
                      setTimeout(() => {
                        const check = verifyLocalStoragePersistence();
                        const dl = check.lastDownload;
                        setDownloadedFilesList(getDownloadedFilesHistory());
                        if (dl && dl.verified) {
                          setLocalVerifyFeedback(
                            dl.verifiedOnDisk
                              ? `Verified ZIP package saved at: ${dl.savedPath} (${dl.sizeKB} KB)`
                              : `ZIP package (${dl.sizeKB} KB) sent to browser downloads.`
                          );
                        }
                      }, 300);
                    }}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-900 text-white dark:bg-slate-800 font-bold flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>ZIP</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold flex items-center justify-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Import</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onShareDataFile();
                      setTimeout(() => {
                        setDownloadedFilesList(getDownloadedFilesHistory());
                      }, 300);
                    }}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold flex items-center justify-center gap-1.5"
                  >
                    <Share2 className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Share</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onCreateManualBackup();
                    const check = verifyLocalStoragePersistence();
                    setDownloadedFilesList(getDownloadedFilesHistory());
                    const dlText =
                      check.lastDownload && check.lastDownload.verified
                        ? check.lastDownload.verifiedOnDisk
                          ? ` · Last saved file: ${check.lastDownload.savedPath} (${check.lastDownload.sizeKB} KB)`
                          : ` · Last downloaded file: ${check.lastDownload.filename} (${check.lastDownload.sizeKB} KB)`
                        : '';
                    setLocalVerifyFeedback(
                      check.ok
                        ? `Local storage healthy (${check.usedKB} KB stored across ${check.keysCount} records)${dlText}`
                        : 'Unable to access browser local storage.'
                    );
                  }}
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Verify</span>
                </button>

                {localVerifyFeedback && (
                  <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-200 text-xs font-bold leading-relaxed break-words">
                    {localVerifyFeedback}
                  </div>
                )}

                {/* Saved Files in Download/UMEDT with Open & Share Actions */}
                {downloadedFilesList.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-extrabold text-slate-700 dark:text-slate-200">
                        Downloads
                      </span>
                      <span className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400">
                        {downloadedFilesList.length} files
                      </span>
                    </div>

                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                      {downloadedFilesList.slice(0, 6).map((fileRec) => (
                        <div
                          key={fileRec.id || fileRec.filename}
                          className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div
                              dir="ltr"
                              className="font-mono font-extrabold text-slate-900 dark:text-white text-left break-all text-[11px]"
                            >
                              {fileRec.verifiedOnDisk
                                ? fileRec.savedPath
                                : fileRec.filename}
                            </div>
                            <div className="text-[10px] text-slate-500">
                              {fileRec.sizeKB} KB ·{' '}
                              {fileRec.verifiedOnDisk
                                ? 'Verified in Download/UMEDT'
                                : 'Sent to browser downloads'}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                const openRes = openSavedDownloadFile(fileRec);
                                if (!openRes.openedNatively) {
                                  setPreviewDownloadedFile(fileRec);
                                }
                                setLocalVerifyFeedback(openRes.messageAr);
                              }}
                              className="min-h-[36px] px-3 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-extrabold text-[11px]"
                            >
                              Open
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                void shareSavedDownloadFile(fileRec).then((sh) => {
                                  setLocalVerifyFeedback(sh.messageAr);
                                });
                              }}
                              className="min-h-[36px] px-3 py-1 rounded-lg bg-slate-200/80 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold text-[11px]"
                            >
                              Share
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {previewDownloadedFile && (
                      <div className="p-3 rounded-xl bg-slate-900 text-slate-100 border border-slate-700 space-y-2 text-xs">
                        <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
                          <span
                            dir="ltr"
                            className="font-mono font-bold text-emerald-400 break-all text-[11px]"
                          >
                            {previewDownloadedFile.savedPath} ({previewDownloadedFile.sizeKB} KB)
                          </span>
                          <button
                            type="button"
                            onClick={() => setPreviewDownloadedFile(null)}
                            className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-bold text-[11px]"
                          >
                            Close
                          </button>
                        </div>
                        <pre
                          dir="ltr"
                          className="max-h-36 overflow-auto text-[11px] font-mono leading-relaxed whitespace-pre-wrap text-slate-200"
                        >
                          {previewDownloadedFile.previewText || 'File saved successfully.'}
                        </pre>
                      </div>
                    )}
                  </div>
                )}

                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-500">
                      Restore Points ({backupHistory.length})
                    </span>
                    <button
                      type="button"
                      onClick={onCreateManualBackup}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-xs font-bold"
                    >
                      + Save
                    </button>
                  </div>

                  {backupHistory.length > 0 && (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {backupHistory.map((item) => {
                        const formattedDate = (() => {
                          try {
                            return new Date(item.createdAt).toLocaleString('en-US', {
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit'
                            });
                          } catch {
                            return '';
                          }
                        })();
                        const termCount =
                          item.manifest?.counts?.terms ?? item.payload?.terms?.length ?? 0;
                        const topicCount =
                          item.manifest?.counts?.topics ?? item.payload?.topics?.length ?? 0;
                        const sentCount =
                          item.manifest?.counts?.sentences ??
                          item.payload?.sentences?.length ??
                          0;
                        const triggerBadge =
                          item.trigger === 'manual' ? 'Manual' : 'Auto';

                        return (
                          <div
                            key={item.backupId}
                            className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center gap-1.5">
                                <span
                                  dir="ltr"
                                  className="font-mono font-extrabold text-slate-900 dark:text-white truncate"
                                >
                                  {item.versionMetadata.dataVersion}
                                </span>
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold shrink-0">
                                  {triggerBadge}
                                </span>
                              </div>
                              <div className="text-[10px] text-slate-500 flex items-center gap-1.5 truncate">
                                <span>
                                  {termCount} Terms · {topicCount} Topics · {sentCount} Sentences
                                </span>
                                {formattedDate && (
                                  <>
                                    <span>·</span>
                                    <span>{formattedDate}</span>
                                  </>
                                )}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  onRestoreBackupById(item.backupId);
                                  setActiveModal(null);
                                }}
                                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 font-bold"
                              >
                                Restore
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteBackupById(item.backupId)}
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-rose-500 hover:bg-rose-500/10"
                                title="Delete restore point"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Modal 3b: Import Groups */}
            {activeModal === 'imports' && (
              <>
                <div className="flex items-center justify-between pb-2.5 border-b border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <FolderOpen className="w-4 h-4 text-emerald-500" />
                    <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                      Import Groups
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveModal(null)}
                    aria-label="Close"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <ImportGroupsPanel />
              </>
            )}

            {/* Modal 3b: AI & Medical Term Explanations */}
            {activeModal === 'ai_explanation' && (
              <div dir="rtl" className="flex flex-col max-h-[88dvh] overflow-hidden">
                {/* Sticky Header */}
                <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0 bg-white dark:bg-slate-900">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-violet-500/10 text-violet-600 dark:text-violet-400 flex items-center justify-center shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                        إعدادات الذكاء الاصطناعي والنماذج
                      </h3>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {(() => {
                          const cnt = getConfiguredProvidersCount(buildCurrentDraftConfig());
                          return cnt > 0
                            ? `مربوط بـ ${cnt} ${cnt === 1 ? 'مزود' : cnt === 2 ? 'مزودين' : 'مزودين'} • المفاتيح محفوظة محلياً`
                            : 'أضف مفتاح مزود واحد على الأقل لتفعيل الشرح الذكي';
                        })()}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveModal(null)}
                    aria-label="إغلاق"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white shrink-0 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Scrollable Body */}
                <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3 text-xs">
                  {/* Section 1: Source Mode */}
                  <div className="p-3 rounded-2xl bg-slate-50/90 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-2">
                    <span className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300 block">
                      مصدر شرح المصطلحات
                    </span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setDraftAiSourceMode('ai_then_web')}
                        className={`min-h-[38px] px-2.5 py-2 rounded-xl border text-[11px] font-extrabold transition-colors ${
                          draftAiSourceMode === 'ai_then_web'
                            ? 'bg-violet-600 text-white border-violet-600 shadow-sm'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        الذكاء الاصطناعي
                      </button>
                      <button
                        type="button"
                        onClick={() => setDraftAiSourceMode('web_only')}
                        className={`min-h-[38px] px-2.5 py-2 rounded-xl border text-[11px] font-extrabold transition-colors ${
                          draftAiSourceMode === 'web_only'
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        مصادر طبية مجانية فقط
                      </button>
                    </div>
                  </div>

                  {draftAiSourceMode === 'ai_then_web' && (
                    <>
                      {/* Section 2: Provider & API Key */}
                      <div className="p-3 rounded-2xl bg-slate-50/90 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-3">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                              المشغّل
                            </span>
                            <span className="text-[10px] text-slate-400 dark:text-slate-500">
                              يحفظ كل مشغّل مفتاحه ونماذجه بشكل مستقل
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {(['gemini', 'groq', 'openrouter', 'openai', 'custom'] as AiProviderProfileId[]).map((pid) => {
                              const hasKey = Boolean(draftAiProfiles[pid]?.apiKey?.trim());
                              const isSelected = draftAiProfile === pid;
                              return (
                                <button
                                  key={pid}
                                  type="button"
                                  onClick={() => {
                                    setDraftAiProfile(pid);
                                    setAiFeedback(null);
                                    const nextProf = draftAiProfiles[pid];
                                    const nextPreset = PROVIDER_PRESETS[pid];
                                    const cached = getCachedAvailableAiModels({
                                      provider: nextPreset.provider,
                                      apiKey: nextProf.apiKey,
                                      baseUrl: nextProf.baseUrl || nextPreset.baseUrl
                                    });
                                    setAvailableAiModels(cached?.models || []);
                                    setAvailableTtsModels(cached?.ttsModels || []);
                                  }}
                                  className={`min-h-[34px] px-2.5 py-1 rounded-xl border text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors ${
                                    isSelected
                                      ? 'bg-violet-600 text-white border-violet-600 shadow-sm'
                                      : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                                  }`}
                                >
                                  <span>{PROVIDER_PRESETS[pid].label}</span>
                                  {hasKey && (
                                    <span
                                      className={`w-1.5 h-1.5 rounded-full ${
                                        isSelected ? 'bg-emerald-300' : 'bg-emerald-500'
                                      }`}
                                    />
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* API Key Input */}
                        <div className="space-y-1.5 pt-2 border-t border-slate-200/70 dark:border-slate-700/60">
                          <div className="flex items-center justify-between gap-2">
                            <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                              <Key className="w-3.5 h-3.5 text-violet-500 shrink-0" />
                              <span>مفتاح {activePreset.label}</span>
                            </label>
                            {activeDraftProfile.apiKey.trim() ? (
                              <button
                                type="button"
                                onClick={() => {
                                  const nextProfiles = {
                                    ...draftAiProfiles,
                                    [draftAiProfile]: { ...activeDraftProfile, apiKey: '' }
                                  };
                                  setDraftAiProfiles(nextProfiles);
                                  setAvailableAiModels([]);
                                  const saved = saveAiExplanationConfig({
                                    ...buildCurrentDraftConfig(),
                                    apiKey: '',
                                    profiles: nextProfiles
                                  });
                                  setAiConfig(saved);
                                  setAiFeedback({ ok: true, text: `تم مسح مفتاح ${activePreset.label}.` });
                                }}
                                className="text-[10px] font-bold text-rose-500 hover:text-rose-600 transition-colors"
                              >
                                مسح المفتاح
                              </button>
                            ) : (
                              <span className="text-[10px] text-slate-400">يُحفظ على جهازك فقط</span>
                            )}
                          </div>
                          <div className="relative flex items-center">
                            <MobileSafeInput
                              type={showAiApiKey ? 'text' : 'password'}
                              value={activeDraftProfile.apiKey}
                              onValueChange={(val) => updateActiveDraftProfile({ apiKey: val })}
                              placeholder={activePreset.placeholderKey}
                              dir="ltr"
                              className="w-full pl-3 pr-10 py-2 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-violet-500"
                            />
                            <button
                              type="button"
                              onClick={() => setShowAiApiKey((v) => !v)}
                              aria-label={showAiApiKey ? 'إخفاء المفتاح' : 'إظهار المفتاح'}
                              className="absolute right-2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                            >
                              {showAiApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        </div>

                        {/* Custom Base URL (only for custom profile) */}
                        {draftAiProfile === 'custom' && (
                          <div className="space-y-1.5">
                            <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300 block">
                              رابط الخادم (Base URL)
                            </label>
                            <MobileSafeInput
                              type="text"
                              value={activeDraftProfile.baseUrl}
                              onValueChange={(val) => updateActiveDraftProfile({ baseUrl: val })}
                              placeholder={activePreset.baseUrl}
                              dir="ltr"
                              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-violet-500"
                            />
                          </div>
                        )}
                      </div>

                      {/* Section 3: Model Chain (Primary + up to 2 Backups) */}
                      <div className="p-3 rounded-2xl bg-slate-50/90 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                            النماذج المختارة (حتى 3)
                          </span>
                          <button
                            type="button"
                            disabled={isLoadingModels || !activeDraftProfile.apiKey.trim()}
                            onClick={() => void handleLoadVerifiedModels(true, true)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-violet-500/10 hover:bg-violet-500/20 disabled:opacity-45 text-[10px] font-extrabold text-violet-700 dark:text-violet-300 transition-colors"
                          >
                            <RefreshCw className={`w-3 h-3 shrink-0 ${isLoadingModels ? 'animate-spin' : ''}`} />
                            <span>
                              {isLoadingModels && modelsProbeProgress
                                ? `فحص ${modelsProbeProgress.checked}/${modelsProbeProgress.total} (يعمل ${modelsProbeProgress.working})`
                                : isLoadingModels
                                ? 'جاري فحص النماذج...'
                                : 'فحص النماذج الفعّالة'}
                            </span>
                          </button>
                        </div>

                        <div className="flex items-center gap-2">
                          <div className="relative flex-1 min-w-0">
                            <MobileSafeInput
                              type="text"
                              value={activeDraftProfile.model}
                              onValueChange={(val) => updateActiveDraftProfile({ model: val })}
                              placeholder={activePreset.defaultModel}
                              dir="ltr"
                              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-violet-500"
                            />
                          </div>
                          {availableAiModels.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setModelSearchQuery('');
                                setModelsPopupOpen(true);
                              }}
                              className="h-9 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1 text-[11px] font-extrabold shrink-0 transition-colors"
                            >
                              <span>{availableAiModels.length}</span>
                              <ChevronDown className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>

                        {(activeDraftProfile.fallbackModels || []).length > 0 ? (
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {(activeDraftProfile.fallbackModels || []).map((fm, idx) => (
                              <span
                                key={`${fm}-${idx}`}
                                dir="ltr"
                                className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-violet-500/10 border border-violet-500/25 text-[10px] font-mono font-bold text-violet-700 dark:text-violet-300"
                              >
                                <span className="px-1 py-0.5 rounded bg-violet-600 text-white text-[9px] leading-none">
                                  #{idx + 2}
                                </span>
                                <span className="max-w-[165px] truncate">{fm}</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const next = (activeDraftProfile.fallbackModels || []).filter(
                                      (x) => x !== fm
                                    );
                                    updateActiveDraftProfile({ fallbackModels: next });
                                  }}
                                  aria-label={`إزالة النموذج الاحتياطي ${fm}`}
                                  className="text-violet-500 hover:text-rose-500 transition-colors"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[10px] text-slate-400 dark:text-slate-500">
                            اضغط على قائمة النماذج لاختيار نموذج أساسي + نموذجين احتياطيين بالترتيب.
                          </p>
                        )}
                      </div>

                      {/* Section 4: Smart Failover & AI Voice */}
                      <div className="p-3 rounded-2xl bg-slate-50/90 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-3">
                        {/* Auto-Failover Row */}
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-slate-800 dark:text-slate-100">
                              <RefreshCw className="w-3.5 h-3.5 text-violet-500 shrink-0" />
                              <span>التبديل التلقائي الذكي</span>
                            </div>
                            <p className="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                              {(() => {
                                const count = getConfiguredProvidersCount(buildCurrentDraftConfig());
                                return count > 1
                                  ? `مربوط بـ ${count} مزودين — يرتّب النماذج حسب القوة أولاً ثم السرعة وينتقل للبديل عند الفشل.`
                                  : 'يرتّب النماذج حسب القوة ثم السرعة، أو أوقفه لاستخدام نماذجك الثلاثة المختارة بالترتيب.';
                              })()}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setDraftAutoFailover((v) => !v)}
                            className={`min-h-[30px] px-3 py-1 rounded-xl text-[10px] font-extrabold shrink-0 transition-colors ${
                              draftAutoFailover
                                ? 'bg-violet-600 text-white'
                                : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {draftAutoFailover ? 'مفعّل' : 'معطّل'}
                          </button>
                        </div>

                        {/* AI Voice Row */}
                        <div className="pt-3 border-t border-slate-200/70 dark:border-slate-700/60 space-y-2.5">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-slate-800 dark:text-slate-100">
                                <Volume2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                <span>القراءة الصوتية بالذكاء الاصطناعي</span>
                              </div>
                              <p className="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                                {(() => {
                                  const opts = getAvailableVoiceOptions(buildCurrentDraftConfig());
                                  return opts.length > 0
                                    ? `يتوفر ${opts.length} محرك صوتي جاهز مع انتقال تلقائي لصوت الجهاز عند الحاجة.`
                                    : 'أضف مفتاح Gemini أو Groq أو OpenAI لتفعيل القراءة الصوتية بالذكاء.';
                                })()}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setDraftAiVoiceEnabled((v) => !v)}
                              className={`min-h-[30px] px-3 py-1 rounded-xl text-[10px] font-extrabold shrink-0 transition-colors ${
                                draftAiVoiceEnabled
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {draftAiVoiceEnabled ? 'مفعّل' : 'معطّل'}
                            </button>
                          </div>

                          {draftAiVoiceEnabled && (() => {
                            const voiceOptions = getAvailableVoiceOptions(buildCurrentDraftConfig());
                            return (
                              <div className="space-y-2 pt-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setDraftAiVoiceProvider('auto');
                                      setAiVoiceFeedback(null);
                                    }}
                                    className={`min-h-[30px] px-2.5 py-1 rounded-xl text-[10px] font-bold border transition-colors ${
                                      draftAiVoiceProvider === 'auto'
                                        ? 'bg-emerald-600 text-white border-emerald-600'
                                        : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                    }`}
                                  >
                                    تلقائي (الأفضل)
                                  </button>
                                  {voiceOptions.map((opt) => (
                                    <button
                                      key={opt.providerId}
                                      type="button"
                                      onClick={() => {
                                        setDraftAiVoiceProvider(opt.providerId);
                                        setDraftAiVoiceModel(opt.modelId);
                                        setAiVoiceFeedback(null);
                                      }}
                                      className={`min-h-[30px] px-2.5 py-1 rounded-xl text-[10px] font-bold border transition-colors ${
                                        draftAiVoiceProvider === opt.providerId
                                          ? 'bg-emerald-600 text-white border-emerald-600'
                                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                                      }`}
                                    >
                                      {PROVIDER_PRESETS[opt.providerId].label}
                                    </button>
                                  ))}
                                  <button
                                    type="button"
                                    disabled={aiVoiceTesting || voiceOptions.length === 0}
                                    onClick={async () => {
                                      setAiVoiceTesting(true);
                                      setAiVoiceFeedback(null);
                                      try {
                                        const res = await testAiVoiceConnection(buildCurrentDraftConfig());
                                        setAiVoiceFeedback({ ok: res.ok, text: res.message });
                                      } finally {
                                        setAiVoiceTesting(false);
                                      }
                                    }}
                                    className="min-h-[30px] px-2.5 py-1 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 disabled:opacity-45 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold inline-flex items-center gap-1 transition-colors"
                                  >
                                    <Volume2 className={`w-3 h-3 shrink-0 ${aiVoiceTesting ? 'animate-pulse' : ''}`} />
                                    <span>{aiVoiceTesting ? 'جاري التجربة...' : 'تجربة الصوت'}</span>
                                  </button>
                                </div>
                                {aiVoiceFeedback && (
                                  <div
                                    dir="rtl"
                                    className={`px-2.5 py-2 rounded-xl text-[10px] leading-relaxed font-bold break-words ${
                                      aiVoiceFeedback.ok
                                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20'
                                        : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/20'
                                    }`}
                                  >
                                    {aiVoiceFeedback.text}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </div>
                    </>
                  )}

                  {/* Offline Cached Explanations Counter */}
                  <div className="px-3 py-2 rounded-xl bg-slate-50/70 dark:bg-slate-800/30 border border-slate-200/60 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>الشروحات المحفوظة أوفلاين: {cachedExplanationsCount}</span>
                    {cachedExplanationsCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          clearCachedTermExplanations();
                          setCachedExplanationsCount(0);
                          setAiFeedback({ ok: true, text: 'تم مسح ذاكرة الشروحات المحفوظة.' });
                        }}
                        className="text-rose-500 hover:underline font-bold"
                      >
                        تفريغ
                      </button>
                    )}
                  </div>
                </div>

                {/* Sticky Footer: Feedback + Primary Action Buttons */}
                <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2 shrink-0">
                  {aiFeedback && (
                    <div
                      dir="rtl"
                      className={`px-3 py-2 rounded-xl text-[11px] leading-relaxed font-bold break-words ${
                        aiFeedback.ok
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30'
                          : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                      }`}
                    >
                      {aiFeedback.text}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const saved = saveAiExplanationConfig(buildCurrentDraftConfig());
                        setAiConfig(saved);
                        setAiFeedback({ ok: true, text: 'تم حفظ جميع الإعدادات والمفاتيح بنجاح.' });
                      }}
                      className="flex-1 min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold transition-colors"
                    >
                      حفظ الإعدادات
                    </button>

                    {draftAiSourceMode === 'ai_then_web' && (
                      <button
                        type="button"
                        disabled={aiTesting}
                        onClick={async () => {
                          setAiTesting(true);
                          setAiFeedback(null);
                          const res = await testAiExplanationConnection(buildCurrentDraftConfig());
                          setAiFeedback({ ok: res.ok, text: res.message });
                          setAiTesting(false);
                        }}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 disabled:opacity-50 text-white text-xs font-extrabold shrink-0 transition-colors"
                      >
                        {aiTesting ? 'جاري الفحص...' : 'اختبار الاتصال'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* Modal 4: Reset Confirmation */}
            {activeModal === 'reset' && (
              <>
                <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-sm font-extrabold text-rose-600 dark:text-rose-400">
                    Reset
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveModal(null)}
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      onResetDefaults();
                      setActiveModal(null);
                    }}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-600 text-white font-extrabold"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveModal(null)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold"
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Available AI Models Popup Modal */}
      {modelsPopupOpen && (
        <div
          onClick={() => setModelsPopupOpen(false)}
          className="fixed inset-0 z-[80] bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[78dvh] flex flex-col rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
          >
            <div dir="rtl" className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-violet-500 shrink-0" />
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    النماذج المتاحة ({availableAiModels.length})
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                  اختر حتى 3 نماذج بالترتيب (1 أساسي، 2 و3 احتياطيان عند الفشل)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModelsPopupOpen(false)}
                className="px-2.5 py-1 rounded-lg bg-violet-600 text-white text-[11px] font-bold shrink-0"
              >
                تم
              </button>
            </div>

            {availableAiModels.length > 6 && (
              <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800">
                <div className="relative flex items-center">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
                  <MobileSafeInput
                    type="text"
                    value={modelSearchQuery}
                    onValueChange={setModelSearchQuery}
                    placeholder="ابحث عن نموذج..."
                    dir="ltr"
                    className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            )}

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80">
              {availableAiModels
                .filter((m) => {
                  const q = modelSearchQuery.trim().toLowerCase();
                  if (!q) return true;
                  return m.id.toLowerCase().includes(q) || m.label.toLowerCase().includes(q);
                })
                .map((m) => {
                  const selectedChain = [
                    activeDraftProfile.model.trim(),
                    ...(activeDraftProfile.fallbackModels || []).map((x) => x.trim())
                  ].filter(Boolean);
                  const selectedIdx = selectedChain.indexOf(m.id);
                  const isSelected = selectedIdx !== -1;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        let nextChain: string[];
                        if (isSelected) {
                          if (selectedChain.length <= 1) return;
                          nextChain = selectedChain.filter((x) => x !== m.id);
                        } else if (selectedChain.length < 3) {
                          nextChain = [...selectedChain, m.id];
                        } else {
                          nextChain = [selectedChain[0], selectedChain[1], m.id];
                        }
                        updateActiveDraftProfile({
                          model: nextChain[0] || m.id,
                          fallbackModels: nextChain.slice(1, 3)
                        });
                        setAiFeedback(null);
                      }}
                      className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-2 transition-colors ${
                        isSelected
                          ? 'bg-violet-500/10'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <div
                          dir="ltr"
                          className="text-xs font-mono font-bold text-slate-900 dark:text-white truncate flex items-center gap-1.5"
                        >
                          {isSelected && (
                            <span className="px-1.5 py-0.5 rounded bg-violet-600 text-white text-[9px] font-extrabold shrink-0">
                              #{selectedIdx + 1}
                            </span>
                          )}
                          <span className="truncate">{m.id}</span>
                        </div>
                        {m.label !== m.id && (
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {m.label}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {m.isFree && (
                          <span className="px-1.5 py-0.5 rounded-md bg-sky-500/10 text-sky-600 dark:text-sky-400 text-[10px] font-bold">
                            مجاني
                          </span>
                        )}
                        {typeof m.latencyMs === 'number' && (
                          <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-mono font-bold">
                            {(m.latencyMs / 1000).toFixed(1)}s
                          </span>
                        )}
                        {isSelected && <Check className="w-4 h-4 text-emerald-500" />}
                      </div>
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

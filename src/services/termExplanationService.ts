export type AiProviderProfileId = 'gemini' | 'groq' | 'openrouter' | 'openai' | 'custom';
export type AiProviderType = 'gemini' | 'openai_compatible';
export type ExplanationSourceMode = 'ai_then_web' | 'web_only';

export interface ProviderProfileConfig {
  apiKey: string;
  model: string;
  fallbackModels?: string[];
  baseUrl: string;
  ttsModel?: string;
}

export interface AiExplanationConfig {
  activeProfile: AiProviderProfileId;
  provider: AiProviderType;
  apiKey: string;
  model: string;
  baseUrl: string;
  sourceMode: ExplanationSourceMode;
  aiVoiceEnabled: boolean;
  aiVoiceModel: string;
  aiVoiceProvider: AiProviderProfileId | 'auto';
  autoFailoverEnabled: boolean;
  profiles: Record<AiProviderProfileId, ProviderProfileConfig>;
}

export interface AvailableAiModel {
  id: string;
  label: string;
  latencyMs?: number;
  verified?: boolean;
  isTts?: boolean;
  isFree?: boolean;
  providerId?: AiProviderProfileId;
}

export interface FetchAvailableModelsResult {
  ok: boolean;
  models: AvailableAiModel[];
  ttsModels?: AvailableAiModel[];
  fromCache?: boolean;
  errorMessage?: string;
}

export interface CachedTermExplanation {
  term: string;
  definitionEn: string;
  definitionAr: string;
  exampleEn?: string;
  exampleAr?: string;
  sourceLabel: string;
  updatedAt: string;
}

export interface FetchTermExplanationResult {
  ok: boolean;
  explanation?: CachedTermExplanation;
  fromCache?: boolean;
  errorMessage?: string;
}

export interface TermChatMessage {
  role: 'user' | 'assistant';
  text: string;
  suggestions?: string[];
}

export interface AskTermQuestionResult {
  ok: boolean;
  answer?: string;
  suggestions?: string[];
  sourceLabel?: string;
  errorMessage?: string;
}

export interface AiVoiceTestResult {
  ok: boolean;
  message: string;
  sourceLabel?: string;
}

const CONFIG_STORAGE_KEY = 'umedt_ai_explanation_config_v1';
const CACHE_STORAGE_KEY = 'umedt_term_explanations_cache_v1';
const MODELS_CACHE_STORAGE_KEY = 'umedt_ai_models_verified_cache_v3';
const MAX_CACHED_EXPLANATIONS = 2000;
const MODELS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

export const PROVIDER_PRESETS: Record<
  AiProviderProfileId,
  {
    label: string;
    provider: AiProviderType;
    baseUrl: string;
    defaultModel: string;
    defaultTtsModel: string;
    placeholderKey: string;
  }
> = {
  gemini: {
    label: 'Gemini',
    provider: 'gemini',
    baseUrl: '',
    defaultModel: 'gemini-2.5-flash',
    defaultTtsModel: 'gemini-2.5-flash-preview-tts',
    placeholderKey: 'AIza...'
  },
  groq: {
    label: 'Groq',
    provider: 'openai_compatible',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    defaultTtsModel: 'canopylabs/orpheus-arabic-saudi',
    placeholderKey: 'gsk_...'
  },
  openrouter: {
    label: 'OpenRouter',
    provider: 'openai_compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash:free',
    defaultTtsModel: '',
    placeholderKey: 'sk-or-...'
  },
  openai: {
    label: 'OpenAI',
    provider: 'openai_compatible',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    defaultTtsModel: 'gpt-4o-mini-tts',
    placeholderKey: 'sk-...'
  },
  custom: {
    label: 'مخصص',
    provider: 'openai_compatible',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    defaultTtsModel: '',
    placeholderKey: 'sk-...'
  }
};

function createDefaultProfiles(): Record<AiProviderProfileId, ProviderProfileConfig> {
  return {
    gemini: {
      apiKey: '',
      model: PROVIDER_PRESETS.gemini.defaultModel,
      baseUrl: '',
      ttsModel: PROVIDER_PRESETS.gemini.defaultTtsModel
    },
    groq: {
      apiKey: '',
      model: PROVIDER_PRESETS.groq.defaultModel,
      baseUrl: PROVIDER_PRESETS.groq.baseUrl,
      ttsModel: PROVIDER_PRESETS.groq.defaultTtsModel
    },
    openrouter: {
      apiKey: '',
      model: PROVIDER_PRESETS.openrouter.defaultModel,
      baseUrl: PROVIDER_PRESETS.openrouter.baseUrl,
      ttsModel: ''
    },
    openai: {
      apiKey: '',
      model: PROVIDER_PRESETS.openai.defaultModel,
      baseUrl: PROVIDER_PRESETS.openai.baseUrl,
      ttsModel: PROVIDER_PRESETS.openai.defaultTtsModel
    },
    custom: {
      apiKey: '',
      model: PROVIDER_PRESETS.custom.defaultModel,
      baseUrl: PROVIDER_PRESETS.custom.baseUrl,
      ttsModel: ''
    }
  };
}

export const DEFAULT_AI_EXPLANATION_CONFIG: AiExplanationConfig = {
  activeProfile: 'gemini',
  provider: 'gemini',
  apiKey: '',
  model: DEFAULT_GEMINI_MODEL,
  baseUrl: '',
  sourceMode: 'ai_then_web',
  aiVoiceEnabled: false,
  aiVoiceModel: PROVIDER_PRESETS.gemini.defaultTtsModel,
  aiVoiceProvider: 'auto',
  autoFailoverEnabled: true,
  profiles: createDefaultProfiles()
};

// In-memory caches for 0ms reads & zero UI lag
let memoryExplanationCache: Record<string, CachedTermExplanation> | null = null;
const inFlightExplanationRequests = new Map<string, Promise<FetchTermExplanationResult>>();
const starterSuggestionsRamCache = new Map<string, string[]>();
const aiVoiceDataUrlCache = new Map<string, string>();
let activeAiAudioElement: HTMLAudioElement | null = null;
let aiVoicePlaybackSeq = 0;

export function normalizeExplanationTermKey(term: string): string {
  return term.trim().toLowerCase().replace(/\s+/g, ' ');
}

function inferProfileFromLegacy(parsed: Partial<AiExplanationConfig>): AiProviderProfileId {
  if (parsed.activeProfile && parsed.activeProfile in PROVIDER_PRESETS) {
    return parsed.activeProfile;
  }
  if (parsed.provider !== 'openai_compatible') return 'gemini';
  const url = (parsed.baseUrl || '').toLowerCase();
  if (url.includes('groq.com')) return 'groq';
  if (url.includes('openrouter.ai')) return 'openrouter';
  if (url.includes('openai.com')) return 'openai';
  return 'custom';
}

export function loadAiExplanationConfig(): AiExplanationConfig {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AI_EXPLANATION_CONFIG, profiles: createDefaultProfiles() };
    const parsed = JSON.parse(raw) as Partial<AiExplanationConfig>;
    const profiles = createDefaultProfiles();

    if (parsed.profiles && typeof parsed.profiles === 'object') {
      (Object.keys(profiles) as AiProviderProfileId[]).forEach((pid) => {
        const saved = parsed.profiles?.[pid];
        if (saved && typeof saved === 'object') {
          profiles[pid] = {
            apiKey: typeof saved.apiKey === 'string' ? saved.apiKey.trim() : '',
            model:
              typeof saved.model === 'string' && saved.model.trim()
                ? saved.model.trim()
                : PROVIDER_PRESETS[pid].defaultModel,
            baseUrl:
              typeof saved.baseUrl === 'string' && saved.baseUrl.trim()
                ? saved.baseUrl.trim().replace(/\/+$/, '')
                : PROVIDER_PRESETS[pid].baseUrl,
            fallbackModels: Array.isArray(saved.fallbackModels)
              ? Array.from(
                  new Set(
                    saved.fallbackModels
                      .filter((m): m is string => typeof m === 'string' && Boolean(m.trim()))
                      .map((m) => m.trim())
                  )
                ).slice(0, 2)
              : [],
            ttsModel:
              typeof saved.ttsModel === 'string'
                ? saved.ttsModel.trim()
                : PROVIDER_PRESETS[pid].defaultTtsModel
          };
        }
      });
    }

    const activeProfile = inferProfileFromLegacy(parsed);
    if (
      typeof parsed.apiKey === 'string' &&
      parsed.apiKey.trim() &&
      !profiles[activeProfile].apiKey
    ) {
      profiles[activeProfile].apiKey = parsed.apiKey.trim();
      if (typeof parsed.model === 'string' && parsed.model.trim()) {
        profiles[activeProfile].model = parsed.model.trim();
      }
      if (typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()) {
        profiles[activeProfile].baseUrl = parsed.baseUrl.trim().replace(/\/+$/, '');
      }
    }

    const active = profiles[activeProfile];
    const preset = PROVIDER_PRESETS[activeProfile];
    const sourceMode: ExplanationSourceMode =
      parsed.sourceMode === 'web_only' ? 'web_only' : 'ai_then_web';

    return {
      activeProfile,
      provider: preset.provider,
      apiKey: active.apiKey,
      model: active.model || preset.defaultModel,
      baseUrl: active.baseUrl || preset.baseUrl,
      sourceMode,
      aiVoiceEnabled: Boolean(parsed.aiVoiceEnabled),
      aiVoiceModel:
        typeof parsed.aiVoiceModel === 'string' && parsed.aiVoiceModel.trim()
          ? parsed.aiVoiceModel.trim()
          : active.ttsModel || preset.defaultTtsModel,
      aiVoiceProvider:
        parsed.aiVoiceProvider && (parsed.aiVoiceProvider === 'auto' || parsed.aiVoiceProvider in PROVIDER_PRESETS)
          ? parsed.aiVoiceProvider
          : 'auto',
      autoFailoverEnabled: parsed.autoFailoverEnabled !== false,
      profiles
    };
  } catch {
    return { ...DEFAULT_AI_EXPLANATION_CONFIG, profiles: createDefaultProfiles() };
  }
}

export function saveAiExplanationConfig(config: AiExplanationConfig): AiExplanationConfig {
  const activeProfile: AiProviderProfileId =
    config.activeProfile in PROVIDER_PRESETS ? config.activeProfile : 'gemini';
  const preset = PROVIDER_PRESETS[activeProfile];
  const mergedProfiles = createDefaultProfiles();

  (Object.keys(mergedProfiles) as AiProviderProfileId[]).forEach((pid) => {
    const p = config.profiles?.[pid];
    if (p) {
      mergedProfiles[pid] = {
        apiKey: (p.apiKey || '').trim(),
        model: (p.model || '').trim() || PROVIDER_PRESETS[pid].defaultModel,
        baseUrl:
          (p.baseUrl || '').trim().replace(/\/+$/, '') || PROVIDER_PRESETS[pid].baseUrl,
        fallbackModels: Array.isArray(p.fallbackModels)
          ? Array.from(
              new Set(
                p.fallbackModels
                  .filter((m): m is string => typeof m === 'string' && Boolean(m.trim()))
                  .map((m) => m.trim())
                  .filter((m) => m !== ((p.model || '').trim() || PROVIDER_PRESETS[pid].defaultModel))
              )
            ).slice(0, 2)
          : [],
        ttsModel:
          typeof p.ttsModel === 'string'
            ? p.ttsModel.trim()
            : PROVIDER_PRESETS[pid].defaultTtsModel
      };
    }
  });

  const activePrimaryModel = (config.model || '').trim() || preset.defaultModel;
  mergedProfiles[activeProfile] = {
    apiKey: (config.apiKey || '').trim(),
    model: activePrimaryModel,
    fallbackModels: (mergedProfiles[activeProfile].fallbackModels || [])
      .filter((m) => m !== activePrimaryModel)
      .slice(0, 2),
    baseUrl: (config.baseUrl || '').trim().replace(/\/+$/, '') || preset.baseUrl,
    ttsModel: (config.aiVoiceModel || '').trim() || mergedProfiles[activeProfile].ttsModel
  };

  const normalized: AiExplanationConfig = {
    activeProfile,
    provider: preset.provider,
    apiKey: mergedProfiles[activeProfile].apiKey,
    model: mergedProfiles[activeProfile].model,
    baseUrl: mergedProfiles[activeProfile].baseUrl,
    sourceMode: config.sourceMode === 'web_only' ? 'web_only' : 'ai_then_web',
    aiVoiceEnabled: Boolean(config.aiVoiceEnabled),
    aiVoiceModel:
      (config.aiVoiceModel || '').trim() ||
      mergedProfiles[activeProfile].ttsModel ||
      preset.defaultTtsModel,
    aiVoiceProvider: config.aiVoiceProvider || 'auto',
    autoFailoverEnabled: config.autoFailoverEnabled !== false,
    profiles: mergedProfiles
  };

  try {
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore
  }
  aiVoiceDataUrlCache.clear();
  return normalized;
}

function readExplanationCacheMap(): Record<string, CachedTermExplanation> {
  if (memoryExplanationCache !== null) return memoryExplanationCache;
  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) {
      memoryExplanationCache = {};
      return memoryExplanationCache;
    }
    const parsed = JSON.parse(raw);
    memoryExplanationCache = parsed && typeof parsed === 'object' ? parsed : {};
    return memoryExplanationCache!;
  } catch {
    memoryExplanationCache = {};
    return memoryExplanationCache;
  }
}

function writeExplanationCacheMap(map: Record<string, CachedTermExplanation>): void {
  memoryExplanationCache = map;
  try {
    const keys = Object.keys(map);
    if (keys.length > MAX_CACHED_EXPLANATIONS) {
      const sorted = keys.sort((a, b) =>
        (map[a]?.updatedAt || '').localeCompare(map[b]?.updatedAt || '')
      );
      const removeCount = keys.length - MAX_CACHED_EXPLANATIONS;
      for (let i = 0; i < removeCount; i++) {
        delete map[sorted[i]];
      }
    }
    localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

export function getCachedTermExplanation(term: string): CachedTermExplanation | null {
  const key = normalizeExplanationTermKey(term);
  if (!key) return null;
  return readExplanationCacheMap()[key] || null;
}

export function saveCachedTermExplanation(entry: CachedTermExplanation): void {
  const key = normalizeExplanationTermKey(entry.term);
  if (!key) return;
  const map = readExplanationCacheMap();
  map[key] = entry;
  writeExplanationCacheMap(map);
}

export function getCachedExplanationsCount(): number {
  return Object.keys(readExplanationCacheMap()).length;
}

export function clearCachedTermExplanations(): void {
  memoryExplanationCache = {};
  try {
    localStorage.removeItem(CACHE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function getModelsCacheKey(
  config: Pick<AiExplanationConfig, 'provider' | 'apiKey' | 'baseUrl'>
): string {
  const keyTail = (config.apiKey || '').trim().slice(-6);
  return `${config.provider}|${(config.baseUrl || '').trim()}|${keyTail}`;
}

export function getCachedAvailableAiModels(
  config: Pick<AiExplanationConfig, 'provider' | 'apiKey' | 'baseUrl'>
): { models: AvailableAiModel[]; ttsModels: AvailableAiModel[] } | null {
  if (!config.apiKey.trim()) return null;
  try {
    const raw = localStorage.getItem(MODELS_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const all = JSON.parse(raw) as Record<
      string,
      { savedAt?: number; models?: AvailableAiModel[]; ttsModels?: AvailableAiModel[] }
    >;
    const entry = all[getModelsCacheKey(config)];
    if (
      entry &&
      Array.isArray(entry.models) &&
      entry.models.length > 0 &&
      typeof entry.savedAt === 'number' &&
      Date.now() - entry.savedAt < MODELS_CACHE_TTL_MS
    ) {
      return {
        models: entry.models,
        ttsModels: Array.isArray(entry.ttsModels) ? entry.ttsModels : []
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveCachedAvailableAiModels(
  config: Pick<AiExplanationConfig, 'provider' | 'apiKey' | 'baseUrl'>,
  models: AvailableAiModel[],
  ttsModels: AvailableAiModel[]
): void {
  try {
    const raw = localStorage.getItem(MODELS_CACHE_STORAGE_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    all[getModelsCacheKey(config)] = {
      savedAt: Date.now(),
      models,
      ttsModels
    };
    localStorage.setItem(MODELS_CACHE_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
}

function buildOpenAiHeaders(apiKey: string, baseUrl: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${apiKey.trim()}`
  };
  if (baseUrl.toLowerCase().includes('openrouter.ai')) {
    headers['HTTP-Referer'] = 'https://umedt.app';
    headers['X-Title'] = 'UMEDT Medical Dictionary';
  }
  return headers;
}

function formatFriendlyError(err: unknown, fallback: string): string {
  if (err instanceof Error) {
    if (err.name === 'AbortError' || /abort/i.test(err.message)) {
      return 'استغرق الخادم وقتاً طويلاً للرد، حاول مرة أخرى.';
    }
    if (/failed to fetch|networkerror|load failed/i.test(err.message)) {
      return 'تعذر الوصول للخادم. تأكد من اتصالك بالإنترنت.';
    }
    return err.message || fallback;
  }
  return fallback;
}

function stripThinkBlocks(text: string): string {
  return (text || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/<think>[\s\S]*$/gi, '')
    .trim();
}

function cleanReadableAnswer(text: string): string {
  text = stripThinkBlocks(text);
  return text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

function extractJsonObject(rawText: string): Record<string, unknown> | null {
  rawText = stripThinkBlocks(rawText);
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const sliced = JSON.parse(cleaned.slice(start, end + 1));
        if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
          return sliced as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

function trimExtract(text: string, maxChars = 360): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, maxChars);
  const lastPeriod = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('؟'), cut.lastIndexOf('.'));
  if (lastPeriod > maxChars * 0.55) {
    return cut.slice(0, lastPeriod + 1).trim();
  }
  return `${cut.trim()}…`;
}

function parseProviderErrorMessage(status: number, bodyText: string, providerName: string): string {
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string }; message?: string };
    const msg = parsed?.error?.message || parsed?.message || '';
    if (status === 404 || /no longer available|not found/i.test(msg)) {
      return `النموذج المختار غير متاح حالياً (${status}).`;
    }
    if (status === 401 || status === 403 || /api key|unauthorized|invalid/i.test(msg)) {
      return `مفتاح الاتصال مرفوض من ${providerName} (${status}).`;
    }
    if (status === 429) {
      return `تم تجاوز الحصة المؤقتة لدى ${providerName} (429).`;
    }
    if (msg) {
      return `${providerName} (${status}): ${msg.slice(0, 140)}`;
    }
  } catch {
    // ignore
  }
  return `${providerName} HTTP ${status}`;
}

function shouldDisableGeminiThinking(model: string): boolean {
  return /gemini-(2\.5|3|4)/i.test(model);
}

async function callGeminiGenerateContent(
  endpoint: string,
  payload: Record<string, unknown>,
  timeoutMs: number
): Promise<Response> {
  const res = await fetchWithTimeout(
    endpoint,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    },
    timeoutMs
  );

  if (
    res.status === 400 &&
    payload.generationConfig &&
    typeof payload.generationConfig === 'object' &&
    'thinkingConfig' in (payload.generationConfig as Record<string, unknown>)
  ) {
    const nextGenCfg = { ...(payload.generationConfig as Record<string, unknown>) };
    delete nextGenCfg.thinkingConfig;
    return fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, generationConfig: nextGenCfg })
      },
      timeoutMs
    );
  }
  return res;
}

// =========================================================================
// Professional Live Model Prober (Gemini + Groq + OpenRouter + OpenAI)
// =========================================================================

async function probeSingleModel(
  config: Pick<AiExplanationConfig, 'provider' | 'apiKey' | 'baseUrl'>,
  modelId: string
): Promise<{ ok: boolean; latencyMs: number }> {
  const started = Date.now();
  try {
    if (config.provider === 'gemini') {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        modelId
      )}:generateContent?key=${encodeURIComponent(config.apiKey.trim())}`;
      const genCfg: Record<string, unknown> = {
        temperature: 0,
        maxOutputTokens: 24
      };
      if (shouldDisableGeminiThinking(modelId)) {
        genCfg.thinkingConfig = { thinkingBudget: 0 };
      }
      const res = await callGeminiGenerateContent(
        endpoint,
        {
          contents: [{ role: 'user', parts: [{ text: 'Say OK' }] }],
          generationConfig: genCfg
        },
        28000
      );
      if (!res.ok) return { ok: false, latencyMs: Date.now() - started };
      const json = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const txt =
        json?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim() || '';
      return { ok: txt.length > 0, latencyMs: Date.now() - started };
    }

    const baseUrl = (config.baseUrl || DEFAULT_OPENAI_BASE_URL).trim().replace(/\/+$/, '');
    const endpoint = baseUrl.endsWith('/chat/completions')
      ? baseUrl
      : `${baseUrl}/chat/completions`;
    const res = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: buildOpenAiHeaders(config.apiKey, baseUrl),
        body: JSON.stringify({
          model: modelId,
          max_tokens: 32,
          temperature: 0,
          messages: [{ role: 'user', content: 'Say OK' }]
        })
      },
      28000
    );
    if (!res.ok) return { ok: false, latencyMs: Date.now() - started };
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string; reasoning?: string } }>;
    };
    const msg = json?.choices?.[0]?.message;
    const txt = (msg?.content || msg?.reasoning || '').trim();
    return { ok: txt.length > 0, latencyMs: Date.now() - started };
  } catch {
    return { ok: false, latencyMs: Date.now() - started };
  }
}

export async function fetchAvailableAiModels(
  config: Pick<AiExplanationConfig, 'provider' | 'apiKey' | 'baseUrl'>,
  options?: {
    forceRefresh?: boolean;
    verifyLive?: boolean;
    onProgress?: (checked: number, total: number, workingFound: number) => void;
  }
): Promise<FetchAvailableModelsResult> {
  const apiKey = (config.apiKey || '').trim();
  if (!apiKey) {
    return {
      ok: false,
      models: [],
      ttsModels: [],
      errorMessage: 'أدخل مفتاح API أولاً لفحص النماذج المتاحة.'
    };
  }

  if (!options?.forceRefresh) {
    const cached = getCachedAvailableAiModels(config);
    if (cached && cached.models.length > 0) {
      return {
        ok: true,
        models: cached.models,
        ttsModels: cached.ttsModels,
        fromCache: true
      };
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      models: [],
      ttsModels: [],
      errorMessage: 'لا يوجد اتصال بالإنترنت حالياً.'
    };
  }

  try {
    let candidates: AvailableAiModel[] = [];
    let ttsModels: AvailableAiModel[] = [];

    if (config.provider === 'gemini') {
      const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(
        apiKey
      )}&pageSize=100`;
      const res = await fetchWithTimeout(url, { method: 'GET' }, 20000);
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return {
          ok: false,
          models: [],
          ttsModels: [],
          errorMessage: parseProviderErrorMessage(res.status, errBody, 'Gemini')
        };
      }
      const data = (await res.json()) as {
        models?: Array<{
          name?: string;
          displayName?: string;
          supportedGenerationMethods?: string[];
        }>;
      };
      const allModels = data.models || [];
      ttsModels = allModels
        .filter((m) => /tts/i.test(m.name || ''))
        .map((m) => {
          const id = (m.name || '').replace(/^models\//, '');
          return { id, label: m.displayName?.trim() || id, isTts: true, providerId: 'gemini' };
        });

      const excluded = /(embedding|imagen|veo|aqa|tts|whisper|robotics|computer-use|image-generation|001|bison|gecko)/i;
      candidates = allModels
        .filter((m) => {
          const id = (m.name || '').replace(/^models\//, '');
          if (!id || excluded.test(id)) return false;
          const methods = m.supportedGenerationMethods || [];
          return methods.includes('generateContent');
        })
        .map((m) => {
          const id = (m.name || '').replace(/^models\//, '');
          return { id, label: m.displayName?.trim() || id, providerId: 'gemini' };
        });
    } else {
      const baseUrl = (config.baseUrl || DEFAULT_OPENAI_BASE_URL).trim().replace(/\/+$/, '');
      const normalizedBase = baseUrl.replace(/\/chat\/completions$/i, '');
      const url = `${normalizedBase}/models`;
      const res = await fetchWithTimeout(
        url,
        {
          method: 'GET',
          headers: buildOpenAiHeaders(apiKey, normalizedBase)
        },
        20000
      );
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return {
          ok: false,
          models: [],
          ttsModels: [],
          errorMessage: parseProviderErrorMessage(res.status, errBody, 'المشغّل')
        };
      }
      const data = (await res.json()) as {
        data?: Array<{
          id?: string;
          name?: string;
          pricing?: { prompt?: string; completion?: string };
        }>;
      };
      const allList = data.data || [];
      const isOpenRouter = normalizedBase.toLowerCase().includes('openrouter.ai');
      const isGroq = normalizedBase.toLowerCase().includes('groq.com');
      const providerTag: AiProviderProfileId = isOpenRouter
        ? 'openrouter'
        : isGroq
        ? 'groq'
        : normalizedBase.toLowerCase().includes('openai.com')
        ? 'openai'
        : 'custom';

      ttsModels = allList
        .filter((m) => /(tts|orpheus|speech)/i.test(m.id || ''))
        .map((m) => ({
          id: m.id!.trim(),
          label: (m.name || m.id)!.trim(),
          isTts: true,
          providerId: providerTag
        }));

      const excluded = /(embedding|whisper|tts|orpheus|dall-e|moderation|realtime|audio|transcribe|guard|safeguard|image|flux|stable-diffusion|midjourney)/i;
      const filtered = allList
        .filter((m) => m.id && !excluded.test(m.id))
        .map((m) => {
          const id = m.id!.trim();
          const promptPrice = parseFloat(String(m.pricing?.prompt ?? '1'));
          const compPrice = parseFloat(String(m.pricing?.completion ?? '1'));
          const isFree =
            id.endsWith(':free') ||
            id === 'openrouter/free' ||
            (Number.isFinite(promptPrice) && Number.isFinite(compPrice) && promptPrice === 0 && compPrice === 0);
          return {
            id,
            label: (m.name || id).trim(),
            isFree,
            providerId: providerTag
          };
        });

      if (isOpenRouter) {
        // Prioritize ALL free models first, then popular fast models
        const freeModels = filtered.filter((m) => m.isFree);
        const topPaid = filtered.filter(
          (m) =>
            !m.isFree &&
            /(gemini-2\.5|gpt-4o-mini|claude-3\.5-haiku|llama-3\.3-70b|deepseek-chat|qwen-2\.5)/i.test(
              m.id
            )
        );
        candidates = [...freeModels, ...topPaid].slice(0, 40);
      } else {
        // Groq / OpenAI / Custom: probe all chat models (up to 35)
        candidates = filtered.slice(0, 35);
      }
    }

    if (candidates.length === 0) {
      return {
        ok: false,
        models: [],
        ttsModels,
        errorMessage: 'لم يتم العثور على نماذج نصية متاحة لهذا المفتاح.'
      };
    }

    if (options?.verifyLive !== false) {
      const working: AvailableAiModel[] = [];
      const batchSize = 5;
      let checked = 0;
      options?.onProgress?.(0, candidates.length, 0);

      for (let i = 0; i < candidates.length; i += batchSize) {
        const batch = candidates.slice(i, i + batchSize);
        const results = await Promise.all(
          batch.map(async (m) => {
            const probe = await probeSingleModel(config, m.id);
            return { model: m, probe };
          })
        );
        for (const r of results) {
          checked += 1;
          if (r.probe.ok) {
            working.push({
              ...r.model,
              latencyMs: r.probe.latencyMs,
              verified: true
            });
          }
        }
        options?.onProgress?.(checked, candidates.length, working.length);
      }

      if (working.length === 0) {
        return {
          ok: false,
          models: [],
          ttsModels,
          errorMessage:
            'لم يستجب أي نموذج من هذا المفتاح حالياً. تأكد من صلاحية المفتاح أو الحصة المتاحة.'
        };
      }

      // Rank working models by medical reasoning strength first, then speed
      working.sort((a, b) => {
        const sr = getModelStrengthRank(a.id) - getModelStrengthRank(b.id);
        if (sr !== 0) return sr;
        return (a.latencyMs || 99999) - (b.latencyMs || 99999);
      });

      saveCachedAvailableAiModels(config, working, ttsModels);
      return { ok: true, models: working, ttsModels, fromCache: false };
    }

    saveCachedAvailableAiModels(config, candidates, ttsModels);
    return { ok: true, models: candidates, ttsModels, fromCache: false };
  } catch (err) {
    return {
      ok: false,
      models: [],
      ttsModels: [],
      errorMessage: formatFriendlyError(err, 'تعذر فحص النماذج المتاحة.')
    };
  }
}

// =========================================================================
// Dynamic Multi-Provider Priority Chain (Strongest First -> Automatic Failover)
// =========================================================================

export function getModelStrengthRank(modelId: string): number {
  const s = (modelId || '').toLowerCase();
  if (/(gemini-4|gemini-3\.5-pro|gemini-3-pro|gemini-2\.5-pro|gpt-5|gpt-4\.1|claude-4|claude-3\.7|\bo3\b|\bo1\b|deepseek-r1|llama-4-maverick|qwen3-235b)/.test(s)) {
    return 0;
  }
  if (/(gemini-3\.5-flash(?!-lite)|gemini-3-flash|gemini-2\.5-flash(?!-lite)|gpt-4o(?!-mini)|claude-3\.5|llama-3\.3-70b|llama-4-scout|qwen3-32b|deepseek-v3|deepseek-chat|mistral-large)/.test(s)) {
    return 1;
  }
  if (/(flash-lite|flash|70b|32b|27b|24b|mini|haiku|nemotron)/.test(s)) {
    return 2;
  }
  return 3;
}

interface ResolvedProviderAttempt {
  profileId: AiProviderProfileId;
  provider: AiProviderType;
  apiKey: string;
  model: string;
  baseUrl: string;
  label: string;
  latencyMs?: number;
}

const textModelCooldownUntil = new Map<string, number>();
const voiceProviderCooldownUntil = new Map<AiProviderProfileId, number>();

function markTextAttemptFailed(attempt: ResolvedProviderAttempt): void {
  textModelCooldownUntil.set(`${attempt.profileId}:${attempt.model}`, Date.now() + 3 * 60 * 1000);
}

function clearTextAttemptCooldown(attempt: ResolvedProviderAttempt): void {
  textModelCooldownUntil.delete(`${attempt.profileId}:${attempt.model}`);
}

function isTextAttemptCoolingDown(attempt: ResolvedProviderAttempt): boolean {
  const until = textModelCooldownUntil.get(`${attempt.profileId}:${attempt.model}`);
  if (!until) return false;
  if (Date.now() >= until) {
    textModelCooldownUntil.delete(`${attempt.profileId}:${attempt.model}`);
    return false;
  }
  return true;
}

function buildDynamicProviderChain(config: AiExplanationConfig): ResolvedProviderAttempt[] {
  const baseOrder: AiProviderProfileId[] = ['gemini', 'groq', 'openrouter', 'openai', 'custom'];
  const orderedIds: AiProviderProfileId[] = config.autoFailoverEnabled
    ? [config.activeProfile, ...baseOrder.filter((id) => id !== config.activeProfile)]
    : [config.activeProfile];

  const chain: ResolvedProviderAttempt[] = [];
  for (const pid of orderedIds) {
    const prof = config.profiles[pid];
    const key = (prof?.apiKey || '').trim();
    if (!key) continue;
    const preset = PROVIDER_PRESETS[pid];
    const baseUrl = (prof.baseUrl || preset.baseUrl).trim();
    const primaryModel = (prof.model || preset.defaultModel).trim();
    const userFallbacks = Array.isArray(prof.fallbackModels)
      ? prof.fallbackModels.map((m) => m.trim()).filter((m) => m && m !== primaryModel)
      : [];

    const cached = getCachedAvailableAiModels({
      provider: preset.provider,
      apiKey: key,
      baseUrl
    });
    const latencyById = new Map<string, number>();
    for (const cm of cached?.models || []) {
      if (typeof cm.latencyMs === 'number') latencyById.set(cm.id, cm.latencyMs);
    }

    // Build up to 3 models per provider: user's chosen #1, #2, #3 first; fill remaining slots from top verified cached models
    const providerModels: string[] = Array.from(new Set([primaryModel, ...userFallbacks])).slice(0, 3);
    if (providerModels.length < 3 && cached?.models?.length) {
      for (const cm of cached.models) {
        if (!providerModels.includes(cm.id)) {
          providerModels.push(cm.id);
          if (providerModels.length >= 3) break;
        }
      }
    }

    for (const model of providerModels) {
      chain.push({
        profileId: pid,
        provider: preset.provider,
        apiKey: key,
        model,
        baseUrl,
        label: preset.label,
        latencyMs: latencyById.get(model)
      });
    }
  }

  const ready = chain.filter((a) => !isTextAttemptCoolingDown(a));
  const cooled = chain.filter((a) => isTextAttemptCoolingDown(a));

  if (config.autoFailoverEnabled) {
    // Dynamic mode: prioritize strongest model first, then fastest measured speed, then active provider tie-breaker
    const sortDynamic = (a: ResolvedProviderAttempt, b: ResolvedProviderAttempt) => {
      const sr = getModelStrengthRank(a.model) - getModelStrengthRank(b.model);
      if (sr !== 0) return sr;
      const latA = typeof a.latencyMs === 'number' ? a.latencyMs : 99999;
      const latB = typeof b.latencyMs === 'number' ? b.latencyMs : 99999;
      if (latA !== latB) return latA - latB;
      if (a.profileId === config.activeProfile && b.profileId !== config.activeProfile) return -1;
      if (b.profileId === config.activeProfile && a.profileId !== config.activeProfile) return 1;
      return 0;
    };
    ready.sort(sortDynamic);
    cooled.sort(sortDynamic);
  }

  return [...ready, ...cooled];
}

export function getConfiguredProvidersCount(config?: AiExplanationConfig): number {
  const cfg = config || loadAiExplanationConfig();
  return (Object.keys(cfg.profiles) as AiProviderProfileId[]).filter((pid) =>
    Boolean(cfg.profiles[pid]?.apiKey?.trim())
  ).length;
}

function buildAiMedicalPrompt(term: string, translationAr?: string): string {
  const arHint = translationAr?.trim() ? ` (${translationAr.trim()})` : '';
  return `Medical term: "${term.trim()}"${arHint}. Return compact JSON only: {"definitionEn":"1-2 concise clinical sentences","definitionAr":"شرح طبي عربي مختصر ودقيق في جملتين","exampleEn":"1 short clinical sentence","exampleAr":"ترجمة الجملة"}`;
}

async function fetchExplanationWithAttempt(
  term: string,
  attempt: ResolvedProviderAttempt,
  translationAr?: string
): Promise<CachedTermExplanation> {
  if (attempt.provider === 'gemini') {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      attempt.model
    )}:generateContent?key=${encodeURIComponent(attempt.apiKey)}`;
    const generationConfig: Record<string, unknown> = {
      temperature: 0.2,
      maxOutputTokens: 512,
      responseMimeType: 'application/json'
    };
    if (shouldDisableGeminiThinking(attempt.model)) {
      generationConfig.thinkingConfig = { thinkingBudget: 0 };
    }
    const response = await callGeminiGenerateContent(
      endpoint,
      {
        contents: [{ role: 'user', parts: [{ text: buildAiMedicalPrompt(term, translationAr) }] }],
        generationConfig
      },
      12000
    );
    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      throw new Error(parseProviderErrorMessage(response.status, errBody, attempt.label));
    }
    const data = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
    };
    const rawText =
      data?.candidates?.[0]?.content?.parts
        ?.filter((p) => !p.thought)
        .map((p) => p.text || '')
        .join('') || '';
    const parsed = extractJsonObject(rawText);
    if (!parsed) throw new Error('استجابة غير متوقعة من النموذج.');
    const definitionEn = typeof parsed.definitionEn === 'string' ? parsed.definitionEn.trim() : '';
    const definitionAr = typeof parsed.definitionAr === 'string' ? parsed.definitionAr.trim() : '';
    const exampleEn = typeof parsed.exampleEn === 'string' ? parsed.exampleEn.trim() : '';
    const exampleAr = typeof parsed.exampleAr === 'string' ? parsed.exampleAr.trim() : '';
    if (!definitionEn && !definitionAr) throw new Error('رد فارغ من النموذج.');
    return {
      term: term.trim(),
      definitionEn,
      definitionAr,
      ...(exampleEn ? { exampleEn } : {}),
      ...(exampleAr ? { exampleAr } : {}),
      sourceLabel: `${attempt.label} (${attempt.model})`,
      updatedAt: new Date().toISOString()
    };
  }

  const baseUrl = (attempt.baseUrl || DEFAULT_OPENAI_BASE_URL).trim().replace(/\/+$/, '');
  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;
  const response = await fetchWithTimeout(
    endpoint,
    {
      method: 'POST',
      headers: buildOpenAiHeaders(attempt.apiKey, baseUrl),
      body: JSON.stringify({
        model: attempt.model,
        temperature: 0.2,
        max_tokens: 280,
        messages: [
          {
            role: 'system',
            content:
              'Concise medical dictionary. Reply with strict JSON: definitionEn, definitionAr, exampleEn, exampleAr.'
          },
          { role: 'user', content: buildAiMedicalPrompt(term, translationAr) }
        ]
      })
    },
    12000
  );
  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(parseProviderErrorMessage(response.status, errBody, attempt.label));
  }
  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawText = data?.choices?.[0]?.message?.content || '';
  const parsed = extractJsonObject(rawText);
  if (!parsed) throw new Error('استجابة غير متوقعة من النموذج.');
  const definitionEn = typeof parsed.definitionEn === 'string' ? parsed.definitionEn.trim() : '';
  const definitionAr = typeof parsed.definitionAr === 'string' ? parsed.definitionAr.trim() : '';
  const exampleEn = typeof parsed.exampleEn === 'string' ? parsed.exampleEn.trim() : '';
  const exampleAr = typeof parsed.exampleAr === 'string' ? parsed.exampleAr.trim() : '';
  if (!definitionEn && !definitionAr) throw new Error('رد فارغ من النموذج.');
  return {
    term: term.trim(),
    definitionEn,
    definitionAr,
    ...(exampleEn ? { exampleEn } : {}),
    ...(exampleAr ? { exampleAr } : {}),
    sourceLabel: `${attempt.label} (${attempt.model})`,
    updatedAt: new Date().toISOString()
  };
}

async function fetchLightWikipediaExtract(lang: 'en' | 'ar', query: string): Promise<string> {
  const clean = query.trim();
  if (!clean) return '';
  try {
    const url = `https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&exsentences=2&redirects=1&format=json&origin=*&titles=${encodeURIComponent(
      clean
    )}`;
    const res = await fetchWithTimeout(url, { method: 'GET' }, 10000);
    if (!res.ok) return '';
    const json = (await res.json()) as {
      query?: { pages?: Record<string, { extract?: string; missing?: string }> };
    };
    const pages = json?.query?.pages;
    if (!pages) return '';
    const firstPage = Object.values(pages)[0];
    if (!firstPage || 'missing' in firstPage || !firstPage.extract) return '';
    const text = firstPage.extract.trim();
    if (/may refer to:|قد تشير|قد يشير/i.test(text.slice(0, 80))) return '';
    return trimExtract(text, 360);
  } catch {
    return '';
  }
}

async function fetchExplanationViaFreeWeb(
  term: string,
  translationAr?: string
): Promise<CachedTermExplanation> {
  const primaryArQuery = (translationAr || '').split(/[،,;؛/|]/)[0]?.trim();
  const [enWiki, arWiki] = await Promise.all([
    fetchLightWikipediaExtract('en', term),
    primaryArQuery ? fetchLightWikipediaExtract('ar', primaryArQuery) : Promise.resolve('')
  ]);
  if (!enWiki && !arWiki) {
    throw new Error('لم يتم العثور على شرح لهذا المصطلح من المصادر المجانية.');
  }
  return {
    term: term.trim(),
    definitionEn: enWiki,
    definitionAr: arWiki,
    sourceLabel: 'Wikipedia Medical',
    updatedAt: new Date().toISOString()
  };
}

export async function fetchTermExplanation(
  term: string,
  options?: {
    translationAr?: string;
    forceRefresh?: boolean;
  }
): Promise<FetchTermExplanationResult> {
  const cleanTerm = term.trim();
  if (!cleanTerm) return { ok: false, errorMessage: 'المصطلح فارغ.' };
  const termKey = normalizeExplanationTermKey(cleanTerm);

  if (!options?.forceRefresh) {
    const cached = getCachedTermExplanation(cleanTerm);
    if (cached && (cached.definitionEn || cached.definitionAr)) {
      return { ok: true, explanation: cached, fromCache: true };
    }
  }

  const existingFlight = inFlightExplanationRequests.get(termKey);
  if (existingFlight) return existingFlight;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, errorMessage: 'لا يوجد اتصال بالإنترنت حالياً لجلب الشرح.' };
  }

  const run = (async (): Promise<FetchTermExplanationResult> => {
    const config = loadAiExplanationConfig();
    const chain = config.sourceMode === 'ai_then_web' ? buildDynamicProviderChain(config) : [];

    if (chain.length > 0) {
      let lastError = 'تعذر الاتصال بنماذج الذكاء الاصطناعي.';
      for (const attempt of chain) {
        try {
          const result = await fetchExplanationWithAttempt(
            cleanTerm,
            attempt,
            options?.translationAr
          );
          clearTextAttemptCooldown(attempt);
          saveCachedTermExplanation(result);
          return { ok: true, explanation: result, fromCache: false };
        } catch (err) {
          markTextAttemptFailed(attempt);
          lastError = formatFriendlyError(err, lastError);
          // Dynamically move to the next provider / backup model!
        }
      }
      try {
        const webFallback = await fetchExplanationViaFreeWeb(cleanTerm, options?.translationAr);
        saveCachedTermExplanation(webFallback);
        return { ok: true, explanation: webFallback, fromCache: false };
      } catch {
        return { ok: false, errorMessage: lastError };
      }
    }

    try {
      const webResult = await fetchExplanationViaFreeWeb(cleanTerm, options?.translationAr);
      saveCachedTermExplanation(webResult);
      return { ok: true, explanation: webResult, fromCache: false };
    } catch (webErr) {
      return {
        ok: false,
        errorMessage: formatFriendlyError(webErr, 'تعذر جلب الشرح من المصادر المجانية.')
      };
    }
  })();

  inFlightExplanationRequests.set(termKey, run);
  try {
    return await run;
  } finally {
    inFlightExplanationRequests.delete(termKey);
  }
}

function parseAnswerAndSuggestions(rawText: string): {
  answer: string;
  suggestions: string[];
} {
  const marker = '---SUGGESTIONS---';
  const idx = rawText.indexOf(marker);
  if (idx === -1) {
    return { answer: cleanReadableAnswer(rawText), suggestions: [] };
  }
  const answerPart = cleanReadableAnswer(rawText.slice(0, idx));
  const suggPart = rawText.slice(idx + marker.length);
  const suggestions = suggPart
    .split('\n')
    .map((line) =>
      line
        .replace(/^[\s\-*•\d.)]+/, '')
        .replace(/["'«»]/g, '')
        .trim()
    )
    .filter((line) => line.length >= 4 && line.length <= 75)
    .slice(0, 3);
  return { answer: answerPart, suggestions };
}

export async function fetchTermStarterSuggestions(
  term: string,
  translationAr?: string
): Promise<string[]> {
  const key = normalizeExplanationTermKey(term);
  if (!key) return [];
  const cached = starterSuggestionsRamCache.get(key);
  if (cached && cached.length > 0) return cached;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) return [];
  const config = loadAiExplanationConfig();
  const chain = buildDynamicProviderChain(config);
  if (chain.length === 0) return [];

  const arHint = translationAr?.trim() ? ` (${translationAr.trim()})` : '';
  const prompt = `For the medical term "${term.trim()}"${arHint}, suggest 3 very short, high-yield study questions in English for a medical student (one question per line, no numbering or intro).`;

  for (const attempt of chain) {
    try {
      let rawText = '';
      if (attempt.provider === 'gemini') {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          attempt.model
        )}:generateContent?key=${encodeURIComponent(attempt.apiKey)}`;
        const genCfg: Record<string, unknown> = { temperature: 0.4, maxOutputTokens: 220 };
        if (shouldDisableGeminiThinking(attempt.model)) {
          genCfg.thinkingConfig = { thinkingBudget: 0 };
        }
        const res = await callGeminiGenerateContent(
          endpoint,
          {
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: genCfg
          },
          10000
        );
        if (!res.ok) continue;
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
        };
        rawText =
          data?.candidates?.[0]?.content?.parts
            ?.filter((p) => !p.thought)
            .map((p) => p.text || '')
            .join('') || '';
      } else {
        const baseUrl = (attempt.baseUrl || DEFAULT_OPENAI_BASE_URL).trim().replace(/\/+$/, '');
        const endpoint = baseUrl.endsWith('/chat/completions')
          ? baseUrl
          : `${baseUrl}/chat/completions`;
        const res = await fetchWithTimeout(
          endpoint,
          {
            method: 'POST',
            headers: buildOpenAiHeaders(attempt.apiKey, baseUrl),
            body: JSON.stringify({
              model: attempt.model,
              temperature: 0.4,
              max_tokens: 180,
              messages: [{ role: 'user', content: prompt }]
            })
          },
          10000
        );
        if (!res.ok) continue;
        const data = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        rawText = data?.choices?.[0]?.message?.content || '';
      }

      const suggestions = stripThinkBlocks(rawText)
        .split('\n')
        .map((l) =>
          l
            .replace(/^[\s\-*•\d.)]+/, '')
            .replace(/["'«»]/g, '')
            .trim()
        )
        .filter((l) => l.length >= 4 && l.length <= 75)
        .slice(0, 3);

      if (suggestions.length > 0) {
        starterSuggestionsRamCache.set(key, suggestions);
        return suggestions;
      }
    } catch {
      // Try next provider automatically
    }
  }
  return [];
}

export async function askTermFollowUpQuestion(
  term: string,
  question: string,
  options?: {
    translationAr?: string;
    history?: TermChatMessage[];
  }
): Promise<AskTermQuestionResult> {
  const cleanTerm = term.trim();
  const cleanQuestion = question.trim();
  if (!cleanTerm || !cleanQuestion) {
    return { ok: false, errorMessage: 'يرجى كتابة سؤال أولاً.' };
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { ok: false, errorMessage: 'لا يوجد اتصال بالإنترنت حالياً.' };
  }

  const config = loadAiExplanationConfig();
  const chain = buildDynamicProviderChain(config);
  if (chain.length === 0) {
    return {
      ok: false,
      errorMessage: 'أضف مفتاح API في الإعدادات (AI Explanations) لتفعيل المحادثة المصغرة.'
    };
  }

  const arHint = options?.translationAr?.trim() ? ` (${options.translationAr.trim()})` : '';
  const userWroteArabic = /[\u0600-\u06FF]/.test(cleanQuestion);
  const systemPrompt = userWroteArabic
    ? [
        `You are a concise medical study assistant for medical students. Term: "${cleanTerm}"${arHint}.`,
        `The student wrote in Arabic, so reply accurately and concisely in clear Arabic (keeping key English medical terms where helpful), with no long intro.`,
        `At the end of your reply, add a line containing only ---SUGGESTIONS--- followed by 3 very short follow-up questions in English for this term (one per line, no numbering).`
      ].join('\n')
    : [
        `You are a concise medical study assistant for medical students. Term: "${cleanTerm}"${arHint}.`,
        `Reply accurately and concisely in clear clinical English with no long intro.`,
        `At the end of your reply, add a line containing only ---SUGGESTIONS--- followed by 3 very short follow-up questions in English for this term (one per line, no numbering).`
      ].join('\n');

  const recentHistory = (options?.history || []).slice(-4);
  let lastError = 'تعذر الحصول على إجابة حالياً.';

  for (const attempt of chain) {
    try {
      if (attempt.provider === 'gemini') {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          attempt.model
        )}:generateContent?key=${encodeURIComponent(attempt.apiKey)}`;
        const contents = [
          ...recentHistory.map((m) => ({
            role: m.role === 'assistant' ? 'model' : 'user',
            parts: [{ text: m.text }]
          })),
          { role: 'user', parts: [{ text: cleanQuestion }] }
        ];
        const generationConfig: Record<string, unknown> = {
          temperature: 0.3,
          maxOutputTokens: 512
        };
        if (shouldDisableGeminiThinking(attempt.model)) {
          generationConfig.thinkingConfig = { thinkingBudget: 0 };
        }
        const response = await callGeminiGenerateContent(
          endpoint,
          {
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents,
            generationConfig
          },
          15000
        );
        if (!response.ok) {
          const errBody = await response.text().catch(() => '');
          lastError = parseProviderErrorMessage(response.status, errBody, attempt.label);
          continue;
        }
        const data = (await response.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
        };
        const rawText =
          data?.candidates?.[0]?.content?.parts
            ?.filter((p) => !p.thought)
            .map((p) => p.text || '')
            .join('')
            .trim() || '';
        const { answer, suggestions } = parseAnswerAndSuggestions(rawText);
        if (answer) {
          return {
            ok: true,
            answer,
            suggestions,
            sourceLabel: `${attempt.label} (${attempt.model})`
          };
        }
      } else {
        const baseUrl = (attempt.baseUrl || DEFAULT_OPENAI_BASE_URL).trim().replace(/\/+$/, '');
        const endpoint = baseUrl.endsWith('/chat/completions')
          ? baseUrl
          : `${baseUrl}/chat/completions`;
        const messages = [
          { role: 'system', content: systemPrompt },
          ...recentHistory.map((m) => ({ role: m.role, content: m.text })),
          { role: 'user', content: cleanQuestion }
        ];
        const response = await fetchWithTimeout(
          endpoint,
          {
            method: 'POST',
            headers: buildOpenAiHeaders(attempt.apiKey, baseUrl),
            body: JSON.stringify({
              model: attempt.model,
              temperature: 0.3,
              max_tokens: 400,
              messages
            })
          },
          15000
        );
        if (!response.ok) {
          const errBody = await response.text().catch(() => '');
          lastError = parseProviderErrorMessage(response.status, errBody, attempt.label);
          continue;
        }
        const data = (await response.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const rawText = data?.choices?.[0]?.message?.content?.trim() || '';
        const { answer, suggestions } = parseAnswerAndSuggestions(rawText);
        if (answer) {
          return {
            ok: true,
            answer,
            suggestions,
            sourceLabel: `${attempt.label} (${attempt.model})`
          };
        }
      }
    } catch (err) {
      lastError = formatFriendlyError(err, lastError);
    }
  }

  return { ok: false, errorMessage: lastError };
}

// =========================================================================
// Reliable AI Voice TTS (Data-URI WAV/MP3 for 100% Android WebView playback)
// =========================================================================

function pcm16ToWavDataUrl(pcmBytes: Uint8Array, sampleRate = 24000): string {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBytes.length;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  new Uint8Array(buffer, 44).set(pcmBytes);

  const fullBytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x2000;
  for (let i = 0; i < fullBytes.length; i += chunkSize) {
    binary += String.fromCharCode(...fullBytes.subarray(i, i + chunkSize));
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x2000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  const mime = blob.type || 'audio/wav';
  return `data:${mime};base64,${btoa(binary)}`;
}

export function stopAiVoiceTts(): void {
  aiVoicePlaybackSeq += 1;
  if (activeAiAudioElement) {
    try {
      activeAiAudioElement.onended = null;
      activeAiAudioElement.onerror = null;
      activeAiAudioElement.pause();
      activeAiAudioElement.currentTime = 0;
    } catch {
      // ignore
    }
    activeAiAudioElement = null;
  }
}

export function getAvailableVoiceOptions(config?: AiExplanationConfig): Array<{
  providerId: AiProviderProfileId;
  modelId: string;
  label: string;
}> {
  const cfg = config || loadAiExplanationConfig();
  const list: Array<{ providerId: AiProviderProfileId; modelId: string; label: string }> = [];

  if (cfg.profiles.gemini?.apiKey?.trim()) {
    list.push({
      providerId: 'gemini',
      modelId: 'gemini-2.5-flash-preview-tts',
      label: 'Gemini Voice (عربي وإنجليزي)'
    });
  }
  if (cfg.profiles.groq?.apiKey?.trim()) {
    list.push({
      providerId: 'groq',
      modelId: 'canopylabs/orpheus-arabic-saudi',
      label: 'Groq Orpheus (صوت عربي وإنجليزي سريع)'
    });
  }
  if (cfg.profiles.openai?.apiKey?.trim()) {
    list.push({
      providerId: 'openai',
      modelId: 'gpt-4o-mini-tts',
      label: 'OpenAI Voice (عربي وإنجليزي)'
    });
  }
  return list;
}

export function isAiVoiceTtsEnabled(): boolean {
  const cfg = loadAiExplanationConfig();
  if (!cfg.aiVoiceEnabled) return false;
  return getAvailableVoiceOptions(cfg).length > 0;
}

function splitTextForShortTts(text: string, maxChars = 185, maxChunks = 4): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (clean.length <= maxChars) return [clean];

  const chunks: string[] = [];
  let remaining = clean;
  while (remaining.length > 0 && chunks.length < maxChunks) {
    if (remaining.length <= maxChars) {
      chunks.push(remaining);
      break;
    }
    const slice = remaining.slice(0, maxChars);
    // Prefer splitting at sentence or clause punctuation, then whitespace
    let cut = Math.max(
      slice.lastIndexOf('. '),
      slice.lastIndexOf('، '),
      slice.lastIndexOf('؛ '),
      slice.lastIndexOf('! '),
      slice.lastIndexOf('؟ '),
      slice.lastIndexOf('? ')
    );
    if (cut > Math.floor(maxChars * 0.45)) {
      cut += 1;
    } else {
      const spaceIdx = slice.lastIndexOf(' ');
      cut = spaceIdx > Math.floor(maxChars * 0.4) ? spaceIdx : maxChars;
    }
    chunks.push(remaining.slice(0, cut).trim());
    remaining = remaining.slice(cut).trim();
  }
  return chunks.filter(Boolean);
}

async function concatWavBlobsToDataUrl(blobs: Blob[]): Promise<string> {
  if (blobs.length === 1) return blobToDataUrl(blobs[0]);
  const buffers = await Promise.all(blobs.map((b) => b.arrayBuffer()));
  const first = new DataView(buffers[0]);
  if (buffers[0].byteLength < 44) return blobToDataUrl(blobs[0]);

  const pcmSlices: Uint8Array[] = [];
  let totalDataBytes = 0;
  for (const buf of buffers) {
    const view = new DataView(buf);
    // Locate the 'data' subchunk safely (usually starts at offset 36)
    let offset = 12;
    let dataStart = 44;
    let dataLen = Math.max(0, buf.byteLength - 44);
    while (offset + 8 <= buf.byteLength) {
      const chunkId =
        String.fromCharCode(
          view.getUint8(offset),
          view.getUint8(offset + 1),
          view.getUint8(offset + 2),
          view.getUint8(offset + 3)
        );
      const chunkSize = view.getUint32(offset + 4, true);
      if (chunkId === 'data') {
        dataStart = offset + 8;
        dataLen = Math.min(chunkSize, buf.byteLength - dataStart);
        break;
      }
      offset += 8 + chunkSize;
    }
    const pcm = new Uint8Array(buf, dataStart, dataLen);
    pcmSlices.push(pcm);
    totalDataBytes += pcm.byteLength;
  }

  const out = new ArrayBuffer(44 + totalDataBytes);
  const outBytes = new Uint8Array(out);
  const outView = new DataView(out);
  // Copy standard 44-byte WAV header fields from first buffer
  const channels = first.getUint16(22, true) || 1;
  const sampleRate = first.getUint32(24, true) || 24000;
  const bitsPerSample = first.getUint16(34, true) || 16;
  const writeAscii = (pos: number, s: string) => {
    for (let i = 0; i < s.length; i++) outView.setUint8(pos + i, s.charCodeAt(i));
  };
  writeAscii(0, 'RIFF');
  outView.setUint32(4, 36 + totalDataBytes, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  outView.setUint32(16, 16, true);
  outView.setUint16(20, 1, true);
  outView.setUint16(22, channels, true);
  outView.setUint32(24, sampleRate, true);
  outView.setUint32(28, (sampleRate * channels * bitsPerSample) / 8, true);
  outView.setUint16(32, (channels * bitsPerSample) / 8, true);
  outView.setUint16(34, bitsPerSample, true);
  writeAscii(36, 'data');
  outView.setUint32(40, totalDataBytes, true);

  let writePos = 44;
  for (const slice of pcmSlices) {
    outBytes.set(slice, writePos);
    writePos += slice.byteLength;
  }

  return blobToDataUrl(new Blob([out], { type: 'audio/wav' }));
}

const AI_TTS_CACHE_STORAGE_NAME = 'umedt-ai-tts-cache-v1';
const AI_TTS_MAX_PERSISTED = 40;
let sharedAiAudioElement: HTMLAudioElement | null = null;

function getOrPrimeSharedAudioElement(): HTMLAudioElement | null {
  if (typeof Audio === 'undefined') return null;
  if (!sharedAiAudioElement) {
    sharedAiAudioElement = new Audio();
    sharedAiAudioElement.preload = 'auto';
  }
  return sharedAiAudioElement;
}

async function readPersistedTtsAudio(cacheKey: string): Promise<string | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(AI_TTS_CACHE_STORAGE_NAME);
    const reqUrl = `https://umedt-tts.local/${encodeURIComponent(cacheKey)}`;
    const match = await cache.match(reqUrl);
    if (!match) return null;
    return await match.text();
  } catch {
    return null;
  }
}

async function writePersistedTtsAudio(cacheKey: string, dataUrl: string): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const cache = await caches.open(AI_TTS_CACHE_STORAGE_NAME);
    const keys = await cache.keys();
    if (keys.length >= AI_TTS_MAX_PERSISTED) {
      await cache.delete(keys[0]);
    }
    const reqUrl = `https://umedt-tts.local/${encodeURIComponent(cacheKey)}`;
    await cache.put(
      reqUrl,
      new Response(dataUrl, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
    );
  } catch {
    // ignore storage quota errors
  }
}

function isVoiceProviderCoolingDown(pid: AiProviderProfileId): boolean {
  const until = voiceProviderCooldownUntil.get(pid);
  if (!until) return false;
  if (Date.now() >= until) {
    voiceProviderCooldownUntil.delete(pid);
    return false;
  }
  return true;
}

function markVoiceProviderCooldown(pid: AiProviderProfileId, ms = 5 * 60 * 1000): void {
  voiceProviderCooldownUntil.set(pid, Date.now() + ms);
}

async function synthesizeAiVoiceDataUrl(
  text: string,
  lang: string,
  overrideConfig?: AiExplanationConfig
): Promise<{ dataUrl?: string; sourceLabel?: string; errorMessage?: string }> {
  const cfg = overrideConfig || loadAiExplanationConfig();
  const isManualTest = Boolean(overrideConfig);
  const isArabic = lang.toLowerCase().startsWith('ar');
  // Cap at 320 chars to keep uncompressed WAV/PCM audio fast and light on mobile data
  const trimmed = text.trim().slice(0, 320);
  if (!trimmed) return { errorMessage: 'النص فارغ.' };

  const geminiKey = cfg.profiles.gemini?.apiKey?.trim();
  const groqKey = cfg.profiles.groq?.apiKey?.trim();
  const openaiKey = cfg.profiles.openai?.apiKey?.trim();

  // Order voice providers dynamically: selected preference first, then Gemini -> Groq -> OpenAI
  const pref = cfg.aiVoiceProvider;
  const rawOrder: AiProviderProfileId[] =
    pref && pref !== 'auto'
      ? [pref, ...(['gemini', 'groq', 'openai'] as AiProviderProfileId[]).filter((p) => p !== pref)]
      : ['gemini', 'groq', 'openai'];

  // Skip recently failed/rate-limited providers during normal playback (still test all on explicit test button)
  const order = isManualTest
    ? rawOrder
    : rawOrder.filter((p) => !isVoiceProviderCoolingDown(p));

  const providerErrors: string[] = [];

  for (const pid of order) {
    if (pid === 'gemini' && geminiKey) {
      // Use a single fast Gemini TTS model (avoid chaining 3 slow sequential models)
      const ttsModel =
        cfg.aiVoiceModel && cfg.aiVoiceModel.includes('gemini') && cfg.aiVoiceModel.includes('tts')
          ? cfg.aiVoiceModel.trim()
          : 'gemini-2.5-flash-preview-tts';

      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          ttsModel
        )}:generateContent?key=${encodeURIComponent(geminiKey)}`;
        const res = await fetchWithTimeout(
          endpoint,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: trimmed }] }],
              generationConfig: {
                responseModalities: ['AUDIO'],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: {
                      voiceName: isArabic ? 'Kore' : 'Puck'
                    }
                  }
                }
              }
            })
          },
          15000
        );
        if (!res.ok) {
          const errBody = await res.text().catch(() => '');
          providerErrors.push(parseProviderErrorMessage(res.status, errBody, `Gemini TTS (${ttsModel})`));
          if (!isManualTest) markVoiceProviderCooldown('gemini');
          continue;
        }
        const json = (await res.json()) as {
          candidates?: Array<{
            content?: {
              parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }>;
            };
          }>;
        };
        const parts = json?.candidates?.[0]?.content?.parts || [];
        const inline = parts.find((p) => Boolean(p?.inlineData?.data))?.inlineData;
        if (inline?.data) {
          voiceProviderCooldownUntil.delete('gemini');
          const mime = (inline.mimeType || '').toLowerCase();
          if (mime && !mime.includes('pcm') && !mime.includes('l16')) {
            return {
              dataUrl: `data:${inline.mimeType};base64,${inline.data}`,
              sourceLabel: `Gemini (${ttsModel})`
            };
          }
          const rateMatch = mime.match(/rate=(\d+)/i);
          const sampleRate = rateMatch ? Number(rateMatch[1]) || 24000 : 24000;
          const binary = atob(inline.data);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
          return {
            dataUrl: pcm16ToWavDataUrl(bytes, sampleRate),
            sourceLabel: `Gemini (${ttsModel})`
          };
        }
        providerErrors.push(`Gemini TTS (${ttsModel}): لم يرجع بيانات صوتية.`);
        if (!isManualTest) markVoiceProviderCooldown('gemini', 2 * 60 * 1000);
      } catch (err) {
        providerErrors.push(formatFriendlyError(err, 'تعذر تشغيل صوت Gemini.'));
        if (!isManualTest) markVoiceProviderCooldown('gemini', 2 * 60 * 1000);
      }
    }

    if (pid === 'groq' && groqKey) {
      // Only active Orpheus models (max 200 chars per request; fetch up to 2 chunks in parallel for speed)
      const groqModel = isArabic
        ? 'canopylabs/orpheus-arabic-saudi'
        : 'canopylabs/orpheus-v1-english';
      const groqVoice = isArabic ? 'fahad' : 'troy';
      const chunks = splitTextForShortTts(trimmed, 180, 2);

      try {
        const chunkResults = await Promise.all(
          chunks.map(async (chunk) => {
            const res = await fetchWithTimeout(
              'https://api.groq.com/openai/v1/audio/speech',
              {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${groqKey}`
                },
                body: JSON.stringify({
                  model: groqModel,
                  voice: groqVoice,
                  input: chunk,
                  response_format: 'wav'
                })
              },
              18000
            );
            if (!res.ok) {
              const errBody = await res.text().catch(() => '');
              const msg = /terms|accept/i.test(errBody)
                ? `Groq Orpheus يتطلب الموافقة على شروط النموذج مرة واحدة من لوحة تحكم Groq (${groqModel}).`
                : parseProviderErrorMessage(res.status, errBody, 'Groq TTS');
              throw new Error(msg);
            }
            return await res.blob();
          })
        );
        if (chunkResults.length > 0) {
          voiceProviderCooldownUntil.delete('groq');
          const dataUrl = await concatWavBlobsToDataUrl(chunkResults);
          return { dataUrl, sourceLabel: `Groq (${groqModel})` };
        }
      } catch (err) {
        providerErrors.push(formatFriendlyError(err, 'تعذر تشغيل صوت Groq.'));
        if (!isManualTest) markVoiceProviderCooldown('groq');
      }
    }

    if (pid === 'openai' && openaiKey) {
      try {
        const res = await fetchWithTimeout(
          'https://api.openai.com/v1/audio/speech',
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${openaiKey}`
            },
            body: JSON.stringify({
              model: 'gpt-4o-mini-tts',
              voice: 'alloy',
              input: trimmed,
              response_format: 'mp3'
            })
          },
          10000
        );
        if (!res.ok) {
          const errBody = await res.text().catch(() => '');
          providerErrors.push(parseProviderErrorMessage(res.status, errBody, 'OpenAI TTS'));
          if (!isManualTest) markVoiceProviderCooldown('openai');
          continue;
        }
        voiceProviderCooldownUntil.delete('openai');
        const blob = await res.blob();
        const dataUrl = await blobToDataUrl(blob);
        return { dataUrl, sourceLabel: 'OpenAI (gpt-4o-mini-tts)' };
      } catch (err) {
        providerErrors.push(formatFriendlyError(err, 'تعذر تشغيل صوت OpenAI.'));
        if (!isManualTest) markVoiceProviderCooldown('openai');
      }
    }
  }

  return {
    errorMessage:
      providerErrors.length > 0
        ? providerErrors.join(' | ')
        : 'لا يوجد نموذج صوتي متاح حالياً.'
  };
}

export async function playAiVoiceTts(
  text: string,
  lang: string,
  onEnded?: () => void,
  overrideConfig?: AiExplanationConfig,
  rate?: number
): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (!overrideConfig && !isAiVoiceTtsEnabled()) return false;

  stopAiVoiceTts();
  const mySeq = aiVoicePlaybackSeq;
  const effectiveCfg = overrideConfig || loadAiExplanationConfig();
  const normalizedClip = text.trim().slice(0, 320);
  const cacheKey = `${effectiveCfg.aiVoiceProvider || 'auto'}|${lang}|${normalizedClip}`;

  // Prime shared Audio element synchronously inside the tap gesture so Android WebView won't block playback
  const audio = getOrPrimeSharedAudioElement();

  let dataUrl = aiVoiceDataUrlCache.get(cacheKey);
  if (!dataUrl) {
    const persisted = await readPersistedTtsAudio(cacheKey);
    if (mySeq !== aiVoicePlaybackSeq) return true;
    if (persisted) {
      dataUrl = persisted;
      aiVoiceDataUrlCache.set(cacheKey, dataUrl);
    }
  }

  if (!dataUrl) {
    const synth = await synthesizeAiVoiceDataUrl(normalizedClip, lang, effectiveCfg);
    if (mySeq !== aiVoicePlaybackSeq) return true;
    if (!synth.dataUrl) return false;
    dataUrl = synth.dataUrl;
    if (aiVoiceDataUrlCache.size >= 25) {
      const oldestKey = aiVoiceDataUrlCache.keys().next().value;
      if (oldestKey) aiVoiceDataUrlCache.delete(oldestKey);
    }
    aiVoiceDataUrlCache.set(cacheKey, dataUrl);
    void writePersistedTtsAudio(cacheKey, dataUrl);
  }
  if (mySeq !== aiVoicePlaybackSeq) return true;

  try {
    const player = audio || new Audio();
    player.onended = null;
    player.onerror = null;
    player.pause();
    player.src = dataUrl;
    player.currentTime = 0;
    if (typeof rate === 'number' && Number.isFinite(rate) && rate > 0) {
      player.playbackRate = Math.max(0.5, Math.min(2.0, rate));
    } else {
      player.playbackRate = 1.0;
    }
    activeAiAudioElement = player;
    player.onended = () => {
      if (activeAiAudioElement === player) activeAiAudioElement = null;
      onEnded?.();
    };
    player.onerror = () => {
      if (activeAiAudioElement === player) activeAiAudioElement = null;
      onEnded?.();
    };
    await player.play();
    return true;
  } catch {
    stopAiVoiceTts();
    return false;
  }
}

export async function testAiVoiceConnection(
  config: AiExplanationConfig
): Promise<AiVoiceTestResult> {
  const synth = await synthesizeAiVoiceDataUrl(
    'مرحباً، هذا اختبار لقارئ النصوص الطبي بالذكاء الاصطناعي.',
    'ar-SA',
    config
  );
  if (!synth.dataUrl) {
    return {
      ok: false,
      message: synth.errorMessage || 'لا يتوفر نموذج صوتي فعّال مع المفاتيح الحالية.'
    };
  }
  try {
    stopAiVoiceTts();
    const audio = new Audio(synth.dataUrl);
    audio.preload = 'auto';
    activeAiAudioElement = audio;
    audio.onended = () => {
      if (activeAiAudioElement === audio) activeAiAudioElement = null;
    };
    audio.onerror = () => {
      if (activeAiAudioElement === audio) activeAiAudioElement = null;
    };
    await audio.play();
    return {
      ok: true,
      message: `القارئ الصوتي يعمل بنجاح (${synth.sourceLabel})`,
      sourceLabel: synth.sourceLabel
    };
  } catch {
    return {
      ok: false,
      message: 'تم توليد الصوت لكن المتصفح منع التشغيل التلقائي. جرّب مرة أخرى.'
    };
  }
}

export async function testAiExplanationConnection(
  config: AiExplanationConfig
): Promise<{ ok: boolean; message: string }> {
  const chain = buildDynamicProviderChain({ ...config, autoFailoverEnabled: false });
  if (chain.length === 0) {
    return { ok: false, message: 'يرجى إدخال مفتاح API أولاً.' };
  }
  try {
    const res = await fetchExplanationWithAttempt('anemia', chain[0], 'فقر الدم');
    if (res.definitionEn || res.definitionAr) {
      return {
        ok: true,
        message: `تم الاتصال بنجاح (${res.sourceLabel})`
      };
    }
    return { ok: false, message: 'تم الاتصال لكن الرد كان فارغاً.' };
  } catch (err) {
    return {
      ok: false,
      message: formatFriendlyError(err, 'فشل الاتصال بالمزوّد.')
    };
  }
}

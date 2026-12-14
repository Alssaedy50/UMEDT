export type AiProviderProfileId = 'gemini' | 'groq' | 'openrouter' | 'openai' | 'custom';
export type AiProviderType = 'gemini' | 'openai_compatible';
export type ExplanationSourceMode = 'ai_then_web' | 'web_only';

export interface ProviderProfileConfig {
  apiKey: string;
  model: string;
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
  profiles: Record<AiProviderProfileId, ProviderProfileConfig>;
}

export interface AvailableAiModel {
  id: string;
  label: string;
  latencyMs?: number;
  verified?: boolean;
  isTts?: boolean;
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

const CONFIG_STORAGE_KEY = 'umedt_ai_explanation_config_v1';
const CACHE_STORAGE_KEY = 'umedt_term_explanations_cache_v1';
const MODELS_CACHE_STORAGE_KEY = 'umedt_ai_models_verified_cache_v2';
const MAX_CACHED_EXPLANATIONS = 2000;
const MODELS_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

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
    defaultTtsModel: 'playai-tts',
    placeholderKey: 'gsk_...'
  },
  openrouter: {
    label: 'OpenRouter',
    provider: 'openai_compatible',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash',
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
  profiles: createDefaultProfiles()
};

// In-memory caches to guarantee 0ms lookups and zero UI lag
let memoryExplanationCache: Record<string, CachedTermExplanation> | null = null;
const inFlightExplanationRequests = new Map<string, Promise<FetchTermExplanationResult>>();
const starterSuggestionsRamCache = new Map<string, string[]>();
const aiVoiceBlobCache = new Map<string, string>();
let activeAiAudioElement: HTMLAudioElement | null = null;

export function normalizeExplanationTermKey(term: string): string {
  return term.trim().toLowerCase().replace(/\s+/g, ' ');
}

function inferProfileFromLegacy(parsed: Partial<AiExplanationConfig>): AiProviderProfileId {
  if (
    parsed.activeProfile &&
    parsed.activeProfile in PROVIDER_PRESETS
  ) {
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
            ttsModel:
              typeof saved.ttsModel === 'string'
                ? saved.ttsModel.trim()
                : PROVIDER_PRESETS[pid].defaultTtsModel
          };
        }
      });
    }

    const activeProfile = inferProfileFromLegacy(parsed);
    // Migrate legacy single apiKey into active profile if needed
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
        ttsModel:
          typeof p.ttsModel === 'string'
            ? p.ttsModel.trim()
            : PROVIDER_PRESETS[pid].defaultTtsModel
      };
    }
  });

  // Ensure active profile reflects top-level fields
  mergedProfiles[activeProfile] = {
    apiKey: (config.apiKey || '').trim(),
    model: (config.model || '').trim() || preset.defaultModel,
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
    profiles: mergedProfiles
  };

  try {
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage errors
  }
  return normalized;
}

function readExplanationCacheMap(): Record<string, CachedTermExplanation> {
  if (memoryExplanationCache !== null) {
    return memoryExplanationCache;
  }
  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) {
      memoryExplanationCache = {};
      return memoryExplanationCache;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      memoryExplanationCache = {};
      return memoryExplanationCache;
    }
    memoryExplanationCache = parsed as Record<string, CachedTermExplanation>;
    return memoryExplanationCache;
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
    // Ignore storage quota errors
  }
}

export function getCachedTermExplanation(term: string): CachedTermExplanation | null {
  const key = normalizeExplanationTermKey(term);
  if (!key) return null;
  const map = readExplanationCacheMap();
  return map[key] || null;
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

function formatFriendlyError(err: unknown, fallback: string): string {
  if (err instanceof Error) {
    if (err.name === 'AbortError' || /abort/i.test(err.message)) {
      return 'استغرق الخادم وقتاً طويلاً للرد، حاول مرة أخرى أو جرّب نموذجاً أسرع.';
    }
    if (/failed to fetch|networkerror|load failed/i.test(err.message)) {
      return 'تعذر الوصول للخادم. تأكد من اتصالك بالإنترنت أو صحة رابط المشغّل.';
    }
    return err.message || fallback;
  }
  return fallback;
}

function cleanReadableAnswer(text: string): string {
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
      return `النموذج المختار غير متاح حالياً (${status}). اضغط "فحص النماذج الفعّالة" واختر نموذجاً يعمل.`;
    }
    if (status === 401 || status === 403 || /api key|unauthorized|invalid/i.test(msg)) {
      return `مفتاح الاتصال غير صالح أو مرفوض من ${providerName} (${status}).`;
    }
    if (status === 429) {
      return `تم تجاوز حد الاستخدام المؤقت لدى ${providerName} (429). جرّب نموذجاً آخر أو مشغّلاً آخر.`;
    }
    if (msg) {
      return `${providerName} (${status}): ${msg.slice(0, 140)}`;
    }
  } catch {
    // ignore JSON parse errors
  }
  return `${providerName} HTTP ${status}`;
}

function shouldDisableGeminiThinking(model: string): boolean {
  return /gemini-2\.5-flash/i.test(model);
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

// Tiny 1-token live probe to confirm a model ACTUALLY responds (generous 25s timeout)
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
        maxOutputTokens: 8
      };
      if (shouldDisableGeminiThinking(modelId)) {
        genCfg.thinkingConfig = { thinkingBudget: 0 };
      }
      const res = await callGeminiGenerateContent(
        endpoint,
        {
          contents: [{ role: 'user', parts: [{ text: 'Reply OK' }] }],
          generationConfig: genCfg
        },
        25000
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
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey.trim()}`
        },
        body: JSON.stringify({
          model: modelId,
          max_tokens: 8,
          temperature: 0,
          messages: [{ role: 'user', content: 'Reply OK' }]
        })
      },
      25000
    );
    if (!res.ok) return { ok: false, latencyMs: Date.now() - started };
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const txt = json?.choices?.[0]?.message?.content?.trim() || '';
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
          return { id, label: m.displayName?.trim() || id, isTts: true };
        });

      const excluded = /(embedding|imagen|veo|aqa|tts|whisper|robotics|computer-use|image-generation|vision|001|exp-0|bison|gecko)/i;
      candidates = allModels
        .filter((m) => {
          const id = (m.name || '').replace(/^models\//, '');
          if (!id || excluded.test(id)) return false;
          const methods = m.supportedGenerationMethods || [];
          return methods.includes('generateContent');
        })
        .map((m) => {
          const id = (m.name || '').replace(/^models\//, '');
          return { id, label: m.displayName?.trim() || id };
        });
    } else {
      const baseUrl = (config.baseUrl || DEFAULT_OPENAI_BASE_URL).trim().replace(/\/+$/, '');
      const normalizedBase = baseUrl.replace(/\/chat\/completions$/i, '');
      const url = `${normalizedBase}/models`;
      const res = await fetchWithTimeout(
        url,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: 'application/json'
          }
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
        data?: Array<{ id?: string; name?: string }>;
      };
      const allList = data.data || [];

      ttsModels = allList
        .filter((m) => /(tts|orpheus|speech)/i.test(m.id || ''))
        .map((m) => ({
          id: m.id!.trim(),
          label: (m.name || m.id)!.trim(),
          isTts: true
        }));

      const excluded = /(embedding|whisper|tts|orpheus|dall-e|moderation|realtime|audio|transcribe|guard|safeguard|image|vision-preview)/i;
      candidates = allList
        .filter((m) => m.id && !excluded.test(m.id))
        .map((m) => ({
          id: m.id!.trim(),
          label: (m.name || m.id)!.trim()
        }));

      // For large aggregators like OpenRouter (300+ models), prioritize free & popular fast chat models first
      if (normalizedBase.includes('openrouter.ai') && candidates.length > 24) {
        const priority = candidates.filter((m) =>
          /(:free$|gemini-2\.5|gpt-4o-mini|claude-3\.5-haiku|llama-3\.3-70b|deepseek-chat|qwen-2\.5)/i.test(
            m.id
          )
        );
        candidates = (priority.length >= 6 ? priority : candidates).slice(0, 24);
      } else if (candidates.length > 24) {
        candidates = candidates.slice(0, 24);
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

    // Live-verify each candidate so ONLY genuinely responding models are shown!
    if (options?.verifyLive !== false) {
      const working: AvailableAiModel[] = [];
      const batchSize = 4;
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
            'لم يستجب أي نموذج من هذا المفتاح حالياً. تأكد من صلاحية المفتاح أو الرصيد.'
        };
      }

      working.sort((a, b) => (a.latencyMs || 99999) - (b.latencyMs || 99999));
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

function buildAiMedicalPrompt(term: string, translationAr?: string): string {
  const arHint = translationAr?.trim() ? ` (${translationAr.trim()})` : '';
  return `Medical term: "${term.trim()}"${arHint}. Return compact JSON only: {"definitionEn":"1-2 concise clinical sentences","definitionAr":"شرح طبي عربي مختصر ودقيق في جملتين","exampleEn":"1 short clinical sentence","exampleAr":"ترجمة الجملة"}`;
}

async function fetchExplanationViaGemini(
  term: string,
  config: AiExplanationConfig,
  translationAr?: string
): Promise<CachedTermExplanation> {
  const model = (config.model || DEFAULT_GEMINI_MODEL).trim();
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    model
  )}:generateContent?key=${encodeURIComponent(config.apiKey.trim())}`;

  const generationConfig: Record<string, unknown> = {
    temperature: 0.2,
    maxOutputTokens: 280,
    responseMimeType: 'application/json'
  };
  if (shouldDisableGeminiThinking(model)) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

  // Generous 35s timeout so accurate models never get prematurely cut off
  const response = await callGeminiGenerateContent(
    endpoint,
    {
      contents: [
        {
          role: 'user',
          parts: [{ text: buildAiMedicalPrompt(term, translationAr) }]
        }
      ],
      generationConfig
    },
    35000
  );

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(parseProviderErrorMessage(response.status, errBody, 'Gemini'));
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
  };
  const rawText =
    data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  const parsed = extractJsonObject(rawText);
  if (!parsed) {
    throw new Error('استجابة غير متوقعة من Gemini.');
  }

  const definitionEn = typeof parsed.definitionEn === 'string' ? parsed.definitionEn.trim() : '';
  const definitionAr = typeof parsed.definitionAr === 'string' ? parsed.definitionAr.trim() : '';
  const exampleEn = typeof parsed.exampleEn === 'string' ? parsed.exampleEn.trim() : '';
  const exampleAr = typeof parsed.exampleAr === 'string' ? parsed.exampleAr.trim() : '';

  if (!definitionEn && !definitionAr) {
    throw new Error('لم يرجع النموذج شرحاً للمصطلح.');
  }

  return {
    term: term.trim(),
    definitionEn,
    definitionAr,
    ...(exampleEn ? { exampleEn } : {}),
    ...(exampleAr ? { exampleAr } : {}),
    sourceLabel: `Gemini (${model})`,
    updatedAt: new Date().toISOString()
  };
}

async function fetchExplanationViaOpenAiCompatible(
  term: string,
  config: AiExplanationConfig,
  translationAr?: string
): Promise<CachedTermExplanation> {
  const baseUrl = (config.baseUrl || DEFAULT_OPENAI_BASE_URL).trim().replace(/\/+$/, '');
  const model = (config.model || DEFAULT_OPENAI_MODEL).trim();
  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;

  const response = await fetchWithTimeout(
    endpoint,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey.trim()}`
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        max_tokens: 280,
        messages: [
          {
            role: 'system',
            content:
              'Concise medical dictionary. Reply with strict JSON: definitionEn, definitionAr, exampleEn, exampleAr.'
          },
          {
            role: 'user',
            content: buildAiMedicalPrompt(term, translationAr)
          }
        ]
      })
    },
    35000
  );

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(parseProviderErrorMessage(response.status, errBody, 'المشغّل'));
  }

  const data = (await response.json()) as {
    choices?: Array<{
      message?: { content?: string };
    }>;
  };
  const rawText = data?.choices?.[0]?.message?.content || '';
  const parsed = extractJsonObject(rawText);
  if (!parsed) {
    throw new Error('استجابة غير متوقعة من النموذج.');
  }

  const definitionEn = typeof parsed.definitionEn === 'string' ? parsed.definitionEn.trim() : '';
  const definitionAr = typeof parsed.definitionAr === 'string' ? parsed.definitionAr.trim() : '';
  const exampleEn = typeof parsed.exampleEn === 'string' ? parsed.exampleEn.trim() : '';
  const exampleAr = typeof parsed.exampleAr === 'string' ? parsed.exampleAr.trim() : '';

  if (!definitionEn && !definitionAr) {
    throw new Error('لم يرجع النموذج شرحاً للمصطلح.');
  }

  return {
    term: term.trim(),
    definitionEn,
    definitionAr,
    ...(exampleEn ? { exampleEn } : {}),
    ...(exampleAr ? { exampleAr } : {}),
    sourceLabel: `${PROVIDER_PRESETS[config.activeProfile]?.label || 'AI'} (${model})`,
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
  const primaryArQuery = (translationAr || '')
    .split(/[،,;؛/|]/)[0]
    ?.trim();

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
  if (!cleanTerm) {
    return { ok: false, errorMessage: 'المصطلح فارغ.' };
  }

  const termKey = normalizeExplanationTermKey(cleanTerm);

  if (!options?.forceRefresh) {
    const cached = getCachedTermExplanation(cleanTerm);
    if (cached && (cached.definitionEn || cached.definitionAr)) {
      return { ok: true, explanation: cached, fromCache: true };
    }
  }

  const existingFlight = inFlightExplanationRequests.get(termKey);
  if (existingFlight) {
    return existingFlight;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      errorMessage: 'لا يوجد اتصال بالإنترنت حالياً لجلب الشرح.'
    };
  }

  const run = (async (): Promise<FetchTermExplanationResult> => {
    const config = loadAiExplanationConfig();
    const canUseAi = config.sourceMode === 'ai_then_web' && Boolean(config.apiKey.trim());

    if (canUseAi) {
      try {
        const aiResult =
          config.provider === 'gemini'
            ? await fetchExplanationViaGemini(cleanTerm, config, options?.translationAr)
            : await fetchExplanationViaOpenAiCompatible(
                cleanTerm,
                config,
                options?.translationAr
              );
        saveCachedTermExplanation(aiResult);
        return { ok: true, explanation: aiResult, fromCache: false };
      } catch (aiErr) {
        return {
          ok: false,
          errorMessage: formatFriendlyError(aiErr, 'تعذر الاتصال بنموذج الذكاء الاصطناعي.')
        };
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
  if (!config.apiKey.trim()) return [];

  const arHint = translationAr?.trim() ? ` (${translationAr.trim()})` : '';
  const prompt = `للمصطلح الطبي "${term.trim()}"${arHint}، اقترح 3 أسئلة قصيرة جداً ومفيدة لطالب طب بالعربية (سطر لكل سؤال بدون ترقيم أو مقدمات).`;

  try {
    let rawText = '';
    if (config.provider === 'gemini') {
      const model = (config.model || DEFAULT_GEMINI_MODEL).trim();
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(config.apiKey.trim())}`;
      const genCfg: Record<string, unknown> = { temperature: 0.4, maxOutputTokens: 110 };
      if (shouldDisableGeminiThinking(model)) {
        genCfg.thinkingConfig = { thinkingBudget: 0 };
      }
      const res = await callGeminiGenerateContent(
        endpoint,
        {
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: genCfg
        },
        20000
      );
      if (!res.ok) return [];
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      rawText = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
    } else {
      const baseUrl = (config.baseUrl || DEFAULT_OPENAI_BASE_URL).trim().replace(/\/+$/, '');
      const endpoint = baseUrl.endsWith('/chat/completions')
        ? baseUrl
        : `${baseUrl}/chat/completions`;
      const res = await fetchWithTimeout(
        endpoint,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${config.apiKey.trim()}`
          },
          body: JSON.stringify({
            model: (config.model || DEFAULT_OPENAI_MODEL).trim(),
            temperature: 0.4,
            max_tokens: 110,
            messages: [{ role: 'user', content: prompt }]
          })
        },
        20000
      );
      if (!res.ok) return [];
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      rawText = data?.choices?.[0]?.message?.content || '';
    }

    const suggestions = rawText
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
    }
    return suggestions;
  } catch {
    return [];
  }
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
  if (!config.apiKey.trim()) {
    return {
      ok: false,
      errorMessage: 'أضف مفتاح API في الإعدادات (AI Explanations) لتفعيل المحادثة المصغرة.'
    };
  }

  const arHint = options?.translationAr?.trim() ? ` (${options.translationAr.trim()})` : '';
  const systemPrompt = [
    `أنت مساعد طبي مختصر لطلاب الطب. المصطلح: "${cleanTerm}"${arHint}.`,
    `أجب بدقة واختصار بالعربية الواضحة دون مقدمات طويلة.`,
    `في نهاية إجابتك أضف سطراً يحتوي فقط على ---SUGGESTIONS--- ثم 3 أسئلة متابعة قصيرة جداً ومناسبة للمصطلح (سطر لكل سؤال بدون ترقيم).`
  ].join('\n');

  const recentHistory = (options?.history || []).slice(-4);

  try {
    if (config.provider === 'gemini') {
      const model = (config.model || DEFAULT_GEMINI_MODEL).trim();
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(config.apiKey.trim())}`;

      const contents = [
        ...recentHistory.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.text }]
        })),
        {
          role: 'user',
          parts: [{ text: cleanQuestion }]
        }
      ];

      const generationConfig: Record<string, unknown> = {
        temperature: 0.3,
        maxOutputTokens: 380
      };
      if (shouldDisableGeminiThinking(model)) {
        generationConfig.thinkingConfig = { thinkingBudget: 0 };
      }

      const response = await callGeminiGenerateContent(
        endpoint,
        {
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig
        },
        35000
      );

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        return {
          ok: false,
          errorMessage: parseProviderErrorMessage(response.status, errBody, 'Gemini')
        };
      }

      const data = (await response.json()) as {
        candidates?: Array<{
          content?: { parts?: Array<{ text?: string }> };
        }>;
      };
      const rawText =
        data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim() || '';
      const { answer, suggestions } = parseAnswerAndSuggestions(rawText);
      if (!answer) {
        return { ok: false, errorMessage: 'لم يرجع النموذج إجابة.' };
      }
      return { ok: true, answer, suggestions, sourceLabel: `Gemini (${model})` };
    }

    const baseUrl = (config.baseUrl || DEFAULT_OPENAI_BASE_URL).trim().replace(/\/+$/, '');
    const model = (config.model || DEFAULT_OPENAI_MODEL).trim();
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
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey.trim()}`
        },
        body: JSON.stringify({
          model,
          temperature: 0.3,
          max_tokens: 380,
          messages
        })
      },
      35000
    );

    if (!response.ok) {
      const errBody = await response.text().catch(() => '');
      return {
        ok: false,
        errorMessage: parseProviderErrorMessage(response.status, errBody, 'المشغّل')
      };
    }

    const data = (await response.json()) as {
      choices?: Array<{
        message?: { content?: string };
      }>;
    };
    const rawText = data?.choices?.[0]?.message?.content?.trim() || '';
    const { answer, suggestions } = parseAnswerAndSuggestions(rawText);
    if (!answer) {
      return { ok: false, errorMessage: 'لم يرجع النموذج إجابة.' };
    }
    return {
      ok: true,
      answer,
      suggestions,
      sourceLabel: `${PROVIDER_PRESETS[config.activeProfile]?.label || 'AI'} (${model})`
    };
  } catch (err) {
    return {
      ok: false,
      errorMessage: formatFriendlyError(err, 'تعذر الحصول على إجابة حالياً.')
    };
  }
}

// =========================================================================
// Fast & Smooth AI Voice TTS (Groq / Gemini / OpenAI) with RAM Audio Cache
// =========================================================================

function pcm16ToWavBlob(pcmBytes: Uint8Array, sampleRate = 24000): Blob {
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

  return new Blob([buffer], { type: 'audio/wav' });
}

export function stopAiVoiceTts(): void {
  if (activeAiAudioElement) {
    try {
      activeAiAudioElement.pause();
      activeAiAudioElement.currentTime = 0;
    } catch {
      // ignore
    }
    activeAiAudioElement = null;
  }
}

export function isAiVoiceTtsEnabled(): boolean {
  const cfg = loadAiExplanationConfig();
  if (!cfg.aiVoiceEnabled) return false;
  // Works if active profile or any saved Groq/Gemini/OpenAI profile has a key
  return Boolean(
    cfg.profiles.groq?.apiKey ||
      cfg.profiles.gemini?.apiKey ||
      cfg.profiles.openai?.apiKey
  );
}

async function synthesizeAiVoiceBlob(text: string, lang: string): Promise<Blob | null> {
  const cfg = loadAiExplanationConfig();
  const isArabic = lang.toLowerCase().startsWith('ar');
  const trimmed = text.trim().slice(0, 900);
  if (!trimmed) return null;

  // Prefer Groq TTS if Groq key exists (ultra-fast!), then OpenAI, then Gemini TTS
  const groqKey = cfg.profiles.groq?.apiKey?.trim();
  const openaiKey = cfg.profiles.openai?.apiKey?.trim();
  const geminiKey = cfg.profiles.gemini?.apiKey?.trim();

  // 1. Groq TTS
  if (
    groqKey &&
    (cfg.activeProfile === 'groq' || !geminiKey || /playai|orpheus/i.test(cfg.aiVoiceModel))
  ) {
    try {
      const model = isArabic ? 'playai-tts-arabic' : 'playai-tts';
      const voice = isArabic ? 'Ahmad-PlayAI' : 'Fritz-PlayAI';
      const res = await fetchWithTimeout(
        'https://api.groq.com/openai/v1/audio/speech',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${groqKey}`
          },
          body: JSON.stringify({
            model,
            voice,
            input: trimmed,
            response_format: 'wav'
          })
        },
        15000
      );
      if (res.ok) {
        return await res.blob();
      }
    } catch {
      // Fall through to next provider
    }
  }

  // 2. OpenAI TTS
  if (openaiKey && (cfg.activeProfile === 'openai' || !geminiKey)) {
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
        15000
      );
      if (res.ok) {
        return await res.blob();
      }
    } catch {
      // Fall through
    }
  }

  // 3. Gemini native TTS
  if (geminiKey) {
    try {
      const ttsModel =
        /tts/i.test(cfg.aiVoiceModel) && cfg.aiVoiceModel.includes('gemini')
          ? cfg.aiVoiceModel
          : 'gemini-2.5-flash-preview-tts';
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
        18000
      );
      if (res.ok) {
        const json = (await res.json()) as {
          candidates?: Array<{
            content?: {
              parts?: Array<{ inlineData?: { data?: string; mimeType?: string } }>;
            };
          }>;
        };
        const inline = json?.candidates?.[0]?.content?.parts?.[0]?.inlineData;
        if (inline?.data) {
          const binary = atob(inline.data);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
          }
          if (inline.mimeType && !inline.mimeType.includes('pcm') && !inline.mimeType.includes('L16')) {
            return new Blob([bytes], { type: inline.mimeType });
          }
          return pcm16ToWavBlob(bytes, 24000);
        }
      }
    } catch {
      // Fall through
    }
  }

  return null;
}

export async function playAiVoiceTts(
  text: string,
  lang: string,
  onEnded?: () => void
): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return false;
  if (!isAiVoiceTtsEnabled()) return false;

  stopAiVoiceTts();
  const cacheKey = `${lang}|${text.trim().slice(0, 900)}`;
  let objectUrl = aiVoiceBlobCache.get(cacheKey);

  if (!objectUrl) {
    const blob = await synthesizeAiVoiceBlob(text, lang);
    if (!blob) return false;
    objectUrl = URL.createObjectURL(blob);
    if (aiVoiceBlobCache.size >= 30) {
      const oldestKey = aiVoiceBlobCache.keys().next().value;
      if (oldestKey) {
        const oldUrl = aiVoiceBlobCache.get(oldestKey);
        if (oldUrl) URL.revokeObjectURL(oldUrl);
        aiVoiceBlobCache.delete(oldestKey);
      }
    }
    aiVoiceBlobCache.set(cacheKey, objectUrl);
  }

  try {
    const audio = new Audio(objectUrl);
    activeAiAudioElement = audio;
    audio.onended = () => {
      if (activeAiAudioElement === audio) {
        activeAiAudioElement = null;
      }
      onEnded?.();
    };
    audio.onerror = () => {
      if (activeAiAudioElement === audio) {
        activeAiAudioElement = null;
      }
      onEnded?.();
    };
    await audio.play();
    return true;
  } catch {
    stopAiVoiceTts();
    return false;
  }
}

export async function testAiExplanationConnection(
  config: AiExplanationConfig
): Promise<{ ok: boolean; message: string }> {
  if (!config.apiKey.trim()) {
    return { ok: false, message: 'يرجى إدخال مفتاح API أولاً.' };
  }
  try {
    const res =
      config.provider === 'gemini'
        ? await fetchExplanationViaGemini('anemia', config, 'فقر الدم')
        : await fetchExplanationViaOpenAiCompatible('anemia', config, 'فقر الدم');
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

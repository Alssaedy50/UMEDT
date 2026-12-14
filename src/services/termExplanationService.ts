export type AiProviderType = 'gemini' | 'openai_compatible';
export type ExplanationSourceMode = 'ai_then_web' | 'web_only';

export interface AiExplanationConfig {
  provider: AiProviderType;
  apiKey: string;
  model: string;
  baseUrl: string;
  sourceMode: ExplanationSourceMode;
}

export interface AvailableAiModel {
  id: string;
  label: string;
}

export interface FetchAvailableModelsResult {
  ok: boolean;
  models: AvailableAiModel[];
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
}

export interface AskTermQuestionResult {
  ok: boolean;
  answer?: string;
  sourceLabel?: string;
  errorMessage?: string;
}

const CONFIG_STORAGE_KEY = 'umedt_ai_explanation_config_v1';
const CACHE_STORAGE_KEY = 'umedt_term_explanations_cache_v1';
const MODELS_CACHE_STORAGE_KEY = 'umedt_ai_models_cache_v1';
const MAX_CACHED_EXPLANATIONS = 2000;
const MODELS_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_OPENAI_MODEL = 'gpt-4o-mini';

export const DEFAULT_AI_EXPLANATION_CONFIG: AiExplanationConfig = {
  provider: 'gemini',
  apiKey: '',
  model: DEFAULT_GEMINI_MODEL,
  baseUrl: DEFAULT_OPENAI_BASE_URL,
  sourceMode: 'ai_then_web'
};

// In-memory cache to avoid repeated JSON.parse on UI render (prevents any lag/hang)
let memoryExplanationCache: Record<string, CachedTermExplanation> | null = null;
const inFlightExplanationRequests = new Map<string, Promise<FetchTermExplanationResult>>();

export function normalizeExplanationTermKey(term: string): string {
  return term.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function loadAiExplanationConfig(): AiExplanationConfig {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_AI_EXPLANATION_CONFIG };
    const parsed = JSON.parse(raw) as Partial<AiExplanationConfig>;
    const provider: AiProviderType =
      parsed.provider === 'openai_compatible' ? 'openai_compatible' : 'gemini';
    const sourceMode: ExplanationSourceMode =
      parsed.sourceMode === 'web_only' ? 'web_only' : 'ai_then_web';
    return {
      provider,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
      model:
        typeof parsed.model === 'string' && parsed.model.trim()
          ? parsed.model.trim()
          : provider === 'gemini'
          ? DEFAULT_GEMINI_MODEL
          : DEFAULT_OPENAI_MODEL,
      baseUrl:
        typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim()
          ? parsed.baseUrl.trim().replace(/\/+$/, '')
          : DEFAULT_OPENAI_BASE_URL,
      sourceMode
    };
  } catch {
    return { ...DEFAULT_AI_EXPLANATION_CONFIG };
  }
}

export function saveAiExplanationConfig(config: AiExplanationConfig): AiExplanationConfig {
  const normalized: AiExplanationConfig = {
    provider: config.provider === 'openai_compatible' ? 'openai_compatible' : 'gemini',
    apiKey: (config.apiKey || '').trim(),
    model:
      (config.model || '').trim() ||
      (config.provider === 'openai_compatible' ? DEFAULT_OPENAI_MODEL : DEFAULT_GEMINI_MODEL),
    baseUrl:
      (config.baseUrl || '').trim().replace(/\/+$/, '') || DEFAULT_OPENAI_BASE_URL,
    sourceMode: config.sourceMode === 'web_only' ? 'web_only' : 'ai_then_web'
  };
  try {
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage errors on restricted environments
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
): AvailableAiModel[] | null {
  if (!config.apiKey.trim()) return null;
  try {
    const raw = localStorage.getItem(MODELS_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      cacheKey?: string;
      savedAt?: number;
      models?: AvailableAiModel[];
    };
    if (
      parsed.cacheKey === getModelsCacheKey(config) &&
      Array.isArray(parsed.models) &&
      parsed.models.length > 0 &&
      typeof parsed.savedAt === 'number' &&
      Date.now() - parsed.savedAt < MODELS_CACHE_TTL_MS
    ) {
      return parsed.models;
    }
    return null;
  } catch {
    return null;
  }
}

function saveCachedAvailableAiModels(
  config: Pick<AiExplanationConfig, 'provider' | 'apiKey' | 'baseUrl'>,
  models: AvailableAiModel[]
): void {
  try {
    localStorage.setItem(
      MODELS_CACHE_STORAGE_KEY,
      JSON.stringify({
        cacheKey: getModelsCacheKey(config),
        savedAt: Date.now(),
        models
      })
    );
  } catch {
    // ignore
  }
}

function formatFriendlyError(err: unknown, fallback: string): string {
  if (err instanceof Error) {
    if (err.name === 'AbortError' || /abort/i.test(err.message)) {
      return 'انتهت مهلة الاتصال بالخادم، حاول مرة أخرى.';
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
      return `النموذج المختار غير متاح حالياً (${status}). افتح قائمة النماذج المتاحة واختر نموذجاً نشطاً.`;
    }
    if (status === 401 || status === 403 || /api key|unauthorized|invalid/i.test(msg)) {
      return `مفتاح الاتصال غير صالح أو مرفوض من ${providerName} (${status}).`;
    }
    if (status === 429) {
      return `تم تجاوز حد الاستخدام المؤقت لدى ${providerName} (429). جرّب نموذجاً آخر أو أعد المحاولة لاحقاً.`;
    }
    if (msg) {
      return `${providerName} (${status}): ${msg.slice(0, 140)}`;
    }
  } catch {
    // ignore JSON parse errors
  }
  return `${providerName} HTTP ${status}`;
}

export async function fetchAvailableAiModels(
  config: Pick<AiExplanationConfig, 'provider' | 'apiKey' | 'baseUrl'>,
  forceRefresh = false
): Promise<FetchAvailableModelsResult> {
  const apiKey = (config.apiKey || '').trim();
  if (!apiKey) {
    return {
      ok: false,
      models: [],
      errorMessage: 'أدخل مفتاح API أولاً لفحص النماذج المتاحة.'
    };
  }

  if (!forceRefresh) {
    const cached = getCachedAvailableAiModels(config);
    if (cached && cached.length > 0) {
      return { ok: true, models: cached, fromCache: true };
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      models: [],
      errorMessage: 'لا يوجد اتصال بالإنترنت حالياً.'
    };
  }

  try {
    if (config.provider === 'gemini') {
      // Request only essential fields to keep payload tiny (low data usage)
      const url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(
        apiKey
      )}&pageSize=60`;
      const res = await fetchWithTimeout(url, { method: 'GET' }, 12000);
      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return {
          ok: false,
          models: [],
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
      const excluded = /(embedding|imagen|veo|aqa|tts|whisper|robotics|computer-use|image-generation)/i;
      const models: AvailableAiModel[] = (data.models || [])
        .filter((m) => {
          const id = (m.name || '').replace(/^models\//, '');
          if (!id || excluded.test(id)) return false;
          const methods = m.supportedGenerationMethods || [];
          return methods.includes('generateContent');
        })
        .map((m) => {
          const id = (m.name || '').replace(/^models\//, '');
          return {
            id,
            label: m.displayName?.trim() || id
          };
        })
        .sort((a, b) => {
          const score = (id: string) => {
            if (/^gemini-2\.5-flash-lite/i.test(id)) return 0;
            if (/^gemini-2\.5-flash$/i.test(id)) return 1;
            if (/^gemini-2\.5-pro$/i.test(id)) return 2;
            if (/^gemini-2\.5/i.test(id)) return 3;
            if (/^gemini-3/i.test(id)) return 4;
            if (/flash/i.test(id)) return 5;
            if (/pro/i.test(id)) return 6;
            return 10;
          };
          const diff = score(a.id) - score(b.id);
          return diff !== 0 ? diff : a.id.localeCompare(b.id);
        });

      if (models.length === 0) {
        return {
          ok: false,
          models: [],
          errorMessage: 'لم يتم العثور على نماذج نصية متاحة لهذا المفتاح.'
        };
      }
      saveCachedAvailableAiModels(config, models);
      return { ok: true, models, fromCache: false };
    }

    // OpenAI-compatible /models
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
      12000
    );
    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      return {
        ok: false,
        models: [],
        errorMessage: parseProviderErrorMessage(res.status, errBody, 'المشغّل')
      };
    }
    const data = (await res.json()) as {
      data?: Array<{ id?: string; name?: string }>;
    };
    const excluded = /(embedding|whisper|tts|dall-e|moderation|realtime|audio|transcribe)/i;
    const models: AvailableAiModel[] = (data.data || [])
      .filter((m) => m.id && !excluded.test(m.id))
      .map((m) => ({
        id: m.id!.trim(),
        label: (m.name || m.id)!.trim()
      }))
      .sort((a, b) => a.id.localeCompare(b.id));

    if (models.length === 0) {
      return {
        ok: false,
        models: [],
        errorMessage: 'لم يعرض هذا المشغّل قائمة نماذج متاحة.'
      };
    }
    saveCachedAvailableAiModels(config, models);
    return { ok: true, models, fromCache: false };
  } catch (err) {
    return {
      ok: false,
      models: [],
      errorMessage: formatFriendlyError(err, 'تعذر فحص النماذج المتاحة.')
    };
  }
}

// Ultra-compact prompt (~35 words) to minimize upload/download data and maximize speed
function buildAiMedicalPrompt(term: string, translationAr?: string): string {
  const arHint = translationAr?.trim() ? ` (${translationAr.trim()})` : '';
  return `Medical term: "${term.trim()}"${arHint}. Return compact JSON only: {"definitionEn":"1-2 concise clinical sentences","definitionAr":"شرح طبي عربي مختصر ودقيق في جملتين","exampleEn":"1 short clinical sentence","exampleAr":"ترجمة الجملة"}`;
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

  // If a specific Gemini model rejects thinkingConfig (HTTP 400), retry once without it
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

function shouldDisableGeminiThinking(model: string): boolean {
  // Disable hidden thinking tokens on Gemini 2.5 Flash / Lite models for sub-second speed & minimal data
  return /gemini-2\.5-flash/i.test(model);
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
    maxOutputTokens: 260,
    responseMimeType: 'application/json'
  };
  if (shouldDisableGeminiThinking(model)) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }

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
    12000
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
        max_tokens: 260,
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
    12000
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
    sourceLabel: `AI (${model})`,
    updatedAt: new Date().toISOString()
  };
}

// Ultra-lightweight plain-text Wikipedia extract (~0.5 KB, no images/HTML/metadata)
async function fetchLightWikipediaExtract(lang: 'en' | 'ar', query: string): Promise<string> {
  const clean = query.trim();
  if (!clean) return '';
  try {
    const url = `https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts&exintro=1&explaintext=1&exsentences=2&redirects=1&format=json&origin=*&titles=${encodeURIComponent(
      clean
    )}`;
    const res = await fetchWithTimeout(url, { method: 'GET' }, 7000);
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

  // Deduplicate rapid repeated clicks on the same term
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
        // Do NOT silently cascade into extra web requests on AI error (saves data & shows exact issue)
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
  const systemPrompt = `مساعد طبي مختصر لطلاب الطب. المصطلح: "${cleanTerm}"${arHint}. أجب بدقة واختصار بالعربية الواضحة دون مقدمات طويلة.`;

  // Keep only last 4 messages (2 turns) to minimize payload and latency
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
        maxOutputTokens: 320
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
        14000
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
      const rawAnswer =
        data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim() || '';
      const answer = cleanReadableAnswer(rawAnswer);
      if (!answer) {
        return { ok: false, errorMessage: 'لم يرجع النموذج إجابة.' };
      }
      return { ok: true, answer, sourceLabel: `Gemini (${model})` };
    }

    // OpenAI-compatible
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
          max_tokens: 320,
          messages
        })
      },
      14000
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
    const answer = cleanReadableAnswer(data?.choices?.[0]?.message?.content?.trim() || '');
    if (!answer) {
      return { ok: false, errorMessage: 'لم يرجع النموذج إجابة.' };
    }
    return { ok: true, answer, sourceLabel: `AI (${model})` };
  } catch (err) {
    return {
      ok: false,
      errorMessage: formatFriendlyError(err, 'تعذر الحصول على إجابة حالياً.')
    };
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

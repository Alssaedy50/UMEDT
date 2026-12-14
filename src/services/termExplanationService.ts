export type AiProviderType = 'gemini' | 'openai_compatible';
export type ExplanationSourceMode = 'ai_then_web' | 'web_only';

export interface AiExplanationConfig {
  provider: AiProviderType;
  apiKey: string;
  model: string;
  baseUrl: string;
  sourceMode: ExplanationSourceMode;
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
  usedFallback?: boolean;
  errorMessage?: string;
}

const CONFIG_STORAGE_KEY = 'umedt_ai_explanation_config_v1';
const CACHE_STORAGE_KEY = 'umedt_term_explanations_cache_v1';
const MAX_CACHED_EXPLANATIONS = 2000;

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
  try {
    const raw = localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, CachedTermExplanation>;
  } catch {
    return {};
  }
}

function writeExplanationCacheMap(map: Record<string, CachedTermExplanation>): void {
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
  try {
    localStorage.removeItem(CACHE_STORAGE_KEY);
  } catch {
    // ignore
  }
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
    // Try extracting the first {...} block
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

function trimExtract(text: string, maxChars = 420): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const cut = clean.slice(0, maxChars);
  const lastPeriod = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('؟'), cut.lastIndexOf('.'));
  if (lastPeriod > maxChars * 0.55) {
    return cut.slice(0, lastPeriod + 1).trim();
  }
  return `${cut.trim()}…`;
}

function buildAiMedicalPrompt(term: string, translationAr?: string): string {
  const arHint = translationAr?.trim() ? ` (Known Arabic translation: ${translationAr.trim()})` : '';
  return [
    `You are a concise, authoritative medical dictionary assistant for medical students.`,
    `Explain the medical term "${term.trim()}"${arHint}.`,
    `Return ONLY a valid JSON object with these exact keys:`,
    `{`,
    `  "definitionEn": "Clear, accurate 2-3 sentence clinical/medical explanation in English.",`,
    `  "definitionAr": "شرح طبي دقيق وواضح ومختصر باللغة العربية الفصحى في جملتين إلى ثلاث جمل.",`,
    `  "exampleEn": "One short, realistic clinical example sentence using the term in English.",`,
    `  "exampleAr": "الترجمة العربية الدقيقة للجملة السريرية."`,
    `}`,
    `Do not include markdown fences or any extra commentary outside the JSON.`
  ].join('\n');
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

  const response = await fetchWithTimeout(
    endpoint,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: buildAiMedicalPrompt(term, translationAr) }]
          }
        ],
        generationConfig: {
          temperature: 0.2,
          responseMimeType: 'application/json'
        }
      })
    },
    18000
  );

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(`Gemini HTTP ${response.status}${errBody ? `: ${errBody.slice(0, 140)}` : ''}`);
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
    throw new Error('Invalid JSON returned by Gemini.');
  }

  const definitionEn = typeof parsed.definitionEn === 'string' ? parsed.definitionEn.trim() : '';
  const definitionAr = typeof parsed.definitionAr === 'string' ? parsed.definitionAr.trim() : '';
  const exampleEn = typeof parsed.exampleEn === 'string' ? parsed.exampleEn.trim() : '';
  const exampleAr = typeof parsed.exampleAr === 'string' ? parsed.exampleAr.trim() : '';

  if (!definitionEn && !definitionAr) {
    throw new Error('Empty explanation returned by Gemini.');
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
        messages: [
          {
            role: 'system',
            content:
              'You are a concise medical dictionary assistant. Always reply with a strict JSON object containing definitionEn, definitionAr, exampleEn, and exampleAr.'
          },
          {
            role: 'user',
            content: buildAiMedicalPrompt(term, translationAr)
          }
        ]
      })
    },
    18000
  );

  if (!response.ok) {
    const errBody = await response.text().catch(() => '');
    throw new Error(`AI API HTTP ${response.status}${errBody ? `: ${errBody.slice(0, 140)}` : ''}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{
      message?: { content?: string };
    }>;
  };
  const rawText = data?.choices?.[0]?.message?.content || '';
  const parsed = extractJsonObject(rawText);
  if (!parsed) {
    throw new Error('Invalid JSON returned by AI provider.');
  }

  const definitionEn = typeof parsed.definitionEn === 'string' ? parsed.definitionEn.trim() : '';
  const definitionAr = typeof parsed.definitionAr === 'string' ? parsed.definitionAr.trim() : '';
  const exampleEn = typeof parsed.exampleEn === 'string' ? parsed.exampleEn.trim() : '';
  const exampleAr = typeof parsed.exampleAr === 'string' ? parsed.exampleAr.trim() : '';

  if (!definitionEn && !definitionAr) {
    throw new Error('Empty explanation returned by AI provider.');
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

async function fetchWikipediaSummary(lang: 'en' | 'ar', query: string): Promise<string> {
  const clean = query.trim();
  if (!clean) return '';
  try {
    const url = `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
      clean.replace(/\s+/g, '_')
    )}`;
    const res = await fetchWithTimeout(
      url,
      {
        method: 'GET',
        headers: { Accept: 'application/json' }
      },
      9000
    );
    if (!res.ok) return '';
    const json = (await res.json()) as { type?: string; extract?: string };
    if (json.type === 'disambiguation' || !json.extract) return '';
    return trimExtract(json.extract, 420);
  } catch {
    return '';
  }
}

async function fetchNihConditionFallback(term: string): Promise<string> {
  try {
    const url = `https://clinicaltables.nlm.nih.gov/api/conditions/v3/search?terms=${encodeURIComponent(
      term.trim()
    )}&maxList=1&ef=primary_name,consumer_name`;
    const res = await fetchWithTimeout(url, { method: 'GET' }, 8000);
    if (!res.ok) return '';
    const json = (await res.json()) as unknown[];
    const extra = json?.[2] as
      | { primary_name?: string[]; consumer_name?: string[] }
      | undefined;
    const primary = extra?.primary_name?.[0] || '';
    const consumer = extra?.consumer_name?.[0] || '';
    if (primary && consumer && primary.toLowerCase() !== consumer.toLowerCase()) {
      return `${primary} (commonly known as ${consumer}) — indexed in the NIH National Library of Medicine clinical conditions catalog.`;
    }
    if (primary) {
      return `${primary} — indexed in the NIH National Library of Medicine clinical conditions catalog.`;
    }
    return '';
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
    fetchWikipediaSummary('en', term),
    primaryArQuery ? fetchWikipediaSummary('ar', primaryArQuery) : Promise.resolve('')
  ]);

  let definitionEn = enWiki;
  let sourceLabel = 'Wikipedia Medical';

  if (!definitionEn) {
    const nih = await fetchNihConditionFallback(term);
    if (nih) {
      definitionEn = nih;
      sourceLabel = 'NIH NLM / Wikipedia';
    }
  }

  const definitionAr = arWiki;

  if (!definitionEn && !definitionAr) {
    throw new Error('لم يتم العثور على شرح لهذا المصطلح من المصادر المجانية.');
  }

  return {
    term: term.trim(),
    definitionEn,
    definitionAr,
    sourceLabel,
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

  if (!options?.forceRefresh) {
    const cached = getCachedTermExplanation(cleanTerm);
    if (cached && (cached.definitionEn || cached.definitionAr)) {
      return { ok: true, explanation: cached, fromCache: true };
    }
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      errorMessage: 'لا يوجد اتصال بالإنترنت حالياً لجلب الشرح.'
    };
  }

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
      // Fall back gracefully to free medical web sources
      try {
        const webResult = await fetchExplanationViaFreeWeb(
          cleanTerm,
          options?.translationAr
        );
        saveCachedTermExplanation(webResult);
        return {
          ok: true,
          explanation: webResult,
          fromCache: false,
          usedFallback: true
        };
      } catch {
        const msg =
          aiErr instanceof Error ? aiErr.message : 'تعذر الاتصال بنموذج الذكاء الاصطناعي.';
        return {
          ok: false,
          errorMessage: `تعذر جلب الشرح (${msg})`
        };
      }
    }
  }

  try {
    const webResult = await fetchExplanationViaFreeWeb(cleanTerm, options?.translationAr);
    saveCachedTermExplanation(webResult);
    return { ok: true, explanation: webResult, fromCache: false };
  } catch (webErr) {
    const msg =
      webErr instanceof Error
        ? webErr.message
        : 'تعذر جلب الشرح من المصادر المجانية.';
    return { ok: false, errorMessage: msg };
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
      message: err instanceof Error ? err.message : 'فشل الاتصال بالمزوّد.'
    };
  }
}

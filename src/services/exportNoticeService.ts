export interface PublicExportNoticeConfig {
  enabled: boolean;
  brandName: string;
  titleAr: string;
  titleEn: string;
  disclaimerAr: string;
  disclaimerEn: string;
  attributionLine: string;
}

const STORAGE_KEY = 'umedt_public_export_notice_v1';

export const DEFAULT_PUBLIC_EXPORT_NOTICE: PublicExportNoticeConfig = {
  enabled: true,
  brandName: 'UMEDT Medical Education',
  titleAr: 'إشعار تعليمي وحقوق التصميم',
  titleEn: 'Educational Notice & Attribution',
  disclaimerAr:
    'مادة تعليمية وتدريبية تفاعلية أُعدّت ضمن منصة UMEDT لدعم طلاب الطب والممارسين — مخصّصة لأغراض التعليم والمراجعة الأكاديمية ولا تُغني عن التقييم السريري المباشر.',
  disclaimerEn:
    'Interactive medical education material prepared via UMEDT for academic study and clinical training — intended for educational use and not a substitute for direct clinical judgment.',
  attributionLine: 'Built & Designed with UMEDT • Medical Education Platform'
};

function sanitizeField(val: unknown, fallback: string, maxLen: number): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed.slice(0, maxLen) : fallback;
}

export function loadPublicExportNoticeConfig(): PublicExportNoticeConfig {
  try {
    if (typeof localStorage === 'undefined') return { ...DEFAULT_PUBLIC_EXPORT_NOTICE };
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PUBLIC_EXPORT_NOTICE };
    const parsed = JSON.parse(raw) as Partial<PublicExportNoticeConfig>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_PUBLIC_EXPORT_NOTICE.enabled,
      brandName: sanitizeField(parsed.brandName, DEFAULT_PUBLIC_EXPORT_NOTICE.brandName, 90),
      titleAr: sanitizeField(parsed.titleAr, DEFAULT_PUBLIC_EXPORT_NOTICE.titleAr, 120),
      titleEn: sanitizeField(parsed.titleEn, DEFAULT_PUBLIC_EXPORT_NOTICE.titleEn, 120),
      disclaimerAr: sanitizeField(parsed.disclaimerAr, DEFAULT_PUBLIC_EXPORT_NOTICE.disclaimerAr, 700),
      disclaimerEn: sanitizeField(parsed.disclaimerEn, DEFAULT_PUBLIC_EXPORT_NOTICE.disclaimerEn, 700),
      attributionLine: sanitizeField(parsed.attributionLine, DEFAULT_PUBLIC_EXPORT_NOTICE.attributionLine, 180)
    };
  } catch {
    return { ...DEFAULT_PUBLIC_EXPORT_NOTICE };
  }
}

export function savePublicExportNoticeConfig(
  patch: Partial<PublicExportNoticeConfig>
): PublicExportNoticeConfig {
  const cur = loadPublicExportNoticeConfig();
  const next: PublicExportNoticeConfig = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : cur.enabled,
    brandName:
      typeof patch.brandName === 'string'
        ? patch.brandName.trim().slice(0, 90) || DEFAULT_PUBLIC_EXPORT_NOTICE.brandName
        : cur.brandName,
    titleAr:
      typeof patch.titleAr === 'string'
        ? patch.titleAr.trim().slice(0, 120)
        : cur.titleAr,
    titleEn:
      typeof patch.titleEn === 'string'
        ? patch.titleEn.trim().slice(0, 120)
        : cur.titleEn,
    disclaimerAr:
      typeof patch.disclaimerAr === 'string'
        ? patch.disclaimerAr.trim().slice(0, 700)
        : cur.disclaimerAr,
    disclaimerEn:
      typeof patch.disclaimerEn === 'string'
        ? patch.disclaimerEn.trim().slice(0, 700)
        : cur.disclaimerEn,
    attributionLine:
      typeof patch.attributionLine === 'string'
        ? patch.attributionLine.trim().slice(0, 180)
        : cur.attributionLine
  };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function resetPublicExportNoticeConfig(): PublicExportNoticeConfig {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_PUBLIC_EXPORT_NOTICE };
}

export function getPublicExportAttributionFooter(): string {
  const cfg = loadPublicExportNoticeConfig();
  return cfg.attributionLine || cfg.brandName || DEFAULT_PUBLIC_EXPORT_NOTICE.attributionLine;
}

function escapeNoticeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Injects a calm, one-time session welcome & educational medical disclaimer card
 * plus a subtle build/design attribution footer into any standalone exported HTML document.
 * All user-configured strings are strictly HTML-escaped to prevent XSS.
 */
export function injectPublicExportNoticeIntoHtml(
  html: string,
  scopeKey: string = 'general'
): string {
  if (!html || typeof html !== 'string') return html;
  const cfg = loadPublicExportNoticeConfig();
  const safeBrand = escapeNoticeHtml(cfg.brandName);
  const safeTitleAr = escapeNoticeHtml(cfg.titleAr);
  const safeTitleEn = escapeNoticeHtml(cfg.titleEn);
  const safeDiscAr = escapeNoticeHtml(cfg.disclaimerAr);
  const safeDiscEn = escapeNoticeHtml(cfg.disclaimerEn);
  const safeAttr = escapeNoticeHtml(cfg.attributionLine);
  const safeScope = String(scopeKey || 'general').replace(/[^a-z0-9_-]/gi, '');
  const sessionKey = `umedt_pub_notice_ack_${safeScope}`;

  const footerBlock = safeAttr
    ? `<footer id="umedtPubFooter" style="max-width:960px;margin:1.25rem auto 1.5rem;padding:0.65rem 1rem;text-align:center;font-family:system-ui,-apple-system,sans-serif;font-size:0.72rem;color:#94a3b8;opacity:0.88;">
  <div style="font-weight:700;letter-spacing:0.01em;">${safeAttr}</div>
</footer>`
    : '';

  const modalBlock = cfg.enabled
    ? `<style id="umedtPubNoticeStyle">
  #umedtPubNoticeBackdrop{position:fixed;inset:0;z-index:99999;background:rgba(2,6,23,0.78);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);display:none;align-items:center;justify-content:center;padding:1rem;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;}
  #umedtPubNoticeCard{width:100%;max-width:460px;background:#0f172a;color:#f1f5f9;border:1px solid #334155;border-radius:18px;padding:1.25rem 1.25rem 1.1rem;box-shadow:0 24px 56px rgba(0,0,0,0.55);}
  #umedtPubNoticeBrand{display:inline-flex;align-items:center;gap:0.45rem;font-size:0.72rem;font-weight:800;color:#38bdf8;background:rgba(56,189,248,0.12);border:1px solid rgba(56,189,248,0.28);padding:0.22rem 0.6rem;border-radius:999px;margin-bottom:0.7rem;}
  #umedtPubNoticeTitleAr{font-size:1rem;font-weight:900;color:#f8fafc;margin:0 0 0.15rem;text-align:right;direction:rtl;}
  #umedtPubNoticeTitleEn{font-size:0.78rem;font-weight:700;color:#94a3b8;margin:0 0 0.75rem;text-align:left;direction:ltr;}
  #umedtPubNoticeBodyAr{font-size:0.82rem;line-height:1.6;color:#e2e8f0;margin:0 0 0.55rem;text-align:right;direction:rtl;}
  #umedtPubNoticeBodyEn{font-size:0.75rem;line-height:1.5;color:#94a3b8;margin:0 0 0.85rem;text-align:left;direction:ltr;}
  #umedtPubNoticeAttr{font-size:0.7rem;font-weight:700;color:#6ee7b7;background:rgba(16,185,129,0.1);border:1px solid rgba(16,185,129,0.24);border-radius:10px;padding:0.45rem 0.65rem;margin-bottom:0.9rem;text-align:center;}
  #umedtPubNoticeBtn{width:100%;border:0;border-radius:12px;padding:0.72rem 1rem;background:#10b981;color:#052e16;font-size:0.86rem;font-weight:900;cursor:pointer;}
</style>
<div id="umedtPubNoticeBackdrop" role="dialog" aria-modal="true" aria-labelledby="umedtPubNoticeTitleAr">
  <div id="umedtPubNoticeCard">
    <div id="umedtPubNoticeBrand">${safeBrand}</div>
    ${safeTitleAr ? `<h2 id="umedtPubNoticeTitleAr">${safeTitleAr}</h2>` : ''}
    ${safeTitleEn ? `<div id="umedtPubNoticeTitleEn">${safeTitleEn}</div>` : ''}
    ${safeDiscAr ? `<p id="umedtPubNoticeBodyAr">${safeDiscAr}</p>` : ''}
    ${safeDiscEn ? `<p id="umedtPubNoticeBodyEn">${safeDiscEn}</p>` : ''}
    ${safeAttr ? `<div id="umedtPubNoticeAttr">${safeAttr}</div>` : ''}
    <button type="button" id="umedtPubNoticeBtn">متابعة / Continue</button>
  </div>
</div>
<script>
(function(){
  try {
    var k = '${sessionKey}';
    var el = document.getElementById('umedtPubNoticeBackdrop');
    var btn = document.getElementById('umedtPubNoticeBtn');
    if (!el || !btn) return;
    var seen = false;
    try { seen = sessionStorage.getItem(k) === '1'; } catch(e) {}
    if (!seen) el.style.display = 'flex';
    btn.onclick = function() {
      el.style.display = 'none';
      try { sessionStorage.setItem(k, '1'); } catch(e) {}
    };
  } catch(e) {}
})();
</script>`
    : '';

  const snippet = `\n${footerBlock}\n${modalBlock}\n`;
  if (html.includes('</body>')) {
    return html.replace('</body>', `${snippet}</body>`);
  }
  return `${html}${snippet}`;
}

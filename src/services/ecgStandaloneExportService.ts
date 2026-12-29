import { generateEcgStrip, type StandardLeadName } from './ecgGeneratorService';
import type { SavedEcgCase } from './ecgStorageService';

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generates a 100% self-contained, XSS-safe offline interactive HTML ECG Practice App
 * supporting full 12-Lead SVG traces, per-lead findings, speed-aware Digital Calipers,
 * differentials, management, intervals (HR/PR/QRS/QTcF/QTcB), and High-Yield pearls.
 */
export function buildStandaloneEcgHtml(cases: SavedEcgCase[], deckTitle = 'UMEDT ECG Studio'): string {
  const prepared = cases.map((c, idx) => {
    const speed = c.paperSpeedMmPerSec || 25;
    let widthMm = 160;
    let heightMm = 36;
    let layout: '12lead' | 'rhythm_ii' = 'rhythm_ii';
    let leads: Array<{ leadName: string; gridCol: number; gridRow: number; pathD: string }> = [];

    if (c.conditionId) {
      const strip = generateEcgStrip(c.conditionId, {
        layout: '12lead',
        overrideHr: c.overrideHr || c.heartRateBpm,
        overridePrMs: c.prMs,
        overrideQrsMs: c.qrsMs,
        overrideAxisLabel: c.axisLabel,
        perLeadOverrides: c.perLeadOverrides,
        seed: 1000 + idx * 77
      });
      layout = strip.layout;
      widthMm = strip.widthMm;
      heightMm = strip.heightMm;
      leads = strip.leads.map((l) => ({
        leadName: l.leadName,
        gridCol: l.gridCol,
        gridRow: l.gridRow,
        pathD: l.pathD
      }));
    } else if (c.digitizedSamplesMmY && c.digitizedSamplesMmY.length > 10) {
      const w = c.digitizedWidthMm || 150;
      widthMm = w + 10;
      const base = 20;
      const segs = [`M 0 ${base} L 2 ${base} L 2 10 L 7 10 L 7 ${base} L 10 ${base}`];
      const n = c.digitizedSamplesMmY.length;
      for (let i = 0; i < n; i += 1) {
        const x = 10 + (i / (n - 1)) * w;
        const y = base - Math.max(-13.5, Math.min(16.5, c.digitizedSamplesMmY[i]));
        segs.push(`L ${x.toFixed(2)} ${y.toFixed(2)}`);
      }
      leads = [{ leadName: 'Digitized Trace', gridCol: -1, gridRow: 0, pathD: segs.join(' ') }];
    }

    const perLeadSummary: Array<{ lead: string; abnormal: boolean; text: string }> = [];
    if (c.perLeadOverrides) {
      const order: StandardLeadName[] = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'];
      for (const ln of order) {
        const ov = c.perLeadOverrides[ln];
        if (!ov) continue;
        const parts: string[] = [];
        if (typeof ov.stMm === 'number') parts.push(`ST ${ov.stMm >= 0 ? '+' : ''}${ov.stMm}mm`);
        if (ov.findingAr) parts.push(ov.findingAr);
        else if (ov.findingEn) parts.push(ov.findingEn);
        perLeadSummary.push({ lead: ln, abnormal: Boolean(ov.abnormal), text: parts.join(' • ') });
      }
    }

    return {
      id: c.id,
      titleEn: c.titleEn || '',
      titleAr: c.titleAr || '',
      hr: c.heartRateBpm || 0,
      pr: c.prMs || 0,
      qrs: c.qrsMs || 0,
      qtcF: c.qtcFMs || 0,
      qtcB: c.qtcMs || 0,
      axis: c.axisLabel || '',
      speed,
      layout,
      imageDataUrl: c.imageDataUrl && /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(c.imageDataUrl)
        ? c.imageDataUrl
        : '',
      leads,
      widthMm,
      heightMm,
      perLeadSummary,
      differentials: c.differentialsEn || c.differentialsAr || [],
      management: c.managementAr || c.managementEn || '',
      explanationEn: c.explanationEn || '',
      explanationAr: c.explanationAr || '',
      highYieldAr: c.highYieldAr || c.highYieldEn || ''
    };
  });

  // Escape script-closing tags & Unicode line separators to prevent inline script breakouts
  const safeJson = JSON.stringify(prepared)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=4.0" />
<title>${escapeHtml(deckTitle)}</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; font-family: system-ui, -apple-system, sans-serif; background:#090d16; color:#f1f5f9; padding:12px; }
  .wrap { max-width:860px; margin:0 auto; }
  .hdr { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:10px 12px; background:#111827; border:1px solid #1f2937; border-radius:14px; margin-bottom:12px; }
  .badge { background:#881337; color:#fecdd3; font-size:12px; font-weight:700; padding:4px 10px; border-radius:10px; }
  .card { background:#111827; border:1px solid #1f2937; border-radius:16px; padding:14px; margin-bottom:12px; }
  .ecg-box { background:#120b0d; border:1px solid #4c0519; border-radius:12px; overflow:hidden; margin-bottom:12px; }
  .cal-bar { display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; padding:6px 10px; background:#1f0a12; font-family:monospace; font-size:11px; color:#fda4af; }
  .metrics { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:8px; }
  .chip { background:#1e293b; color:#e2e8f0; border-radius:8px; padding:3px 8px; font-family:monospace; font-size:11px; font-weight:700; }
  .lead-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(170px, 1fr)); gap:6px; margin-top:8px; }
  .lead-item { background:#0f172a; border:1px solid #334155; border-radius:8px; padding:6px 8px; font-size:11px; }
  .lead-item.abn { border-color:#f43f5e; background:#2a0f18; }
  .btn { border:0; border-radius:10px; padding:9px 14px; font-weight:700; font-size:13px; cursor:pointer; }
  .btn-primary { background:#059669; color:#fff; }
  .btn-ghost { background:#1f2937; color:#e2e8f0; }
  .ans-box { background:#06281e; border:1px solid #047857; border-radius:12px; padding:12px; margin-top:10px; }
  .hy { background:#2a1f06; border:1px solid #b45309; color:#fde68a; border-radius:10px; padding:10px; margin-top:10px; font-size:13px; }
  svg { width:100%; height:auto; display:block; touch-action:none; }
  img.ecg-img { width:100%; border-radius:8px; display:block; }
  .nav { display:flex; justify-content:space-between; gap:10px; margin-top:12px; }
</style>
</head>
<body>
<div class="wrap">
  <div class="hdr">
    <strong>${escapeHtml(deckTitle)}</strong>
    <span class="badge" id="counter">1 / ${prepared.length}</span>
  </div>
  <div class="card" id="stage"></div>
</div>
<script>
const CASES = ${safeJson};
let idx = 0;
let revealed = false;
let pinA = 35, pinB = 55;

function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function render() {
  const c = CASES[idx];
  document.getElementById('counter').textContent = (idx + 1) + ' / ' + CASES.length;
  const speed = Number(c.speed) || 25;
  const distRaw = Math.abs(pinB - pinA);
  const distMm = distRaw.toFixed(1);
  const ms = Math.round(distRaw * (1000 / speed));
  const bpm = distRaw > 1.5 ? Math.round((60 * speed) / distRaw) : 0;

  let mediaHtml = '';
  if (c.leads && c.leads.length > 0) {
    const colW = (c.widthMm - 10) / 4;
    const rowH = c.layout === '12lead' ? 28 : 36;
    const paths = c.leads.map(function(l) {
      const lx = l.gridCol === -1 ? 12 : 12 + l.gridCol * colW;
      const ly = l.gridRow * rowH + 4.5;
      return '<path d="' + esc(l.pathD) + '" fill="none" stroke="#6ee7b7" stroke-width="0.46" stroke-linecap="round" stroke-linejoin="round"/>' +
        '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" fill="#fda4af" font-size="3.1" font-family="monospace" font-weight="700">' + esc(l.leadName) + '</text>';
    }).join('');
    mediaHtml = '<div class="ecg-box">' +
      '<div class="cal-bar" dir="ltr"><span>' + speed + 'mm/s • 10mm/mV</span><span>Calipers: ' + distMm + 'mm | ' + ms + 'ms | ' + (bpm ? bpm + ' bpm' : '--') + '</span></div>' +
      '<svg id="ecgSvg" viewBox="0 0 ' + c.widthMm + ' ' + c.heightMm + '">' +
        '<defs>' +
          '<pattern id="gs" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M 1 0 L 0 0 0 1" fill="none" stroke="#4c0519" stroke-width="0.08"/></pattern>' +
          '<pattern id="gl" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="url(#gs)"/><path d="M 5 0 L 0 0 0 5" fill="none" stroke="#881337" stroke-width="0.18"/></pattern>' +
        '</defs>' +
        '<rect x="0" y="0" width="' + c.widthMm + '" height="' + c.heightMm + '" fill="url(#gl)"/>' +
        paths +
        '<line x1="' + pinA + '" y1="0" x2="' + pinA + '" y2="' + c.heightMm + '" stroke="#38bdf8" stroke-width="0.55"/>' +
        '<line x1="' + pinB + '" y1="0" x2="' + pinB + '" y2="' + c.heightMm + '" stroke="#38bdf8" stroke-width="0.55"/>' +
      '</svg>' +
    '</div>';
  } else if (c.imageDataUrl) {
    mediaHtml = '<div class="ecg-box"><img class="ecg-img" src="' + esc(c.imageDataUrl) + '" alt="ECG" /></div>';
  }

  let ansHtml = '';
  if (revealed) {
    const chips = [];
    if (c.hr) chips.push('HR ' + c.hr + ' bpm');
    if (c.pr) chips.push('PR ' + c.pr + ' ms');
    if (c.qrs) chips.push('QRS ' + c.qrs + ' ms');
    if (c.qtcF) chips.push('QTcF ' + c.qtcF + ' ms');
    else if (c.qtcB) chips.push('QTc ' + c.qtcB + ' ms');
    if (c.axis) chips.push(c.axis);

    const diffHtml = (c.differentials && c.differentials.length)
      ? '<div style="margin-top:8px;font-size:12px;color:#fde68a"><strong>Differentials:</strong> ' + c.differentials.map(esc).join(' • ') + '</div>'
      : '';
    const mgmtHtml = c.management
      ? '<div style="margin-top:8px;font-size:12px;color:#bae6fd"><strong>Management:</strong> ' + esc(c.management) + '</div>'
      : '';
    const leadsHtml = (c.perLeadSummary && c.perLeadSummary.length)
      ? '<div class="lead-grid">' + c.perLeadSummary.map(function(pl) {
          return '<div class="lead-item' + (pl.abnormal ? ' abn' : '') + '"><strong>' + esc(pl.lead) + ':</strong> ' + esc(pl.text) + '</div>';
        }).join('') + '</div>'
      : '';

    ansHtml = '<div class="ans-box">' +
      '<div style="font-weight:800;color:#6ee7b7;margin-bottom:6px">' + esc(c.titleEn) + (c.titleAr && c.titleAr !== c.titleEn ? ' — ' + esc(c.titleAr) : '') + '</div>' +
      (chips.length ? '<div class="metrics" dir="ltr">' + chips.map(function(t){ return '<span class="chip">' + esc(t) + '</span>'; }).join('') + '</div>' : '') +
      (c.explanationEn ? '<div style="font-size:13px;line-height:1.6;margin-bottom:6px" dir="ltr">' + esc(c.explanationEn) + '</div>' : '') +
      (c.explanationAr ? '<div style="font-size:13px;line-height:1.6">' + esc(c.explanationAr) + '</div>' : '') +
      diffHtml +
      mgmtHtml +
      leadsHtml +
      (c.highYieldAr ? '<div class="hy"><strong>★ HIGH-YIELD:</strong> ' + esc(c.highYieldAr) + '</div>' : '') +
    '</div>';
  }

  document.getElementById('stage').innerHTML =
    mediaHtml +
    '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn btn-primary" onclick="revealed=!revealed;render()">' + (revealed ? 'إخفاء التشخيص' : 'إظهار التشخيص والشرح') + '</button>' +
    '</div>' +
    ansHtml +
    '<div class="nav">' +
      '<button class="btn btn-ghost" onclick="if(idx>0){idx--;revealed=false;render()}">السابق</button>' +
      '<button class="btn btn-primary" onclick="if(idx<CASES.length-1){idx++;revealed=false;render()}">التالي</button>' +
    '</div>';

  const svg = document.getElementById('ecgSvg');
  if (svg) {
    svg.onclick = function(ev) {
      const rect = svg.getBoundingClientRect();
      const xMm = ((ev.clientX - rect.left) / rect.width) * c.widthMm;
      if (Math.abs(xMm - pinA) < Math.abs(xMm - pinB)) pinA = xMm; else pinB = xMm;
      render();
    };
  }
}
render();
</script>
</body>
</html>`;
}

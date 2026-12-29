import { generateEcgStrip } from './ecgGeneratorService';
import type { SavedEcgCase } from './ecgStorageService';

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Generates a 100% self-contained offline interactive HTML ECG Practice App
 * complete with SVG waveforms/photos, touch Digital Calipers, scoring, and bottom-only High-Yield.
 */
export function buildStandaloneEcgHtml(cases: SavedEcgCase[], deckTitle = 'UMEDT ECG Studio'): string {
  const prepared = cases.map((c, idx) => {
    let svgPath = '';
    let widthMm = 160;
    const heightMm = 36;
    if (c.conditionId) {
      const strip = generateEcgStrip(c.conditionId, {
        layout: 'rhythm_ii',
        overrideHr: c.overrideHr || c.heartRateBpm,
        seed: 1000 + idx * 77
      });
      svgPath = strip.leads[0]?.pathD || '';
      widthMm = strip.widthMm;
    } else if (c.digitizedSamplesMmY && c.digitizedSamplesMmY.length > 10) {
      const w = c.digitizedWidthMm || 150;
      widthMm = w + 10;
      const base = 20;
      const segs = [`M 0 ${base} L 2 ${base} L 2 10 L 7 10 L 7 ${base} L 10 ${base}`];
      const n = c.digitizedSamplesMmY.length;
      for (let i = 0; i < n; i += 1) {
        const x = 10 + (i / (n - 1)) * w;
        const y = base - c.digitizedSamplesMmY[i];
        segs.push(`L ${x.toFixed(2)} ${y.toFixed(2)}`);
      }
      svgPath = segs.join(' ');
    }

    return {
      id: c.id,
      titleEn: c.titleEn,
      titleAr: c.titleAr,
      hr: c.heartRateBpm || 75,
      qrs: c.qrsMs || 90,
      imageDataUrl: c.imageDataUrl || '',
      svgPath,
      widthMm,
      heightMm,
      explanationEn: c.explanationEn || '',
      explanationAr: c.explanationAr || '',
      highYieldAr: c.highYieldAr || ''
    };
  });

  const safeJson = JSON.stringify(prepared).replace(/<\//g, '<\\/');

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=4.0" />
<title>${escapeHtml(deckTitle)}</title>
<style>
  :root { color-scheme: dark; }
  body { margin:0; font-family: system-ui, -apple-system, sans-serif; background:#090d16; color:#f1f5f9; padding:12px; }
  .wrap { max-width:760px; margin:0 auto; }
  .hdr { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:10px 12px; background:#111827; border:1px solid #1f2937; border-radius:14px; margin-bottom:12px; }
  .badge { background:#881337; color:#fecdd3; font-size:12px; font-weight:700; padding:4px 10px; border-radius:10px; }
  .card { background:#111827; border:1px solid #1f2937; border-radius:16px; padding:14px; margin-bottom:12px; }
  .ecg-box { background:#120b0d; border:1px solid #4c0519; border-radius:12px; overflow:hidden; margin-bottom:12px; }
  .cal-bar { display:flex; justify-content:space-between; align-items:center; padding:6px 10px; background:#1f0a12; font-family:monospace; font-size:12px; color:#fda4af; }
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

function render() {
  const c = CASES[idx];
  document.getElementById('counter').textContent = (idx + 1) + ' / ' + CASES.length;
  const distMm = Math.abs(pinB - pinA).toFixed(1);
  const ms = Math.round(Math.abs(pinB - pinA) * 40);
  const bpm = Math.abs(pinB - pinA) > 1.5 ? Math.round(1500 / Math.abs(pinB - pinA)) : 0;

  let mediaHtml = '';
  if (c.svgPath) {
    mediaHtml = '<div class="ecg-box">' +
      '<div class="cal-bar"><span>25mm/s • 10mm/mV</span><span>Calipers: ' + distMm + 'mm | ' + ms + 'ms | ' + (bpm ? bpm + ' bpm' : '--') + '</span></div>' +
      '<svg id="ecgSvg" viewBox="0 0 ' + c.widthMm + ' ' + c.heightMm + '">' +
        '<defs>' +
          '<pattern id="gs" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M 1 0 L 0 0 0 1" fill="none" stroke="#4c0519" stroke-width="0.08"/></pattern>' +
          '<pattern id="gl" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="url(#gs)"/><path d="M 5 0 L 0 0 0 5" fill="none" stroke="#881337" stroke-width="0.18"/></pattern>' +
        '</defs>' +
        '<rect x="0" y="0" width="' + c.widthMm + '" height="' + c.heightMm + '" fill="url(#gl)"/>' +
        '<path d="' + c.svgPath + '" fill="none" stroke="#6ee7b7" stroke-width="0.48" stroke-linecap="round"/>' +
        '<line x1="' + pinA + '" y1="0" x2="' + pinA + '" y2="' + c.heightMm + '" stroke="#38bdf8" stroke-width="0.55"/>' +
        '<line x1="' + pinB + '" y1="0" x2="' + pinB + '" y2="' + c.heightMm + '" stroke="#38bdf8" stroke-width="0.55"/>' +
      '</svg>' +
    '</div>';
  } else if (c.imageDataUrl) {
    mediaHtml = '<div class="ecg-box"><img class="ecg-img" src="' + c.imageDataUrl + '" alt="ECG" /></div>';
  }

  let ansHtml = '';
  if (revealed) {
    ansHtml = '<div class="ans-box">' +
      '<div style="font-weight:800;color:#6ee7b7;margin-bottom:6px">' + c.titleEn + ' — ' + c.titleAr + '</div>' +
      '<div style="font-size:13px;line-height:1.6;margin-bottom:6px" dir="ltr">' + c.explanationEn + '</div>' +
      '<div style="font-size:13px;line-height:1.6">' + c.explanationAr + '</div>' +
      (c.highYieldAr ? '<div class="hy"><strong>★ HIGH-YIELD:</strong> ' + c.highYieldAr + '</div>' : '') +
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

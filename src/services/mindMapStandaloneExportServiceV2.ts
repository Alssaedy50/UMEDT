import { MindMapDocument, MindMapLayoutResult, MindMapStyle } from '../types/mindMap';
import { computeMindMapLayout } from './mindMapLayoutEngine';
import { buildStandaloneMindMapSvg } from './mindMapStorageService';
import { isLatinLeadText } from '../utils/bidiHelper';
import { injectPublicExportNoticeIntoHtml } from './exportNoticeService';

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** A self-contained, offline-first, touch-friendly full-screen map document matching the in-app viewer 100%. */
export function buildStandaloneMindMapHtmlV2(
  doc: MindMapDocument,
  layout: MindMapLayoutResult,
  isDark = false
): string {
  const styles: MindMapStyle[] = ['radial', 'hierarchical', 'medical_flow'];
  const initialStyle: MindMapStyle = doc.style === 'radial' ? 'radial' : 'hierarchical';

  const styleBundles: Record<
    string,
    {
      svg: string;
      bounds: MindMapLayoutResult['bounds'];
      boxes: Record<string, { x: number; y: number; width: number; height: number }>;
    }
  > = {};

  for (const st of styles) {
    const useProvided =
      st === doc.style && layout.nodes.length === doc.nodes.length;
    const docForStyle: MindMapDocument =
      st === doc.style
        ? doc
        : {
            ...doc,
            style: st,
            nodes: doc.nodes.map((n) => ({ ...n, position: undefined }))
          };
    const stLayout = useProvided
      ? layout
      : computeMindMapLayout(docForStyle, new Set());
    const stSvg = buildStandaloneMindMapSvg(docForStyle, stLayout, isDark).replace(
      /^<\?xml[^>]*>\s*/,
      ''
    );
    const boxes: Record<string, { x: number; y: number; width: number; height: number }> = {};
    for (const pn of stLayout.nodes) {
      boxes[pn.node.id] = {
        x: pn.x,
        y: pn.y,
        width: pn.width,
        height: pn.height
      };
    }
    styleBundles[st] = {
      svg: stSvg,
      bounds: stLayout.bounds,
      boxes
    };
  }

  const activeBundle = styleBundles[initialStyle] || styleBundles.hierarchical;
  const payload = safeJson({
    svg: activeBundle.svg,
    initialStyle,
    styleBundles,
    title: doc.title || 'UMEDT Mind Map',
    rootNodeId: doc.rootNodeId,
    nodes: doc.nodes,
    relationships: layout.edges.filter((edge) => edge.isCrossLink).map((edge) => ({ id: edge.id, sourceId: edge.sourceId, targetId: edge.targetId, label: edge.label || '', directed: Boolean(edge.directed) }))
  });

  const title = escapeHtml(doc.title || 'UMEDT Mind Map');
  const titleAlign = isLatinLeadText(doc.title || 'UMEDT Mind Map') ? 'left' : 'right';
  const background = '#0b111e';
  const foreground = '#e5edf7';

  const rawHtml = `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover">
<meta name="theme-color" content="#0b111e">
<title>${title}</title>
<style>
:root{color-scheme:dark;--bg:${background};--fg:${foreground};--panel:#0c1726;--line:rgba(148,163,184,.22);--muted:#9fb0c5;--accent:#10b981}
*{box-sizing:border-box}
html,body{width:100%;height:100%;margin:0;overflow:hidden}
body{font-family:'IBM Plex Sans Arabic',Cairo,system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;background:var(--bg);color:var(--fg)}
button{font:inherit;color:inherit;cursor:pointer}
.app{height:100dvh;min-height:100%;display:flex;flex-direction:column;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)}
.topbar{position:relative;z-index:30;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:10px 14px;background:#08121e;border-bottom:1px solid var(--line)}
.brand{min-width:0;flex:1}.eyebrow{font-size:10px;font-weight:800;letter-spacing:.14em;color:var(--accent);text-transform:uppercase}.title{font-size:clamp(13px,2vw,17px);font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:1px;unicode-bidi:isolate;text-align:${titleAlign}}
.actions{position:relative;display:flex;align-items:center;flex-shrink:0;max-width:100%;direction:ltr}
.tools-menu{position:relative}
.tools-menu>summary{display:flex;align-items:center;justify-content:center;gap:8px;min-height:40px;padding:0 14px;border:1px solid var(--line);border-radius:12px;background:rgba(255,255,255,.06);font-size:12px;font-weight:900;cursor:pointer;list-style:none;white-space:nowrap}
.tools-menu>summary::-webkit-details-marker{display:none}
.tools-content{position:fixed;top:calc(env(safe-area-inset-top) + 56px);right:12px;z-index:999;display:flex;flex-direction:column;gap:7px;width:min(300px,calc(100vw - 24px));max-width:calc(100vw - 24px);max-height:min(78dvh,600px);overflow-y:auto;padding:12px;border:1px solid var(--line);border-radius:16px;background:#0c1726;box-shadow:0 20px 50px rgba(0,0,0,.55)}
.style-group{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:3px;border:1px solid var(--line);border-radius:11px;background:rgba(255,255,255,.04)}
.style-btn{min-height:32px;padding:0 9px;border:none;border-radius:8px;background:transparent;font-size:11px;font-weight:800;white-space:nowrap}
.style-btn.active{background:#10b981;color:#042419}
.action{min-height:36px;padding:6px 10px;border:1px solid var(--line);border-radius:11px;background:rgba(255,255,255,.06);font-size:11px;font-weight:800;white-space:normal;line-height:1.35;text-align:left}
.action.active,.action.primary{background:#10b981;color:#06251d;border-color:#10b981}
.viewport{position:relative;flex:1;min-height:0;overflow:hidden;touch-action:none;overscroll-behavior:contain;cursor:grab;direction:ltr;background-color:#0b111e;background-image:radial-gradient(circle,rgba(148,163,184,.08) 1px,transparent 1px);background-size:28px 28px}
.viewport:active{cursor:grabbing}.stage{position:absolute;top:0;left:0;transform-origin:0 0}.stage svg{display:block;max-width:none;overflow:visible}
.mm-node{cursor:pointer;outline:none}.mm-node rect,.mm-node polygon,.mm-node ellipse{filter:drop-shadow(0 3px 7px rgba(0,0,0,.22))}.mm-node:focus rect,.mm-node.selected rect,.mm-node:focus polygon,.mm-node.selected polygon,.mm-node:focus ellipse,.mm-node.selected ellipse{stroke:#10b981!important;stroke-width:3.5px!important;filter:drop-shadow(0 4px 12px rgba(16,185,129,.32))}
.zoom-dock{position:absolute;top:12px;left:12px;z-index:10;display:flex;flex-direction:column;gap:4px;padding:5px;border:1px solid var(--line);border-radius:14px;background:var(--panel);box-shadow:0 8px 24px rgba(0,0,0,.25);direction:ltr}
.zoom-btn{width:34px;height:34px;border:1px solid transparent;border-radius:10px;background:transparent;font-size:17px;font-weight:900;display:grid;place-items:center}
.zoom-btn:hover{border-color:var(--accent);background:rgba(16,185,129,.12)}
.zoom-lbl{text-align:center;font-size:10px;font-weight:800;font-family:monospace;color:var(--muted)}
.bottom-dock{position:absolute;z-index:12;bottom:max(10px,env(safe-area-inset-bottom));left:10px;right:10px;max-width:740px;margin:0 auto;display:flex;flex-direction:column;gap:6px;pointer-events:none;direction:ltr}
.bottom-dock>*{pointer-events:auto}
.seq-bar{width:100%;max-width:540px;margin:0 auto;display:none;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid rgba(16,185,129,.35);border-radius:16px;background:#0b1623;color:#fff;direction:ltr;box-shadow:0 10px 30px rgba(0,0,0,.35)}
.seq-center{min-width:0;flex:1;text-align:center}.seq-title{font-size:12px;font-weight:900;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;unicode-bidi:isolate}.seq-step{font-size:10px;color:#94a3b8;margin-top:2px;unicode-bidi:isolate}
.nodes-panel{position:fixed;top:calc(env(safe-area-inset-top) + 56px);left:12px;z-index:998;width:min(340px,calc(100vw - 24px));max-height:74dvh;display:none;flex-direction:column;border:1px solid var(--line);border-radius:18px;background:var(--panel);box-shadow:0 16px 44px rgba(0,0,0,.5);direction:ltr;overflow:hidden}
.nodes-head{display:flex;align-items:center;justify-content:space-between;padding:10px 12px;border-bottom:1px solid var(--line);font-size:12px;font-weight:900}
.nodes-list{flex:1;overflow-y:auto;padding:8px;display:flex;flex-direction:column;gap:5px}
.node-row{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 8px;border:1px solid var(--line);border-radius:11px;font-size:11px;font-weight:700}
.node-row.active{border-color:#10b981;background:rgba(16,185,129,.14)}
.node-row.dim{opacity:.48}
.node-row-lbl{min-width:0;flex:1;text-align:left;background:none;border:none;padding:0;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;unicode-bidi:isolate}
.mini-btn{min-height:24px;padding:0 7px;border:1px solid var(--line);border-radius:7px;background:transparent;font-size:10px;font-weight:800}
.details{width:100%;max-height:min(48dvh,420px);overflow-y:auto;padding:8px 14px 12px;border:1px solid rgba(16,185,129,.34);border-radius:18px;background:#0b1623;box-shadow:0 14px 48px rgba(0,0,0,.35);display:none;direction:ltr;transition:max-height 180ms ease}
.details.minimized{max-height:60px;overflow:hidden;padding:6px 12px}
.details.expanded{max-height:58dvh}
.sheet-handle{display:flex;justify-content:center;padding:2px 0 6px;cursor:pointer}
.sheet-pill{width:38px;height:4px;border-radius:999px;background:rgba(148,163,184,.45)}
.details-toolbar{display:flex;align-items:center;justify-content:space-between;gap:8px;padding-bottom:6px;border-bottom:1px solid rgba(148,163,184,.16)}
.crumb{font-size:10px;color:var(--muted);min-width:0;flex:1;display:flex;flex-wrap:nowrap;overflow-x:auto;gap:4px;align-items:center}
.crumb button{background:none;border:none;padding:0;color:inherit;font-size:10px;font-weight:700;white-space:nowrap;flex-shrink:0;unicode-bidi:isolate}
.crumb button.curr{color:var(--accent);font-weight:900}
.details-heading{margin-top:8px}
.details strong{display:block;font-size:14.5px;line-height:1.4;color:var(--accent);font-weight:900;unicode-bidi:isolate}
.details .sub{font-size:12px;font-weight:700;opacity:.88;margin-top:3px;line-height:1.4;unicode-bidi:isolate}
.details p{margin:8px 0 0;font-size:12.5px;line-height:1.78;color:var(--fg);white-space:pre-wrap;word-break:break-word;unicode-bidi:isolate}
.chips{display:flex;gap:6px;overflow-x:auto;padding-top:8px;margin-top:8px;border-top:1px solid var(--line);min-width:0}
.chip{min-height:29px;max-width:210px;padding:0 10px;border:1px solid var(--line);border-radius:10px;background:rgba(255,255,255,.05);font-size:11px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;flex-shrink:0;unicode-bidi:isolate}
.chip.accent{background:#10b981;color:#042419;border-color:#10b981}
.relationships{display:none;margin-top:8px;gap:6px;flex-direction:column}.relationship-note{width:100%;display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border:1px solid rgba(245,158,11,.28);border-radius:10px;background:rgba(245,158,11,.09);color:#fbbf24;text-align:left;font-size:11px;line-height:1.6}.relationship-note span:nth-child(2){min-width:0;flex:1;overflow-wrap:anywhere}.relationship-dialog{position:fixed;inset:0;z-index:9999;display:flex;align-items:flex-end;justify-content:center;padding:12px;background:rgba(0,0,0,.68);backdrop-filter:blur(5px)}.relationship-dialog-card{width:100%;max-width:520px;padding:14px;border:1px solid rgba(245,158,11,.3);border-radius:18px;background:#0f172a;color:#fff;box-shadow:0 20px 60px rgba(0,0,0,.5)}.relationship-pair{display:flex;align-items:stretch;gap:8px;direction:ltr;unicode-bidi:isolate}.relationship-target{min-width:0;min-height:64px;flex:1;padding:10px;border:1px solid rgba(56,189,248,.3);border-radius:12px;background:rgba(14,165,233,.12);color:#e0f2fe;font-size:12px;font-weight:900;overflow-wrap:anywhere;unicode-bidi:isolate}.relationship-arrow{display:grid;place-items:center;flex-shrink:0;color:#fbbf24;font-size:18px;font-weight:900}
.card-nav-row{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px;padding-top:8px;border-top:1px solid var(--line)}
.card-nav-btn{min-height:36px;padding:0 12px;border:1px solid var(--line);border-radius:12px;background:rgba(255,255,255,.06);font-size:11.5px;font-weight:800;display:flex;align-items:center;justify-content:center;gap:6px;min-width:0;overflow:hidden}
.card-nav-btn.primary{background:#10b981;color:#042419;border-color:#10b981;font-weight:900}
.card-nav-btn:disabled{opacity:.35;cursor:default}
.card-nav-btn span.lbl{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;unicode-bidi:isolate}
.seq-btn{min-height:40px;min-width:92px;padding:0 16px;border-radius:12px;font-size:12.5px;font-weight:900}
.hint{position:absolute;z-index:2;bottom:14px;left:50%;transform:translateX(-50%);padding:6px 12px;border:1px solid var(--line);border-radius:999px;background:var(--panel);font-size:10px;font-weight:700;color:var(--muted);pointer-events:none;backdrop-filter:blur(12px);white-space:nowrap;direction:ltr}
@media(max-width:600px){.topbar{padding:8px 10px}.eyebrow{display:none}.title{font-size:13px}}
</style>
</head>
<body>
<div class="app">
<header class="topbar">
  <div class="brand"><div class="eyebrow">UMEDT · INTERACTIVE MIND MAP</div><div class="title" dir="auto">${title}</div></div>
  <div class="actions">
    <details class="tools-menu">
      <summary>☰ Tools <span aria-hidden="true">⌄</span></summary>
      <div class="tools-content">
        <div class="style-group" role="group" aria-label="Layout Orientation">
          <button class="style-btn" data-style="hierarchical" type="button">Horizontal</button>
          <button class="style-btn" data-style="radial" type="button">Vertical</button>
        </div>
        <button class="action" id="smart-focus-toggle" type="button">Smart Focus</button>
        <button class="action" id="seq-toggle" type="button">Sequential</button>
        ${layout.edges.some((edge) => edge.isCrossLink) ? '<button class="action" id="cross-links-toggle" type="button">Show Cross-Links</button>' : ''}
        <button class="action" id="nodes-toggle" type="button">Nodes</button>
        <button class="action" id="expand" type="button">Expand All</button>
        <button class="action" id="collapse" type="button">Collapse All</button>
        <button class="action" id="fit" type="button">Fit View</button>
        <button class="action" id="fullscreen" type="button" aria-label="Fullscreen" title="Fullscreen">Fullscreen</button>
      </div>
    </details>
  </div>
</header>
<main class="viewport" id="viewport">
  <div class="stage" id="stage"></div>
  <div class="zoom-dock">
    <button class="zoom-btn" id="zoom-plus" type="button" title="Zoom In">+</button>
    <div class="zoom-lbl" id="zoom-pct">100%</div>
    <button class="zoom-btn" id="zoom-minus" type="button" title="Zoom Out">−</button>
  </div>
  <aside class="nodes-panel" id="nodes-panel">
    <div class="nodes-head"><span>Manage Main &amp; Child Nodes</span><button class="mini-btn" id="nodes-close" type="button">✕</button></div>
    <div class="nodes-list" id="nodes-list"></div>
  </aside>
  <div class="bottom-dock">
    <aside class="details" id="details">
      <div class="sheet-handle" id="sheet-handle" title="Resize details sheet"><div class="sheet-pill"></div></div>
      <div class="details-toolbar">
        <div class="crumb" id="node-crumb"></div>
        <div style="display:flex;gap:5px;flex-shrink:0">
          <button class="mini-btn" id="node-focus-btn" type="button">Smart Focus</button>
          <button class="mini-btn" id="node-hide-btn" type="button">Hide</button>
          <button class="mini-btn" id="node-snap-btn" type="button">Full Details</button>
          <button class="mini-btn" id="details-close" type="button">✕</button>
        </div>
      </div>
      <div id="details-body">
        <div class="details-heading">
          <strong id="node-title" dir="auto"></strong>
          <div class="sub" id="node-sub" dir="auto"></div>
        </div>
        <p id="node-note" dir="auto"></p>
        <section class="relationships" id="node-relationships"><div class="relationship-head">Cross-Node Relationships</div><div id="relationship-list" aria-live="polite"></div></section>
        <div class="chips" id="node-chips"></div>
        <div class="card-nav-row" id="card-nav-row">
          <button class="card-nav-btn" id="card-prev-btn" type="button"><span style="color:var(--accent)">Previous:</span><span class="lbl" id="card-prev-lbl" dir="auto"></span></button>
          <button class="card-nav-btn primary" id="card-next-btn" type="button"><span>Next:</span><span class="lbl" id="card-next-lbl" dir="auto"></span></button>
        </div>
      </div>
    </aside>
    <div class="seq-bar" id="seq-bar">
      <button class="action seq-btn" id="seq-prev" type="button">Previous</button>
      <div class="seq-center"><div class="seq-title" id="seq-title" dir="auto"></div><div class="seq-step" id="seq-step"></div></div>
      <button class="action primary seq-btn" id="seq-next" type="button">Next</button>
    </div>
  </div>
  <div class="hint" id="hint">Tap any node to inspect details · Drag to pan · Pinch to zoom</div>
</main>
</div>
<script type="application/json" id="map-data">${payload}</script>
<script>
(function(){
'use strict';
var data=JSON.parse(document.getElementById('map-data').textContent);
var viewport=document.getElementById('viewport'),stage=document.getElementById('stage'),details=document.getElementById('details');
var seqBar=document.getElementById('seq-bar'),nodesPanel=document.getElementById('nodes-panel'),nodesList=document.getElementById('nodes-list');
var toolsMenu=document.querySelector('.tools-menu');
var toolsContent=document.querySelector('.tools-content');
var sheetSnap='compact';
if(toolsContent&&toolsMenu){
  toolsMenu.addEventListener('toggle',function(){if(toolsMenu.open&&selectedId){sheetSnap='minimized';renderDetails();}});
  toolsContent.addEventListener('click',function(e){if(e.target&&e.target.closest&&e.target.closest('button'))toolsMenu.open=false;});
  document.addEventListener('pointerdown',function(e){if(!toolsMenu.contains(e.target))toolsMenu.open=false;},true);
}
var currentStyle=data.initialStyle==='radial'?'radial':'hierarchical';
var svg=null,nodeEls=[],edgeEls=[],edgeLabelEls=[];
var nodes=new Map(),children=new Map(),collapsed=new Set(),userHidden=new Set(),hidden=new Set(),pointers=new Map();
var scale=1,tx=0,ty=0,gesture=null,selectedId=null,selectedEdgeId=null,showRelationships=false,smartFocus=false,isSequential=false,seqIndex=0,seqOrder=[],noteExpanded=false;

data.nodes.forEach(function(node){
  nodes.set(node.id,node);
  if(node.parentId){
    if(!children.has(node.parentId))children.set(node.parentId,[]);
    children.get(node.parentId).push(node.id);
  }
});
children.forEach(function(kids){
  kids.sort(function(a,b){return ((nodes.get(a).order||0)-(nodes.get(b).order||0));});
});

function buildDefaultCollapsed(){
  collapsed.clear();
  children.forEach(function(kids,id){
    if(kids.length&&id!==data.rootNodeId)collapsed.add(id);
  });
}

function buildSeqOrder(){
  seqOrder=[];
  var seen=new Set();
  function walk(id){
    if(!nodes.has(id)||seen.has(id)||userHidden.has(id))return;
    seen.add(id);
    seqOrder.push(id);
    (children.get(id)||[]).forEach(walk);
  }
  walk(data.rootNodeId);
  data.nodes.forEach(function(n){walk(n.id);});
}
buildSeqOrder();

function clamp(v,min,max){return Math.max(min,Math.min(max,v));}
function dist(a,b){return Math.hypot(a.x-b.x,a.y-b.y);}
function mid(a,b){return{x:(a.x+b.x)/2,y:(a.y+b.y)/2};}
function getReservedBot(){
  var seqH=isSequential?62:0;
  if(!selectedId)return 16+seqH;
  var vh=viewport.clientHeight;
  if(sheetSnap==='minimized')return 66+seqH;
  if(sheetSnap==='expanded')return Math.min(420,vh*0.56)+16+seqH;
  return Math.min(280,vh*0.34)+14+seqH;
}
function transform(animate){
  stage.style.transition=animate?'transform 220ms cubic-bezier(0.22,1,0.36,1)':'none';
  stage.style.transform='translate3d('+tx+'px,'+ty+'px,0) scale('+scale+')';
  var pct=document.getElementById('zoom-pct');
  if(pct)pct.textContent=Math.round(scale*100)+'%';
}

function getBundle(){
  return (data.styleBundles&&data.styleBundles[currentStyle])||data.styleBundles.hierarchical||{svg:data.svg,bounds:{minX:0,minY:0,width:900,height:600},boxes:{}};
}

function fit(){
  var b=getBundle().bounds||{minX:0,minY:0,width:900,height:600};
  var w=Math.max(1,b.width||900),h=Math.max(1,b.height||600);
  var minX=Number.isFinite(b.minX)?b.minX:0;
  var topInset=12;
  var safeX=18;
  var botInset=getReservedBot();
  var uw=Math.max(200,viewport.clientWidth-safeX*2),uh=Math.max(150,viewport.clientHeight-topInset-botInset);
  var minZ=viewport.clientWidth<=640?0.22:0.2;
  scale=clamp(Math.min(uw/w,uh/h)*0.95,minZ,1.4);
  tx=safeX+(uw-w*scale)/2-minX*scale;
  ty=topInset+(uh-h*scale)/2-(Number.isFinite(b.minY)?b.minY:0)*scale;
  transform(true);
}

function focusCluster(id){
  var bundle=getBundle();
  var boxes=bundle.boxes||{};
  var b=bundle.bounds||{minX:0,minY:0,width:900,height:600};
  var targetBox=boxes[id];
  if(!targetBox){fit();return;}
  var clusterIds=[id];
  (children.get(id)||[]).forEach(function(cid){
    if(!hidden.has(cid)&&boxes[cid])clusterIds.push(cid);
  });
  var node=nodes.get(id);
  if(isSequential&&node&&node.parentId&&boxes[node.parentId]){
    clusterIds.push(node.parentId);
  }
  var minLX=Infinity,minLY=Infinity,maxLX=-Infinity,maxLY=-Infinity;
  clusterIds.forEach(function(cid){
    var bx=boxes[cid];
    if(!bx)return;
    var hasKids=(children.get(cid)||[]).length>0;
    var l=bx.x-bx.width/2-b.minX;
    var t=bx.y-bx.height/2-b.minY;
    var r=bx.x+bx.width/2+(hasKids?26:0)-b.minX;
    var bt=bx.y+bx.height/2+(hasKids?26:0)-b.minY;
    if(l<minLX)minLX=l;
    if(t<minLY)minLY=t;
    if(r>maxLX)maxLX=r;
    if(bt>maxLY)maxLY=bt;
  });
  var cw=Math.max(160,maxLX-minLX+56),ch=Math.max(100,maxLY-minLY+56);
  var lcx=(minLX+maxLX)/2,lcy=(minLY+maxLY)/2;
  var leftInset=64,rightInset=14,topInset=14;
  var botInset=getReservedBot();
  var uw=Math.max(180,viewport.clientWidth-leftInset-rightInset),uh=Math.max(150,viewport.clientHeight-topInset-botInset);
  var maxSafeCardScale=uw/(targetBox.width+44);
  var fitScale=Math.min(uw/cw,uh/ch,maxSafeCardScale);
  scale=clamp(fitScale,0.36,Math.min(0.88,maxSafeCardScale));
  tx=(leftInset+uw/2)-lcx*scale;
  ty=(topInset+uh/2)-lcy*scale;
  transform(true);
}

function markDescendantsHidden(id){
  (children.get(id)||[]).forEach(function(child){
    hidden.add(child);
    markDescendantsHidden(child);
  });
}

function updateActionBadges(){
  if(!svg)return;
  var isVert=currentStyle==='radial';
  nodeEls.forEach(function(el){
    var badge=el.querySelector('.mm-node-action');
    if(!badge)return;
    var id=el.dataset.nodeId;
    var kids=(children.get(id)||[]).filter(function(cid){return !userHidden.has(cid);});
    if(isSequential||!kids.length){
      badge.style.display='none';
      return;
    }
    badge.style.display='';
    var isCol=collapsed.has(id);
    var txt=badge.querySelector('text');
    if(txt)txt.textContent=isVert?(isCol?'∨':'∧'):(isCol?'>':'<');
  });
}

function renderNodesPanel(){
  if(!nodesList)return;
  nodesList.innerHTML='';
  function walk(id,depth){
    var node=nodes.get(id);
    if(!node)return;
    var row=document.createElement('div');
    var isHid=hidden.has(id);
    var isDirectHid=userHidden.has(id);
    row.className='node-row'+(selectedId===id?' active':'')+(isHid?' dim':'');
    row.style.marginLeft=Math.min(depth*12,48)+'px';
    var lblBtn=document.createElement('button');
    lblBtn.type='button';
    lblBtn.className='node-row-lbl';
    lblBtn.setAttribute('dir','auto');
    lblBtn.textContent=node.label;
    lblBtn.onclick=function(){
      if(userHidden.has(id))userHidden.delete(id);
      selectNode(id,true);
    };
    row.appendChild(lblBtn);
    var kids=children.get(id)||[];
    if(kids.length&&id!==data.rootNodeId&&!isHid){
      var colBtn=document.createElement('button');
      colBtn.type='button';
      colBtn.className='mini-btn';
      colBtn.textContent=collapsed.has(id)?('+'+kids.length):'Collapse';
      colBtn.onclick=function(){toggleBranch(id);};
      row.appendChild(colBtn);
    }
    if(id!==data.rootNodeId){
      var hBtn=document.createElement('button');
      hBtn.type='button';
      hBtn.className='mini-btn';
      hBtn.textContent=isDirectHid?'Show':'Hide';
      hBtn.onclick=function(){
        if(userHidden.has(id))userHidden.delete(id);
        else{
          userHidden.add(id);
          if(selectedId===id)selectedId=node.parentId||null;
        }
        buildSeqOrder();
        refresh();
      };
      row.appendChild(hBtn);
    }
    nodesList.appendChild(row);
    kids.forEach(function(cid){walk(cid,depth+1);});
  }
  walk(data.rootNodeId,0);
}

function refresh(){
  hidden.clear();
  userHidden.forEach(function(id){
    if(id!==data.rootNodeId){
      hidden.add(id);
      markDescendantsHidden(id);
    }
  });
  if(isSequential){
    var currId=seqOrder[clamp(seqIndex,0,Math.max(0,seqOrder.length-1))]||data.rootNodeId;
    var vis=new Set([currId]);
    var p=nodes.get(currId)?nodes.get(currId).parentId:null;
    while(p&&nodes.has(p)&&!vis.has(p)){
      vis.add(p);
      p=nodes.get(p).parentId;
    }
    var directP=nodes.get(currId)?nodes.get(currId).parentId:null;
    if(directP){
      (children.get(directP)||[]).forEach(function(sib){if(!userHidden.has(sib))vis.add(sib);});
    }
    (children.get(currId)||[]).forEach(function(cid){if(!userHidden.has(cid))vis.add(cid);});
    nodes.forEach(function(_,id){if(!vis.has(id))hidden.add(id);});
    seqBar.style.display='flex';
    var cNode=nodes.get(currId);
    document.getElementById('seq-title').textContent=cNode?cNode.label:'';
    document.getElementById('seq-step').textContent=(seqIndex+1)+' / '+Math.max(1,seqOrder.length);
  }else{
    seqBar.style.display='none';
    collapsed.forEach(markDescendantsHidden);
  }
  nodeEls.forEach(function(el){
    var id=el.dataset.nodeId;
    el.style.display=hidden.has(id)?'none':'';
    el.classList.toggle('selected',id===selectedId);
  });
  edgeEls.forEach(function(el){
    var cross=el.dataset.kind==='cross-link';
    el.style.display=hidden.has(el.dataset.from)||hidden.has(el.dataset.to)||(cross&&!showRelationships)?'none':'';
  });
  edgeLabelEls.forEach(function(el){
    var linked=edgeEls.find(function(edge){return edge.dataset.edgeId===el.dataset.edgeId;});
    var cross=linked&&linked.dataset.kind==='cross-link';
    el.style.display=!linked||hidden.has(el.dataset.from)||hidden.has(el.dataset.to)||(cross&&!showRelationships)?'none':'';
  });
  updateEdgeFocus();
  updateActionBadges();
  renderNodesPanel();
}

function mountStyle(nextStyle){
  currentStyle=nextStyle==='radial'?'radial':'hierarchical';
Array.prototype.slice.call(document.querySelectorAll('.style-btn')).forEach(function(btn){
    btn.classList.toggle('active',btn.getAttribute('data-style')===currentStyle);
  });
  stage.innerHTML=getBundle().svg;
  svg=stage.querySelector('svg');
  nodeEls=Array.prototype.slice.call(svg.querySelectorAll('.mm-node'));
  edgeEls=Array.prototype.slice.call(svg.querySelectorAll('.mm-edge'));
  edgeLabelEls=Array.prototype.slice.call(svg.querySelectorAll('.mm-edge-label'));
  svg.addEventListener('keydown',function(e){
    if(e.key!=='Enter'&&e.key!==' ')return;
    var label=e.target.closest&&e.target.closest('.mm-edge-label[data-edge-id]');
    if(label){e.preventDefault();selectEdge(label.dataset.edgeId);return;}
    var node=e.target.closest&&e.target.closest('.mm-node[data-node-id]');
    if(node){e.preventDefault();selectNode(node.dataset.nodeId,true);}
  });
  svg.addEventListener('dblclick',function(e){
    var node=e.target.closest&&e.target.closest('.mm-node[data-node-id]');
    if(!node)return;
    toggleBranch(node.dataset.nodeId);
  });
  refresh();
  fit();
}

function renderDetails(){
  if(!selectedId||!nodes.has(selectedId)){
    details.style.display='none';
    var hint=document.getElementById('hint');
    if(hint)hint.style.display='';
    return;
  }
  var node=nodes.get(selectedId);
  document.getElementById('node-title').textContent=node.label||'';
  var subEl=document.getElementById('node-sub');
  subEl.textContent=node.sublabel||'';
  subEl.style.display=(node.sublabel&&sheetSnap!=='minimized')?'block':'none';
  var noteText=node.note||'';
  var noteEl=document.getElementById('node-note');
  var snapBtn=document.getElementById('node-snap-btn');
  var bodyEl=document.getElementById('details-body');
  if(snapBtn)snapBtn.textContent=sheetSnap==='minimized'?'Show Details':(sheetSnap==='compact'?'Full Details':'Minimize');
  if(bodyEl)bodyEl.style.display=sheetSnap==='minimized'?'none':'block';
  if(noteText.length>260&&sheetSnap==='compact'&&!noteExpanded){
    noteEl.textContent=noteText.slice(0,260)+'…';
  }else{
    noteEl.textContent=noteText;
  }
  noteEl.style.display=noteText?'block':'none';
  details.classList.toggle('minimized',sheetSnap==='minimized');
  details.classList.toggle('expanded',sheetSnap==='expanded'||noteExpanded);
  document.getElementById('node-hide-btn').style.display=(node.id===data.rootNodeId||sheetSnap==='minimized')?'none':'inline-block';

  var crumb=document.getElementById('node-crumb');
  crumb.innerHTML='';
  var path=[],curr=node,seen=new Set();
  while(curr&&!seen.has(curr.id)){
    seen.add(curr.id);
    path.unshift(curr);
    curr=curr.parentId?nodes.get(curr.parentId):null;
  }
  if(sheetSnap==='minimized'||path.length<=1){
    var mTitle=document.createElement('button');
    mTitle.type='button';
    mTitle.className='curr';
    mTitle.setAttribute('dir','auto');
    mTitle.textContent=node.label||'';
    crumb.appendChild(mTitle);
  }else{
    path.forEach(function(pNode,idx){
      if(idx>0){var sep=document.createElement('span');sep.textContent='‹';crumb.appendChild(sep);}
      var b=document.createElement('button');
      b.type='button';
      b.setAttribute('dir','auto');
      b.textContent=pNode.label;
      if(idx===path.length-1)b.className='curr';
      b.onclick=function(){selectNode(pNode.id,true);};
      crumb.appendChild(b);
    });
  }

  var relationPanel=document.getElementById('node-relationships');
  var relationList=document.getElementById('relationship-list');
  relationList.innerHTML='';
  var related=(data.relationships||[]).filter(function(edge){return edge.sourceId===node.id||edge.targetId===node.id;});
  if(related.length){
    relationPanel.style.display='flex';
    related.forEach(function(edge){
      var sourceNode=nodes.get(edge.sourceId),targetNode=nodes.get(edge.targetId);
      if(!sourceNode||!targetNode)return;
      var note=document.createElement('button');note.type='button';note.className='relationship-note';
      var icon=document.createElement('span');icon.textContent='↔';
      var label=document.createElement('span');label.setAttribute('dir','auto');label.textContent=edge.label||'Link Note';
      var hint=document.createElement('span');hint.textContent='View';
      note.appendChild(icon);note.appendChild(label);note.appendChild(hint);
      note.onclick=function(){
        var overlay=document.createElement('div');overlay.className='relationship-dialog';
        var panel=document.createElement('section');panel.className='relationship-dialog-card';
        var head=document.createElement('div');head.style.cssText='display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;font-size:13px;font-weight:900;color:#fbbf24';
        var title=document.createElement('span');title.textContent='Linked Cards';
        var close=document.createElement('button');close.type='button';close.textContent='✕';close.className='mini-btn';close.onclick=function(){overlay.remove();};
        head.appendChild(title);head.appendChild(close);
        var pair=document.createElement('div');pair.className='relationship-pair';pair.setAttribute('dir','ltr');pair.style.unicodeBidi='isolate';
        [sourceNode,targetNode].forEach(function(target,index){
          if(index===1){var arrow=document.createElement('span');arrow.className='relationship-arrow';arrow.textContent='→';arrow.setAttribute('aria-hidden','true');pair.appendChild(arrow);}
          var targetBtn=document.createElement('button');targetBtn.type='button';targetBtn.className='relationship-target';targetBtn.setAttribute('dir','auto');targetBtn.style.unicodeBidi='isolate';targetBtn.textContent=target.label;
          targetBtn.onclick=function(){overlay.remove();selectNode(target.id,true);};
          pair.appendChild(targetBtn);
        });
        panel.appendChild(head);panel.appendChild(pair);
        if(edge.label){var desc=document.createElement('p');desc.setAttribute('dir','auto');desc.style.cssText='margin-top:10px;padding:10px;border-radius:10px;background:rgba(245,158,11,.1);color:#fde68a;font-size:11px;line-height:1.7';desc.textContent=edge.label;panel.appendChild(desc);}
        overlay.appendChild(panel);overlay.onclick=function(event){if(event.target===overlay)overlay.remove();};
        document.body.appendChild(overlay);
      };
      relationList.appendChild(note);
    });
  }else{relationPanel.style.display='none';}

  var chips=document.getElementById('node-chips');
  chips.innerHTML='';
  var kids=(children.get(node.id)||[]).filter(function(cid){return !userHidden.has(cid);});
  if(kids.length){
    chips.style.display='flex';
    if(!isSequential&&node.id!==data.rootNodeId&&kids.length){
      var toggleChip=document.createElement('button');
      toggleChip.type='button';
      toggleChip.className='chip accent';
      toggleChip.textContent=collapsed.has(node.id)?('Show Branches ('+kids.length+')'):('Hide Branches ('+kids.length+')');
      toggleChip.onclick=function(){toggleBranch(node.id);};
      chips.appendChild(toggleChip);
    }
    kids.forEach(function(cid){
      var cNode=nodes.get(cid);
      if(!cNode)return;
      var cBtn=document.createElement('button');
      cBtn.type='button';
      cBtn.className='chip';
      cBtn.setAttribute('dir','auto');
      cBtn.textContent=cNode.label;
      cBtn.onclick=function(){selectNode(cid,true);};
      chips.appendChild(cBtn);
    });
  }else{
    chips.style.display='none';
  }

  var navRow=document.getElementById('card-nav-row');
  var nextBtn=document.getElementById('card-next-btn');
  var prevBtn=document.getElementById('card-prev-btn');
  var nextLbl=document.getElementById('card-next-lbl');
  var prevLbl=document.getElementById('card-prev-lbl');
  if(!isSequential&&seqOrder.length>1){
    navRow.style.display='grid';
    var cIdx=seqOrder.indexOf(node.id);
    var nextId=(cIdx>=0&&cIdx<seqOrder.length-1)?seqOrder[cIdx+1]:null;
    var prevId=cIdx>0?seqOrder[cIdx-1]:null;
    var nextNode=nextId?nodes.get(nextId):null;
    var prevNode=prevId?nodes.get(prevId):null;
    nextBtn.disabled=!nextNode;
    prevBtn.disabled=!prevNode;
    nextLbl.textContent=nextNode?nextNode.label:'—';
    prevLbl.textContent=prevNode?prevNode.label:'—';
    nextBtn.onclick=function(){if(nextNode)selectNode(nextNode.id,true);};
    prevBtn.onclick=function(){if(prevNode)selectNode(prevNode.id,true);};
  }else{
    navRow.style.display='none';
  }

  details.style.display='block';
  var hintEl=document.getElementById('hint');
  if(hintEl)hintEl.style.display='none';
}

function selectNode(id,revealChildren){
  if(!nodes.has(id))return;
  selectedEdgeId=null;
  selectedId=id;
  noteExpanded=false;
  if(sheetSnap==='minimized')sheetSnap='compact';
  if(!isSequential){
    var p=nodes.get(id).parentId;
    while(p&&nodes.has(p)){
      collapsed.delete(p);
      p=nodes.get(p).parentId;
    }
    if(revealChildren&&collapsed.has(id)){
      collapsed.delete(id);
    }
  }else{
    var idx=seqOrder.indexOf(id);
    if(idx>=0)seqIndex=idx;
  }
  refresh();
  renderDetails();
  if(smartFocus||isSequential)focusCluster(id);
}

function selectEdge(id){
  if(!edgeEls.some(function(edge){return edge.dataset.edgeId===id;}))return;
  selectedId=null;
  selectedEdgeId=id;
  renderDetails();
  refresh();
}
function updateEdgeFocus(){
  if(!svg)return;
  var overlay=svg.querySelector('.mm-active-edge-layer');
  if(!overlay)return;
  overlay.replaceChildren();
  var active=edgeEls.filter(function(edge){
    return selectedEdgeId?edge.dataset.edgeId===selectedEdgeId:
      Boolean(selectedId&&(edge.dataset.from===selectedId||edge.dataset.to===selectedId));
  });
  var ids=new Set(active.map(function(edge){return edge.dataset.edgeId;}));
  var activeNodes=new Set();
  active.forEach(function(edge){activeNodes.add(edge.dataset.from);activeNodes.add(edge.dataset.to);});
  edgeEls.forEach(function(edge){
    var cross=edge.dataset.kind==='cross-link',isActive=ids.has(edge.dataset.edgeId);
    edge.style.opacity=(selectedId||selectedEdgeId)&&!isActive?'.28':'';
    if(isActive&&(!cross||showRelationships)){
      var clone=edge.cloneNode(true);
      clone.style.opacity='1';
      clone.querySelectorAll('.mm-edge-path').forEach(function(path){
        path.setAttribute('opacity','1');
        path.setAttribute('stroke-width','2.5');
      });
      overlay.appendChild(clone);
    }
  });
  edgeLabelEls.forEach(function(label){
    var isActive=ids.has(label.dataset.edgeId);
    label.style.opacity=(selectedId||selectedEdgeId)&&!isActive?'.25':'';
    if(isActive){
      var clone=label.cloneNode(true);
      clone.style.opacity='1';
      var rect=clone.querySelector('rect');
      if(rect)rect.setAttribute('stroke-width','2');
      overlay.appendChild(clone);
    }
  });
  nodeEls.forEach(function(node){
    var activeNode=activeNodes.has(node.dataset.nodeId)||node.dataset.nodeId===selectedId;
    node.style.opacity=(selectedId||selectedEdgeId)&&!activeNode?'.58':'';
    node.classList.toggle('relationship-focus',activeNode);
  });
  overlay.setAttribute('pointer-events','none');
}

function toggleBranch(id){
  if(!(children.get(id)||[]).length||isSequential)return;
  if(collapsed.has(id))collapsed.delete(id);
  else collapsed.add(id);
  refresh();
  if(selectedId)renderDetails();
  if(smartFocus&&selectedId)focusCluster(selectedId);
}

function pointerDown(e){
  if(e.pointerType==='mouse'&&e.button!==0)return;
  if(details.contains(e.target)||nodesPanel.contains(e.target)||seqBar.contains(e.target)||e.target.closest('.zoom-dock'))return;
  viewport.setPointerCapture&&viewport.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(pointers.size>=2){
    var p=Array.from(pointers.values()).slice(0,2),c=mid(p[0],p[1]);
    var r=viewport.getBoundingClientRect();
    var lx=c.x-r.left,ly=c.y-r.top;
    gesture={type:'pinch',distance:Math.max(1,dist(p[0],p[1])),scale:scale,worldX:(lx-tx)/scale,worldY:(ly-ty)/scale,moved:false};
    return;
  }
  var act=e.target.closest&&e.target.closest('.mm-node-action[data-node-id]');
  var edge=e.target.closest&&e.target.closest('.mm-edge[data-edge-id],.mm-edge-label[data-edge-id]');
  var node=e.target.closest&&e.target.closest('.mm-node[data-node-id]');
  gesture={type:'pan',id:e.pointerId,x:e.clientX,y:e.clientY,tx:tx,ty:ty,actionId:act?act.dataset.nodeId:null,edgeId:edge?edge.dataset.edgeId:null,nodeId:(!act&&!edge&&node)?node.dataset.nodeId:null,moved:false};
}

function pointerMove(e){
  if(!pointers.has(e.pointerId))return;
  pointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  var p=Array.from(pointers.values()),g=gesture;
  if(p.length>=2&&g&&g.type==='pinch'){
    var c=mid(p[0],p[1]),r=viewport.getBoundingClientRect(),lx=c.x-r.left,ly=c.y-r.top;
    var next=clamp(g.scale*dist(p[0],p[1])/g.distance,0.16,3.2);
    g.moved=true;scale=next;tx=lx-g.worldX*next;ty=ly-g.worldY*next;transform(false);return;
  }
  if(p.length===1&&g&&g.type==='pan'){
    var dx=e.clientX-g.x,dy=e.clientY-g.y;
    if(Math.hypot(dx,dy)>6)g.moved=true;
    if(g.moved){tx=g.tx+dx;ty=g.ty+dy;transform(false);}
  }
}

function pointerUp(e){
  var g=gesture;
  if(g&&g.type==='pan'&&g.id===e.pointerId&&!g.moved){
    if(g.actionId)toggleBranch(g.actionId);
    else if(g.nodeId)selectNode(g.nodeId,true);
    else if(g.edgeId)selectEdge(g.edgeId);
    else{selectedId=null;selectedEdgeId=null;renderDetails();refresh();}
  }
  pointers.delete(e.pointerId);
  var rest=Array.from(pointers.entries());
  if(rest.length===1){
    var item=rest[0];
    gesture={type:'pan',id:item[0],x:item[1].x,y:item[1].y,tx:tx,ty:ty,moved:true};
  }else gesture=null;
}

viewport.addEventListener('pointerdown',pointerDown);
viewport.addEventListener('pointermove',pointerMove);
viewport.addEventListener('pointerup',pointerUp);
viewport.addEventListener('pointercancel',pointerUp);
viewport.addEventListener('wheel',function(e){
  if(details.contains(e.target)||nodesPanel.contains(e.target))return;
  e.preventDefault();
  var r=viewport.getBoundingClientRect(),cx=e.clientX-r.left,cy=e.clientY-r.top;
  var worldX=(cx-tx)/scale,worldY=(cy-ty)/scale;
  var next=clamp(scale*(e.deltaY<0?1.12:0.89),0.16,3.2);
  scale=next;tx=cx-worldX*next;ty=cy-worldY*next;transform(false);
},{passive:false});

Array.prototype.slice.call(document.querySelectorAll('.style-btn')).forEach(function(btn){
  btn.addEventListener('click',function(){mountStyle(btn.getAttribute('data-style'));});
});

var crossLinksToggle=document.getElementById('cross-links-toggle');
if(crossLinksToggle){
  function syncCrossLinksToggle(){crossLinksToggle.classList.toggle('active',showRelationships);crossLinksToggle.textContent=showRelationships?'✓ Hide Cross-Links':'Show Cross-Links';}
  crossLinksToggle.addEventListener('click',function(){showRelationships=!showRelationships;syncCrossLinksToggle();refresh();});
}

document.getElementById('smart-focus-toggle').addEventListener('click',function(){
  smartFocus=!smartFocus;
  this.classList.toggle('active',smartFocus);
  this.textContent=smartFocus?'✓ Smart Focus (On)':'Free Pan (Enable Smart Focus)';
  if(smartFocus&&selectedId)focusCluster(selectedId);
});

document.getElementById('seq-toggle').addEventListener('click',function(){
  isSequential=!isSequential;
  this.classList.toggle('active',isSequential);
  this.textContent=isSequential?'Stop Sequential Tour':'Step-by-Step Tour';
  if(isSequential){
    seqIndex=0;
    selectedId=seqOrder[0]||data.rootNodeId;
  }else{
    collapsed.clear();
  }
  refresh();
  renderDetails();
  if(isSequential&&selectedId)focusCluster(selectedId);else fit();
});

document.getElementById('seq-prev').addEventListener('click',function(){
  if(seqIndex>0){seqIndex--;selectNode(seqOrder[seqIndex],true);}
});
document.getElementById('seq-next').addEventListener('click',function(){
  if(seqIndex<seqOrder.length-1){seqIndex++;selectNode(seqOrder[seqIndex],true);}
});

document.getElementById('nodes-toggle').addEventListener('click',function(){
  var open=nodesPanel.style.display==='flex';
  nodesPanel.style.display=open?'none':'flex';
  if(!open&&selectedId){sheetSnap='minimized';renderDetails();}
  this.classList.toggle('active',!open);
});
document.getElementById('nodes-close').addEventListener('click',function(){
  nodesPanel.style.display='none';
  document.getElementById('nodes-toggle').classList.remove('active');
});

document.getElementById('fit').addEventListener('click',function(){
  fit();
});
document.getElementById('expand').addEventListener('click',function(){
  userHidden.clear();
  collapsed.clear();
  refresh();
});
document.getElementById('collapse').addEventListener('click',function(){
  buildDefaultCollapsed();
  refresh();
});
document.getElementById('zoom-plus').addEventListener('click',function(){
  var cx=viewport.clientWidth/2,cy=viewport.clientHeight*0.42;
  var wx=(cx-tx)/scale,wy=(cy-ty)/scale,next=clamp(scale*1.22,0.16,3.2);
  scale=next;tx=cx-wx*next;ty=cy-wy*next;transform(true);
});
document.getElementById('zoom-minus').addEventListener('click',function(){
  var cx=viewport.clientWidth/2,cy=viewport.clientHeight*0.42;
  var wx=(cx-tx)/scale,wy=(cy-ty)/scale,next=clamp(scale*0.82,0.16,3.2);
  scale=next;tx=cx-wx*next;ty=cy-wy*next;transform(true);
});
function cycleSnap(){
  sheetSnap=sheetSnap==='minimized'?'compact':(sheetSnap==='compact'?'expanded':'minimized');
  noteExpanded=(sheetSnap==='expanded');
  renderDetails();
  if((smartFocus||isSequential)&&selectedId)focusCluster(selectedId);
}
document.getElementById('node-focus-btn').addEventListener('click',function(){
  if(selectedId)focusCluster(selectedId);
});
document.getElementById('sheet-handle').addEventListener('click',cycleSnap);
document.getElementById('node-snap-btn').addEventListener('click',cycleSnap);
document.getElementById('node-hide-btn').addEventListener('click',function(){
  if(!selectedId||selectedId===data.rootNodeId)return;
  var p=nodes.get(selectedId)?nodes.get(selectedId).parentId:null;
  userHidden.add(selectedId);
  selectedId=p||null;
  buildSeqOrder();
  refresh();
  renderDetails();
});
document.getElementById('details-close').addEventListener('click',function(){
  selectedId=null;
  renderDetails();
  refresh();
});
var fsBtn=document.getElementById('fullscreen');
function syncFsLabel(){
  if(!fsBtn)return;
  var isFs=Boolean(document.fullscreenElement);
  fsBtn.textContent=isFs?'Exit Fullscreen':'Fullscreen';
  fsBtn.setAttribute('aria-label',fsBtn.textContent);
  fsBtn.setAttribute('title',fsBtn.textContent);
}
fsBtn.addEventListener('click',function(){
  if(document.fullscreenElement)document.exitFullscreen();
  else if(document.documentElement.requestFullscreen)document.documentElement.requestFullscreen();
});
document.addEventListener('fullscreenchange',syncFsLabel);

mountStyle(currentStyle);
requestAnimationFrame(fit);
})();
</script>
</body>
</html>`;
  return injectPublicExportNoticeIntoHtml(rawHtml, 'mindmap');
}

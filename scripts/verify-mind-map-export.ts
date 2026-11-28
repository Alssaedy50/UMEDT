import { createBlankMindMap, buildStandaloneMindMapSvg } from '../src/services/mindMapStorageService';
import { computeMindMapLayout } from '../src/services/mindMapLayoutEngine';
import { buildStandaloneMindMapHtmlV2 as buildStandaloneMindMapHtml } from '../src/services/mindMapStandaloneExportServiceV2';
function assert(ok: boolean, message: string): void { if (!ok) throw new Error('MIND MAP EXPORT TEST FAILED: ' + message); }
const map=createBlankMindMap({title:'Atherosclerosis',style:'medical_flow'});
map.nodes[1].note='Endothelial injury and lipid accumulation';
const layout=computeMindMapLayout(map),svg=buildStandaloneMindMapSvg(map,layout),html=buildStandaloneMindMapHtml(map,layout);
assert(svg.includes('class="mm-node"') && svg.includes('data-node-id='),'SVG node groups must be addressable and selectable.');
assert(svg.includes('class="mm-edge"')||layout.edges.length===0,'SVG relationship groups must be addressable.');
assert(html.startsWith('<!doctype html>'),'Complete HTML document required.');
assert(html.includes('Atherosclerosis')&&html.includes('Endothelial injury and lipid accumulation'),'Map content must be preserved.');
assert(html.includes('id="fit"')&&html.includes('id="expand"')&&html.includes('id="collapse"'),'Map navigation controls required.');
assert(html.includes('class="tools-menu"')&&html.includes('class="tools-content"'),'Standalone viewer controls must be grouped in a responsive dropdown.');
assert(html.includes('toolsMenu.open=false'),'Standalone tools menu must close after selecting an action.');
assert(html.includes('pointermove')&&html.includes('pointerdown')&&html.includes("type:'pinch'"),'Touch pan and two-finger pinch zoom required.');
assert(html.includes('touch-action:none') && html.includes('100dvh'),'Full-screen touch-first layout required.');
assert(!html.includes('id="in"') && !html.includes('id="out"'),'Viewer must not require zoom buttons.');
assert(!/<script\\s+src=/i.test(html) && !/<link[^>]+href=[\"']https?:/i.test(html), 'No external dependencies are allowed.');
const unsafe=createBlankMindMap({title:'<script>alert(1)</script>'});
const safe=buildStandaloneMindMapHtml(unsafe,computeMindMapLayout(unsafe));
assert(!safe.includes('<script>alert(1)</script>'),'User title must be escaped.');
assert(safe.includes('application/json'),'Map data must be embedded as inert JSON.');

const largeMap=createBlankMindMap({title:'Mobile hierarchy',style:'hierarchical'});
const rootId=largeMap.rootNodeId;
const foldedBranchIds=new Set<string>();
for(let branch=0;branch<12;branch++){
  const branchId=`branch-${branch}`;
  foldedBranchIds.add(branchId);
  largeMap.nodes.push({id:branchId,label:`Branch ${branch+1}`,parentId:rootId,role:'concept',order:branch});
  for(let leaf=0;leaf<3;leaf++){
    largeMap.nodes.push({id:`leaf-${branch}-${leaf}`,label:`Detail ${branch+1}.${leaf+1}`,parentId:branchId,role:'mechanism',order:leaf});
  }
}
const mobileOverview=computeMindMapLayout(largeMap,foldedBranchIds,true);
const compactMobileLayout=computeMindMapLayout(largeMap,new Set(),true);
assert(compactMobileLayout.nodes.length===largeMap.nodes.length,'Compact mobile layout must preserve every visible node.');
const compactXs=compactMobileLayout.nodes.map((node)=>node.x);
assert(Math.max(...compactXs)-Math.min(...compactXs)<180,'Compact mobile layout must keep cards in a narrow vertical reading column.');
const compactNodeById=new Map(compactMobileLayout.nodes.map((node)=>[node.node.id,node]));
for(const edge of compactMobileLayout.edges){
  const source=compactNodeById.get(edge.sourceId);
  const target=compactNodeById.get(edge.targetId);
  if(!source||!target||target.node.parentId!==source.node.id) continue;
  const startX=Number(edge.path.match(/^M\s+(-?[\d.]+)/)?.[1]);
  assert(Number.isFinite(startX)&&startX>=source.x+source.width/2,
    'Compact parent-child connectors must start outside the source card face.');
}

const compactOrdered=[...compactMobileLayout.nodes].sort((a,b)=>a.y-b.y);
for(let index=1;index<compactOrdered.length;index++){
  const previous=compactOrdered[index-1], current=compactOrdered[index];
  assert(current.y-current.height/2 >= previous.y+previous.height/2+20,'Compact mobile cards must not overlap vertically.');
}
const firstLevelIds=largeMap.nodes.filter((node)=>node.parentId===rootId).map((node)=>node.id);
assert(mobileOverview.nodes.length===firstLevelIds.length+1,'Mobile overview must show exactly the root and all first-level branches without flooding the viewport with deeper descendants.');
assert(mobileOverview.nodes.some((node)=>node.node.id===rootId),'Mobile overview must keep the root concept visible.');
assert(firstLevelIds.every((id)=>mobileOverview.nodes.some((node)=>node.node.id===id)),'Every first-level branch must remain visible in the mobile overview.');
assert(!mobileOverview.nodes.some((node)=>node.node.id==='leaf-0-0'),'Deeper descendants must stay folded until their branch is opened.');


const crossLinkMap=createBlankMindMap({title:'Cross-link routing',style:'hierarchical'});
crossLinkMap.nodes.push(
  {id:'branch-a',label:'Branch A',parentId:crossLinkMap.rootNodeId,role:'concept',order:1},
  {id:'branch-b',label:'Branch B',parentId:crossLinkMap.rootNodeId,role:'concept',order:2},
  {id:'leaf-a',label:'Leaf A',parentId:'branch-a',role:'mechanism',order:1},
  {id:'leaf-b',label:'Leaf B',parentId:'branch-b',role:'mechanism',order:1}
);
crossLinkMap.edges.push({id:'cross-a-b',sourceId:'leaf-a',targetId:'leaf-b',label:'causes a downstream response',directed:true});
const crossLayout=computeMindMapLayout(crossLinkMap,new Set(),true);
const crossEdge=crossLayout.edges.find((edge)=>edge.id==='cross-a-b');
assert(Boolean(crossEdge?.isCrossLink),'Explicit non-tree edges must remain classified as cross-links.');
assert(Boolean(crossEdge?.path.includes(' C ')),'Cross-links must use curved perimeter routing.');
const rightmostCrossNode=Math.max(...crossLayout.nodes.map((node)=>node.x+node.width/2));
const crossControls=[...(crossEdge?.path.matchAll(/C\\s+(-?[\\d.]+)\\s+(-?[\\d.]+)/g)||[])].map((match)=>Number(match[1]));
assert(crossControls.length===2&&crossControls.every((x)=>x>rightmostCrossNode),
  'Cross-link Bezier control points must stay outside the node field.');
assert(crossEdge?.lineStyle==='dashed'&&crossEdge.directed,
  'Cross-links must remain visually distinct and directional by default.');

console.log('[PASS] Standalone Mind Map HTML export and offline interaction.');

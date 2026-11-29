import { createBlankMindMap, buildStandaloneMindMapSvg } from '../src/services/mindMapStorageService';
import { computeMindMapLayout } from '../src/services/mindMapLayoutEngine';
import { getMindMapNodeColors } from '../src/services/mindMapColorEngine';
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
const mobileOverview=computeMindMapLayout(largeMap,foldedBranchIds);
const firstLevelIds=largeMap.nodes.filter((node)=>node.parentId===rootId).map((node)=>node.id);
assert(mobileOverview.nodes.length===firstLevelIds.length+1,'Mobile overview must show exactly the root and all first-level branches without flooding the viewport with deeper descendants.');
assert(mobileOverview.nodes.some((node)=>node.node.id===rootId),'Mobile overview must keep the root concept visible.');
assert(firstLevelIds.every((id)=>mobileOverview.nodes.some((node)=>node.node.id===id)),'Every first-level branch must remain visible in the mobile overview.');
assert(!mobileOverview.nodes.some((node)=>node.node.id==='leaf-0-0'),'Deeper descendants must stay folded until their branch is opened.');

// Verify full progressive left-to-right horizontal tree layout on a deep 4-level map
const deepMap=createBlankMindMap({title:'Protein Digestion & Absorption',style:'hierarchical'});
const deepRootId=deepMap.rootNodeId;
deepMap.nodes=[{id:deepRootId,label:'Protein Digestion & Absorption',parentId:null,role:'root',order:0}];
for(let b=0;b<5;b++){
  const bId=`b-${b}`;
  deepMap.nodes.push({id:bId,label:`Primary Branch ${b+1}`,parentId:deepRootId,role:'concept',order:b});
  for(let c=0;c<4;c++){
    const cId=`c-${b}-${c}`;
    deepMap.nodes.push({id:cId,label:`Sub-Branch ${b+1}.${c+1}`,parentId:bId,role:'mechanism',order:c});
    if(c>=2){
      for(let d=0;d<3;d++){
        deepMap.nodes.push({id:`d-${b}-${c}-${d}`,label:`Terminal Leaf ${b+1}.${c+1}.${d+1}`,parentId:cId,role:'treatment',order:d});
      }
    }
  }
}
const branchFills = deepMap.nodes
  .filter((node) => node.parentId === deepRootId)
  .map((node) => getMindMapNodeColors(deepMap, node).fill);
assert(new Set(branchFills).size === branchFills.length, 'Independent first-level branches must use distinct colors in branch color mode.');
const deepLayout=computeMindMapLayout(deepMap);
const leftEdgeByDepth=new Map<number,number>();
for(const pn of deepLayout.nodes){
  const leftX=Math.round(pn.x-pn.width/2);
  if(!leftEdgeByDepth.has(pn.depth))leftEdgeByDepth.set(pn.depth,leftX);
  assert(Math.abs((leftEdgeByDepth.get(pn.depth)??leftX)-leftX)<=1,'All nodes at the same hierarchy level must share left-edge column alignment.');
}
assert((leftEdgeByDepth.get(0)??0)<(leftEdgeByDepth.get(1)??0)&&(leftEdgeByDepth.get(1)??0)<(leftEdgeByDepth.get(2)??0)&&(leftEdgeByDepth.get(2)??0)<(leftEdgeByDepth.get(3)??0),'Hierarchy levels must progress strictly left-to-right from root (depth 0) to deeper levels.');
const deepSvg=buildStandaloneMindMapSvg(deepMap,deepLayout);
assert(deepSvg.includes('mm-branch-toggle')&&deepSvg.includes('#0b111e'),'SVG must render right-edge expand/collapse circle badges on a clean dark background.');

// Verify vertical top-to-bottom progressive tree layout (style: 'radial')
const verticalMap={...deepMap,style:'radial' as const};
const verticalLayout=computeMindMapLayout(verticalMap);
const topEdgeByDepth=new Map<number,number>();
for(const pn of verticalLayout.nodes){
  const topY=Math.round(pn.y-pn.height/2);
  if(!topEdgeByDepth.has(pn.depth))topEdgeByDepth.set(pn.depth,topY);
  assert(Math.abs((topEdgeByDepth.get(pn.depth)??topY)-topY)<=1,'All nodes at the same hierarchy level in vertical mode must share top-edge row alignment.');
}
assert((topEdgeByDepth.get(0)??0)<(topEdgeByDepth.get(1)??0)&&(topEdgeByDepth.get(1)??0)<(topEdgeByDepth.get(2)??0)&&(topEdgeByDepth.get(2)??0)<(topEdgeByDepth.get(3)??0),'Vertical layout hierarchy levels must progress strictly top-to-bottom from root (depth 0) to deeper levels.');


const crossLinkMap=createBlankMindMap({title:'Cross-link routing',style:'hierarchical'});
const crossRoot=crossLinkMap.rootNodeId;
crossLinkMap.nodes.push(
  {id:'branch-a',label:'Branch A',parentId:crossRoot,role:'concept',order:1},
  {id:'branch-b',label:'Branch B',parentId:crossRoot,role:'concept',order:2},
  {id:'leaf-a',label:'Leaf A',parentId:'branch-a',role:'mechanism',order:1},
  {id:'leaf-b',label:'Leaf B',parentId:'branch-b',role:'mechanism',order:1}
);
crossLinkMap.edges.push({id:'cross-a-b',sourceId:'leaf-a',targetId:'leaf-b',label:'causes a downstream response'});
const horizontalCrossLayout=computeMindMapLayout(crossLinkMap,new Set());
const horizontalCrossEdge=horizontalCrossLayout.edges.find((edge)=>edge.id==='cross-a-b');
assert(Boolean(horizontalCrossEdge?.isCrossLink),'Explicit non-tree edges must remain cross-links.');
assert(Boolean(horizontalCrossEdge?.path.includes(' C ')),'Cross-links must use Bezier curves.');
const rightmostNodeEdge=Math.max(...horizontalCrossLayout.nodes.map((node)=>node.x+node.width/2));
const horizontalControls=horizontalCrossEdge?.path.match(/C\s+(-?[\d.]+)\s+(-?[\d.]+),\s+(-?[\d.]+)\s+(-?[\d.]+)/);
assert(Boolean(horizontalControls)&&Number(horizontalControls?.[1])>rightmostNodeEdge&&Number(horizontalControls?.[3])>rightmostNodeEdge,
  'Horizontal cross-link control points must stay beyond the right edge of all cards.');
assert(horizontalCrossEdge?.lineStyle==='dashed'&&horizontalCrossEdge.directed,
  'Cross-links must be dashed and directional regardless of imported edge styling.');
const withoutCrossLabel=JSON.parse(JSON.stringify(crossLinkMap)) as typeof crossLinkMap;
withoutCrossLabel.edges[0].label='';
const unlabeledLayout=computeMindMapLayout(withoutCrossLabel,new Set());
assert(horizontalCrossLayout.bounds.width===unlabeledLayout.bounds.width&&horizontalCrossLayout.bounds.height===unlabeledLayout.bounds.height,
  'Floating cross-link labels must not change the initial auto-fit bounds.');
const verticalCrossMap={...crossLinkMap,style:'radial' as const,nodes:crossLinkMap.nodes.map((node)=>({...node,position:undefined}))};
const verticalCrossLayout=computeMindMapLayout(verticalCrossMap,new Set());
const verticalCrossEdge=verticalCrossLayout.edges.find((edge)=>edge.id==='cross-a-b');
const bottommostNodeEdge=Math.max(...verticalCrossLayout.nodes.map((node)=>node.y+node.height/2));
const verticalControls=verticalCrossEdge?.path.match(/C\s+(-?[\d.]+)\s+(-?[\d.]+),\s+(-?[\d.]+)\s+(-?[\d.]+)/);
assert(Boolean(verticalControls)&&Number(verticalControls?.[2])>bottommostNodeEdge&&Number(verticalControls?.[4])>bottommostNodeEdge,
  'Vertical cross-link control points must stay below the bottom edge of all cards.');

console.log('[PASS] Standalone Mind Map HTML export and offline interaction.');


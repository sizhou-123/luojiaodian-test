export const checklistLabels={lighting:'采光',noise:'噪声',soundproofing:'隔音',water:'水压与排水',signal:'手机信号',security:'门禁与入口',fees:'费用与押金',contract:'合同条款'};
export const checklistStates={unchecked:'待核实',confirmed:'已核实',concern:'有疑问'};
export const viewingStatuses={pending:'待看',visited:'已看',shortlisted:'备选',excluded:'排除'};
const keys=Object.keys(checklistLabels);
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const now=()=>new Date().toISOString();
const locationKey=l=>l&&Number.isFinite(l.lng)&&Number.isFinite(l.lat)?JSON.stringify([l.poiId,l.lng,l.lat]):null;
const pairKey=(a,b)=>a+'>'+b;
const recordFor=id=>({houseId:id,selectedForViewing:false,orderIndex:0,viewingStatus:'pending',checklist:Object.fromEntries(keys.map(k=>[k,'unchecked'])),fieldNotes:'',updatedAt:now()});

export function ensureViewing(p){
 const previous=p.viewingRecords??[];
 p.viewingRecords=p.houses.map(h=>previous.find(r=>r.houseId===h.id)??recordFor(h.id));
 p.viewingSegments??=[];
 const selected=p.viewingRecords.filter(r=>r.selectedForViewing).sort((a,b)=>a.orderIndex-b.orderIndex||a.houseId.localeCompare(b.houseId));
 selected.forEach((r,i)=>r.orderIndex=i);
 return p;
}
export function selectedViewingHouses(p){
 ensureViewing(p);
 return p.viewingRecords.filter(r=>r.selectedForViewing).sort((a,b)=>a.orderIndex-b.orderIndex).map(r=>p.houses.find(h=>h.id===r.houseId));
}
function uncachedLegs(p){
 const houses=selectedViewingHouses(p);
 return houses.slice(1).map((to,i)=>{const from=houses[i];return {key:pairKey(from.id,to.id),from,to,originKey:locationKey(from.location),destinationKey:locationKey(to.location)};});
}
export function pruneViewingSegments(p){
 ensureViewing(p);const legs=uncachedLegs(p);
 p.viewingSegments=p.viewingSegments.filter(s=>legs.some(l=>l.from.id===s.fromHouseId&&l.to.id===s.toHouseId&&l.originKey===s.originKey&&l.destinationKey===s.destinationKey));
 return p;
}
export function viewingLegs(p){
 pruneViewingSegments(p);
 return uncachedLegs(p).map(l=>({...l,result:p.viewingSegments.find(s=>s.fromHouseId===l.from.id&&s.toHouseId===l.to.id)?.result??null}));
}
export function setViewingSelected(p,houseId,selected){
 ensureViewing(p);const r=p.viewingRecords.find(r=>r.houseId===houseId);
 if(!r||typeof selected!=='boolean')throw Error('看房选择无效');
 if(r.selectedForViewing===selected)return;
 r.orderIndex=selected?p.viewingRecords.filter(x=>x.selectedForViewing).length:0;r.selectedForViewing=selected;r.updatedAt=now();
 pruneViewingSegments(p);
}
export function moveViewing(p,houseId,delta){
 if(![-1,1].includes(delta))throw Error('看房顺序无效');
 const selected=selectedViewingHouses(p),index=selected.findIndex(h=>h.id===houseId),target=index+delta;
 if(index<0||target<0||target>=selected.length)return;
 [selected[index],selected[target]]=[selected[target],selected[index]];
 selected.forEach((h,i)=>{const r=p.viewingRecords.find(r=>r.houseId===h.id);r.orderIndex=i;r.updatedAt=now();});
 pruneViewingSegments(p);
}
function validRecord(r,houseIds){
 return plain(r)&&houseIds.has(r.houseId)&&typeof r.selectedForViewing==='boolean'&&Number.isInteger(r.orderIndex)&&r.orderIndex>=0&&r.orderIndex<5&&Object.hasOwn(viewingStatuses,r.viewingStatus)&&plain(r.checklist)&&Object.keys(r.checklist).length===keys.length&&keys.every(k=>Object.hasOwn(checklistStates,r.checklist[k]))&&typeof r.fieldNotes==='string'&&r.fieldNotes.length<=2000&&typeof r.updatedAt==='string'&&Number.isFinite(Date.parse(r.updatedAt));
}
function validResult(r){
 if(!plain(r)||!['idle','loading','ok','error','no_route'].includes(r.status))return false;
 if(r.status!=='ok')return r.errorMessage===undefined||typeof r.errorMessage==='string'&&r.errorMessage.length<=1000;
 const nonnegative=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
 return nonnegative(r.durationMinutes)&&['transferCount','walkMeters'].every(k=>r[k]===null||nonnegative(r[k]))&&['complete','missing'].includes(r.fareStatus)&&(r.fareStatus!=='complete'||nonnegative(r.fareYuan))&&Array.isArray(r.polyline)&&r.polyline.every(x=>typeof x==='string'&&x.length<=200000)&&typeof r.queriedAt==='string'&&Number.isFinite(Date.parse(r.queriedAt));
}
export function restoreViewing(p){
 const ids=new Set(p.houses.map(h=>h.id)),seen=new Set();
 if(p.viewingRecords!==undefined&&(!Array.isArray(p.viewingRecords)||p.viewingRecords.length>5))throw Error('看房资料不完整');
 for(const r of p.viewingRecords??[]){if(!validRecord(r,ids)||seen.has(r.houseId))throw Error('看房记录无效');seen.add(r.houseId);}
 if(p.viewingSegments!==undefined&&(!Array.isArray(p.viewingSegments)||p.viewingSegments.length>4))throw Error('看房路线资料不完整');
 const pairs=new Set();
 for(const s of p.viewingSegments??[]){
  if(!plain(s)||!ids.has(s.fromHouseId)||!ids.has(s.toHouseId)||s.fromHouseId===s.toHouseId||typeof s.originKey!=='string'||typeof s.destinationKey!=='string'||s.originKey.length>300||s.destinationKey.length>300||!validResult(s.result)||pairs.has(pairKey(s.fromHouseId,s.toHouseId)))throw Error('看房路线记录无效');
  pairs.add(pairKey(s.fromHouseId,s.toHouseId));if(s.result.status==='loading')s.result={status:'idle'};
 }
 return pruneViewingSegments(p);
}
export function updateViewingRecord(p,houseId,patch){
 ensureViewing(p);const r=p.viewingRecords.find(r=>r.houseId===houseId);
 if(!r||!plain(patch)||Object.keys(patch).some(k=>!['viewingStatus','checklist','fieldNotes'].includes(k)))throw Error('看房记录修改无效');
 const next={...r,...structuredClone(patch),updatedAt:now()};
 if(!validRecord(next,new Set(p.houses.map(h=>h.id))))throw Error('看房记录格式无效，备注最多 2000 字');
 Object.assign(r,next);return r;
}
export function storeViewingResult(p,leg,result){
 if(!validResult(result))throw Error('路线返回格式无效，请重试或在高德查看地点');
 const current=viewingLegs(p).find(l=>l.key===leg.key&&l.originKey===leg.originKey&&l.destinationKey===leg.destinationKey);
 if(!current||!current.originKey||!current.destinationKey)return false;
 p.viewingSegments=p.viewingSegments.filter(s=>pairKey(s.fromHouseId,s.toHouseId)!==leg.key);
 p.viewingSegments.push({fromHouseId:leg.from.id,toHouseId:leg.to.id,originKey:leg.originKey,destinationKey:leg.destinationKey,result:structuredClone(result)});
 return true;
}
export async function queryViewingSegments(p,query,{onlyKey=null,refresh=false,onUpdate=()=>{}}={}){
 const legs=viewingLegs(p).filter(l=>(!onlyKey||l.key===onlyKey)&&(refresh||l.result?.status!=='ok'));
 let queried=0,failed=0,discarded=0;
 for(const leg of legs){
  if(!leg.originKey||!leg.destinationKey){failed++;continue;}
  storeViewingResult(p,leg,{status:'loading'});onUpdate();queried++;
  let result;
  try{result=await query({origin:structuredClone(leg.from.location),destination:structuredClone(leg.to.location)});if(!validResult(result))throw Error('路线返回格式无效，请重试或在高德查看地点');}
  catch(e){result={status:'error',errorMessage:String(e.message||'路线查询失败，请重试').slice(0,1000)};}
  if(result.status!=='ok')failed++;
  if(!storeViewingResult(p,leg,result))discarded++;
  onUpdate();
 }
 return {queried,failed,discarded};
}
export function viewingMapUrl(location){
 return locationKey(location)?'https://uri.amap.com/marker?position='+encodeURIComponent(location.lng+','+location.lat):null;
}

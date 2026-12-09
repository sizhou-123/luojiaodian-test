import {known, validatePreference} from './core.mjs';
import {restoreViewing} from './viewing.mjs';
export const STORAGE_KEY='luojiaodian.v1';
const idOk=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v);
const text=(v,max)=>typeof v==='string'&&v.length<=max;
const place=v=>v===null||v&&text(v.poiId,100)&&text(v.name,200)&&text(v.address,500)&&text(v.district,100)&&Number.isFinite(v.lng)&&Number.isFinite(v.lat)&&v.lng>=-180&&v.lng<=180&&v.lat>=-90&&v.lat<=90;
export function decodeStore(raw){
 if(raw===null)return {projects:[],activeProjectId:null};
 const data=JSON.parse(raw);
 if(data?.schemaVersion!==1||!Array.isArray(data.projects)||data.projects.length>100)throw Error('本地数据版本或结构不兼容');
 const ids=new Set();
 for(const p of data.projects){
  if(!idOk(p.id)||ids.has(p.id)||p.schemaVersion!==1||!text(p.name,100)||!place(p.workLocation)||!Array.isArray(p.houses)||p.houses.length>5)throw Error('项目资料不完整');ids.add(p.id);
  validatePreference(p.preference);const houseIds=new Set();
  for(const h of p.houses){
   if(!idOk(h.id)||houseIds.has(h.id)||!text(h.title,100)||!text(h.notes,5000)||!place(h.location)||h.monthlyRent!==null&&!known(h.monthlyRent)||h.otherMonthlyFixedCost!==null&&!known(h.otherMonthlyFixedCost))throw Error('房源资料不完整');houseIds.add(h.id);
   if(!h.routes||typeof h.routes!=='object'||Array.isArray(h.routes))throw Error('路线资料不完整');
   for(const [d,r] of Object.entries(h.routes)){
    if(!['outbound','inbound'].includes(d)||!r||!['idle','loading','ok','error','no_route'].includes(r.status))throw Error('路线状态无效');
    if(r.status==='loading')r.status='idle';
    if(r.status==='ok'){
     if(!known(r.durationMinutes)||!['complete','missing'].includes(r.fareStatus)||r.fareStatus==='complete'&&!known(r.fareYuan)||['transferCount','walkMeters'].some(k=>r[k]!==null&&!known(r[k]))||!Array.isArray(r.polyline)||r.polyline.some(x=>!text(x,200000)))throw Error('路线数值无效');
    }
   }
  }
  restoreViewing(p);
 }
 return {projects:data.projects,activeProjectId:ids.has(data.activeProjectId)?data.activeProjectId:data.projects[0]?.id??null};
}
export function persistStore(storage,projects,activeProjectId){
 storage.setItem(STORAGE_KEY,JSON.stringify({schemaVersion:1,projects,activeProjectId}));
}

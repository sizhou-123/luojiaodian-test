import test from 'node:test';
import assert from 'node:assert/strict';
import {defaults,compare,invalidate} from '../web/core.mjs';
import {createAiEvidence} from '../web/ai-contract.mjs';
import {decodeStore,persistStore} from '../web/storage.mjs';
import {ensureViewing,restoreViewing,setViewingSelected,selectedViewingHouses,moveViewing,updateViewingRecord,viewingLegs,pruneViewingSegments,storeViewingResult,queryViewingSegments,viewingMapUrl} from '../web/viewing.mjs';
import {viewingPage,viewingSummary,handleViewingInput} from '../web/viewing-ui.mjs';
const place=i=>({poiId:'poi-'+i,name:'公共站点'+i,address:'测试地址'+i,district:'测试区',lng:121.4+i/100,lat:31.2});
const route=()=>({status:'ok',durationMinutes:12,transferCount:0,walkMeters:200,fareYuan:null,fareStatus:'missing',mode:'transit',source:'amap_rest',polyline:[],routeSummary:'真实查询样本',queriedAt:'2026-12-09T00:00:00.000Z'});
function project(n=3){return {schemaVersion:1,id:'test',name:'测试比较',isDemo:false,workLocation:place(0),preference:structuredClone(defaults),houses:Array.from({length:n},(_,i)=>({id:'h'+i,title:'候选'+i,notes:'',location:place(i+1),monthlyRent:2500+i*100,otherMonthlyFixedCost:0,routes:{outbound:route(),inbound:route()},amenities:{}})),createdAt:'2026-12-09T00:00:00.000Z',updatedAt:'2026-12-09T00:00:00.000Z'};}
const selectAll=p=>{p.houses.forEach(h=>setViewingSelected(p,h.id,true));return p;};
const restore=p=>decodeStore(JSON.stringify({schemaVersion:1,projects:[p],activeProjectId:p.id})).projects[0];
const cacheAll=p=>{for(const leg of viewingLegs(p))storeViewingResult(p,leg,route());};

test('legacy projects gain viewing defaults without losing houses preferences or commute results',()=>{
 const p=project(),original=structuredClone(p),loaded=restore(p);
 assert.equal(loaded.viewingRecords.length,3);assert.deepEqual(loaded.houses,original.houses);assert.deepEqual(loaded.preference,original.preference);
 assert.deepEqual(loaded.viewingSegments,[]);assert.ok(loaded.viewingRecords.every(r=>!r.selectedForViewing&&r.viewingStatus==='pending'&&Object.values(r.checklist).every(s=>s==='unchecked')));
});
test('manual selection and movement preserve records and support five houses including deselection',()=>{
 const p=selectAll(project(5));moveViewing(p,'h1',-1);assert.deepEqual(selectedViewingHouses(p).map(h=>h.id),['h1','h0','h2','h3','h4']);
 const r=p.viewingRecords[0];updateViewingRecord(p,'h0',{fieldNotes:'噪声待核实',viewingStatus:'shortlisted'});
 setViewingSelected(p,'h0',false);assert.equal(r.fieldNotes,'噪声待核实');assert.equal(r.viewingStatus,'shortlisted');restore(p);
 setViewingSelected(p,'h0',true);assert.equal(selectedViewingHouses(p).at(-1).id,'h0');
 moveViewing(p,'h1',-1);moveViewing(p,'h0',1);assert.equal(selectedViewingHouses(p).length,5);assert.throws(()=>moveViewing(p,'h0',9));
});
test('ordering invalidates only changed adjacent legs and never touches commute or amenity caches',()=>{
 const p=selectAll(project(4));p.houses[0].amenities={supermarket:{status:'ok',count:2}};cacheAll(p);
 const houses=structuredClone(p.houses);moveViewing(p,'h3',-1);
 assert.deepEqual(p.viewingSegments.map(s=>s.fromHouseId+'>'+s.toHouseId),['h0>h1']);assert.deepEqual(p.houses,houses);
 updateViewingRecord(p,'h0',{fieldNotes:'保留路线'});assert.equal(p.viewingSegments.length,1);
});
test('location changes and deletion remove affected legs while work-location changes retain viewing routes',()=>{
 const p=selectAll(project(4));cacheAll(p);const all=structuredClone(p.viewingSegments);
 p.workLocation=place(8);invalidate(p,'work');pruneViewingSegments(p);assert.deepEqual(p.viewingSegments,all);
 p.houses[0].location=place(7);invalidate(p,'house','h0');pruneViewingSegments(p);
 assert.deepEqual(p.viewingSegments.map(s=>s.fromHouseId+'>'+s.toHouseId),['h1>h2','h2>h3']);
 p.houses=p.houses.filter(h=>h.id!=='h1');pruneViewingSegments(p);
 assert.equal(p.viewingRecords.some(r=>r.houseId==='h1'),false);assert.deepEqual(p.viewingSegments.map(s=>s.fromHouseId+'>'+s.toHouseId),['h2>h3']);
});
test('checklist notes and excluded status persist and return to comparison without affecting ranking or AI evidence',()=>{
 const p=selectAll(project()),before=compare(p.houses,p.preference);const r=p.viewingRecords[0];
 updateViewingRecord(p,'h0',{viewingStatus:'excluded',fieldNotes:'虚构联系人 13800138000\n原始现场备注 <script>不可执行</script>',checklist:{...r.checklist,noise:'concern',fees:'confirmed'}});
 let raw;persistStore({setItem:(_,v)=>raw=v},[p],p.id);const loaded=decodeStore(raw).projects[0];
 assert.equal(loaded.viewingRecords[0].fieldNotes,r.fieldNotes);assert.deepEqual(compare(loaded.houses,loaded.preference),before);
 const evidence=JSON.stringify(createAiEvidence(loaded));for(const privateText of ['13800138000','原始现场备注','excluded','不可执行'])assert.equal(evidence.includes(privateText),false);
 const card=viewingSummary(loaded,loaded.houses[0]);assert.match(card,/看房：排除/);assert.match(card,/噪声：有疑问/);assert.match(card,/&lt;script&gt;/);assert.doesNotMatch(card,/<script>/);
});
test('invalid stored records and route data are rejected; interrupted segment queries can be retried',()=>{
 const p=selectAll(project());cacheAll(p);p.viewingSegments[0].result={status:'loading'};
 const loaded=restore(p);assert.equal(loaded.viewingSegments[0].result.status,'idle');
 for(const alter of [p=>p.viewingRecords[0].viewingStatus='scored',p=>p.viewingRecords[0].checklist.noise=true,p=>p.viewingRecords[0].fieldNotes='x'.repeat(2001),p=>p.viewingRecords.push({...p.viewingRecords[0]}),p=>p.viewingSegments[0].result={...route(),fareStatus:'complete',fareYuan:null}]){const bad=structuredClone(p);alter(bad);assert.throws(()=>restoreViewing(bad));}
});
test('selection notes status and rendering do not call the query function; only explicit route action queries adjacent pairs',async()=>{
 const p=selectAll(project());let calls=[];updateViewingRecord(p,'h0',{viewingStatus:'excluded'});viewingPage(p);assert.equal(calls.length,0);
 const result=await queryViewingSegments(p,async data=>{calls.push(data);return route();});
 assert.deepEqual(result,{queried:2,failed:0,discarded:0});assert.equal(calls[0].origin.poiId,p.houses[0].location.poiId);assert.equal(calls[0].destination.poiId,p.houses[1].location.poiId);
 await queryViewingSegments(p,async data=>{calls.push(data);return route();});assert.equal(calls.length,2);
 assert.match(viewingPage(p),/票价缺失（不按 0 元算）/);
});
test('segment failure retains notes and successful segments; retry queries only failed leg',async()=>{
 const p=selectAll(project());updateViewingRecord(p,'h0',{fieldNotes:'现场记录不丢'});let calls=0;
 const first=await queryViewingSegments(p,async()=>{calls++;if(calls===2)throw Error('接口超时');return route();});
 assert.equal(first.failed,1);assert.equal(p.viewingSegments[1].result.status,'error');assert.equal(p.viewingRecords[0].fieldNotes,'现场记录不丢');
 let retry=0;await queryViewingSegments(p,async()=>{retry++;return route();});assert.equal(retry,1);assert.equal(calls,2);
 await queryViewingSegments(p,async()=>{retry++;return route();},{onlyKey:'h0>h1',refresh:true});assert.equal(retry,2);
});
test('missing locations and no-route responses stay explicit and retain external-map fallback',async()=>{
 const p=selectAll(project());p.houses[0].location=null;let calls=0;
 const result=await queryViewingSegments(p,async()=>{calls++;return {status:'no_route',errorMessage:'暂无公交方案'};});
 assert.equal(calls,1);assert.equal(result.failed,2);assert.match(viewingPage(p),/地点未确认/);assert.match(viewingPage(p),/暂无公交方案/);
 assert.equal(viewingMapUrl(null),null);assert.match(viewingMapUrl(p.houses[1].location),/^https:\/\/uri\.amap\.com\/marker\?position=/);
});
test('stale in-flight segment result cannot attach to a changed location or viewing order',async()=>{
 const p=selectAll(project()),leg=viewingLegs(p)[0];let resolve;
 const pending=queryViewingSegments(p,()=>new Promise(r=>resolve=r),{onlyKey:leg.key});
 p.houses[0].location=place(9);pruneViewingSegments(p);resolve(route());
 const result=await pending;assert.equal(result.discarded,1);assert.equal(p.viewingSegments.length,0);
 assert.equal(storeViewingResult(p,leg,route()),false);
});
test('storage failure rolls back viewing record edits and leaves a visible error',()=>{
 const p=selectAll(project()),before=structuredClone(p.viewingRecords);let message='';
 const target={value:'未保存备注',dataset:{viewingField:'fieldNotes'},tagName:'TEXTAREA',closest:()=>({dataset:{viewingHouse:'h0'}}),matches:()=>true};
 handleViewingInput({target,type:'input'},p,{save:()=>{throw Error('存储已满');},render:()=>{},notice:m=>message=m});
 assert.deepEqual(p.viewingRecords,before);assert.equal(message,'存储已满');
});

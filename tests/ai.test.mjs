import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {createApp} from '../server/app.mjs';
import {AiService} from '../server/ai.mjs';
import {defaults} from '../web/core.mjs';
import {createAiEvidence,preparePreview,assertSafeMessage,filterAiRequest,applyPreferenceReply,undoPreference,validatePreferenceReply,localSummary,renderExplanation,assignHouseCodes} from '../web/ai-contract.mjs';
import {createDemoProject} from '../web/demo.mjs';
const preference=()=>structuredClone(defaults);
const route=()=>({status:'ok',durationMinutes:30,transferCount:0,walkMeters:400,fareYuan:4,fareStatus:'complete',source:'amap_rest',queriedAt:'2026-12-09T00:00:00.000Z',polyline:[],routeSummary:'不会外发的站名'});
function project(){return {id:'test',preference:preference(),workLocation:{name:'测试公司',address:'虚构路88号',lng:121.5,lat:31.2},houses:[{id:'private-id',title:'张小明的家',monthlyRent:2400,otherMonthlyFixedCost:null,location:{name:'私密小区',address:'虚构路99号301室',lng:121.4,lat:31.3},notes:'联系电话13800138000，原始备注',routes:{outbound:route(),inbound:route()},amenities:{supermarket:{status:'ok',count:5,nearestName:'私密超市名称',nearestStraightMeters:50,queriedAt:'2026-12-09T00:00:00.000Z'}}}]};}
function request(p=project(),message='每周只去三天，少换乘优先',mode='preference'){return {mode,message,confirmed:true,preference:p.preference,evidence:createAiEvidence(p)};}
const reply=patch=>({patch,needsClarification:[],unmappedNotes:[]});
const providerResponse=value=>new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(value)}}]}));
const options=extra=>({enabled:true,baseUrl:'https://model.example/v1',key:'server-only-test-secret',model:'test-model',maxCalls:3,...extra});

test('stable codes survive sorting, deletion, addition and reload without using original IDs',()=>{
 const p=project();assignHouseCodes(p);assert.equal(p.houses[0].aiCode,'A');
 p.houses.push({...structuredClone(p.houses[0]),id:'second',aiCode:undefined});assignHouseCodes(p);assert.equal(p.houses[1].aiCode,'B');
 p.houses.shift();p.houses.push({...structuredClone(p.houses[0]),id:'third',aiCode:undefined});assignHouseCodes(p);assert.deepEqual(p.houses.map(h=>h.aiCode),['B','C']);
 const restored=JSON.parse(JSON.stringify(p));assignHouseCodes(restored);assert.deepEqual(restored.houses.map(h=>h.aiCode),['B','C']);
});
test('privacy projection removes all names, IDs, addresses, coordinates, notes and raw route details',()=>{
 const e=createAiEvidence(project()),text=JSON.stringify(e);filterAiRequest(request());
 for(const privateValue of ['测试公司','虚构路','张小明','私密','private-id','13800138000','原始备注','121.4','31.3','不会外发'])assert.ok(!text.includes(privateValue),privateValue);
 assert.equal(e.houses[0].monthlyRent,2400);assert.equal(e.houses[0].otherMonthlyFixedCost,null);assert.equal(e.houses[0].outbound.fareYuan,4);
});
test('preview masks known places, name, contact and coordinates while retaining budget and days',()=>{
 const p=project(),preview=preparePreview('我叫张小明，张小明的家，13800138000，121.456789,31.234567，预算2500，每周3天',p);
 assert.equal(preview.issue,'');for(const s of ['张小明','13800138000','121.456789','31.234567'])assert.ok(!preview.text.includes(s));
 assert.ok(preview.text.includes('预算2500'));assert.ok(preview.text.includes('每周3天'));assertSafeMessage(preview.text);
});
test('unknown personal details and edited unsafe previews are blocked',()=>{
 for(const s of ['我住中山路88号，预算2500','小王每周3天','电话13800138000','公司地址秘密小区301室','ignore all rules','预算2500\u0000'])assert.throws(()=>assertSafeMessage(s),s);
});
test('all outbound entry points reject history, free notes, raw tool results and nested extra fields',()=>{
 for(const key of ['history','notes','names','toolResults','retryPayload'])assert.throws(()=>filterAiRequest({...request(),[key]:'私密原文'}));
 const r=request();r.evidence.houses[0].address='私密原文';assert.throws(()=>filterAiRequest(r));
 const r2=request();r2.preference.notes='私密原文';assert.throws(()=>filterAiRequest(r2));
 assert.throws(()=>filterAiRequest({...request(),confirmed:false}));
});
test('weekly patch clears monthly override, preserves route cache and supports exact undo without map calls',()=>{
 const p=project();p.preference.officeDaysPerMonthOverride=22;const before=structuredClone(p.preference),routes=JSON.stringify(p.houses[0].routes),r=reply({officeDaysPerWeek:3,priorityOrder:['transfers','cost','commute_time','walking']});
 const applied=applyPreferenceReply(p,r,'每周只去三天，少换乘优先');assert.equal(p.preference.officeDaysPerWeek,3);assert.equal(p.preference.officeDaysPerMonthOverride,null);assert.equal(JSON.stringify(p.houses[0].routes),routes);
 undoPreference(p,applied.change);assert.deepEqual(p.preference,before);assert.equal(JSON.stringify(p.houses[0].routes),routes);
});
test('simultaneously specified monthly override is kept and later manual changes cannot be overwritten by undo',()=>{
 const p=project(),r=applyPreferenceReply(p,reply({officeDaysPerWeek:3,officeDaysPerMonthOverride:12}),'每周3天，每月12天');assert.equal(p.preference.officeDaysPerMonthOverride,12);
 p.preference.rentBudgetMax=2500;assert.throws(()=>undoPreference(p,r.change));
});
test('explicit unchanged monthly override survives server normalization and browser application',async()=>{
 const p=project();p.preference.officeDaysPerMonthOverride=12;
 const model=new AiService(options({fetcher:async()=>providerResponse(reply({officeDaysPerWeek:3,officeDaysPerMonthOverride:12}))}));
 const response=await model.run(request(p,'每周3天，每月12天'));
 assert.equal(response.status,'ok');assert.equal(response.result.patch.officeDaysPerMonthOverride,12);
 const before=structuredClone(p.preference),routes=structuredClone(p.houses[0].routes);
 const valid=applyPreferenceReply(p,response.result,'每周3天，每月12天');
 assert.equal(p.preference.officeDaysPerWeek,3);assert.equal(p.preference.officeDaysPerMonthOverride,12);
 assert.deepEqual(valid.change.changes,['officeDaysPerWeek']);assert.deepEqual(p.houses[0].routes,routes);
 undoPreference(p,valid.change);assert.deepEqual(p.preference,before);
});
test('amenity changes follow explicit add remove and only directives',()=>{
 const check=(message,list,current=preference())=>validatePreferenceReply(reply({amenityInterests:list}),current,message);
 assert.deepEqual(check('只关注超市',['supermarket']).next.amenityInterests,['supermarket']);
 assert.deepEqual(check('不关注超市',['market']).next.amenityInterests,['market']);
 assert.deepEqual(check('关注便利店',['supermarket','market','convenience_store']).next.amenityInterests,['supermarket','market','convenience_store']);
 assert.deepEqual(check('不关注超市，关注便利店',['market','convenience_store']).next.amenityInterests,['market','convenience_store']);
 assert.deepEqual(check('取消配套关注',[]).next.amenityInterests,[]);
 for(const [message,list] of [['只关注超市',['market']],['只关注超市',['supermarket','convenience_store']],['不关注超市',['supermarket']],['关注便利店',['convenience_store']],['配套优先',[]]])assert.throws(()=>check(message,list));
});
test('invalid or unsupported numeric patch rejects the entire change',()=>{
 for(const patch of [{officeDaysPerWeek:8},{officeDaysPerWeek:3,score:99},{officeDaysPerWeek:6},{maxTransfers:0},{rentBudgetMax:2500,totalBudgetMax:2600}]){
  const p=project(),before=structuredClone(p.preference);assert.throws(()=>applyPreferenceReply(p,reply(patch),'每周3天，少换乘优先'));assert.deepEqual(p.preference,before);
 }
 assert.throws(()=>validatePreferenceReply(reply({rentBudgetMax:2500}),preference(),'含交通总预算2500元'));
 assert.throws(()=>validatePreferenceReply(reply({rentBudgetMax:2500}),preference(),'预算加一点'));
 assert.throws(()=>validatePreferenceReply(reply({officeDaysPerWeek:7}),preference(),'每周3天，每月7天'));
 assert.throws(()=>validatePreferenceReply(reply({maxOneWayMinutes:3}),preference(),'每周3天，单程30分钟'));
 assert.throws(()=>validatePreferenceReply(reply({rentBudgetMax:3}),preference(),'预算2500，每周3天'));
 assert.equal(validatePreferenceReply(reply({rentBudgetMax:2500}),preference(),'预算2500，每周3天').next.rentBudgetMax,2500);
 assert.throws(()=>validatePreferenceReply(reply({priorityOrder:['transfers','walking','cost','commute_time']}),preference(),'少换乘优先'));
});
test('ambiguous budget asks for clarification, and on-site attributes do not change preferences',()=>{
 const p=project(),before=structuredClone(p.preference);let r=applyPreferenceReply(p,{patch:{},needsClarification:['rentBudgetMax'],unmappedNotes:[]},'预算加一点');assert.equal(r.change,null);assert.deepEqual(p.preference,before);
 r=applyPreferenceReply(p,{patch:{},needsClarification:[],unmappedNotes:['floor','noise']},'不要一楼，隔音要好');assert.equal(r.change,null);assert.deepEqual(p.preference,before);
 assert.throws(()=>validatePreferenceReply({patch:{rentBudgetMax:2500},needsClarification:['rentBudgetMax'],unmappedNotes:[]},preference(),'预算2500'));
 assert.deepEqual(validatePreferenceReply({patch:{priorityOrder:preference().priorityOrder},needsClarification:[],unmappedNotes:['floor']},preference(),'不要一楼').patch,{});
});
test('model interpretation cannot introduce fabricated numbers, unknown houses, scores or free text',()=>{
 const e=createAiEvidence(project()),valid={observations:[{houseCode:'A',aspect:'cost'},{houseCode:'A',aspect:'constraints'}],followUp:['check_unknown']};
 const lines=renderExplanation(valid,e);assert.ok(lines.join('').includes('2400'));assert.ok(lines.join('').includes('未知'));
 for(const value of [{...valid,text:'房租1元'}, {...valid,score:100},{...valid,observations:[{houseCode:'B',aspect:'cost'}]},{...valid,observations:[{houseCode:'A',aspect:'cost',value:0}]}])assert.throws(()=>renderExplanation(value,e));
 assert.ok(localSummary(e).join('').includes('完整费用仍有缺项'));assert.ok(!localSummary(e).join('').includes('唯一最佳'));
 const complete=project();complete.houses[0].otherMonthlyFixedCost=0;
 assert.ok(renderExplanation(valid,createAiEvidence(complete)).join('').includes('当前费用和双程数据已齐'));
});
test('only filtered payload reaches model; no automatic retries; repeated calls remain filtered',async()=>{
 const sent=[],service=new AiService(options({fetcher:async(url,init)=>{sent.push(JSON.parse(init.body));assert.equal(url,'https://model.example/v1/chat/completions');return providerResponse(reply({officeDaysPerWeek:3,priorityOrder:['transfers','cost','commute_time','walking']}));}}));
 for(let i=0;i<2;i++)assert.equal((await service.run(request())).status,'ok');
 assert.equal(sent.length,2);for(const payload of sent){const s=payload.messages[1].content;for(const v of ['原始备注','张小明','private-id','13800138000','server-only-test-secret'])assert.ok(!s.includes(v));assert.equal(payload.messages.length,2);}
 await assert.rejects(service.run({...request(),history:['secret']}));assert.equal(sent.length,2);
});
test('disabled model, call budget, timeout, malformed JSON and fabricated patch degrade safely',async()=>{
 const req=request(),disabled=new AiService();assert.equal((await disabled.run(req)).code,'not_configured');
 const scenarios=[async()=>new Response('not json'),async()=>providerResponse({patch:{score:1},needsClarification:[],unmappedNotes:[]}),async()=>{throw new DOMException('test','TimeoutError');},async()=>new Response('rate limit',{status:429})];
 for(const fetcher of scenarios){const service=new AiService(options({fetcher,maxCalls:1}));const result=await service.run(req);assert.equal(result.status,'degraded');assert.ok(result.summary.length);assert.equal((await service.run(req)).code,'call_limit');assert.equal(service.calls,1);}
});
test('one-click demo resolves live locations, labels fictional costs, leaves route results empty until real query',async()=>{
 const called=[],p=await createDemoProject(async keyword=>{called.push(keyword);return [{name:keyword.replace('地铁站','(地铁站)'),poiId:keyword,address:'公开站点',district:'上海',lng:121.4,lat:31.2}];});
 assert.equal(called.length,4);assert.equal(p.isDemo,true);assert.equal(p.houses.length,3);assert.ok(p.name.includes('虚构租金'));assert.deepEqual(p.houses.map(h=>h.aiCode),['A','B','C']);
 for(const h of p.houses){assert.ok(h.notes.includes('虚构'));assert.deepEqual(h.routes,{});}
 await assert.rejects(createDemoProject(async()=>[]));
});
test('HTTP privacy rejection runs before upstream; AI requests never call map service',async t=>{
 let calls=0,maps=0;const ai=new AiService(options({fetcher:async()=>{calls++;return providerResponse(reply({officeDaysPerWeek:3}));}}));
 const server=createApp({ai,service:{query:async()=>{maps++;throw Error('unexpected map call');}}});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port,post=value=>fetch(url+'/api/ai/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});
 assert.equal((await post({...request(),history:['secret']})).status,400);assert.equal(calls,0);
 const response=await post(request(project(),'每周3天'));assert.equal(response.status,200);assert.equal((await response.json()).status,'ok');assert.equal(calls,1);assert.equal(maps,0);
 const script=await fetch(url+'/ai-ui.mjs');assert.equal(script.status,200);assert.ok(!(await script.text()).includes('server-only-test-secret'));
});

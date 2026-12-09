import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {BudgetLedger} from '../workers/budget.mjs';
import {createWorkerHandler} from '../workers/index.mjs';
import {readJsonBody} from '../server/request-body.mjs';
import {AiService} from '../server/ai.mjs';
import {defaults} from '../web/core.mjs';

class MemoryStorage{
 values=new Map();queue=Promise.resolve();
 async get(key){return structuredClone(this.values.get(key));}
 async put(key,value){this.values.set(key,structuredClone(value));}
 transaction(fn){const next=this.queue.then(()=>fn(this));this.queue=next.catch(()=>{});return next;}
}
function environment(extra={}){
 const env={PUBLIC_HOSTS:'api.example.com',ALLOWED_ORIGINS:'https://sizhou-123.github.io',RATE_SALT:'test-private-salt-'.repeat(4),AMAP_WEB_SERVICE_KEY:'secret-service-key',AMAP_JS_KEY:'public-browser-key',AMAP_JS_SECURITY_CODE:'secret-security-code',...extra};
 const storage=new MemoryStorage();let ledger=new BudgetLedger({storage},env);
 env.BUDGET={idFromName:name=>name,get:()=>({fetch:(url,init)=>ledger.fetch(new Request(url,init))})};
 return {env,storage,restart:()=>{ledger=new BudgetLedger({storage},env);}};
}
function request(path,body,extra={}){
 return new Request('https://api.example.com'+path,{method:body===undefined?'GET':'POST',headers:{Origin:'https://sizhou-123.github.io','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1',...extra},body:body===undefined?undefined:JSON.stringify(body)});
}
test('persistent daily budget survives instance recreation and concurrent reservations',async()=>{
 const {env,restart}=environment({AI_MAX_CALLS:'2'}),take=()=>env.BUDGET.get().fetch('https://budget.internal/',{method:'POST',body:JSON.stringify({kind:'ai'})});
 assert.equal((await take()).status,200);restart();
 const results=await Promise.all(Array.from({length:8},()=>take()));
 assert.equal(results.filter(r=>r.status===200).length,1);assert.equal(results.filter(r=>r.status===429).length,7);
});
test('rate limiting uses trusted IP, persists across instances, and never stores raw IP or input',async()=>{
 const {env,storage,restart}=environment({REQUESTS_PER_MINUTE:'1'});let calls=0;
 const run=createWorkerHandler({fetcher:async()=>{calls++;return Response.json({status:'1',pois:[]});}});
 assert.equal((await run(request('/api/map/search',{keyword:'上海'}),env)).status,200);restart();
 const limited=await run(request('/api/map/search',{keyword:'上海'},{'X-Forwarded-For':'198.51.100.2'}),env);
 assert.equal(limited.status,429);assert.ok(Number(limited.headers.get('Retry-After'))>=1);assert.equal(calls,1);
 assert.doesNotMatch(JSON.stringify([...storage.values]),/192\.0\.2\.1|上海|secret/);
});
test('Worker rejects untrusted origins and missing budget configuration before upstream calls',async()=>{
 const {env}=environment();let calls=0;const run=createWorkerHandler({fetcher:()=>{calls++;throw Error('must not call');}});
 assert.equal((await run(request('/api/map/search',{keyword:'上海'},{Origin:'https://evil.example'}),env)).status,403);
 assert.equal((await run(request('/api/map/search',{keyword:'上海'}),{...env,BUDGET:null})).status,503);
 assert.equal((await run(request('/api/map/search',{keyword:'上海'}),{...env,RATE_SALT:''})).status,503);assert.equal(calls,0);
 const preflight=await run(new Request('https://api.example.com/api/map/search',{method:'OPTIONS',headers:{Origin:'https://sizhou-123.github.io'}}),env);
 assert.equal(preflight.status,204);assert.equal(preflight.headers.get('Access-Control-Allow-Origin'),'https://sizhou-123.github.io');
});
test('Worker applies the shared transit normalization and fails closed on exhausted map budget',async()=>{
 const fixture=JSON.parse(await readFile(new URL('./fixtures/amap-outbound.json',import.meta.url),'utf8')),{env}=environment({MAP_MAX_CALLS:'1'});
 let calls=0;const run=createWorkerHandler({fetcher:async()=>{calls++;return Response.json(fixture);}}),body={origin:{poiId:'a',lng:121.4,lat:31.2},destination:{poiId:'b',lng:121.5,lat:31.3}};
 const first=await run(request('/api/map/route',body),env),data=await first.json();
 assert.equal(first.status,200);assert.equal(data.fareYuan,5);assert.equal(data.transferCount,1);assert.doesNotMatch(JSON.stringify(data),/secret/);
 const second=await run(request('/api/map/route',body),env);assert.equal(second.status,429);assert.match((await second.json()).error,/今日测试额度/);assert.equal(calls,1);
});
test('Worker AI privacy rejection occurs before model budget or outbound call',async()=>{
 const {env,storage}=environment({AI_ENABLED:'true',AI_BASE_URL:'https://model.example/v1',AI_API_KEY:'secret-model-key',AI_MODEL:'test'});
 let calls=0;const run=createWorkerHandler({fetcher:()=>{calls++;throw Error('must not call');}});
 const response=await run(request('/api/ai/analyze',{mode:'preference',message:'我叫张三，手机号13800138000',confirmed:true,preference:structuredClone(defaults),evidence:{}}),env);
 assert.equal(response.status,400);assert.equal(calls,0);assert.equal((await storage.get('counters')).ai,0);
 assert.doesNotMatch(await response.text(),/张三|13800138000|secret-model-key/);
});
test('shared body parser enforces byte limits and rejects invalid UTF-8',async()=>{
 await assert.rejects(readJsonBody([new Uint8Array(12001)]),/请求过大/);
 await assert.rejects(readJsonBody([new Uint8Array([0xff])]),SyntaxError);
});
test('AI process budget cannot be bypassed by concurrent requests awaiting a budget hook',async()=>{
 const service=new AiService({enabled:true,baseUrl:'https://model.example/v1',key:'test',model:'test',maxCalls:1,beforeCall:async()=>new Promise(resolve=>setTimeout(resolve,10)),fetcher:async()=>Response.json({}, {status:503})});
 const evidence={};
 // Obtain a valid privacy-projected request from the demo-free empty project schema.
 const {createAiEvidence}=await import('../web/ai-contract.mjs');
 const p={preference:structuredClone(defaults),houses:[],viewingRecords:[],viewingOrder:[]};
 Object.assign(evidence,createAiEvidence(p));
 const input={mode:'preference',message:'预算3000元以内',confirmed:true,preference:p.preference,evidence};
 const results=await Promise.all([service.run(input),service.run(input)]);
 assert.equal(service.calls,1);assert.equal(results.filter(r=>r.code==='call_limit').length,1);
});

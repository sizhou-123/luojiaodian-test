import test from 'node:test';import assert from 'node:assert/strict';import {once} from 'node:events';import {readFile} from 'node:fs/promises';import {createApp} from '../server/app.mjs';import {MapService} from '../server/amap.mjs';
const sample=JSON.parse(await readFile(new URL('./fixtures/amap-outbound.json',import.meta.url),'utf8'));
const a={poiId:'station-a',lng:121.436603,lat:31.195514},b={poiId:'station-b',lng:121.502129,lat:31.238259};
async function start(t,options={}){const server=createApp(options);server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());return 'http://127.0.0.1:'+server.address().port;}
const post=(url,path,value,extra={})=>fetch(url+path,{method:'POST',headers:{'Content-Type':'application/json',...extra},body:JSON.stringify(value)});
test('HTTP validates locations, normalizes live fixture, caches and isolates credentials',async t=>{
 let calls=0;const service=new MapService({key:'secret-service-key',interval:0,fetcher:async()=>{calls++;return {ok:true,json:async()=>sample};}});
 const url=await start(t,{key:'secret-service-key',jsKey:'public-browser-id',securityCode:'secret-security-code',service});
 assert.equal((await post(url,'/api/map/route',{origin:{lng:1,lat:2},destination:b})).status,400);assert.equal(calls,0);
 for(let i=0;i<2;i++){const r=await post(url,'/api/map/route',{origin:a,destination:b});const result=await r.json();assert.equal(result.fareYuan,5);assert.equal(result.transferCount,1);assert.ok(!JSON.stringify(result).includes('secret'));}assert.equal(calls,1);
 const config=await(await fetch(url+'/api/map-config')).json();assert.deepEqual(config,{key:'public-browser-id'});
 assert.equal((await fetch(url+'/.env.local')).status,404);assert.equal((await fetch(url+'/server/index.mjs')).status,404);
 assert.equal((await post(url,'/api/map/search',{keyword:'上海'},{Origin:'https://unapproved.example'})).status,403);
 assert.equal((await post(url,'/api/map/search',null)).status,400);
});
test('HTTP request rate limiting runs before upstream calls',async t=>{const url=await start(t,{rateLimit:1});assert.equal((await post(url,'/api/map/route',{})).status,400);const r=await post(url,'/api/map/route',{});assert.equal(r.status,429);assert.equal(r.headers.get('retry-after'),'60');});
test('convenience POI uses verified numeric category rather than slash-containing Chinese name',async t=>{
 const fixture=JSON.parse(await readFile(new URL('./fixtures/amap-convenience.json',import.meta.url),'utf8'));
 let params;const service={query:async(_,p)=>{params=p;return {count:fixture.count,pois:fixture.examples};}};
 const url=await start(t,{service}),r=await post(url,'/api/map/amenity',{location:a,category:'convenience_store'}),data=await r.json();
 assert.equal(params.types,'060200');assert.ok(!Object.hasOwn(params,'keywords'));assert.equal(data.count,69);assert.equal(data.nearestName,'7-ELEVEn(世纪汇广场店)');assert.equal(data.filterVersion,3);
});

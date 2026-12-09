import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {createApp} from '../server/app.mjs';

async function start(t,options={}){
 const server=createApp(options);server.listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>server.close());return server.address().port;
}
async function raw(port,path,parts=[]){
 return new Promise((resolve,reject)=>{
  const request=http.request({hostname:'127.0.0.1',port,path,method:parts.length?'POST':'GET',headers:{'Content-Type':'application/json'}},response=>{
   const chunks=[];response.on('data',x=>chunks.push(x));response.on('end',()=>resolve({status:response.statusCode,body:Buffer.concat(chunks).toString()}));
  });request.on('error',reject);
  (async()=>{for(const part of parts){request.write(part);await delay(15);}request.end();})().catch(reject);
 });
}
test('Chinese request data survives a UTF-8 character split across network chunks',async t=>{
 let keyword;
 const port=await start(t,{service:{query:async(_,params)=>{keyword=params.keywords;return {pois:[]};}}});
 const body=Buffer.from(JSON.stringify({keyword:'人民广场'})),at=body.indexOf(Buffer.from('人'))+1;
 const result=await raw(port,'/api/map/search',[body.subarray(0,at),body.subarray(at)]);
 assert.equal(result.status,200);assert.equal(keyword,'人民广场');
});
test('malformed request target returns an error while the service stays available',async t=>{
 const port=await start(t),result=await raw(port,'//[');
 assert.equal(result.status,400);assert.equal((await raw(port,'/api/health')).status,200);
});

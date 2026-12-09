import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import http from 'node:http';
import {createApp} from '../server/app.mjs';
import {runtimeConfig} from '../server/runtime-config.mjs';
const publicHost='luojiaodian-test-api.onrender.com',origin='https://sizhou-123.github.io';
async function start(t){const server=createApp({allowedHosts:[publicHost],origins:[origin]});server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());return server.address().port;}
function request(port,headers={},method='GET',path='/api/health'){return new Promise((resolve,reject)=>{const req=http.request({hostname:'127.0.0.1',port,path,method,headers:{Host:publicHost,...headers}},res=>{let body='';res.on('data',chunk=>body+=chunk);res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body}));});req.on('error',reject);req.end();});}
test('deployment defaults remain local and public listening requires an explicit exact host',()=>{
 assert.equal(runtimeConfig({}).host,'127.0.0.1');assert.throws(()=>runtimeConfig({HOST:'0.0.0.0'}));
 const c=runtimeConfig({HOST:'0.0.0.0',RENDER_EXTERNAL_HOSTNAME:publicHost,ALLOWED_ORIGINS:origin,PORT:'10000'});
 assert.deepEqual(c.allowedHosts,[publicHost]);assert.equal(c.port,10000);assert.equal(c.host,'0.0.0.0');
 for(const env of [{PUBLIC_HOSTS:'*'},{PUBLIC_HOSTS:'https://bad.example'},{ALLOWED_ORIGINS:origin+'/project/'},{ALLOWED_ORIGINS:'*'},{REQUESTS_PER_MINUTE:'0'},{HOST:'::'}])assert.throws(()=>runtimeConfig(env));
});
test('public host and Pages CORS work without accepting spoofed host or origins',async t=>{
 const port=await start(t);const health=await request(port,{Origin:origin});assert.equal(health.status,200);assert.equal(health.headers['access-control-allow-origin'],origin);
 assert.deepEqual(Object.keys(JSON.parse(health.body)).sort(),['aiConfigured','mapConfigured','mapDisplayReady']);
 const preflight=await request(port,{Origin:origin,'Access-Control-Request-Method':'POST'},'OPTIONS','/api/map/search');assert.equal(preflight.status,204);
 for(const headers of [{Host:'bad.example'},{Host:'bad.'+publicHost},{Host:'bad@'+publicHost},{Origin:'https://bad.example'},{Host:'bad.example','X-Forwarded-Host':publicHost}])assert.equal((await request(port,headers)).status,403);
 assert.equal((await request(port,{Host:publicHost.toUpperCase()})).status,200);
});
test('public backend serves only whitelisted modules and never environment or server source files',async t=>{
 const port=await start(t);
 for(const path of ['/viewing.mjs','/viewing-ui.mjs'])assert.equal((await request(port,{},'GET',path)).status,200);
 for(const path of ['/.env.local','/server/index.mjs','/runtime-config.mjs','/../.env.local'])assert.equal((await request(port,{},'GET',path)).status,404);
});

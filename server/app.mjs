import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createMapProxy} from './map-proxy.mjs';
import {MapService} from './amap.mjs';
import {validHostname} from './runtime-config.mjs';
import {AiService} from './ai.mjs';
import {routeApi} from './api.mjs';
import {readJsonBody} from './request-body.mjs';

const files={'/':'index.html','/index.html':'index.html','/app.mjs':'app.mjs','/core.mjs':'core.mjs','/storage.mjs':'storage.mjs','/config.mjs':'config.mjs','/map.mjs':'map.mjs','/ai-contract.mjs':'ai-contract.mjs','/ai-ui.mjs':'ai-ui.mjs','/demo.mjs':'demo.mjs','/viewing.mjs':'viewing.mjs','/viewing-ui.mjs':'viewing-ui.mjs','/style.css':'style.css'};
function send(res,code,data){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
export function createApp({port=4173,key='',jsKey='',securityCode='',maxCalls=100,origins=[],allowedHosts=[],rateLimit=30,service,proxyFetcher,ai,aiOptions}={}){
 const maps=service??new MapService({key,maxCalls});
 const model=ai??new AiService(aiOptions);
 const proxy=createMapProxy({key:jsKey,security:securityCode,fetcher:proxyFetcher});
 const allowed=new Set([`http://127.0.0.1:${port}`,`http://localhost:${port}`,...origins]);
 if(allowedHosts.some(host=>!validHostname(host)))throw Error('主机白名单无效');
 const hosts=new Set(['127.0.0.1','localhost',...allowedHosts]);
 const rates=new Map(),root=fileURLToPath(new URL('../web/',import.meta.url));
 const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');
  // Domain whitelist checks need the origin only; never send the page path or hash.
  res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
  const host=req.headers.host?.match(/^([a-zA-Z0-9.-]+)(?::\d{1,5})?$/)?.[1]?.toLowerCase();if(!hosts.has(host))return send(res,403,{error:'主机来源无效'});
  const origin=req.headers.origin;
  if(origin&&!allowed.has(origin))return send(res,403,{error:'来源未获允许'});
  if(origin){res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');}
  if(req.method==='OPTIONS'){res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type');res.writeHead(204);return res.end();}
   let path='';
  try{
    path=new URL(req.url,'http://localhost').pathname;
   if(path==='/api/health'&&req.method==='GET')return send(res,200,{mapConfigured:!!key,aiConfigured:model.configured,mapDisplayReady:!!(jsKey&&securityCode)});
   if(path==='/api/map-config'&&req.method==='GET')return send(res,200,{key:jsKey||null});
   if(path.startsWith('/api/map/')||path.startsWith('/api/ai/')||path.startsWith('/_AMapService/')){
    const now=Date.now();for(const[k,v]of rates)if(now-v.start>60000)rates.delete(k);
    const ip=req.socket.remoteAddress,entry=rates.get(ip)||{start:now,count:0};entry.count++;rates.set(ip,entry);
    if(entry.count>rateLimit){res.setHeader('Retry-After','60');return send(res,429,{error:'操作太频繁，请稍后再试'});}
    if(path.startsWith('/_AMapService/'))return await proxy(req,res);
    if(req.method!=='POST')return send(res,405,{error:'请使用 POST'});
    if(!String(req.headers['content-type']).startsWith('application/json'))return send(res,415,{error:'需要 JSON 请求'});
    const b=await readJsonBody(req),result=await routeApi(path,b,{maps,model});
    return send(res,result.status,result.data);
   }
   if(!Object.hasOwn(files,path)||req.method!=='GET')return send(res,404,{error:'页面不存在'});
   const file=files[path];res.setHeader('Cache-Control','no-cache');res.setHeader('Content-Type',file.endsWith('.mjs')?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8');
   res.end(await readFile(root+file));
  }catch(error){send(res,400,{error:error instanceof SyntaxError?'请求格式错误':path.startsWith('/api/map/')||path.startsWith('/api/ai/')?error.message:'服务暂不可用'});}
 });
 return server;
}

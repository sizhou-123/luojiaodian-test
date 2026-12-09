import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {createMapProxy} from './map-proxy.mjs';
import {MapService,normalizeTransit} from './amap.mjs';
import {validHostname} from './runtime-config.mjs';
import {AiService} from './ai.mjs';
import categoryConfig from './poi-categories.json' with {type:'json'};

const files={'/':'index.html','/index.html':'index.html','/app.mjs':'app.mjs','/core.mjs':'core.mjs','/storage.mjs':'storage.mjs','/config.mjs':'config.mjs','/map.mjs':'map.mjs','/ai-contract.mjs':'ai-contract.mjs','/ai-ui.mjs':'ai-ui.mjs','/demo.mjs':'demo.mjs','/viewing.mjs':'viewing.mjs','/viewing-ui.mjs':'viewing-ui.mjs','/style.css':'style.css'};
const publicPoi=p=>({poiId:p.id,name:p.name,address:typeof p.address==='string'?p.address:'',district:p.adname??'',lng:Number(p.location?.split(',')[0]),lat:Number(p.location?.split(',')[1])});
const validLocation=x=>x&&typeof x.poiId==='string'&&x.poiId.length>0&&x.poiId.length<=100&&Number.isFinite(x.lng)&&Number.isFinite(x.lat)&&x.lng>=120&&x.lng<=123&&x.lat>=30&&x.lat<=32;
function send(res,code,data){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));}
async function parseBody(req){
 let text='';
 for await(const chunk of req){text+=chunk;if(Buffer.byteLength(text)>12000)throw Error('请求过大');}
 const value=JSON.parse(text||'{}');if(!value||Array.isArray(value)||typeof value!=='object')throw Error('请求应为 JSON 对象');return value;
}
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
  const path=new URL(req.url,'http://localhost').pathname;
  try{
   if(path==='/api/health'&&req.method==='GET')return send(res,200,{mapConfigured:!!key,aiConfigured:model.configured,mapDisplayReady:!!(jsKey&&securityCode)});
   if(path==='/api/map-config'&&req.method==='GET')return send(res,200,{key:jsKey||null});
   if(path.startsWith('/api/map/')||path.startsWith('/api/ai/')||path.startsWith('/_AMapService/')){
    const now=Date.now();for(const[k,v]of rates)if(now-v.start>60000)rates.delete(k);
    const ip=req.socket.remoteAddress,entry=rates.get(ip)||{start:now,count:0};entry.count++;rates.set(ip,entry);
    if(entry.count>rateLimit){res.setHeader('Retry-After','60');return send(res,429,{error:'操作太频繁，请稍后再试'});}
    if(path.startsWith('/_AMapService/'))return await proxy(req,res);
    if(req.method!=='POST')return send(res,405,{error:'请使用 POST'});
    if(!String(req.headers['content-type']).startsWith('application/json'))return send(res,415,{error:'需要 JSON 请求'});
    const b=await parseBody(req);
    if(path==='/api/ai/analyze')return send(res,200,await model.run(b));
    if(path==='/api/map/search'){
     if(typeof b.keyword!=='string'||b.keyword.trim().length<2||b.keyword.length>80)return send(res,400,{error:'请输入 2–80 字的地点名称'});
     const data=await maps.query('/v3/place/text',{keywords:b.keyword.trim(),city:'上海',citylimit:'true',offset:'10',extensions:'base'});
     return send(res,200,{pois:(data.pois??[]).map(publicPoi).filter(validLocation)});
    }
    if(path==='/api/map/route'){
     if(!validLocation(b.origin)||!validLocation(b.destination))return send(res,400,{error:'请先确认上海的起终点'});
     const coordinates=l=>`${l.lng.toFixed(6)},${l.lat.toFixed(6)}`;
     const data=await maps.query('/v3/direction/transit/integrated',{origin:coordinates(b.origin),destination:coordinates(b.destination),city:'上海',cityd:'上海',strategy:'0',extensions:'all'});
     return send(res,200,normalizeTransit(data));
    }
    if(path==='/api/map/amenity'){
     // Codes verified from the official reference and real responses; configurable for updates.
     const types=categoryConfig.types;
     if(!validLocation(b.location)||!Object.hasOwn(types,b.category))return send(res,400,{error:'地点或配套类别无效'});
     const data=await maps.query('/v3/place/around',{location:`${b.location.lng.toFixed(6)},${b.location.lat.toFixed(6)}`,types:types[b.category],radius:'1000',offset:'25',sortrule:'distance',extensions:'base'});
     const p=data.pois?.[0],count=Number(data.count);
     return send(res,200,{status:'ok',filterVersion:3,category:b.category,radiusMeters:1000,count:Number.isFinite(count)&&count>=0?count:null,nearestName:p?.name??null,nearestType:p?.type??null,nearestStraightMeters:p&&p.distance!==''&&p.distance!==null&&Number.isFinite(Number(p.distance))&&Number(p.distance)>=0?Number(p.distance):null,queriedAt:new Date().toISOString()});
    }
    return send(res,404,{error:'接口不存在'});
   }
   if(!Object.hasOwn(files,path)||req.method!=='GET')return send(res,404,{error:'页面不存在'});
   const file=files[path];res.setHeader('Cache-Control','no-cache');res.setHeader('Content-Type',file.endsWith('.mjs')?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/html; charset=utf-8');
   res.end(await readFile(root+file));
  }catch(error){send(res,400,{error:error instanceof SyntaxError?'请求格式错误':path.startsWith('/api/map/')||path.startsWith('/api/ai/')?error.message:'服务暂不可用'});}
 });
 return server;
}

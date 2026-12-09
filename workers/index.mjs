import {AiService} from '../server/ai.mjs';
import {MapService} from '../server/amap.mjs';
import {apiPaths,routeApi} from '../server/api.mjs';
import {readJsonBody} from '../server/request-body.mjs';
import {proxyTarget,mapProxyResponse} from '../server/map-proxy.mjs';
import {validHostname} from '../server/runtime-config.mjs';
import {integer} from './budget.mjs';
export {BudgetLedger} from './budget.mjs';

class BudgetError extends Error{
 constructor(status,data){super(data.error||'云端限额暂不可用');this.status=status;this.retryAfter=data.retryAfter;}
}
async function fingerprint(ip,salt){
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(salt),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signature=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(ip));
 return [...new Uint8Array(signature)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
export function createWorkerHandler({fetcher=(...args)=>fetch(...args)}={}){
 return async(request,env)=>{
  const headers=new Headers({'X-Content-Type-Options':'nosniff','Referrer-Policy':'strict-origin-when-cross-origin','Cache-Control':'no-store'});
  const reply=(status,data)=>Response.json(data,{status,headers});
  let phase='configuration';
  try{
   const url=new URL(request.url),hosts=(env.PUBLIC_HOSTS||'').split(',').filter(Boolean);
   if(!hosts.length||hosts.some(h=>!validHostname(h))||!hosts.includes(url.hostname))return reply(403,{error:'主机来源无效'});
   const origin=request.headers.get('Origin'),allowed=(env.ALLOWED_ORIGINS||'').split(',').filter(Boolean);
   if(origin&&!allowed.includes(origin))return reply(403,{error:'来源未获允许'});
   if(origin){headers.set('Access-Control-Allow-Origin',origin);headers.set('Vary','Origin');}
   if(request.method==='OPTIONS'){
    headers.set('Access-Control-Allow-Methods','GET, POST, OPTIONS');headers.set('Access-Control-Allow-Headers','Content-Type');return new Response(null,{status:204,headers});
   }
   const path=url.pathname;
   if(path==='/api/health'&&request.method==='GET')return reply(200,{mapConfigured:!!env.AMAP_WEB_SERVICE_KEY,aiConfigured:env.AI_ENABLED==='true'&&!!(env.AI_BASE_URL&&env.AI_API_KEY&&env.AI_MODEL),mapDisplayReady:!!(env.AMAP_JS_KEY&&env.AMAP_JS_SECURITY_CODE),deployment:'cloudflare_workers'});
   if(path==='/api/map-config'&&request.method==='GET')return reply(200,{key:env.AMAP_JS_KEY||null});
   const proxy=path.startsWith('/_AMapService/');
   if(!proxy&&!apiPaths.has(path))return reply(404,{error:'接口不存在'});
   if(request.method!==(proxy?'GET':'POST'))return reply(405,{error:proxy?'请使用 GET':'请使用 POST'});
   if(!proxy&&!request.headers.get('Content-Type')?.startsWith('application/json'))return reply(415,{error:'需要 JSON 请求'});
   // Cloudflare supplies this header. User-provided X-Forwarded-For is deliberately ignored.
   const ip=request.headers.get('CF-Connecting-IP');
   if(!ip||!env.RATE_SALT||env.RATE_SALT.length<32||!env.BUDGET)return reply(503,{error:'云端限流尚未配置'});
   phase='client_hash';
   const client=await fingerprint(ip,env.RATE_SALT);phase='budget_binding';
   const ledger=env.BUDGET.get(env.BUDGET.idFromName('public-test-budget-v1'));
   const take=async kind=>{
    let response;try{response=await ledger.fetch('https://budget.internal/',{method:'POST',body:JSON.stringify({kind,client:kind==='request'?client:undefined})});}catch{throw new BudgetError(503,{error:'云端限额暂不可用，请稍后重试'});}
    const data=await response.json();if(!response.ok)throw new BudgetError(response.status,data);
    if(data.wait)await new Promise(resolve=>setTimeout(resolve,data.wait));
   };
   phase='request_budget';await take('request');
   if(proxy){
    proxyTarget(request.url,env.AMAP_JS_KEY,env.AMAP_JS_SECURITY_CODE);await take('proxy');
    const response=await mapProxyResponse(request.url,{key:env.AMAP_JS_KEY,security:env.AMAP_JS_SECURITY_CODE,fetcher});
    for(const [key,value]of response.headers)headers.set(key,value);
    return new Response(response.body,{status:response.status,headers});
   }
   phase='request_body';const body=await readJsonBody(request.body??[]);
   // Services belong to this request: no shared promises or queues across Worker requests.
   phase='service_config';const maps=new MapService({key:env.AMAP_WEB_SERVICE_KEY,maxCalls:integer(env.MAP_MAX_CALLS,100,1000),interval:0,fetcher,beforeCall:()=>take('map')});
   const model=new AiService({enabled:env.AI_ENABLED==='true',baseUrl:env.AI_BASE_URL||'',key:env.AI_API_KEY||'',model:env.AI_MODEL||'',maxCalls:integer(env.AI_MAX_CALLS,30,1000),timeout:integer(env.AI_TIMEOUT_MS,25000,60000),fetcher,beforeCall:()=>take('ai')});
   phase='api';const result=await routeApi(path,body,{maps,model});return reply(result.status,result.data);
  }catch(error){
   if(error instanceof BudgetError){if(error.retryAfter)headers.set('Retry-After',String(Math.max(1,Math.ceil(error.retryAfter))));return reply(error.status,{error:error.message});}
   console.warn(JSON.stringify({event:'request_rejected',phase,type:error.name,code:error.message?.startsWith('高德')?'map_upstream':'invalid_request'}));
   if(phase==='api'&&/^高德(?:查询失败或超时|访问|凭据)/.test(error.message??''))return reply(502,{error:error.message});
   return reply(400,{error:error instanceof SyntaxError?'请求格式错误':'请求无效或服务暂不可用，请检查输入并稍后重试'});
  }
 };
}
export default {fetch:createWorkerHandler()};

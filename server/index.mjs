import {createApp} from './app.mjs';
import {runtimeConfig} from './runtime-config.mjs';
const {host,...config}=runtimeConfig();
export const server=createApp({...config,key:process.env.AMAP_WEB_SERVICE_KEY,jsKey:process.env.AMAP_JS_KEY,securityCode:process.env.AMAP_JS_SECURITY_CODE,aiOptions:{enabled:process.env.AI_ENABLED==='true',baseUrl:process.env.AI_BASE_URL||'',key:process.env.AI_API_KEY||'',model:process.env.AI_MODEL||'',maxCalls:Number(process.env.AI_MAX_CALLS||30),timeout:Number(process.env.AI_TIMEOUT_MS||25000)}});
server.listen(config.port,host,()=>console.log(`落脚点已监听 ${host}:${config.port}；单次进程最多 ${config.maxCalls} 次地图调用`));

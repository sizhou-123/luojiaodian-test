export function runtimeConfig(env=process.env){
 const port=Number(env.PORT||4173),maxCalls=Number(env.MAP_MAX_CALLS||100),rateLimit=Number(env.REQUESTS_PER_MINUTE||30),host=env.HOST||'127.0.0.1';
 if(!Number.isInteger(port)||port<1||port>65535||!Number.isInteger(maxCalls)||maxCalls<1||!Number.isInteger(rateLimit)||rateLimit<1||rateLimit>1000)throw Error('端口、限流或调用预算配置无效');
 if(!['127.0.0.1','0.0.0.0'].includes(host))throw Error('HOST 仅支持本机或部署监听地址');
 const allowedHosts=[...(env.PUBLIC_HOSTS||'').split(','),env.RENDER_EXTERNAL_HOSTNAME||''].map(s=>s.trim().toLowerCase()).filter(Boolean);
 if(allowedHosts.some(s=>!validHostname(s)))throw Error('公网主机白名单无效，不允许通配符或 URL');
 if(host==='0.0.0.0'&&!allowedHosts.length)throw Error('公网监听前必须配置 PUBLIC_HOSTS 或平台分配的主机名');
 const origins=(env.ALLOWED_ORIGINS||'').split(',').map(s=>s.trim()).filter(Boolean);
 for(const origin of origins){const u=new URL(origin);if(u.origin!==origin||u.protocol!=='https:'&&!(u.protocol==='http:'&&['127.0.0.1','localhost'].includes(u.hostname)))throw Error('跨域白名单必须填写完整 HTTPS 来源，不含路径或通配符');}
 return {host,port,maxCalls,rateLimit,allowedHosts,origins};
}
export const validHostname=s=>typeof s==='string'&&s.length<=253&&/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(s)&&!s.includes('..');

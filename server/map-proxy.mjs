// Fixed upstream hosts; browser key only; security code injected exclusively here.
export function proxyTarget(rawUrl,key,security){
 const u=new URL(rawUrl,'http://localhost');const path=u.pathname.slice('/_AMapService'.length);
 if(!/^\/v[345]\/[a-zA-Z0-9/_-]+$/.test(path)||path.includes('..'))throw Error('地图代理路径无效');
 if(!key||!security)throw Error('地图展示未配置');
 if(u.searchParams.has('key')&&u.searchParams.get('key')!==key)throw Error('地图标识不匹配');
 u.searchParams.set('key',key);u.searchParams.set('jscode',security);
 return (path==='/v4/map/styles'?'https://webapi.amap.com':'https://restapi.amap.com')+path+'?'+u.searchParams;
}
export function createMapProxy({key,security,fetcher=fetch,maxCalls=200}){
 let calls=0;
 return async(req,res)=>{
  if(req.method!=='GET'){res.writeHead(405);return res.end();}
  if(++calls>maxCalls){res.writeHead(429);return res.end('地图加载预算已用完');}
   const response=await mapProxyResponse(req.url,{key,security,fetcher});
   res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 };
}
export async function mapProxyResponse(rawUrl,{key,security,fetcher=fetch}){
 try{
  const url=proxyTarget(rawUrl,key,security),r=await fetcher(url,{redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!r.ok)throw Error();const bytes=Buffer.from(await r.arrayBuffer());if(bytes.length>5e6)throw Error();
  if(bytes.includes(Buffer.from(security)))throw Error();
  return new Response(bytes,{headers:{'Content-Type':r.headers.get('content-type')||'application/json','Cache-Control':'no-store'}});
 }catch{return Response.json({error:'地图代理暂不可用'},{status:502});}
}

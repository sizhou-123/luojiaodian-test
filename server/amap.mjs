const num=v=>(typeof v==='number'||typeof v==='string'&&v.trim()!=='')&&Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null;
export function normalizeTransit(data){
 const t=data.route?.transits?.[0];if(!t)return {status:'no_route',errorMessage:'暂无可用公交方案，请核对地点，近距离可考虑步行。'};
 const segments=Array.isArray(t.segments)?t.segments:null;
 const hasRail=s=>!!(typeof s.railway?.id==='string'&&s.railway.id||typeof s.railway?.name==='string'&&s.railway.name||num(s.railway?.distance)>0);
 const rail=segments?.some(hasRail);
 const rides=segments?segments.filter(s=>s.bus?.buslines?.length||hasRail(s)):null;
 const pureWalk=segments?.length>0&&rides?.length===0&&segments.every(s=>s.walking?.steps?.length&&!(num(s.taxi?.distance)>0));
 const rawFare=num(t.cost),fare=pureWalk?0:rawFare>0?rawFare:null;
 const seconds=num(t.duration);if(seconds===null)return {status:'error',errorMessage:'路线缺少耗时，不能用于比较'};
 const polylines=[];
 for(const s of segments??[]){for(const step of s.walking?.steps??[])if(typeof step.polyline==='string')polylines.push(step.polyline);const bus=s.bus?.buslines?.[0];if(typeof bus?.polyline==='string')polylines.push(bus.polyline);}
 return {status:'ok',durationMinutes:seconds/60,transferCount:rides&&(rides.length>0||pureWalk)&&!rail?Math.max(0,rides.length-1):null,walkMeters:num(t.walking_distance),fareYuan:fare,fareStatus:fare===null?'missing':'complete',mode:pureWalk?'walking':'transit',routeSummary:(segments??[]).flatMap(s=>s.bus?.buslines?.[0]?.name?[s.bus.buslines[0].name]:[]).join(' → ')||'步行或其他公共交通',polyline:polylines,source:'amap_rest',queriedAt:new Date().toISOString(),alternativeCount:data.route.transits.length};
}
export class MapService{
  constructor({key,fetcher=fetch,maxCalls=100,interval=400,ttl=300000,beforeCall=async()=>{}}){Object.assign(this,{key,fetcher,maxCalls,interval,ttl,beforeCall});this.calls=0;this.cache=new Map();this.queue=Promise.resolve();}
 async query(path,params){
  const token=path+'?'+new URLSearchParams(params),cached=this.cache.get(token);if(cached&&cached.expires>Date.now())return cached.data;
  const task=this.queue.then(async()=>{
   const hit=this.cache.get(token);if(hit&&hit.expires>Date.now())return hit.data;
    if(!this.key)throw Error('地图服务尚未配置');if(this.blockedReason)throw Error(this.blockedReason);if(this.cooldownUntil>Date.now())throw Error('高德访问过于频繁，请一分钟后再试');if(this.calls>=this.maxCalls)throw Error('本次服务运行的调用预算已用完');await this.beforeCall();this.calls++;
   let safeError='高德查询失败或超时，请稍后重试';
   try{const r=await this.fetcher('https://restapi.amap.com'+token+'&key='+encodeURIComponent(this.key),{signal:AbortSignal.timeout(12000),redirect:'error'});if(!r.ok)throw Error();const data=await r.json();if(data.status!=='1'){
     if(data.infocode==='10003'||data.infocode==='10010'){safeError='高德访问额度或 IP 访问已超限，服务已暂停新查询，请检查控制台；已保存数据仍可使用';this.blockedReason=safeError;}
     else if(data.infocode==='10004'){safeError='高德访问过于频繁，请一分钟后再试';this.cooldownUntil=Date.now()+60000;}
     else if(data.infocode==='10001'||data.infocode==='10002'||data.infocode==='10009')safeError='地图凭据或服务权限配置异常，请检查服务端配置';
     throw Error();
    }if(this.cache.size>=300)this.cache.delete(this.cache.keys().next().value);this.cache.set(token,{data,expires:Date.now()+this.ttl});return data;}catch{throw Error(safeError);}finally{await new Promise(r=>setTimeout(r,this.interval));}
  });this.queue=task.catch(()=>{});return task;
 }
}

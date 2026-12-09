import {API_BASE} from './config.mjs';
let sdkPromise,map,canvas,selected=null,enabled=false,project=null,version=0,fingerprint='',needsRedraw=true;
export function mapPanel(){return '<section class="map-panel"><h3>地点与路线</h3><p id="map-status" role="status">按需加载高德地图，展示已确认地点与查询路线。</p><button type="button" data-action="toggle-map">'+(enabled?'收起地图':'展开地图')+'</button><div id="map-host"></div><small>使用高德地图服务时，浏览器会向高德发送必要的地图请求。<a href="https://lbs.amap.com/pages/privacy/" target="_blank" rel="noopener noreferrer">查看高德隐私政策</a></small></section>';}
const status=t=>{const el=document.querySelector('#map-status');if(el)el.textContent=t;};
async function sdk(){
 if(window.AMap)return window.AMap;
 if(!sdkPromise)sdkPromise=(async()=>{
  const r=await fetch(API_BASE+'/api/map-config',{signal:AbortSignal.timeout(8000)});const c=await r.json();if(!r.ok||!c.key)throw Error('地图展示尚未配置，真实路线和手动比较仍可使用。');
  window._AMapSecurityConfig={serviceHost:new URL((API_BASE||location.origin)+'/_AMapService').href};
  await new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://webapi.amap.com/maps?v=2.0&key='+encodeURIComponent(c.key);s.onload=resolve;s.onerror=()=>reject(Error('地图脚本加载失败'));document.head.append(s);setTimeout(()=>reject(Error('地图脚本加载超时')),15000);});
  if(!window.AMap)throw Error('地图 SDK 未就绪');return window.AMap;
 })().catch(e=>{sdkPromise=null;throw e;});
 return sdkPromise;
}
export function detachMap(){canvas?.remove();}
export async function toggleMap(){
 if(enabled){enabled=false;version++;detachMap();status('地图已收起，比较卡片仍可使用。');const button=document.querySelector('[data-action="toggle-map"]');if(button)button.textContent='展开地图';}
 else await showMap();
}
export function syncMap(p){
 project=p;
 const next=JSON.stringify([p?.id,p?.workLocation,(p?.houses??[]).map(h=>[h.id,h.title,h.location,['outbound','inbound'].map(d=>[h.routes?.[d]?.status,h.routes?.[d]?.queriedAt])])]);
 if(next!==fingerprint){fingerprint=next;version++;needsRedraw=true;}
 const host=document.querySelector('#map-host');
 if(enabled&&host){if(map&&canvas&&!needsRedraw)host.append(canvas);else showMap().catch(()=>{});}
}
export async function showMap(id){
 enabled=true;const button=document.querySelector('[data-action="toggle-map"]');if(button)button.textContent='收起地图';if(id)selected=id;const revision=version;
 try{status('正在加载地图…');const A=await sdk();if(revision!==version)return;const host=document.querySelector('#map-host');if(!host)return;
 if(!canvas){canvas=document.createElement('div');canvas.className='map-canvas';canvas.setAttribute('aria-label','高德地图：工作地与候选房源');}
 host.append(canvas);
 if(!map){map=new A.Map(canvas,{zoom:11,center:[121.47,31.23],viewMode:'2D',resizeEnable:true});map.on('complete',()=>{const h=project?.houses?.find(h=>h.id===selected);status('高德地图已加载。'+(h?`已选中：${h.title}。绿色去程，橙色返程；缺失方向不画线。`:'点击房源标记可查看对应去返程路线。'));});}
 map.clearMap();const overlays=[];
 const points=[...(project?.workLocation?[{id:'work',title:'工作地',location:project.workLocation}]:[]),...(project?.houses??[])].filter(h=>h.location);
 for(const h of points){const marker=new A.Marker({position:[h.location.lng,h.location.lat],title:h.title});marker.on('click',()=>{if(h.id!=='work'){selected=h.id;showMap(h.id);document.getElementById('house-'+h.id)?.scrollIntoView({behavior:'smooth',block:'nearest'});}});overlays.push(marker);}
 const h=project?.houses?.find(h=>h.id===selected)||project?.houses?.find(h=>h.routes?.outbound?.status==='ok');
 if(h)for(const [direction,color] of [['outbound','#137a6a'],['inbound','#b36b2f']])for(const line of h.routes?.[direction]?.polyline??[]){const path=line.split(';').map(v=>v.split(',').map(Number)).filter(v=>v.length===2&&v.every(Number.isFinite));if(path.length>1)overlays.push(new A.Polyline({path,strokeColor:color,strokeWeight:5,strokeOpacity:.85}));}
 map.add(overlays);if(overlays.length)map.setFitView(overlays,false,[40,30,40,30]);needsRedraw=false;
 status(h?`已选中：${h.title}。绿色去程，橙色返程；缺失方向不画线。`:'已标注确认地点；查询路线后可在地图查看。');
 }catch(e){status(e.message||'地图暂时不可用');}
}

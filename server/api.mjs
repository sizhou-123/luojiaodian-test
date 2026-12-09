import {normalizeTransit} from './amap.mjs';
import categoryConfig from './poi-categories.json' with {type:'json'};

const publicPoi=p=>({poiId:p.id,name:p.name,address:typeof p.address==='string'?p.address:'',district:p.adname??'',lng:Number(p.location?.split(',')[0]),lat:Number(p.location?.split(',')[1])});
const validLocation=x=>x&&typeof x.poiId==='string'&&x.poiId.length>0&&x.poiId.length<=100&&Number.isFinite(x.lng)&&Number.isFinite(x.lat)&&x.lng>=120&&x.lng<=123&&x.lat>=30&&x.lat<=32;
export const apiPaths=new Set(['/api/ai/analyze','/api/map/search','/api/map/route','/api/map/amenity']);
export async function routeApi(path,b,{maps,model}){
 const reply=(status,data)=>({status,data});
 if(path==='/api/ai/analyze')return reply(200,await model.run(b));
 if(path==='/api/map/search'){
  if(typeof b.keyword!=='string'||b.keyword.trim().length<2||b.keyword.length>80)return reply(400,{error:'请输入 2–80 字的地点名称'});
  const data=await maps.query('/v3/place/text',{keywords:b.keyword.trim(),city:'上海',citylimit:'true',offset:'10',extensions:'base'});
  return reply(200,{pois:(data.pois??[]).map(publicPoi).filter(validLocation)});
 }
 if(path==='/api/map/route'){
  if(!validLocation(b.origin)||!validLocation(b.destination))return reply(400,{error:'请先确认上海的起终点'});
  const coordinates=l=>`${l.lng.toFixed(6)},${l.lat.toFixed(6)}`;
  const data=await maps.query('/v3/direction/transit/integrated',{origin:coordinates(b.origin),destination:coordinates(b.destination),city:'上海',cityd:'上海',strategy:'0',extensions:'all'});
  return reply(200,normalizeTransit(data));
 }
 if(path==='/api/map/amenity'){
  const types=categoryConfig.types;
  if(!validLocation(b.location)||!Object.hasOwn(types,b.category))return reply(400,{error:'地点或配套类别无效'});
  const data=await maps.query('/v3/place/around',{location:`${b.location.lng.toFixed(6)},${b.location.lat.toFixed(6)}`,types:types[b.category],radius:'1000',offset:'25',sortrule:'distance',extensions:'base'});
  const p=data.pois?.[0],count=Number(data.count);
  return reply(200,{status:'ok',filterVersion:3,category:b.category,radiusMeters:1000,count:Number.isFinite(count)&&count>=0?count:null,nearestName:p?.name??null,nearestType:p?.type??null,nearestStraightMeters:p&&p.distance!==''&&p.distance!==null&&Number.isFinite(Number(p.distance))&&Number(p.distance)>=0?Number(p.distance):null,queriedAt:new Date().toISOString()});
 }
 return reply(404,{error:'接口不存在'});
}

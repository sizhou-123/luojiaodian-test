import {defaults} from './core.mjs';
import {assignHouseCodes} from './ai-contract.mjs';
const definitions=[{keyword:'徐家汇地铁站',name:'徐家汇',rent:2400},{keyword:'世纪大道地铁站',name:'世纪大道',rent:2900},{keyword:'人民广场地铁站',name:'人民广场',rent:3200}];
export async function createDemoProject(search){
 const select=async(keyword,name)=>{
  const pois=await search(keyword),poi=pois.find(p=>p.name.replace(/[（(]地铁站[）)]/g,'')===name&&/地铁站/.test(p.name));
  if(!poi)throw Error('演示地点未能确认，请稍后重试。已有项目保持不变。');return poi;
 };
 const work=await select('陆家嘴地铁站','陆家嘴'),houses=[];
 for(const [i,d]of definitions.entries())houses.push({id:crypto.randomUUID(),title:String.fromCharCode(65+i)+' · '+d.name+'站周边（演示）',location:await select(d.keyword,d.name),monthlyRent:d.rent,otherMonthlyFixedCost:0,notes:'演示案例：租金和固定费均为虚构，不代表真实房源或报价。',routes:{},amenities:{}});
 const now=new Date().toISOString();
 return assignHouseCodes({id:crypto.randomUUID(),schemaVersion:1,name:'上海地铁通勤演示（虚构租金）',isDemo:true,workLocation:work,preference:{...structuredClone(defaults),rentBudgetMax:3200,maxOneWayMinutes:45},houses,createdAt:now,updatedAt:now});
}

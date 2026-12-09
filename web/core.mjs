export const defaults = {rentBudgetMax:null,totalBudgetMax:null,maxOneWayMinutes:null,maxTransfers:null,maxOneWayWalkMeters:null,officeDaysPerWeek:5,officeDaysPerMonthOverride:null,priorityOrder:['cost','commute_time','transfers','walking'],amenityInterests:['supermarket','market']};
export const known = x => typeof x === 'number' && Number.isFinite(x) && x >= 0;
export function validatePreference(p){
  const limits={rentBudgetMax:[0,1e8],totalBudgetMax:[0,1e8],maxOneWayMinutes:[5,240],maxTransfers:[0,2],maxOneWayWalkMeters:[100,5000],officeDaysPerWeek:[1,7],officeDaysPerMonthOverride:[1,31]};
  if(Object.keys(p).some(k=>!Object.hasOwn(defaults,k)))throw Error('存在未知偏好字段');
  for(const [k,[lo,hi]] of Object.entries(limits)){const v=p[k];if(v===null&&k!=='officeDaysPerWeek')continue;if(!Number.isInteger(v)||v<lo||v>hi)throw Error('偏好范围不正确：'+k);}
  if(!Array.isArray(p.priorityOrder)||p.priorityOrder.length!==4||new Set(p.priorityOrder).size!==4||p.priorityOrder.some(k=>!defaults.priorityOrder.includes(k)))throw Error('排序必须包含四个不同维度');
  if(!Array.isArray(p.amenityInterests)||new Set(p.amenityInterests).size!==p.amenityInterests.length||p.amenityInterests.some(k=>!['supermarket','market','convenience_store'].includes(k)))throw Error('配套类别不正确');
  return p;
}
const ok = r => r?.status==='ok';
const value = (r,k) => ok(r)&&known(r[k])?r[k]:null;
export function maxConstraint(a,b,limit){return [a,b].some(v=>known(v)&&v>limit)?'exceeded':known(a)&&known(b)?'satisfied':'unknown';}
export function metrics(h,p){
 const a=h.routes?.outbound,b=h.routes?.inbound,days=p.officeDaysPerMonthOverride??p.officeDaysPerWeek*4.33;
 const am=value(a,'durationMinutes'),bm=value(b,'durationMinutes');
 const estimated=known(am)!==known(bm),minutes=known(am)&&known(bm)?am+bm:known(am)?am*2:known(bm)?bm*2:null;
 const af=ok(a)&&a.fareStatus==='complete'?value(a,'fareYuan'):null,bf=ok(b)&&b.fareStatus==='complete'?value(b,'fareYuan'):null;
 const transport=known(af)&&known(bf)?days*(af+bf):null;
 const fixed=known(h.otherMonthlyFixedCost)?h.otherMonthlyFixedCost:null;
 const base=known(h.monthlyRent)?h.monthlyRent+(fixed??0):null,complete=known(h.monthlyRent)&&known(fixed)&&known(transport);
 const subtotal=known(base)?base+(transport??0):null,constraints={};
 const lowerBound=(known(h.monthlyRent)?h.monthlyRent:0)+(fixed??0)+days*((af??0)+(bf??0));
 if(p.rentBudgetMax!==null)constraints.rentBudgetMax=!known(h.monthlyRent)?'unknown':h.monthlyRent>p.rentBudgetMax?'exceeded':'satisfied';
 if(p.totalBudgetMax!==null)constraints.totalBudgetMax=lowerBound>p.totalBudgetMax?'exceeded':complete?'satisfied':'unknown';
 for(const [pref,key]of [['maxOneWayMinutes','durationMinutes'],['maxTransfers','transferCount'],['maxOneWayWalkMeters','walkMeters']])if(p[pref]!==null)constraints[pref]=maxConstraint(value(a,key),value(b,key),p[pref]);
 const statuses=Object.values(constraints),exceeded=statuses.filter(x=>x==='exceeded').length;
 const group=exceeded?'B':statuses.includes('unknown')?'U':statuses.length?'A':'N';
 const at=value(a,'transferCount'),bt=value(b,'transferCount'),aw=value(a,'walkMeters'),bw=value(b,'walkMeters');
 return {id:h.id,house:h,days,estimated,monthlyHours:known(minutes)?days*minutes/60:null,transport,base,subtotal,complete,group,exceeded,constraints,
  transfers:known(at)&&known(bt)?[Math.max(at,bt),at+bt]:null,walking:known(aw)&&known(bw)?(aw+bw)/2:null,
  returnDifference:known(am)&&known(bm)&&(Math.abs(am-bm)>5||(known(at)&&known(bt)&&at!==bt))};
}
export function compare(houses,p){
 validatePreference(p);
 const all=houses.map(h=>metrics(h,p)),items=all.filter(x=>known(x.house.monthlyRent)&&known(x.monthlyHours)),pending=all.filter(x=>!items.includes(x));
 const fullCost=items.length>0&&items.every(x=>x.complete);
 const dimensions=p.priorityOrder.filter(k=>k!=='transfers'&&k!=='walking'||items.every(x=>x[k]!==null));
 const keys=x=>dimensions.flatMap(k=>k==='cost'?[fullCost?x.subtotal:x.base]:k==='commute_time'?[x.monthlyHours]:k==='transfers'?x.transfers:[x.walking]);
 const rank={A:0,N:0,U:1,B:2};
 items.sort((a,b)=>{let d=rank[a.group]-rank[b.group]||a.exceeded-b.exceeded;if(d)return d;const ak=keys(a),bk=keys(b);for(let i=0;i<ak.length;i++)if(ak[i]!==bk[i])return ak[i]-bk[i];return a.id<b.id?-1:a.id>b.id?1:0;});
 for(const x of items)x.tied=items.some(y=>x!==y&&x.group===y.group&&x.exceeded===y.exceeded&&keys(x).every((v,i)=>v===keys(y)[i]));
 return {items,pending,fullCost,dimensions,omitted:p.priorityOrder.filter(k=>!dimensions.includes(k)),allExceeded:items.length>0&&items.every(x=>x.group==='B')};
}
export function tradeoff(a,b,fullCost){
 const cost=(fullCost?a.subtotal:a.base)-(fullCost?b.subtotal:b.base),hours=a.monthlyHours-b.monthlyHours;
 return {cost,hours,rent:a.house.monthlyRent-b.house.monthlyRent,perHour:Math.abs(hours)>=1&&cost*hours<0?Math.abs(cost/hours):null,estimated:a.estimated||b.estimated};
}
export function invalidate(project,kind,id){
 for(const h of project.houses){if(kind==='work'||kind==='house'&&h.id===id)h.routes={};if(kind==='house'&&h.id===id)h.amenities={};}
 project.aiStale=true;return project;
}
export function proximity(a,b,fullCost){
 const difference=tradeoff(a,b,fullCost);
 const available={cost:Math.abs(difference.cost)<=50,commute_time:Math.abs(difference.hours)<=2};
 if(a.transfers&&b.transfers)available.transfers=['outbound','inbound'].every(d=>a.house.routes[d].transferCount===b.house.routes[d].transferCount);
 if(known(a.walking)&&known(b.walking))available.walking=Math.abs(a.walking-b.walking)<=150;
 // Estimates and incomplete costs cannot support an overall closeness claim.
 const overall=a.complete&&b.complete&&!a.estimated&&!b.estimated&&Object.keys(available).length===4&&Object.values(available).every(Boolean);
 return {available,overall};
}
export function relaxationOptions(result,p){
 const limits={rentBudgetMax:[0,1e8],totalBudgetMax:[0,1e8],maxOneWayMinutes:[5,240],maxTransfers:[0,2],maxOneWayWalkMeters:[100,5000]},out=[];
 for(const [key,[lo,hi]]of Object.entries(limits)){
  if(p[key]===null)continue;
  const values=result.items.filter(x=>x.constraints[key]==='exceeded').map(x=>key==='rentBudgetMax'?x.house.monthlyRent:key==='totalBudgetMax'?(x.complete?x.subtotal:null):key==='maxOneWayMinutes'?Math.max(x.house.routes?.outbound?.durationMinutes??0,x.house.routes?.inbound?.durationMinutes??0):key==='maxTransfers'?x.transfers?.[0]:x.walking!==null?Math.max(x.house.routes.outbound.walkMeters,x.house.routes.inbound.walkMeters):null);
  for(const threshold of [...new Set(values.filter(known).map(Math.ceil))].sort((a,b)=>a-b)){
   if(threshold<lo||threshold>hi)continue;
   const reevaluated=compare(result.items.map(x=>x.house),{...p,[key]:threshold});
   const confirmed=reevaluated.items.filter(x=>x.group==='A').length,unknown=reevaluated.items.filter(x=>x.group==='U').length;
   if(confirmed||unknown){out.push({key,threshold,confirmed,unknown});break;}
  }
 }
 return out;
}
function deepFreeze(value){if(value&&typeof value==='object'){for(const v of Object.values(value))deepFreeze(v);Object.freeze(value);}return value;}
export function decisionEvidence(result,aliases=new Map([...result.items,...result.pending].map(x=>[x.id,'H-'+x.id]))){
 return deepFreeze({schemaVersion:1,costBasis:result.fullCost?'complete_monthly_total':'rent_plus_known_fixed',dimensions:[...result.dimensions],omitted:[...result.omitted],
  houses:[...result.items,...result.pending].map(x=>({houseCode:aliases.get(x.id),group:x.group,pending:!result.items.includes(x),constraints:{...x.constraints},cost:result.fullCost?x.subtotal:x.base,monthlyHours:x.monthlyHours,transport:x.transport,estimated:x.estimated,costComplete:x.complete,transfers:x.transfers?[...x.transfers]:null,walking:x.walking})),
  differences:result.items.flatMap((a,i)=>result.items.slice(i+1).map(b=>({a:aliases.get(a.id),b:aliases.get(b.id),...tradeoff(a,b,result.fullCost),proximity:proximity(a,b,result.fullCost)})))});
}

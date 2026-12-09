export function integer(value,fallback,max){
 const n=Number(value??fallback);
 if(!Number.isInteger(n)||n<1||n>max)throw Error('云端限额配置无效');return n;
}
const labels={request:'在线请求',map:'地图查询',ai:'AI 调用',proxy:'地图加载'};
// A single SQLite-backed Durable Object persists counters across Worker instances/deploys.
// Only counters and HMAC identifiers are stored, never inputs, coordinates, or notes.
export class BudgetLedger{
 constructor(ctx,env){this.storage=ctx.storage;this.env=env;}
 async fetch(request){
  let input;try{input=await request.json();}catch{return Response.json({error:'预算请求无效'},{status:400});}
  if(!input||typeof input!=='object'||Array.isArray(input))return Response.json({error:'预算请求无效'},{status:400});
  const {kind,client}=input;
  if(!Object.hasOwn(labels,kind)||kind==='request'&&!/^[a-f0-9]{64}$/.test(client??''))return Response.json({error:'预算请求无效'},{status:400});
  try{
   const limit={request:integer(this.env.REQUESTS_PER_DAY,2000,10000),map:integer(this.env.MAP_MAX_CALLS,100,1000),ai:integer(this.env.AI_MAX_CALLS,30,1000),proxy:integer(this.env.MAP_PROXY_MAX_CALLS,300,3000)}[kind];
   const perMinute=integer(this.env.REQUESTS_PER_MINUTE,30,1000),now=Date.now(),day=new Date(now).toISOString().slice(0,10),minute=Math.floor(now/60000);
   const result=await this.storage.transaction(async tx=>{
    let state=await tx.get('counters');
    if(state?.day!==day)state={day,request:0,map:0,ai:0,proxy:0,nextMapAt:0};
    if(state[kind]>=limit)return {status:429,error:labels[kind]+'今日测试额度已用完，请明天再试',retryAfter:Math.ceil((Date.parse(day+'T00:00:00Z')+86400000-now)/1000)};
    if(kind==='request'){
     let rates=await tx.get('minute');if(rates?.minute!==minute)rates={minute,counts:{}};
     if((rates.counts[client]??0)>=perMinute)return {status:429,error:'操作太频繁，请稍后再试',retryAfter:60-now%60000/1000|0};
     rates.counts[client]=(rates.counts[client]??0)+1;await tx.put('minute',rates);
    }
    const wait=kind==='map'?Math.max(0,state.nextMapAt-now):0;
    if(wait>2000)return {status:429,error:'地图查询排队中，请稍后重试',retryAfter:3};
    if(kind==='map')state.nextMapAt=now+wait+400;
    state[kind]++;await tx.put('counters',state);return {status:200,wait};
   });
   return Response.json(result,{status:result.status});
  }catch{return Response.json({error:'云端限额暂不可用，请稍后重试'},{status:503});}
 }
}

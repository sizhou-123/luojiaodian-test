import {defaults,compare,decisionEvidence,validatePreference,known} from './core.mjs';

const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&Object.getPrototypeOf(x)===Object.prototype;
function exact(value,keys){if(!plain(value)||Object.keys(value).some(k=>!keys.includes(k))||keys.some(k=>!Object.hasOwn(value,k)))throw Error('数据结构不符合白名单');}
const dims=defaults.priorityOrder,amenities=['supermarket','market','convenience_store'];
const codes=/^[A-Z]{1,4}$/;
const finite=(n,max=1e8)=>n===null||typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=max;
const date=x=>x===null||typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x)&&Number.isFinite(Date.parse(x));
const number=x=>known(x)?String(Math.round(x*10)/10):'待核实';
const groupText={A:'所有已设条件已确认满足',N:'尚未设置限制',U:'没有已知超限，仍有条件待核实',B:'存在已知超限'};
export const preferenceLabels={rentBudgetMax:'月租上限',totalBudgetMax:'含交通总预算',maxOneWayMinutes:'单程分钟上限',maxTransfers:'换乘上限',maxOneWayWalkMeters:'步行米数上限',officeDaysPerWeek:'每周到岗天数',officeDaysPerMonthOverride:'每月天数覆盖',priorityOrder:'排序优先级',amenityInterests:'关注配套'};
export const noteLabels={floor:'楼层需实地确认',noise:'噪声和隔音需实地确认',orientation:'朝向和采光需实地确认',contract:'费用和合同需现场核实'};

function letter(n){let s='';do{s=String.fromCharCode(65+n%26)+s;n=Math.floor(n/26)-1;}while(n>=0);return s;}
export function assignHouseCodes(p){
 const used=new Set();let next=Number.isInteger(p.aiCodeCounter)&&p.aiCodeCounter>=0&&p.aiCodeCounter<10000?p.aiCodeCounter:0;
 for(const h of p.houses){if(codes.test(h.aiCode)&&!used.has(h.aiCode)){used.add(h.aiCode);continue;}while(used.has(letter(next)))next++;h.aiCode=letter(next++);used.add(h.aiCode);}
 p.aiCodeCounter=next;return p;
}
function cleanRoute(r){const ok=r?.status==='ok';return {status:ok?'ok':'unknown',durationMinutes:ok&&known(r.durationMinutes)?r.durationMinutes:null,transferCount:ok&&known(r.transferCount)?r.transferCount:null,walkMeters:ok&&known(r.walkMeters)?r.walkMeters:null,fareYuan:ok&&r.fareStatus==='complete'&&known(r.fareYuan)?r.fareYuan:null,queriedAt:ok&&date(r.queriedAt)?r.queriedAt:null,source:ok&&['amap_rest','amap_mcp'].includes(r.source)?r.source:'unknown'};}
export function createAiEvidence(p){
 assignHouseCodes(p);const result=compare(p.houses,p.preference),aliases=new Map(p.houses.map(h=>[h.id,h.aiCode]));
 const evidence=decisionEvidence(result,aliases),byCode=new Map(p.houses.map(h=>[h.aiCode,h]));
 return {schemaVersion:1,costBasis:evidence.costBasis,dimensions:evidence.dimensions,omitted:evidence.omitted,houses:evidence.houses.map(x=>{
  const h=byCode.get(x.houseCode);
  return {...x,monthlyRent:h.monthlyRent,otherMonthlyFixedCost:h.otherMonthlyFixedCost,outbound:cleanRoute(h.routes?.outbound),inbound:cleanRoute(h.routes?.inbound),amenities:amenities.filter(k=>h.amenities?.[k]?.status==='ok').map(category=>{
   const a=h.amenities[category];return {category,count:known(a.count)?a.count:null,nearestStraightMeters:known(a.nearestStraightMeters)?a.nearestStraightMeters:null,queriedAt:date(a.queriedAt)?a.queriedAt:null};
  })};
 })};
}
export function validateEvidence(e){
 exact(e,['schemaVersion','costBasis','dimensions','omitted','houses']);
 if(e.schemaVersion!==1||!['complete_monthly_total','rent_plus_known_fixed'].includes(e.costBasis)||!Array.isArray(e.houses)||e.houses.length>5)throw Error('证据包无效');
 for(const k of ['dimensions','omitted'])if(!Array.isArray(e[k])||e[k].some(x=>!dims.includes(x))||new Set(e[k]).size!==e[k].length)throw Error('排序证据无效');
 const used=new Set();
 for(const h of e.houses){
  exact(h,['houseCode','group','pending','constraints','cost','monthlyHours','transport','estimated','costComplete','transfers','walking','monthlyRent','otherMonthlyFixedCost','outbound','inbound','amenities']);
  if(typeof h.houseCode!=='string'||!codes.test(h.houseCode)||used.has(h.houseCode)||!Object.hasOwn(groupText,h.group))throw Error('房源代号无效');used.add(h.houseCode);
  if(['pending','estimated','costComplete'].some(k=>typeof h[k]!=='boolean')||['cost','monthlyHours','transport','walking','monthlyRent','otherMonthlyFixedCost'].some(k=>!finite(h[k])))throw Error('证据数值无效');
  if(h.transfers!==null&&(!Array.isArray(h.transfers)||h.transfers.length!==2||h.transfers.some(n=>!finite(n,30))))throw Error('换乘证据无效');
  if(!plain(h.constraints)||Object.entries(h.constraints).some(([k,v])=>!['rentBudgetMax','totalBudgetMax','maxOneWayMinutes','maxTransfers','maxOneWayWalkMeters'].includes(k)||!['satisfied','exceeded','unknown'].includes(v)))throw Error('约束证据无效');
  for(const r of [h.outbound,h.inbound]){
   exact(r,['status','durationMinutes','transferCount','walkMeters','fareYuan','queriedAt','source']);
   if(!['ok','unknown'].includes(r.status)||!['amap_rest','amap_mcp','unknown'].includes(r.source)||!date(r.queriedAt)||!finite(r.durationMinutes,1440)||!finite(r.transferCount,30)||!finite(r.walkMeters,100000)||!finite(r.fareYuan,1000))throw Error('路线证据无效');
  }
  if(!Array.isArray(h.amenities)||h.amenities.length>3)throw Error('配套证据无效');
  for(const a of h.amenities){exact(a,['category','count','nearestStraightMeters','queriedAt']);if(!amenities.includes(a.category)||!finite(a.count,1e6)||!finite(a.nearestStraightMeters,100000)||!date(a.queriedAt))throw Error('配套证据无效');}
 }
 return e;
}

// Free text is deliberately limited to this product's preference/question vocabulary.
// Unrecognised text requires editing in the preview; this is not a promise of anonymity.
const vocabulary=('办公室天数 每月到岗天数 每周到岗天数 月度总支出 单程步行距离 每月交通费 不超过两次 最多换一次 不换乘 交通费用 总花费 工作日 房租预算 租金预算 含交通费 总预算 月租上限 房租上限 预算上限 单程时间 通勤时间 到岗天数 少换乘 少走路 换乘次数 每个月 每星期 每周 每月 一周 一个月 工作 到岗 上班 去公司 去单位 预算 房租 月租 租金 总花费 总支出 总费用 总开销 总共 花费 花销 开支 费用 含交通 包括交通 加上交通 交通 出行 单程 往返 通勤 地铁 步行 走路 换乘 直达 时间 耗时 距离 分钟 小时 米 公里 公交 到公司 省钱 省时 便宜 贵一点 便宜一点 预算加一点 加一点 稍微 一点 更高 更低 提高 降低 增加 减少 加 减 改成 调成 设为 设成 改为 设置 清除 清空 取消 不限制 不限 恢复 默认 原来 覆盖 优先 顺序 排序 然后 其次 第一 第二 第三 第四 最后 其次 再 不要一楼 不要底楼 低楼层 楼层 一楼 底楼 朝南 朝北 朝向 采光 隔音 噪声 安静 通风 要好 好一点 现场 看房 检查 合同 押金 中介费 核实 超市 菜场 便利店 配套 关注 不关注 只关注 房源 工作地 地点已隐藏 联系方式已隐藏 姓名已隐藏 坐标已隐藏 请选择 是否 为什么 怎么 解释 比较 对比 哪套 哪个 哪一套 如何 更适合 更 适合 推荐 有什么 区别 差异 取舍 数据 未知 缺失 补全 达标 满足 条件 限制 超限 不确定 看看 帮我 请问 麻烦 可以 能不能 可不可以 我们 我的 我 想要 想 要 只 仅 只去 去 天 次 元 万 百 千 块 钱 内 以内 以下 以上 至少 至多 最多 最少 最好 别超 别 超过 不超 不大于 不多于 不高于 不 超 不能 还是 和 跟 与 或 或者 以及 也 而且 并且 并 的 了 吧 呢 啊 在 是 到 为 按 把 这 那 个 套 都 会 每 先 再 就 才 有 没有 没 无 从 目前 当前 上 下 左右 大概 大约 三十 二十 二十五 两 三 四 五 六 七 八 九 十 零 〇 一').split(/\s+/).sort((a,b)=>b.length-a.length);
const privatePattern=/1[3-9]\d{9}|\b0\d{2,3}[-\s]?\d{7,8}\b|\b\d{17}[\dXx]\b|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|(?:微信|QQ|电话|手机|联系|住址|地址|姓名|我叫|联系人)|\d{2,3}\.\d{3,}\s*[,，]\s*\d{1,2}\.\d{3,}|(?:路|街|巷|弄|小区|大厦|地铁站|公寓).{0,8}\d+号|\d+\s*(?:号楼|单元|室)/i;
export function assertSafeMessage(message){
 if(typeof message!=='string'||!message.trim()||message.length>500)throw Error('请在预览中保留 1–500 字的偏好或问题');
 let rest=message.replace(/\[(?:地点|联系方式|姓名|坐标)已隐藏\]/g,'').replace(/房源\s*[A-Z]{1,4}/g,'房源');
 if(privatePattern.test(rest))throw Error('预览里仍有疑似个人信息，请删去后再发送，或用偏好表单');
 for(const word of vocabulary)rest=rest.split(word).join('');
 rest=rest.replace(/[A-E]/g,'').replace(/[0-9\s，。！？、；：,.!?;:()（）\[\]【】“”‘’"'<>≤≥=+\-/%]/g,'');
 if(rest)throw Error('预览中有无法安全识别的文字，请只保留预算、通勤偏好或房源代号，也可改用表单');
 return message.trim();
}
export function preparePreview(message,p){
 assignHouseCodes(p);let text=String(message).slice(0,1000);
 const replacements=[];
 if(p.workLocation)for(const k of ['name','address'])if(p.workLocation[k])replacements.push([p.workLocation[k],'工作地']);
 for(const h of p.houses){for(const value of [h.title,h.location?.name,h.location?.address])if(value)replacements.push([value,'房源 '+h.aiCode]);}
 for(const [value,alias]of replacements.sort((a,b)=>b[0].length-a[0].length))text=text.split(value).join(alias);
 text=text.replace(/(?:我叫|姓名[是为：:]?|联系人[是为：:]?)\s*[\u4e00-\u9fff]{2,4}(?=[，,。；;\s]|$)/g,'[姓名已隐藏]')
  .replace(/\b1[3-9]\d{9}\b|\b0\d{2,3}[-\s]?\d{7,8}\b|\b\d{17}[\dXx]\b|[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}|(?:微信|QQ)[：:\s]*[a-zA-Z0-9_-]{5,}/gi,'[联系方式已隐藏]')
  .replace(/\b\d{2,3}\.\d{3,}\s*[,，]\s*\d{1,2}\.\d{3,}\b/g,'[坐标已隐藏]');
 let issue='';try{assertSafeMessage(text);}catch(e){issue=e.message;}
 return {text,issue};
}
export function filterAiRequest(input){
 exact(input,['mode','message','confirmed','preference','evidence']);
 if(input.confirmed!==true||!['preference','explain'].includes(input.mode))throw Error('请先确认发送预览');
 validatePreference(input.preference);assertSafeMessage(input.message);validateEvidence(input.evidence);
 // Rebuild the envelope here. Neither history nor arbitrary tool results can pass.
 return structuredClone({mode:input.mode,message:input.message.trim(),preference:input.preference,evidence:input.evidence});
}

const cnDigits={'零':0,'〇':0,'一':1,'二':2,'两':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9};
function cnNumber(s){if(/^\d/.test(s))return Number(s);let total=0,part=0,n=0;for(const c of s){if(c in cnDigits)n=cnDigits[c];else if(c==='万'){total+=(part+n||1)*10000;part=0;n=0;}else{part+=(n||1)*({十:10,百:100,千:1000}[c]||1);n=0;}}return total+part+n;}
const numerals=s=>(s.match(/\d+(?:\.\d+)?|[零〇一二两三四五六七八九十百千万]+/g)||[]).map(cnNumber);
const amountToken='(\\d+(?:\\.\\d+)?|[零〇一二两三四五六七八九十百千万]+)';
function groundedNumbers(key,message){
 let pattern,scale=1;
 if(key==='officeDaysPerWeek')pattern=new RegExp('(?:每周|每星期|一周)[^，。；,;\\d零〇一二两三四五六七八九十百千万]{0,12}'+amountToken+'\\s*天','g');
 if(key==='officeDaysPerMonthOverride')pattern=new RegExp('(?:每月|每个月|一个月)[^，。；,;\\d零〇一二两三四五六七八九十百千万]{0,12}'+amountToken+'\\s*天','g');
 if(key==='maxOneWayMinutes')pattern=new RegExp(amountToken+'\\s*(分钟|小时)','g');
 if(key==='maxOneWayWalkMeters')pattern=new RegExp(amountToken+'\\s*(米|公里)','g');
 if(key==='maxTransfers')pattern=new RegExp('(?:换乘|最多换|不超过|最多)'+amountToken+'\\s*次','g');
 if(pattern)return [...message.matchAll(pattern)].map(m=>cnNumber(m[1])*(m[2]==='小时'?60:m[2]==='公里'?1000:scale));
 if(['rentBudgetMax','totalBudgetMax'].includes(key)){
  const values=[];
  for(const clause of message.split(/[，。；,;]/)){
   const total=/总预算|总花费|总支出|总费用|总开销|总共|含交通|包括交通|加上交通/.test(clause);
   if(key==='totalBudgetMax'&&!total||key==='rentBudgetMax'&&total&&!/月租|房租|租金/.test(clause))continue;
   const moneyPattern=new RegExp('(?:总预算|总花费|总支出|总费用|总开销|总共|含交通(?:费)?|包括交通|加上交通|月租|房租|租金|预算)[^，。；,;\\d零〇一二两三四五六七八九十百千万]{0,12}'+amountToken+'(?=\\s*(?:元|块|以内|以下|左右|上限|$|[，,\\s]))','g');
   for(const m of clause.matchAll(moneyPattern))values.push(cnNumber(m[1]));
  }
  return values;
 }
 return numerals(message);
}
const mentions={rentBudgetMax:/月租|房租|租金|预算/,totalBudgetMax:/总预算|总花费|总支出|总费用|总开销|总共|含交通|包括交通|加上交通/,maxOneWayMinutes:/单程|分钟|通勤|耗时/,maxTransfers:/换乘|直达/,maxOneWayWalkMeters:/步行|走路|米/,officeDaysPerWeek:/每周|每星期|一周|每星期/,officeDaysPerMonthOverride:/每月|每个月|一个月/};
const dimWords={cost:/费用|预算|房租|月租|省钱|便宜/,commute_time:/通勤|时间|省时|分钟/,transfers:/换乘|直达/,walking:/步行|走路/};
export function requestedPriority(message,current){
 const clauses=message.split(/[，。；,;]/).filter(s=>/优先|顺序|排序|第一|其次/.test(s)).join(' ');
 const requested=dims.filter(d=>dimWords[d].test(clauses)).sort((a,b)=>clauses.search(dimWords[a])-clauses.search(dimWords[b]));
 return requested.length?[...requested,...current.priorityOrder.filter(d=>!requested.includes(d))]:null;
}
export function requestedAmenities(message,current){
 const names={supermarket:'超市',market:'菜场',convenience_store:'便利店'};
 let result=new Set(current.amenityInterests),matched=false;
 for(const clause of message.split(/[，。；,;]/)){
  if(/^(?:清除|清空|取消)(?:全部)?配套(?:关注)?$/.test(clause.trim())){result.clear();matched=true;continue;}
  const parts=clause.matchAll(/(只关注|仅关注|不关注|取消关注|不要关注|关注|增加|添加)(.*?)(?=(?:只关注|仅关注|不关注|取消关注|不要关注|关注|增加|添加)|$)/g);
  for(const [,directive,content] of parts){
   const mentioned=amenities.filter(k=>content.includes(names[k]));
   if(!mentioned.length)continue;
   if(['只关注','仅关注'].includes(directive))result=new Set(mentioned);
   else for(const k of mentioned)if(['不关注','取消关注','不要关注'].includes(directive))result.delete(k);else result.add(k);
   matched=true;
  }
 }
 return matched?amenities.filter(k=>result.has(k)):null;
}
export function validatePreferenceReply(reply,current,message){
 exact(reply,['patch','needsClarification','unmappedNotes']);
 if(!plain(reply.patch)||!Array.isArray(reply.needsClarification)||reply.needsClarification.some(k=>!Object.hasOwn(defaults,k)&&k!=='specificPreference')||!Array.isArray(reply.unmappedNotes)||reply.unmappedNotes.some(k=>!Object.hasOwn(noteLabels,k)))throw Error('偏好响应不符合白名单');
 const received=reply.patch;
 if(Object.keys(received).some(k=>!Object.hasOwn(defaults,k)))throw Error('模型返回了未知字段');
 const next={...structuredClone(current),...structuredClone(received)};validatePreference(next);
 // A valid field repeated verbatim is a no-op, not an extra preference change.
 const patch=Object.fromEntries(Object.entries(received).filter(([k,v])=>JSON.stringify(v)!==JSON.stringify(current[k])));
 // Repeating an explicit monthly value still matters when the weekly value changes.
 // Keep it in the server reply so the browser can preserve the same intent.
 if(Object.hasOwn(patch,'officeDaysPerWeek')&&Object.hasOwn(received,'officeDaysPerMonthOverride'))patch.officeDaysPerMonthOverride=received.officeDaysPerMonthOverride;
 if(reply.needsClarification.length&&Object.keys(patch).length)throw Error('追问时不能同时修改偏好');
 const noteMentions={floor:/楼层|一楼|底楼/,noise:/隔音|噪声|安静/,orientation:/朝向|朝南|朝北|采光/,contract:/合同|押金|中介费|费用/};
 if(reply.unmappedNotes.some(k=>!noteMentions[k].test(message)))throw Error('现场提示在消息中没有依据');
 for(const [key,value]of Object.entries(patch)){
  if(key==='priorityOrder'){
   const requested=requestedPriority(message,current);
   if(!requested)throw Error('排序调整缺少依据');
   if(JSON.stringify(value)!==JSON.stringify(requested))throw Error('未提及的排序维度不能改变');
  }else if(key==='amenityInterests'){
   const requested=requestedAmenities(message,current);
   if(!requested||JSON.stringify(amenities.filter(k=>value.includes(k)))!==JSON.stringify(requested))throw Error('配套调整与明确提到的增删不一致');
  }else{
   if(!mentions[key].test(message))throw Error('偏好字段在消息中没有依据');
   if(key==='rentBudgetMax'&&mentions.totalBudgetMax.test(message)&&!/房租|月租|租金/.test(message))throw Error('含交通预算不能写成月租预算');
   if(value===null){if(!/取消|清除|清空|不限|不限制|恢复|默认/.test(message))throw Error('清除偏好需要明确说明');}
   else if(key==='maxTransfers'&&value===0&&/不换乘|直达/.test(message)){}
   else if(!groundedNumbers(key,message).includes(value))throw Error('模型不能猜测或混用未给出的数字');
  }
 }
 // A weekly change invalidates the monthly override unless explicitly supplied together.
 if(Object.hasOwn(patch,'officeDaysPerWeek')&&patch.officeDaysPerWeek!==current.officeDaysPerWeek&&!Object.hasOwn(patch,'officeDaysPerMonthOverride'))next.officeDaysPerMonthOverride=null;
 return {patch:structuredClone(patch),next,needsClarification:[...new Set(reply.needsClarification)],unmappedNotes:[...new Set(reply.unmappedNotes)]};
}
export function applyPreferenceReply(p,reply,message){
 const before=structuredClone(p.preference),valid=validatePreferenceReply(reply,before,message);
 if(!Object.keys(valid.patch).length)return {...valid,change:null};
 p.preference=valid.next;p.aiStale=true;
 return {...valid,change:{before,after:structuredClone(valid.next),changes:Object.keys(defaults).filter(k=>JSON.stringify(before[k])!==JSON.stringify(valid.next[k]))}};
}
export function undoPreference(p,change){
 if(!change||JSON.stringify(p.preference)!==JSON.stringify(change.after))throw Error('偏好后来又有调整，请用表单修改，避免覆盖新设置');
 p.preference=structuredClone(change.before);p.aiStale=true;
}
export function localSummary(e){
 validateEvidence(e);const full=e.costBasis==='complete_monthly_total';
 return [full?'统一费用口径：月租、固定费和完整交通费。':'统一费用口径：月租和已填写固定费，交通费及未填项未计入。',...e.houses.map(h=>`房源 ${h.houseCode}：月租 ${number(h.monthlyRent)} 元；${full&&h.costComplete?'含交通月度支出':'当前口径费用'} ${number(h.cost)} 元；每月往返通勤 ${number(h.monthlyHours)} 小时${h.estimated?'（单程估算）':''}。${h.pending?'路线或租金待补全；':''}${groupText[h.group]}。${!h.costComplete?'完整费用仍有缺项。':''}`)];
}
export const aspects=['cost','commute','constraints','missing','amenities'];
export const followUps={check_unknown:'先补齐未知票价、固定费或返程数据，再确认是否满足全部条件。',set_limits:'可在偏好表单设置预算、时间、换乘和步行上限。',viewing:'楼层、隔音、朝向和合同需要看房时核实，地图无法确认。'};
export function validateExplanation(reply,e){
 exact(reply,['observations','followUp']);
 if(!Array.isArray(reply.observations)||!reply.observations.length||reply.observations.length>10||!Array.isArray(reply.followUp)||reply.followUp.length>3||reply.followUp.some(k=>!Object.hasOwn(followUps,k)))throw Error('解读结构无效');
 const byCode=new Map(e.houses.map(h=>[h.houseCode,h]));
 for(const x of reply.observations){exact(x,['houseCode','aspect']);if(!byCode.has(x.houseCode)||!aspects.includes(x.aspect))throw Error('解读引用了不存在的房源或指标');}
 return structuredClone(reply);
}
export function renderExplanation(reply,e){
 validateExplanation(reply,e);const byCode=new Map(e.houses.map(h=>[h.houseCode,h]));
 return [...reply.observations.map(x=>{
  const h=byCode.get(x.houseCode),prefix='房源 '+h.houseCode+'：';
  if(x.aspect==='cost')return prefix+`月租 ${number(h.monthlyRent)} 元，${e.costBasis==='complete_monthly_total'&&h.costComplete?'含交通月度支出':'当前统一口径费用'} ${number(h.cost)} 元。${h.costComplete?'':'完整费用还有未知项，请先补全。'}`;
  if(x.aspect==='commute')return prefix+`去程 ${number(h.outbound.durationMinutes)} 分钟，返程 ${number(h.inbound.durationMinutes)} 分钟，每月往返 ${number(h.monthlyHours)} 小时${h.estimated?'（单程估算，仍需补查另一方向）':''}。`;
  if(x.aspect==='constraints')return prefix+groupText[h.group]+'。'+(h.pending?'路线或租金尚未补全，先补数据再判断。':'');
  if(x.aspect==='missing')return prefix+(h.costComplete?'费用数据完整。':'完整费用仍有缺项。')+(h.pending||h.estimated?'双程数据尚待补全。':'')+(h.group==='U'?'仍有约束待核实。':'');
  return prefix+(h.amenities.length?h.amenities.map(a=>`${({supermarket:'超市类',market:'菜场类',convenience_store:'便利店'})[a.category]} ${number(a.count)} 条，最近直线距离 ${number(a.nearestStraightMeters)} 米`).join('；')+'。类别不保证实际业态，直线距离不是步行距离。':'尚无周边配套查询数据。');
 }),...reply.followUp.map(k=>k==='check_unknown'&&e.houses.length&&e.houses.every(h=>h.costComplete&&!h.pending&&!h.estimated&&h.group!=='U')?'当前费用和双程数据已齐；路线或费用变化后，请刷新核对。':followUps[k])];
}

import {API_BASE} from './config.mjs';
import {createAiEvidence,preparePreview,filterAiRequest,localSummary,renderExplanation,applyPreferenceReply,undoPreference,preferenceLabels,noteLabels} from './ai-contract.mjs';
const sessions=new Map();
const state=p=>{if(!sessions.has(p.id))sessions.set(p.id,{input:'',mode:'preference',preview:null,busy:false,lines:[],change:null,clarifications:[],notes:[]});return sessions.get(p.id);};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const value=v=>v===null?'未设置':Array.isArray(v)?'['+v.map(k=>({cost:'费用',commute_time:'时间',transfers:'换乘',walking:'步行',supermarket:'超市',market:'菜场',convenience_store:'便利店'})[k]).join('、')+']':String(v);
const fingerprint=p=>JSON.stringify({preference:p.preference,evidence:createAiEvidence(p)});
const fallbackText={not_configured:'AI 尚未启用',call_limit:'本次进程的 AI 调用次数已用完',provider_rate_limit:'模型暂时限流',provider_error:'模型服务暂不可用',network_error:'模型网络暂不可用',timeout:'模型响应超时',invalid_response:'模型输出未通过校验'};
export function aiPanel(p){
 const s=state(p),evidence=createAiEvidence(p),stale=s.signature&&s.signature!==fingerprint(p);
 return `<section class="panel ai-panel"><h2>用一句话调整偏好</h2><p class="muted">例如：每周只去三天，少换乘优先。先预览，再确认发送。修改偏好和撤销都不会重新查询地图。</p>
 <label>本次用途<select id="ai-mode"><option value="preference" ${s.mode==='preference'?'selected':''}>调整偏好</option><option value="explain" ${s.mode==='explain'?'selected':''}>解读当前比较</option></select></label>
 <label>偏好或问题<textarea id="ai-input" maxlength="500" placeholder="预算 2500 以内，每周去 3 天">${esc(s.input)}</textarea></label>
 <button data-action="ai-preview" ${s.busy?'disabled':''}>生成发送预览</button>
 ${s.preview?`<div class="ai-preview"><h3>将发送给 AI 的内容</h3><label>可删改预览<textarea id="ai-preview-text" maxlength="500">${esc(s.preview.text)}</textarea></label>${s.preview.issue?`<p class="badge warning">${esc(s.preview.issue)}</p>`:''}<p class="muted">另附：当前偏好、房源代号及费用/通勤数值、配套类别汇总和查询时间。不附名称、地址、坐标、备注或聊天历史。自动检测不能保证识别全部个人信息，请自行检查。</p><div class="row"><button class="primary" data-action="ai-send" ${s.busy?'disabled':''}>${s.busy?'正在分析…':'确认并发送'}</button><button data-action="ai-cancel" ${s.busy?'disabled':''}>取消</button></div></div>`:''}
 <p class="muted">地点信息用于高德查询；AI 只接收经筛选的资料。AI 不可用时，可继续用手动表单和下方本地摘要。</p><p class="muted">代号对照（只在本机显示）：${p.houses.map(h=>esc(h.aiCode)+' = '+esc(h.title)).join('；')}</p>
 ${s.change?`<div class="ai-change" role="status"><strong>已调整</strong><ul>${s.change.changes.map(k=>`<li>${preferenceLabels[k]}：${esc(value(s.change.before[k]))} → ${esc(value(s.change.after[k]))}</li>`).join('')}</ul><button data-action="ai-undo">撤销本次修改</button></div>`:''}
 ${s.clarifications.length?`<p class="badge warning">需要你补充：${s.clarifications.map(k=>preferenceLabels[k]||'具体偏好').join('、')}。请写明具体数值；本次没有修改偏好。</p>${s.clarifications.some(k=>['rentBudgetMax','totalBudgetMax'].includes(k))?`<div class="row">${[200,500].map(n=>`<button data-action="ai-budget" data-amount="${n}">在已设预算上加 ${n} 元</button>`).join('')}</div>`:''}`:''}
 ${s.notes.length?`<p class="muted">地图无法判断：${s.notes.map(k=>noteLabels[k]).join('；')}。建议记入看房检查清单。</p>`:''}
 ${s.lines.length?`<h3>${s.source==='ai'?'AI 选择重点，数字来自当前证据':'本地摘要'}</h3>${stale?'<p class="badge warning">这份解读已过期，请按当前数据重新生成。</p>':''}<ul>${s.lines.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`:''}
 <details ${!s.lines.length?'open':''}><summary>当前本地比较摘要（始终可用）</summary><ul>${localSummary(evidence).map(x=>`<li>${esc(x)}</li>`).join('')}</ul></details></section>`;
}
export async function handleAiAction(action,p,button,{render,save,isCurrent,notice}){
 const s=state(p);if(s.busy)return;
 if(action==='ai-preview'){
  s.input=document.querySelector('#ai-input').value;s.mode=document.querySelector('#ai-mode').value;
  const input=s.input.trim()||(s.mode==='explain'?'比较房源的费用、通勤和未知数据':'');
  s.preview={...preparePreview(input,p),mode:s.mode};save();return;
 }
 if(action==='ai-cancel'){s.preview=null;notice('已取消，没有发送模型请求。');return;}
 if(action==='ai-undo'){undoPreference(p,s.change);s.change=null;p.updatedAt=new Date().toISOString();save();notice('已撤销，路线数据保持不变。');return;}
 if(action==='ai-budget'){
  const key=s.clarifications.includes('totalBudgetMax')?'totalBudgetMax':'rentBudgetMax',base=p.preference[key];
  if(base===null){notice('尚未设置预算，请先在输入框写明具体金额。');return;}
  s.input=(key==='totalBudgetMax'?'含交通总预算':'房租预算')+(base+Number(button.dataset.amount))+'元以内';s.preview=null;return;
 }
 if(action!=='ai-send'||!s.preview)return;
 const request={mode:s.preview.mode,message:document.querySelector('#ai-preview-text').value,confirmed:true,preference:structuredClone(p.preference),evidence:createAiEvidence(p)};
 filterAiRequest(request);const signature=fingerprint(p);s.busy=true;render();
 try{
  const response=await fetch(API_BASE+'/api/ai/analyze',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request),signal:AbortSignal.timeout(32000)});
  if(!response.ok)throw Error('分析请求未通过校验，请检查预览或稍后重试');
  const data=await response.json();
  if(!isCurrent(p)||signature!==fingerprint(p)){notice('项目或数据已改变，已丢弃这次过期回复。');return;}
  if(data.status==='degraded'){
   s.source='local';s.lines=[(fallbackText[data.code]||'AI 暂不可用')+'，本次没有修改偏好。',...localSummary(request.evidence)];s.signature=signature;s.clarifications=[];s.notes=[];
  }else if(data.status==='ok'&&data.mode===request.mode){
   if(request.mode==='preference'){
    const before=structuredClone(p.preference),oldUpdatedAt=p.updatedAt,valid=applyPreferenceReply(p,data.result,request.message);
    p.updatedAt=new Date().toISOString();
    try{save();}catch(error){p.preference=before;p.updatedAt=oldUpdatedAt;throw error;}
    s.clarifications=valid.needsClarification;s.notes=valid.unmappedNotes;s.change=valid.change||s.change;
    s.lines=[valid.change?'偏好已在本地更新，没有重新查询地图。':valid.needsClarification.length?'请补充具体数值，偏好保持原样。':'本次没有需要修改的白名单偏好。',...localSummary(createAiEvidence(p))];
   }else s.lines=renderExplanation(data.result,request.evidence);
   s.source='ai';s.signature=fingerprint(p);
  }else throw Error('模型响应无效');
  s.preview=null;
 }catch{
  if(isCurrent(p)){s.source='local';s.lines=['AI 暂不可用或输出未通过校验，本次没有修改偏好。',...localSummary(createAiEvidence(p))];s.signature=fingerprint(p);}
 }finally{s.busy=false;}
}

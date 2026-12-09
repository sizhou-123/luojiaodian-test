import {ensureViewing,selectedViewingHouses,viewingLegs,setViewingSelected,moveViewing,updateViewingRecord,queryViewingSegments,checklistLabels,checklistStates,viewingStatuses,viewingMapUrl} from './viewing.mjs';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const options=(items,current)=>Object.entries(items).map(([k,v])=>`<option value="${k}" ${current===k?'selected':''}>${v}</option>`).join('');
const marker=h=>{const url=viewingMapUrl(h.location);return url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">在高德查看地点 ↗</a>`:'<span class="muted">地点尚未确认，请先在房源页选点。</span>';};

export function viewingSummary(p,h){
 ensureViewing(p);const r=p.viewingRecords.find(r=>r.houseId===h.id);
 const checked=Object.entries(r.checklist).filter(([,v])=>v!=='unchecked');
 const visible=r.selectedForViewing||r.viewingStatus!=='pending'||r.fieldNotes||checked.length;
 return `<section class="viewing-summary"><div class="row"><button data-action="viewing-toggle" data-id="${h.id}">${r.selectedForViewing?'移出看房清单':'加入看房清单'}</button>${visible?`<span class="badge ${r.viewingStatus==='excluded'?'error':''}">看房：${viewingStatuses[r.viewingStatus]}${r.selectedForViewing?' · 已选':''}</span>`:''}<a href="#viewing">打开看房清单 →</a></div>${checked.length?`<p class="statusline">${checked.map(([k,v])=>checklistLabels[k]+'：'+checklistStates[v]).join('；')}</p>`:''}${r.fieldNotes?`<p class="field-notes">${esc(r.fieldNotes)}</p>`:''}${checked.length||r.fieldNotes||r.viewingStatus!=='pending'?'<small>现场记录与标记，不参与费用、通勤计算或排序。</small>':''}</section>`;
}
function routeSummary(result){
 if(!result||result.status==='idle')return '<p class="muted">尚未查询；仅点击按钮时调用高德。</p>';
 if(result.status==='loading')return '<p role="status">正在查询这一段…</p>';
 if(result.status!=='ok')return `<p class="badge warning">${esc(result.errorMessage||'暂无路线，请稍后重试或在高德查看地点。')}</p>`;
 return `<p class="statusline">${result.mode==='walking'?'步行参考':'公交 / 地铁参考'}：${result.durationMinutes.toFixed(1)} 分钟 · 换乘 ${result.transferCount??'未知'} 次 · 步行 ${result.walkMeters??'未知'} 米 · ${result.fareStatus==='complete'?result.fareYuan+' 元':'票价缺失（不按 0 元算）'}<br>${esc(result.routeSummary??'')}<br><small>查询于 ${new Date(result.queriedAt).toLocaleString('zh-CN')}${Date.now()-Date.parse(result.queriedAt)>86400000?' · 较早查询，建议刷新':''}</small></p>`;
}
export function viewingPage(p){
 ensureViewing(p);const selected=selectedViewingHouses(p),legs=viewingLegs(p);
 return `<h1>把候选房源，带到现场看看。</h1><p class="lead">勾选要看的房源，用上移、下移安排顺序。现场记录仅保存在当前浏览器；观察和排除标记不参与客观排序。</p>${p.isDemo?'<p class="badge warning">当前为公共站点演示，租金和固定费均为虚构，不代表实际房源。</p>':''}<section class="panel"><div class="row between"><h2>选择待看房源</h2><a href="#compare">返回通勤对比 →</a></div>${p.houses.length?`<div class="viewing-choices">${p.houses.map(h=>{const r=p.viewingRecords.find(r=>r.houseId===h.id);return `<label class="check"><input type="checkbox" data-viewing-select="${h.id}" ${r.selectedForViewing?'checked':''}><span>${esc(h.title)} <small>· ${viewingStatuses[r.viewingStatus]}</small></span></label>`;}).join('')}</div>`:'<p class="muted">还没有候选房源，<a href="#edit">先添加房源 →</a></p>'}<p id="viewing-save-state" class="muted" role="status">检查项、状态和现场备注会自动保存在本机；清理浏览器数据会丢失。</p></section>
 ${selected.length?selected.map((h,i)=>{const r=p.viewingRecords.find(r=>r.houseId===h.id);return `<article class="panel viewing-record" data-viewing-house="${h.id}"><div class="row between"><h2>第 ${i+1} 站 · ${esc(h.title)}</h2><div class="row"><button data-action="viewing-up" data-id="${h.id}" ${i===0?'disabled':''} aria-label="上移 ${esc(h.title)}">↑ 上移</button><button data-action="viewing-down" data-id="${h.id}" ${i===selected.length-1?'disabled':''} aria-label="下移 ${esc(h.title)}">↓ 下移</button></div></div><p class="statusline">${esc(h.location?.name??'地点未确认')}<br>${esc(h.location?.address??'')}</p><p>${marker(h)}</p><label>看房状态<select data-viewing-field="viewingStatus">${options(viewingStatuses,r.viewingStatus)}</select></label><h3>现场检查</h3><p class="muted">“已核实”表示你确认过这一项；好坏和收费细节请写在备注，有疑问可单独标记。</p><div class="fields">${Object.entries(checklistLabels).map(([k,v])=>`<label>${v}<select data-viewing-check="${k}">${options(checklistStates,r.checklist[k])}</select></label>`).join('')}</div><label class="viewing-notes">现场备注<textarea data-viewing-field="fieldNotes" maxlength="2000" placeholder="例如：临街噪声、采光时段、费用与合同待确认项">${esc(r.fieldNotes)}</textarea></label><small>最多 2000 字，原文仅在本机保存，不会自动发送给 AI。</small></article>`;}).join(''):'<div class="empty">先勾选至少一套房源，再记录检查项和现场情况。单套也能保存看房记录。</div>'}
 <section class="panel"><div class="row between"><h2>按顺序走，每段单独看</h2><button data-action="viewing-query" ${!legs.some(l=>l.originKey&&l.destinationKey)?'disabled':''}>查询未完成分段</button></div><p class="muted">仅查相邻两套房源之间的路线，不自动寻找最优顺序，也不合计为实时行程。查询失败不会清空现场记录，可重试单段或从上方地点链接到高德参考。</p>${legs.length?legs.map((l,i)=>`<div class="viewing-leg"><h3>第 ${i+1} 段 · ${esc(l.from.title)} → ${esc(l.to.title)}</h3>${!l.originKey||!l.destinationKey?'<p class="badge warning">这一段有地点未确认，请先在房源页选点。</p>':routeSummary(l.result)}<button data-action="viewing-query" data-key="${esc(l.key)}" ${!l.originKey||!l.destinationKey?'disabled':''}>${l.result?.status==='ok'?'刷新这一段':'查询 / 重试这一段'}</button></div>`).join(''):'<p class="muted">选择至少两套房源后显示相邻分段，单套无需算路。</p>'}</section>`;
}
function commit(p,change,save){
 ensureViewing(p);const before={records:structuredClone(p.viewingRecords),segments:structuredClone(p.viewingSegments),updatedAt:p.updatedAt};
 try{change();p.updatedAt=new Date().toISOString();save();}
 catch(e){p.viewingRecords=before.records;p.viewingSegments=before.segments;p.updatedAt=before.updatedAt;throw e;}
}
export async function handleViewingAction(action,p,button,{api,save,render,notice,isCurrent}){
 if(action==='viewing-toggle')commit(p,()=>{ensureViewing(p);const r=p.viewingRecords.find(r=>r.houseId===button.dataset.id);setViewingSelected(p,r.houseId,!r.selectedForViewing);},save);
 if(action==='viewing-up'||action==='viewing-down')commit(p,()=>moveViewing(p,button.dataset.id,action==='viewing-up'?-1:1),save);
 if(action==='viewing-query'){
  const result=await queryViewingSegments(p,data=>api('route',data,15000),{onlyKey:button.dataset.key??null,refresh:!!button.dataset.key,onUpdate:()=>{p.updatedAt=new Date().toISOString();save();if(isCurrent(p))render();}});
  notice(result.failed?`查询 ${result.queried} 段，${result.failed} 段未成功。已保留记录，请重试单段或在高德查看地点。`:result.queried?`已查询 ${result.queried} 段看房路线。`:'所有分段已有成功结果，需要时可单独刷新。');
 }
}
export function handleViewingInput(event,p,{save,render,notice}){
 const el=event.target,houseId=el.closest('[data-viewing-house]')?.dataset.viewingHouse;
 if(el.dataset.viewingSelect!==undefined){commit(p,()=>setViewingSelected(p,el.dataset.viewingSelect,el.checked),save);render();return true;}
 if(!houseId||!el.matches('[data-viewing-field],[data-viewing-check]'))return false;
 const patch=el.dataset.viewingCheck?{checklist:{...p.viewingRecords.find(r=>r.houseId===houseId).checklist,[el.dataset.viewingCheck]:el.value}}:{[el.dataset.viewingField]:el.value};
 try{commit(p,()=>updateViewingRecord(p,houseId,patch),save);const hint=document.querySelector('#viewing-save-state');if(hint)hint.textContent='已保存在当前浏览器。';if(event.type==='change'&&el.tagName==='SELECT')render();}
 catch(e){notice(e.message);if(el.tagName!=='TEXTAREA')render();}
 return true;
}

let retainerRenderVersion = 0;
async function renderRetainers(){
  const version = ++retainerRenderVersion;
  const container = document.getElementById('retainer-list');
  if(!document.getElementById('panel-retainer').classList.contains('active')) return;
  const filter=document.getElementById('ret-month-filter');
  const months=[...new Set(retainers.map(r=>retainerEarningsDate(r)?.slice(0,7)).filter(Boolean))].sort().reverse();
  const selected=months.includes(filter.value) ? filter.value : '';
  filter.replaceChildren(new Option('Tutti i mesi',''),...months.map(month=>new Option(formatMonthItalian(month),month)));
  filter.value=selected;
  const contracts=selected ? retainers.filter(r=>retainerEarningsDate(r)?.slice(0,7)===selected) : retainers;
  const profileAtStart=currentProfileId;
  container.textContent='Caricamento contratti…';
  const linkedIds = [...new Set(contracts.map(r=>r.linkedProfileId).filter(Boolean))];
  let linkedEntries = [];
  if(linkedIds.length){
    try{
      const snapshots = await Promise.all(linkedIds.map(async id=>{
        const profile = profiles.find(candidate=>candidate.id===id);
        if(!profile || !canViewUnifiedCalendar()) throw new Error('Profilo collegato non disponibile');
        const [content, calendar] = await Promise.all([
          window.storage.get('content-items::'+id, true),
          window.storage.get('calendar-assignments::'+id, true)
        ]);
        if(!content || !calendar) throw new Error('Calendario collegato non disponibile');
        return {profile, items:JSON.parse(content.value), assignments:JSON.parse(calendar.value)};
      }));
      linkedEntries = unifiedBuildEntries(snapshots);
    }catch(error){
      if(version===retainerRenderVersion){
        container.textContent = 'Impossibile aggiornare i retainer condivisi. Riapri Retainer per riprovare.';
        document.getElementById('retainer-timeline').replaceChildren();
        for(const key of ['earn','total','progress','done']) document.getElementById('ret-sum-'+key).textContent='—';
      }
      return;
    }
    if(version!==retainerRenderVersion || profileAtStart!==currentProfileId) return;
  }
  renderRetainerSummary(linkedEntries, contracts);
  renderRetainerTimeline(linkedEntries, contracts);
  if(contracts.length===0){
    container.innerHTML = '<div class="empty-hint">Nessun retainer registrato per questo profilo.</div>';
    return;
  }
  const levelRank = {critical:0, warn:1, ok:2};
  const sorted = [...contracts].sort((a,b)=>{
    const sa = computeRetainerStats(a, linkedEntries), sb = computeRetainerStats(b, linkedEntries);
    return levelRank[sa.level] - levelRank[sb.level];
  });

  container.innerHTML = sorted.map(r=>{
    if(editingRetainerId === r.id){
      return `<div class="ret-card" style="border-left-color:var(--teal);">
        <div class="form-row" style="margin-bottom:6px;">
          <input type="text" id="edit-ret-brand-${r.id}" value="${escapeHtml(r.brand)}" list="brand-list" placeholder="Marca">
          <input type="number" id="edit-ret-videos-${r.id}" value="${r.videosRequired}" min="1" placeholder="Video pattuiti" style="width:120px;">
        </div>
        <div class="form-row" style="margin-bottom:6px;">
          <label style="font-size:12px;color:var(--muted);align-self:center;">Inizio:</label>
          <input type="date" id="edit-ret-start-${r.id}" value="${r.start}">
          <label style="font-size:12px;color:var(--muted);align-self:center;">Fine:</label>
          <input type="date" id="edit-ret-end-${r.id}" value="${r.end}">
        </div>
        <div class="form-row" style="margin-bottom:8px;">
          <input type="number" id="edit-ret-price-${r.id}" value="${r.price}" min="0" step="0.01" placeholder="Prezzo pattuito ($)" style="width:160px;">
          <select id="edit-ret-price-type-${r.id}">
            <option value="video" ${r.priceType==='video'?'selected':''}>$ per video</option>
            <option value="total" ${r.priceType==='total'?'selected':''}>$ totale periodo</option>
          </select>
          <select id="edit-ret-payment-${r.id}">
            <option value="Bonifico bancario" ${r.paymentMethod==='Bonifico bancario'?'selected':''}>Bonifico bancario</option>
            <option value="BILL" ${r.paymentMethod==='BILL'?'selected':''}>BILL</option>
            <option value="PayPal" ${r.paymentMethod==='PayPal'?'selected':''}>PayPal</option>
            <option value="Altro" ${r.paymentMethod==='Altro'?'selected':''}>Altro</option>
          </select>
        </div>
        <div class="form-row" style="margin-bottom:8px;">
          ${canViewUnifiedCalendar() ? `<label>Includi anche i video di <select id="edit-ret-profile-${r.id}"><option value="">Solo questo profilo</option>${profiles.filter(profile=>profile.id!==currentProfileId).map(profile=>`<option value="${escapeHtml(profile.id)}" ${profile.id===r.linkedProfileId?'selected':''}>${escapeHtml(profile.handle)}</option>`).join('')}</select></label>` : ''}
          <input type="text" id="edit-ret-notes-${r.id}" value="${escapeHtml(r.notes||'')}" placeholder="Note" style="flex:1;">
        </div>
        <label class="form-row"><input type="checkbox" id="edit-ret-earn-at-end-${r.id}" ${r.earnAtEnd?'checked':''}> ${t('earn_at_end')}</label>
        <div class="actions">
          <button data-ret-save="${r.id}" style="background:var(--teal);color:var(--ink-2);border:none;">${t('btn_save')}</button>
          <button data-ret-cancel="${r.id}">${t('btn_cancel')}</button>
        </div>
      </div>`;
    }
    const s = computeRetainerStats(r, linkedEntries);
    const barColor = s.level==='critical' ? 'var(--red)' : s.level==='warn' ? 'var(--amber)' : 'var(--teal)';
    const pct = Math.min(100, Math.round(s.actualProgress*100));
    const priceLabel = r.priceType==='video' ? `$${r.price}/video` : `$${r.price} totale`;
    const paidDateTxt = r.paid && r.paidDate ? ` (${formatDateItalian(r.paidDate)})` : '';
    const paidBadge = r.paid
      ? `<button class="btn small" data-ret-paid="${r.id}" style="padding:4px 10px;font-size:10px;background:var(--teal);color:var(--ink-2);border:none;">${t('ret_pagato')}${paidDateTxt}</button>`
      : `<button class="btn small" data-ret-paid="${r.id}" style="padding:4px 10px;font-size:10px;background:var(--amber);color:var(--paper);">${t('ret_segna_pagato')}</button>`;
    const chip = (flag, label, active) => `<button data-ret-flag="${r.id}" data-flag="${flag}"
      style="font-size:10px;padding:4px 9px;border-radius:12px;border:1px solid ${active?'var(--teal)':'var(--line)'};background:${active?'rgba(62,142,126,0.2)':'transparent'};color:${active?'var(--teal)':'var(--muted)'};cursor:pointer;font-family:'Space Grotesk',sans-serif;">
      ${active?'✓ ':''}${label}</button>`;
    const doneDateTxt = r.manualDone && r.manualDoneDate ? ` (${formatDateItalian(r.manualDoneDate)})` : '';
    return `<div class="ret-card ${s.level}">
      <div class="ret-head">
        <div class="ret-brand">${escapeHtml(r.brand)}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <span class="ret-badge" style="background:rgba(247,242,231,0.1);color:var(--paper);">${s.phaseLabel}</span>
          <span class="ret-badge ${s.level}">${s.label}</span>
        </div>
      </div>
      <div class="ret-meta">${formatDateItalian(r.start)} → ${formatDateItalian(r.end)} · ${priceLabel} (valore contratto $${s.contractValue.toLocaleString('it-IT',{maximumFractionDigits:0})} → $${(r.videosRequired>0 ? s.contractValue/r.videosRequired : 0).toLocaleString('it-IT',{maximumFractionDigits:2})}/video) · ${escapeHtml(r.paymentMethod||'Non specificato')}${r.linkedProfileId ? ' · Include '+escapeHtml(profiles.find(profile=>profile.id===r.linkedProfileId)?.handle || 'profilo collegato') : ''}${r.notes ? ' · '+escapeHtml(r.notes) : ''}</div>
      <div class="ret-stats">
        <div class="ret-stat"><div class="v">${s.published}/${r.videosRequired}</div>pubblicati in calendario</div>
        <div class="ret-stat"><div class="v">${s.scheduled}</div>pianificati nel periodo</div>
        <div class="ret-stat"><div class="v">${s.remaining}</div>ancora da fare</div>
        <div class="ret-stat"><div class="v">${s.daysRemaining}</div>giorni rimasti</div>
        <div class="ret-stat"><div class="v">$${(r.videosRequired>0 ? s.contractValue/r.videosRequired : 0).toLocaleString('it-IT',{maximumFractionDigits:2})}</div>tariffa/video</div>
      </div>
      <div class="ret-bar-bg"><div class="ret-bar-fill" style="width:${pct}%;background:${barColor};"></div></div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;">
        ${chip('contractSigned',t('ret_contrattualizzato'), !!r.contractSigned)}
        ${chip('sampleArrived',t('ret_sample_arrivato'), !!r.sampleArrived)}
        ${chip('manualDone',t('ret_terminato_manuale')+doneDateTxt, !!r.manualDone)}
      </div>
      <div class="actions" style="align-items:center;">
        ${paidBadge}
        <button data-ret-edit="${r.id}">${t('ret_modifica')}</button>
        <button data-ret-dup="${r.id}">${t('ret_duplica')}</button>
        <button class="del" data-ret-del="${r.id}">${t('ret_elimina')}</button>
      </div>
    </div>`;
  }).join('');

  container.querySelectorAll('[data-ret-del]').forEach(btn=>{
    btn.addEventListener('click', ()=> deleteRetainer(btn.getAttribute('data-ret-del')));
  });
  container.querySelectorAll('[data-ret-dup]').forEach(btn=>{
    btn.addEventListener('click', ()=> duplicateRetainer(btn.getAttribute('data-ret-dup')));
  });
  container.querySelectorAll('[data-ret-paid]').forEach(btn=>{
    btn.addEventListener('click', ()=> toggleRetainerPaid(btn.getAttribute('data-ret-paid')));
  });
  container.querySelectorAll('[data-ret-flag]').forEach(btn=>{
    btn.addEventListener('click', ()=> toggleRetainerFlag(btn.getAttribute('data-ret-flag'), btn.getAttribute('data-flag')));
  });
  container.querySelectorAll('[data-ret-edit]').forEach(btn=>{
    btn.addEventListener('click', ()=> startEditRetainer(btn.getAttribute('data-ret-edit')));
  });
  container.querySelectorAll('[data-ret-save]').forEach(btn=>{
    btn.addEventListener('click', ()=> saveEditRetainer(btn.getAttribute('data-ret-save')));
  });
  container.querySelectorAll('[data-ret-cancel]').forEach(btn=>{
    btn.addEventListener('click', cancelEditRetainer);
  });
}

document.getElementById('ret-month-filter').addEventListener('change',renderRetainers);

/* ---------- affiliazioni ---------- */
document.getElementById('add-aff-btn').addEventListener('click', async ()=>{
  const monthVal = document.getElementById('aff-month').value; // "YYYY-MM"
  const amount = parseFloat(document.getElementById('aff-amount').value) || 0;
  const notes = document.getElementById('aff-notes').value.trim();
  if(!monthVal || !amount){ alert('Servono mese e importo.'); return; }
  affiliateEntries.push({id:uid(), date: monthVal+'-01', monthLabel: monthVal, amount, notes, createdAt:Date.now()});
  document.getElementById('aff-amount').value='';
  document.getElementById('aff-notes').value='';
  await saveAffiliateEntries();
  render();
});

function deleteAffiliateEntry(id){
  affiliateEntries = affiliateEntries.filter(e=>e.id!==id);
  saveAffiliateEntries();
  render();
}

function formatMonthItalian(monthKey){
  if(!monthKey) return '';
  const [y,m] = monthKey.split('-').map(Number);
  return MONTH_LABELS[m-1] + ' ' + y;
}

function renderAffiliateList(){
  const container = document.getElementById('affiliate-list');
  if(affiliateEntries.length===0){
    container.innerHTML = '<div class="empty-hint">' + t('aff_none') + '</div>';
    return;
  }
  const sorted = [...affiliateEntries].sort((a,b)=> b.monthLabel.localeCompare(a.monthLabel));
  container.innerHTML = sorted.map(e=>`
    <div class="agenda-row">
      <span class="tag personal" style="min-width:110px;text-align:center;">${formatMonthItalian(e.monthLabel)}</span>
      <span class="agenda-title" style="font-family:'Fraunces',serif;font-weight:700;color:var(--amber-strong);">$${e.amount.toLocaleString('it-IT',{maximumFractionDigits:2})}</span>
      <span class="agenda-title" style="color:var(--muted);font-size:11px;">${e.notes ? escapeHtml(e.notes) : ''}</span>
      <div class="agenda-actions">
        <button class="del" data-aff-del="${e.id}">${t('btn_del')}</button>
      </div>
    </div>`).join('');
  container.querySelectorAll('[data-aff-del]').forEach(btn=>{
    btn.addEventListener('click', ()=> deleteAffiliateEntry(btn.getAttribute('data-aff-del')));
  });
}

/* ---------- riepilogo guadagni ---------- */
function updateEarnPeriodInputs(){
  const period = document.getElementById('earn-period').value;
  document.getElementById('earn-day').style.display = period==='giorno' ? 'inline-block':'none';
  document.getElementById('earn-week-anchor').style.display = period==='settimana' ? 'inline-block':'none';
  document.getElementById('earn-month').style.display = period==='mese' ? 'inline-block':'none';
  document.getElementById('earn-year').style.display = period==='anno' ? 'inline-block':'none';
  document.getElementById('earn-start').style.display = period==='personalizzato' ? 'inline-block':'none';
  document.getElementById('earn-dash').style.display = period==='personalizzato' ? 'inline-block':'none';
  document.getElementById('earn-end').style.display = period==='personalizzato' ? 'inline-block':'none';
}

function computeEarnRange(){
  const period = document.getElementById('earn-period').value;
  let start, end;
  if(period==='giorno'){
    const v = document.getElementById('earn-day').value;
    start = end = v;
  } else if(period==='settimana'){
    const v = document.getElementById('earn-week-anchor').value;
    if(!v) return {start:null,end:null};
    const wStart = startOfWeek(new Date(v));
    const wEnd = addDays(wStart,6);
    start = dkey(wStart); end = dkey(wEnd);
  } else if(period==='mese'){
    const v = document.getElementById('earn-month').value;
    if(!v) return {start:null,end:null};
    const [y,m] = v.split('-').map(Number);
    start = dkey(new Date(y,m-1,1)); end = dkey(new Date(y,m,0));
  } else if(period==='anno'){
    const y = parseInt(document.getElementById('earn-year').value);
    if(!y) return {start:null,end:null};
    start = y+'-01-01'; end = y+'-12-31';
  } else {
    start = document.getElementById('earn-start').value;
    end = document.getElementById('earn-end').value;
  }
  return {start, end};
}

function retainerEarningsDate(r){
  return r.earnAtEnd ? r.end : r.start;
}

let earningsRequest=0;

async function readEarningsProfiles(){
  if(!canViewUnifiedCalendar()){
    const profile=profiles.find(p=>p.id===currentProfileId);
    return [{handle:profile?.handle||'', affiliates:affiliateEntries, retainers}];
  }
  const token=await getValidAccessToken();
  if(!token) throw new Error('Session expired');
  async function readEntries(key){
    const params=new URLSearchParams({key:'eq.'+key,select:'value'});
    const response=await fetch(SUPABASE_URL+'/rest/v1/storage?'+params,{
      headers:{apikey:SUPABASE_ANON_KEY,Authorization:'Bearer '+token}
    });
    if(!response.ok) throw new Error('Earnings unavailable');
    const rows=await response.json();
    const entries=rows.length ? JSON.parse(rows[0].value) : [];
    if(!Array.isArray(entries)) throw new Error('Invalid earnings data');
    return entries;
  }
  return Promise.all(profiles.map(async profile=>{
    const [affiliates,contracts]=await Promise.all([
      readEntries('affiliate-entries::'+profile.id),readEntries('retainers::'+profile.id)
    ]);
    return {handle:profile.handle,affiliates,retainers:contracts};
  }));
}

function groupEarnings(sources,start,end){
  const groups=new Map();
  function account(handle){
    const key=handle.toLowerCase();
    if(!groups.has(key)) groups.set(key,{handle,affiliateCents:0,retainerCents:0,lines:[]});
    return groups.get(key);
  }
  for(const source of sources) account(source.handle);
  for(const source of sources){
    for(const entry of source.affiliates){
      if(!entry.date || entry.date<start || entry.date>end) continue;
      const note=String(entry.notes||'').trim();
      const group=account(/^@[A-Za-z0-9._]+$/.test(note)?note:source.handle);
      const cents=Math.round(Number(entry.amount)*100);
      group.affiliateCents+=cents;
      group.lines.push({type:'aff',date:entry.date,cents,note});
    }
    for(const contract of source.retainers){
      const date=retainerEarningsDate(contract);
      if(!date || date<start || date>end) continue;
      const cents=Math.round(Number(contract.price)*100)*(contract.priceType==='video'?contract.videosRequired:1);
      const group=account(source.handle);
      group.retainerCents+=cents;
      group.lines.push({type:'ret',date,cents,brand:contract.brand,note:contract.notes,linkedId:contract.linkedProfileId});
    }
  }
  return [...groups.values()];
}

async function generateEarningsSummary(){
  const request=++earningsRequest;
  if(!document.getElementById('panel-guadagni').classList.contains('active')) return;
  const {start, end} = computeEarnRange();
  const breakdownEl = document.getElementById('earn-breakdown');
  if(!start || !end){
    document.getElementById('earn-aff-total').textContent = '$0';
    document.getElementById('earn-ret-total').textContent = '$0';
    document.getElementById('earn-grand-total').textContent = '$0';
    breakdownEl.innerHTML = '';
    return;
  }

  const ownerView=canViewUnifiedCalendar();
  const activeId=currentProfileId;
  const stillCurrent=()=>request===earningsRequest && activeId===currentProfileId && ownerView===canViewUnifiedCalendar();
  for(const id of ['earn-aff-total','earn-ret-total','earn-grand-total']) document.getElementById(id).textContent='…';
  breakdownEl.textContent='';
  let sources;
  try{
    sources=await readEarningsProfiles();
  }catch(error){
    if(stillCurrent()){
      breakdownEl.textContent='Impossibile leggere tutti i guadagni. Riapri il riepilogo per riprovare.';
      for(const id of ['earn-aff-total','earn-ret-total','earn-grand-total']) document.getElementById(id).textContent='—';
    }
    return;
  }
  if(!stillCurrent()) return;
  const groups=groupEarnings(sources,start,end);
  const money=cents=>'$'+(cents/100).toLocaleString('it-IT',{maximumFractionDigits:2});
  const affiliateCents=groups.reduce((sum,g)=>sum+g.affiliateCents,0);
  const retainerCents=groups.reduce((sum,g)=>sum+g.retainerCents,0);
  document.getElementById('earn-aff-total').textContent=money(affiliateCents);
  document.getElementById('earn-ret-total').textContent=money(retainerCents);
  document.getElementById('earn-grand-total').textContent=money(affiliateCents+retainerCents);

  breakdownEl.innerHTML=groups.map(group=>{
    const rows=group.lines.sort((a,b)=>b.date.localeCompare(a.date)).map(line=>{
      const affiliate=line.type==='aff';
      const linked=ownerView && line.linkedId && profiles.find(p=>p.id===line.linkedId);
      const details=[affiliate?formatMonthItalian(line.date.slice(0,7)):formatDateItalian(line.date),
        line.brand,linked?'Video anche su '+linked.handle:'',line.note?'Nota · '+line.note:''].filter(Boolean);
      return `<div class="agenda-row"><span class="tag ${affiliate?'personal':'shop'}">${affiliate?'Affiliazione':'Retainer'}</span>
        <span class="agenda-title">${escapeHtml(details.join(' · '))}</span><strong>${money(line.cents)}</strong></div>`;
    }).join('');
    return `<section class="progress-block"><div class="top"><strong>${escapeHtml(group.handle)}</strong>
      <strong>Totale ${money(group.affiliateCents+group.retainerCents)}</strong></div>
      <p>Affiliazioni ${money(group.affiliateCents)} · Retainer ${money(group.retainerCents)}</p>${rows}</section>`;
  }).join('');
}

document.querySelector('.tab-btn[data-tab="guadagni"]').addEventListener('click',()=>queueMicrotask(generateEarningsSummary));
document.getElementById('earn-period').addEventListener('change', ()=>{ updateEarnPeriodInputs(); generateEarningsSummary(); });
['earn-day','earn-week-anchor','earn-month','earn-year','earn-start','earn-end'].forEach(id=>{
  document.getElementById(id).addEventListener('change', generateEarningsSummary);
});

function targetStatusForRole(){
  if(currentRole === 'admin') return 'editato';
  if(currentRole === 'editor') return 'girato';
  return null;
}

async function getLastSeenTs(status){
  try{
    const r = await window.storage.get('last-seen-'+status+'::'+currentProfileId, false);
    return r ? parseInt(r.value) : 0;
  }catch(e){ return 0; }
}
async function setLastSeenTs(status, ts){
  try{ await window.storage.set('last-seen-'+status+'::'+currentProfileId, String(ts), false); }catch(e){}
}

let currentNotifications = [];

async function computeNotifications(){
  const targetStatus = targetStatusForRole();
  if(!targetStatus || isGuestMode) return [];
  const lastSeen = await getLastSeenTs(targetStatus);
  const newItems = items.filter(it => it.status === targetStatus && (it.statusUpdatedAt || 0) > lastSeen);
  return newItems
    .sort((a,b)=> (b.statusUpdatedAt||0) - (a.statusUpdatedAt||0))
    .map(it=>{
      let msg;
      if(targetStatus === 'girato'){
        const marca = it.brand || (it.type==='personal' ? t('personal_brand') : t('shop'));
        msg = t('notif_girato_msg').replace('{marca}', marca);
      } else {
        const d = findAssignedDate(it.id);
        msg = t('notif_editato_msg').replace('{data}', d ? formatDateItalian(d) : '—');
      }
      return { id: it.id, msg, ts: it.statusUpdatedAt || 0 };
    });
}

async function renderNotificationBell(){
  const bell = document.getElementById('notif-bell');
  const badge = document.getElementById('notif-badge');
  const targetStatus = targetStatusForRole();
  if(!targetStatus || isGuestMode){ bell.style.display = 'none'; return; }

  currentNotifications = await computeNotifications();
  bell.style.display = 'inline-block';
  if(currentNotifications.length > 0){
    badge.style.display = 'flex';
    badge.textContent = currentNotifications.length > 99 ? '99+' : currentNotifications.length;
  } else {
    badge.style.display = 'none';
  }
  document.getElementById('notif-panel-title').textContent = t('notif_title');
  document.getElementById('notif-clear-btn').textContent = t('notif_clear');
  renderNotificationList();
}

function renderNotificationList(){
  const list = document.getElementById('notif-list');
  if(currentNotifications.length === 0){
    list.innerHTML = `<div style="padding:16px 14px;color:var(--muted);font-size:12px;font-style:italic;">${t('notif_empty')}</div>`;
    return;
  }
  list.innerHTML = currentNotifications.map(n => `
    <div class="notif-item" data-notif-id="${n.id}" style="padding:10px 14px;border-bottom:1px solid var(--line);font-size:12.5px;cursor:pointer;">
      ${escapeHtml(n.msg)}
    </div>`).join('');
  list.querySelectorAll('.notif-item').forEach(row=>{
    row.addEventListener('mouseenter', ()=> row.style.background='rgba(247,242,231,0.06)');
    row.addEventListener('mouseleave', ()=> row.style.background='');
    row.addEventListener('click', ()=> jumpToNotification(row.getAttribute('data-notif-id')));
  });
}

async function jumpToNotification(itemId){
  const targetStatus = targetStatusForRole();
  document.getElementById('notif-panel').style.display = 'none';
  document.querySelectorAll('.tab-btn').forEach(b=>b.classList.remove('active'));
  document.querySelectorAll('.panel').forEach(p=>p.classList.remove('active'));
  document.querySelector('.tab-btn[data-tab="backlog"]').classList.add('active');
  document.getElementById('panel-backlog').classList.add('active');
  document.getElementById('backlog-status-filter').value = targetStatus;
  document.getElementById('backlog-search').value = '';
  await setLastSeenTs(targetStatus, Date.now());
  render();
}

document.getElementById('notif-bell').addEventListener('click', (e)=>{
  e.stopPropagation();
  const panel = document.getElementById('notif-panel');
  panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
});
document.getElementById('notif-clear-btn').addEventListener('click', async (e)=>{
  e.stopPropagation();
  const targetStatus = targetStatusForRole();
  if(!targetStatus) return;
  await setLastSeenTs(targetStatus, Date.now());
  render();
});
document.addEventListener('click', (e)=>{
  const panel = document.getElementById('notif-panel');
  const bell = document.getElementById('notif-bell');
  if(panel && panel.style.display!=='none' && !panel.contains(e.target) && !bell.contains(e.target)){
    panel.style.display = 'none';
  }
});

function applyItemStatus(it, status){
  it.status = status;
  it.statusUpdatedAt = Date.now();
  if(status === 'girato'){
    it.giratoDate = dkey(new Date());
    // se si torna indietro da editato, l'editing non conta più nel conteggio dell'editor
    it.editatoDate = null;
    it.editatoViaTransition = false;
  }
  if(status === 'editato'){
    it.editatoDate = dkey(new Date());
    it.editatoViaTransition = true; // vero passaggio girato->editato, conta nel conteggio editor
  }
}
function setStatus(id, status){
  const it = items.find(i=>i.id===id);
  if(it) applyItemStatus(it, status);
  saveItems(); render();
}
function deleteItem(id){
  items = items.filter(i=>i.id!==id);
  for(const k in assignments){ if(assignments[k]===id) delete assignments[k]; }
  saveItems(); saveAssignments(); render();
}
function nextStatus(s){ const i=STATUSES.indexOf(s); return i<STATUSES.length-1?STATUSES[i+1]:null; }
function prevStatus(s){ const i=STATUSES.indexOf(s); return i>0?STATUSES[i-1]:null; }


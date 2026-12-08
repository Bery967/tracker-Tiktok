import {validate, digest, prepare, commit} from './riassetto.mjs';

const pendingKey='ciak-riassetto-in-corso-v1';
const stageLabels={idea:'Da girare',girato:'Girato',editato:'Editato'};
function requireAdmin() {
  if (!window.canViewUnifiedCalendar?.() || !window.storage?.replaceIfCurrent) {
    throw Error('È necessario accedere al tracker come amministratore.');
  }
  return window.storage;
}
async function readKey(key) {
  const entry=await requireAdmin().get(key);
  if (!entry || typeof entry.value!=='string') throw Error('Lettura non riuscita: '+key);
  return JSON.parse(entry.value);
}
function displaySlot(slot) {
  const [day,type,index]=slot.split('::');
  return day+' · '+(type==='shop'?'Shop':'Personale')+' '+(Number(index)+1);
}
function normalize(plan) {
  validate(plan);
  return {version:1,sourceProfile:plan.sourceProfile,destinationProfile:plan.destinationProfile,
    moves:plan.moves.map(({id,from,to,toProfile,status})=>({id,from,to,toProfile,status}))};
}
function loadPending() {
  const text=localStorage.getItem(pendingKey);
  return text?JSON.parse(text):null;
}
let instance;
export async function openTransfer() {
  requireAdmin();
  if (!instance) instance=build();
  if (instance.dialog.open) return;
  await instance.open();
}
function build(){
  const dialog=document.createElement('dialog');
  dialog.id='riassetto-dialog';
  dialog.setAttribute('aria-labelledby','riassetto-heading');
  dialog.innerHTML=`
    <style>
    #riassetto-dialog{width:min(50rem,94vw);max-height:88vh;overflow:auto;margin:auto;padding:1.4rem;border:1px solid var(--line,#aaa);border-radius:1rem;background:var(--paper,#fff);color:var(--ink,#222);box-sizing:border-box}
    #riassetto-dialog::backdrop{background:#0009}
    #riassetto-dialog h2{margin:0;font:inherit;font-size:1.5rem;font-weight:bold}
    #riassetto-dialog header,#riassetto-dialog .controls{display:flex;align-items:center;gap:.7rem;justify-content:space-between;flex-wrap:wrap}
    #riassetto-dialog fieldset{margin:.8rem 0;padding:.7rem;border:1px solid var(--line,#aaa);border-radius:.5rem}
    #riassetto-dialog .filters{display:grid;grid-template-columns:repeat(auto-fit,minmax(12rem,1fr));gap:.5rem}
    #riassetto-dialog .filters label{display:grid;gap:.25rem}
    #riassetto-dialog label,#riassetto-dialog input,#riassetto-dialog select,#riassetto-dialog button{font:inherit}
    #riassetto-dialog input,#riassetto-dialog select{max-width:100%}
    #riassetto-dialog button{padding:.35rem .7rem;cursor:pointer}
    #riassetto-dialog .cards label{display:flex;align-items:start;gap:.5rem;padding:.3rem 0}
    #riassetto-dialog .cards input{width:auto;margin-top:.25rem}
    #riassetto-dialog [hidden]{display:none!important}
    #riassetto-dialog .scroll{overflow-x:auto}
    #riassetto-dialog table{width:100%;border-collapse:collapse;font-size:.88rem}
    #riassetto-dialog th,#riassetto-dialog td{text-align:left;padding:.34rem;border-bottom:1px solid var(--line,#aaa)}
    #riassetto-dialog [role=status]{min-height:1.5rem;margin:.5rem 0}
    </style>
    <header><h2 id="riassetto-heading">Sposta su un altro profilo</h2><button type="button" data-ui="close">Chiudi</button></header>
    <fieldset data-ui="controls"><div class="filters">
    <label>Profilo di origine<select data-ui="source"></select></label><label>Profilo di arrivo<select data-ui="dest"></select></label>
    <label>Data in calendario<input data-ui="from" type="date"></label><label>Data di arrivo<input data-ui="to" type="date"></label></div>
    <div class="cards" data-ui="cards"></div>
    <button type="button" data-ui="manual">Anteprima degli spostamenti</button></fieldset>
    <fieldset data-ui="importer"><legend>Importa piano JSON</legend>
      <input type="file" data-ui="file" accept=".json,application/json" aria-label="Piano JSON">
      <button type="button" data-ui="fileCheck">Verifica il file</button>
    </fieldset>
    <div data-ui="recovery" hidden><button type="button" data-ui="resume">Rivedi il piano interrotto</button>
    <button type="button" data-ui="release">Controlla lo stato e chiudi il recupero</button></div>
    <p role="status" aria-live="polite" data-ui="status"></p>
    <div class="scroll"><table data-ui="table" hidden><thead><tr><th>Contenuto</th><th>Stato</th><th>Origine</th><th>Destinazione</th></tr></thead><tbody></tbody></table></div>
    <button type="button" data-ui="apply" hidden>Applica le modifiche</button>`;
  document.body.append(dialog);
  const el=Object.fromEntries(Array.from(dialog.querySelectorAll('[data-ui]'),n=>[n.dataset.ui,n]));
  let job=null, activePlan=null, busy=false, loading=0, profiles=[];
  function status(text){el.status.textContent=text;}
  function reset(){
    job=null;activePlan=null;el.table.hidden=true;el.apply.hidden=true;
    el.table.tBodies[0].replaceChildren();
  }
  function pendingButton(){el.recovery.hidden=!localStorage.getItem(pendingKey);}
  function chooseDest(){
    for(const option of el.dest.options)option.disabled=option.value===el.source.value;
    if(!el.dest.value || el.dest.value===el.source.value)el.dest.value=profiles.find(p=>p.id!==el.source.value)?.id || '';
  }
  async function populate(){
    reset();const token=++loading;
    el.cards.replaceChildren();el.manual.disabled=true;
    const source=el.source.value, day=el.from.value;
    if(!source || !day)return;
    const [items,slots]=await Promise.all([readKey('content-items::'+source),readKey('calendar-assignments::'+source)]);
    if(token!==loading)return;
    const byId=new Map(items.map(item=>[item.id,item]));
    for(const [slot,id] of Object.entries(slots).filter(([k])=>k.startsWith(day+'::')).sort(([a],[b])=>a.localeCompare(b,undefined,{numeric:true}))) {
      const row=byId.get(id);
      if(!row || !Object.hasOwn(stageLabels,row.status))continue;
      const label=document.createElement('label'),checkbox=document.createElement('input');
      checkbox.type='checkbox';checkbox.value=row.id;checkbox.dataset.slot=slot;checkbox.dataset.status=row.status;
      const product=[row.brand,row.suppType].filter(Boolean).join(' · ') || (row.type==='shop'?'Shop':'Marca personale');
      label.append(checkbox,document.createTextNode(product+' · '+stageLabels[row.status]+(row.hook?' · '+row.hook:'')));
      el.cards.append(label);
    }
    if(!el.cards.childElementCount)status('Nessuna scheda da spostare per questo giorno.');
    else status('Seleziona le schede da spostare.');
  }
  function manualReady(){el.manual.disabled=!el.to.value || !el.dest.value || !el.cards.querySelector(':checked');}
  async function guarded(fn){
    if(busy)return;
    busy=true;el.controls.disabled=true;el.importer.disabled=true;el.apply.disabled=true;el.close.disabled=true;el.resume.disabled=true;el.release.disabled=true;
    try{await fn();}catch(e){reset();status(e.message);}
    finally{busy=false;el.controls.disabled=false;el.importer.disabled=false;el.apply.disabled=false;el.close.disabled=false;el.resume.disabled=false;el.release.disabled=false;pendingButton();}
  }
  async function preview(raw){
    reset(); const plan=normalize(raw);
    if(![plan.sourceProfile,plan.destinationProfile].every(name=>profiles.some(p=>p.id===name)))throw Error('Profilo assente nel tracker.');
    const key='ciak-riassetto-v1:'+await digest(plan), pending=loadPending();
    if(pending && pending.key!==key)throw Error('Rivedi prima il piano interrotto per verificare le schede già trasferite.');
    const memo=JSON.parse(localStorage.getItem(key) || 'null');
    const result=await prepare(requireAdmin(),plan,memo,true);
    localStorage.setItem(key,JSON.stringify(result.journal));
    for(const row of result.rows){
      const tr=el.table.tBodies[0].insertRow();
      for(const value of [[row.brand,row.product].filter(Boolean).join(' · ')||'Marca personale',stageLabels[row.status],
        plan.sourceProfile+' · '+displaySlot(row.from),row.toProfile+' · '+displaySlot(row.to)]) tr.insertCell().textContent=value;
    }
    job=result;activePlan=plan;
    el.table.hidden=false;el.apply.hidden=false;
    status(result.rows.length+' schede verificate. Controlla profili e date prima di applicare.');
  }
  async function refreshApp(){
    const profileId=currentProfileId;
    const [currentItems,currentSlots]=await Promise.all([readKey('content-items::'+profileId),readKey('calendar-assignments::'+profileId)]);
    if(profileId===currentProfileId) {items=currentItems;assignments=currentSlots;window.render();}
    await window.refreshUnifiedCalendar();
  }
  el.close.onclick=()=>dialog.close();
  dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
  el.source.onchange=()=>{chooseDest();populate().catch(e=>status(e.message));};
  el.from.onchange=()=>{el.to.value=el.from.value;populate().catch(e=>status(e.message));};
  el.cards.onchange=()=>{reset();manualReady();};
  for(const name of ['dest','to'])el[name].onchange=()=>{reset();manualReady();};
  el.file.onchange=()=>{reset();el.fileCheck.disabled=!el.file.files.length;};
  el.manual.onclick=()=>guarded(async()=>{
    const sourceProfile=el.source.value,destinationProfile=el.dest.value,day=el.to.value;
    const taken=await readKey('calendar-assignments::'+destinationProfile),moves=[];
    for(const input of el.cards.querySelectorAll(':checked')){
      const from=input.dataset.slot,type=from.split('::')[1],prefix=day+'::'+type+'::';
      let index=0;
      while(Object.hasOwn(taken,prefix+index))index++;
      const to=prefix+index;taken[to]=input.value;
      moves.push({id:input.value,from,status:input.dataset.status,toProfile:destinationProfile,to});
    }
    await preview({version:1,sourceProfile,destinationProfile,moves});
  });
  el.fileCheck.onclick=()=>guarded(async()=>{await preview(JSON.parse(await el.file.files[0].text()));});
  el.resume.onclick=()=>guarded(async()=>{await preview(loadPending().plan);});
  el.release.onclick=()=>guarded(async()=>{
    reset();
    const pending=loadPending(),plan=pending.plan;
    const positions=await Promise.all([plan.sourceProfile,plan.destinationProfile].map(async profile=>{
      const [cards,slots]=await Promise.all([readKey('content-items::'+profile),readKey('calendar-assignments::'+profile)]);
      return {profile,ids:new Set(cards.map(row=>row.id)),slots};
    }));
    const lines=plan.moves.map(move=>{
      const places=positions.filter(p=>p.ids.has(move.id)).map(p=>{
        const dates=Object.entries(p.slots).filter(([,id])=>id===move.id).map(([k])=>displaySlot(k));
        return p.profile+' · '+(dates.join(', ')||'senza data');
      });
      return move.id+' — '+(places.join(' e ')||'scheda assente');
    });
    if(window.confirm(lines.join('\n')+'\n\nChiudere il promemoria di recupero per poter preparare un nuovo piano? I dati del tracker resteranno nello stato indicato.')){
      localStorage.removeItem(pendingKey);localStorage.removeItem(pending.key);
      await refreshApp();status('Recupero chiuso. Puoi preparare un nuovo piano con le posizioni attuali.');
    }
  });
  el.apply.onclick=()=>guarded(async()=>{
    const storage=requireAdmin(),plan=activePlan;
    if(!job || !plan)throw Error('Apri prima una nuova anteprima.');
    const key='ciak-riassetto-v1:'+await digest(plan);
    localStorage.setItem(pendingKey,JSON.stringify({key,plan}));
    try{
      await commit(storage,job,requireAdmin,(i,total)=>status('Verifica e salvataggio '+i+' / '+total));
    }catch(error){
      try{await refreshApp();}catch{}
      throw Error(error.message+' Riapri il piano interrotto per verificare prima di riprendere.');
    }
    localStorage.removeItem(pendingKey);localStorage.removeItem(key);
    const count=job.rows.length;
    reset();
    try{await refreshApp();await populate();}catch{status(count+' schede verificate sul server. Ricarica il tracker per aggiornare la vista.');return;}
    status(count+' schede salvate e verificate rileggendo entrambi i profili.');
  });
  return {dialog,open:async()=>{
    reset();el.file.value='';el.fileCheck.disabled=true;
    dialog.showModal();
    await guarded(async()=>{
      profiles=await readKey('profiles');
      if(!Array.isArray(profiles) || profiles.length<2)throw Error('Servono almeno due profili.');
      for(const select of [el.source,el.dest])select.replaceChildren(...profiles.map(p=>new Option(p.handle || p.id,p.id)));
      if(typeof currentProfileId==='string' && profiles.some(p=>p.id===currentProfileId))el.source.value=currentProfileId;
      chooseDest();
      const now=new Date(),date=[now.getFullYear(),String(now.getMonth()+1).padStart(2,'0'),String(now.getDate()).padStart(2,'0')].join('-');
      el.from.value=date;el.to.value=date;
      await populate();pendingButton();
    });
  }};
}

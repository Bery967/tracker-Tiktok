const fail = message => { throw new Error(message); };
const ids = value => new Set(value).size === value.length;
const same = (a,b) => canonical(a) === canonical(b);
const own = (map, key) => Object.prototype.hasOwnProperty.call(map, key);
export function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  return JSON.stringify(value);
}
export async function digest(value) {
  const bytes = new TextEncoder().encode(canonical(value));
  const result = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(result), b => b.toString(16).padStart(2,'0')).join('');
}
function slotType(slot) {
  const match = /^(\d{4}-\d{2}-\d{2})::(shop|personal)::(0|[1-9]\d*)$/.exec(slot);
  if (!match) fail('Slot non valido: ' + slot);
  const day = new Date(match[1] + 'T12:00:00Z');
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0,10) !== match[1]) fail('Data non valida: ' + match[1]);
  return match[2];
}
export function validate(plan) {
  if (plan?.version !== 1 || !Array.isArray(plan.moves) || !plan.moves.length) fail('Serve un piano versione 1 con almeno una scheda.');
  const profiles = [plan.sourceProfile,plan.destinationProfile];
  if (!ids(profiles) || !profiles.every(x => typeof x === 'string' && /^[a-z0-9._-]+$/i.test(x))) fail('Profili non validi.');
  for (const move of plan.moves) {
    if (!move || typeof move.id !== 'string' || !move.id || !['idea','girato','editato'].includes(move.status)) fail('ID o stato non ammesso.');
    if (!profiles.includes(move.toProfile)) fail('Destinazione sconosciuta.');
    if (slotType(move.from) !== slotType(move.to)) fail('Il tipo di video cambierebbe: ' + move.id);
    if (move.from === move.to && move.toProfile === profiles[0]) fail('Spostamento nullo: ' + move.id);
  }
  if (!ids(plan.moves.map(m=>m.id)) || !ids(plan.moves.map(m=>m.from)) ||
      !ids(plan.moves.map(m=>m.toProfile + '/' + m.to))) fail('Ripetizione di ID, origine o destinazione nel piano.');
  return profiles;
}
export function storageKeys(plan) {
  const [src,dst] = validate(plan);
  return {destinationItems:'content-items::'+dst, destinationSlots:'calendar-assignments::'+dst,
          sourceSlots:'calendar-assignments::'+src, sourceItems:'content-items::'+src};
}
function positions(map,id) { return Object.keys(map).filter(k=>map[k] === id); }
function place(map, slot, id) {
  if (own(map,slot) && map[slot] !== id) fail('Slot occupato: ' + slot);
  map[slot] = id;
}
export function project(plan, before) {
  validate(plan);
  const {sourceItems,sourceSlots,destinationItems,destinationSlots} = before;
  for (const list of [sourceItems,destinationItems]) {
    if (!Array.isArray(list) || !ids(list.map(r=>r.id))) fail('Archivio schede non valido o ID ripetuti.');
  }
  for (const map of [sourceSlots,destinationSlots]) {
    if (!map || Array.isArray(map) || typeof map !== 'object') fail('Calendario non valido.');
  }
  const inSource = new Map(sourceItems.map(i=>[i.id,i]));
  const inDest = new Map(destinationItems.map(i=>[i.id,i]));
  const targets = {...destinationSlots}, remaining = {...sourceSlots}, destCards = destinationItems.slice();
  const transferred = new Set(), rows = [];
  for (const move of plan.moves) {
    const {id,from,to,toProfile,status} = move;
    const cross = toProfile === plan.destinationProfile;
    const source = inSource.get(id), dest = inDest.get(id);
    const card = source || (cross && dest);
    if (!card || card.status !== status || card.type !== slotType(from)) fail('Scheda assente, pubblicata o cambiata: ' + id);
    if (dest && (!cross || (source && !same(dest,source)))) fail('ID già in uso con dati differenti: ' + id);
    const initial = positions(sourceSlots,id), final = positions(destinationSlots,id);
    if (initial.length > 1 || final.length > 1) fail('Scheda assegnata più volte: ' + id);
    if (cross) {
      if ((initial.length && (!source || initial[0] !== from)) || (final.length && (!dest || final[0] !== to))) fail('Posizione cambiata: ' + id);
      if (!initial.length && (!dest || final[0] !== to)) fail('Scheda sorgente senza assegnazione riconoscibile: ' + id);
      place(targets,to,id);
      if (!dest) destCards.push(source);
      transferred.add(id);
    } else if (!source || final.length || !(initial[0] === from || initial[0] === to)) {
      fail('Assegnazione originaria diversa dal piano: ' + id);
    }
    for (const slot of initial) delete remaining[slot];
    rows.push({id,brand:card.brand || '',product:card.suppType || '',from,to,toProfile,status});
  }
  for (const move of plan.moves) if (!transferred.has(move.id)) place(remaining,move.to,move.id);
  return {rows, after:{destinationItems:destCards, destinationSlots:targets, sourceSlots:remaining,
                       sourceItems:sourceItems.filter(i=>!transferred.has(i.id))}};
}
async function read(storage,keys) {
  const pairs = await Promise.all(Object.entries(keys).map(async ([name,key])=>{
    const row = await storage.get(key);
    if (!row || row.revision === undefined || typeof row.value !== 'string') fail('Lettura non riuscita: ' + key);
    const value = JSON.parse(row.value);
    return [name,{value,revision:row.revision,hash:await digest(value)}];
  }));
  return Object.fromEntries(pairs);
}
export async function prepare(storage,plan,prior, allowUnrelatedChanges=false) {
  const keys = storageKeys(plan);
  const snapshot = await read(storage,keys);
  const before = Object.fromEntries(Object.entries(snapshot).map(([k,s])=>[k,s.value]));
  const {rows,after} = project(plan,before);
  const fingerprint = await digest(plan);
  if (prior && prior.fingerprint !== fingerprint) fail('Il piano non coincide con la verifica precedente.');
  const cardHashes = Object.create(null);
  const cards = new Map([...before.sourceItems,...before.destinationItems].map(card=>[card.id,card]));
  for (const move of plan.moves) {
    const hash=await digest(cards.get(move.id));
    if (prior?.cardHashes && prior.cardHashes[move.id] !== hash) fail('La scheda è stata modificata. Rivedi il piano: '+move.id);
    cardHashes[move.id]=hash;
  }
  const records = {};
  for (const name of Object.keys(keys)) {
    const old = prior?.records[name];
    const startHash = snapshot[name].hash, endHash = await digest(after[name]);
    if (old && !allowUnrelatedChanges && (old.endHash !== endHash || ![old.startHash,old.endHash].includes(startHash))) {
      fail('Conflitto esterno. Non modificato: ' + keys[name]);
    }
    records[name] = old && !allowUnrelatedChanges ? old : {startHash,endHash};
  }
  return {rows,keys,after,journal:{fingerprint,records,cardHashes}};
}
export async function commit(storage, job, ensureAdmin, onProgress=()=>{}) {
  const names = Object.keys(job.keys);
  const completed = new Set();
  async function check() {
    ensureAdmin();
    const snapshot = await read(storage,job.keys);
    for (const name of names) {
      const current = snapshot[name].hash, {startHash,endHash} = job.journal.records[name];
      if ((completed.has(name) && current !== endHash) || ![startHash,endHash].includes(current)) {
        fail('Modifica concorrente rilevata. Interrotto prima del passaggio successivo: '+job.keys[name]);
      }
    }
    return snapshot;
  }
  for (const name of names) {
    const snapshot = await check(), record=job.journal.records[name];
    if (snapshot[name].hash !== record.endHash) {
      if (!(await storage.replaceIfCurrent(job.keys[name],JSON.stringify(job.after[name]),snapshot[name].revision))) {
        fail('Salvataggio in conflitto: '+job.keys[name]);
      }
    }
    completed.add(name);
    onProgress(completed.size,names.length);
  }
  await check();
}

// Saves everything on the phone, in the browser's own database (IndexedDB).
// The whole state is one record, written after every answer. A copy is kept for each of the last
// three days of use, and one from before the last import, in case something goes wrong.

const NAME = 'kiswahili', TABLE = 'kv';
const SPARE = 'kiswahili.state';               // the newest save, if the database refused it
const MARK = 'kiswahili.saved';                // left by the first save: from then on there is something to read
let db = null;

function open() {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(NAME, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(TABLE);
    r.onerror = () => reject(r.error);
    r.onblocked = () => reject(new Error('The database is busy'));
    r.onsuccess = () => {
      const d = r.result;
      d.onclose = () => { db = null; };
      d.onversionchange = () => { d.close(); db = null; };
      resolve(d);
    };
  });
}

// iPhones sometimes drop the database connection after the app has been in the background,
// so every job is tried twice, the second time with a new connection.
async function job(mode, work) {
  for (let attempt = 0; ; attempt++) {
    try {
      db ||= await open();
      return await new Promise((resolve, reject) => {
        const t = db.transaction(TABLE, mode);
        const result = work(t.objectStore(TABLE));
        t.oncomplete = () => resolve(result?.result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error || new Error('Not saved'));
      });
    } catch (e) {
      drop();
      if (attempt) throw e;
    }
  }
}
function drop() {
  try { db?.close(); } catch { /* already closed */ }
  db = null;
}

export const get = key => job('readonly', s => s.get(key));
export const put = (key, value) => job('readwrite', s => s.put(value, key));
const keys = () => job('readonly', s => s.getAllKeys());
const remove = key => job('readwrite', s => s.delete(key));

// The saved progress, or null on a phone that has none yet. Sometimes an iPhone cannot reach its
// database until the app is opened again. That must never look like a new start, so then it throws.
export async function loadState() {
  let main = null, spare = null, used = false, trouble = null;
  try { main = await get('state'); } catch (e) { trouble = e; }
  try { used = Boolean(localStorage.getItem(MARK)); spare = JSON.parse(localStorage.getItem(SPARE)); } catch { /* no spare copy */ }
  if (trouble && used && !spare) throw trouble;
  if (main && spare) return (spare.rev || 0) > (main.rev || 0) ? spare : main;
  return main || spare;
}

// Writes the progress, unless what is there is newer. Says whether it did.
async function putState(state) {
  let done = false;
  await job('readwrite', s => {
    const there = s.get('state');
    there.onsuccess = () => { done = !(there.result?.rev > state.rev); if (done) s.put(state, 'state'); };
  });
  return done;
}

// Saves are queued, so they never overlap and the newest always wins. If something is wrong, `tell`
// gets 'newer' (this phone holds newer progress than this window) or 'refused' (nothing can be saved).
// Some iPhones have had databases that take a save and never answer. That counts as refused too.
const noAnswer = () => new Promise((_, no) => { setTimeout(no, 5000, new Error('The database does not answer')); });
let waiting = null, busy = null;
export function saveState(state, tell = () => {}) {
  state.rev = (state.rev || 0) + 1;
  waiting = JSON.stringify(state);
  busy ||= (async () => {
    while (waiting) {
      const text = waiting;
      waiting = null;
      try {
        if (!(await Promise.race([putState(JSON.parse(text)), noAnswer()]))) { waiting = null; tell('newer'); break; }
        try { localStorage.setItem(MARK, '1'); localStorage.removeItem(SPARE); } catch { /* fine */ }
      } catch {
        drop();
        try { localStorage.setItem(SPARE, text); } catch { tell('refused'); }
      }
    }
    busy = null;
  })();
  return busy;
}

export async function dailyCopy(state, day) {
  try {
    const have = (await keys()).filter(k => String(k).startsWith('day-')).sort();
    if (have.includes(`day-${day}`)) return;
    await put(`day-${day}`, JSON.parse(JSON.stringify(state)));
    for (const old of have.slice(0, -2)) await remove(old);
  } catch { /* a spare copy is a bonus, not a must */ }
}

// The daily copies, newest first. Only used if the main record cannot be read.
export async function copies() {
  try {
    const names = (await keys()).filter(k => String(k).startsWith('day-')).sort().reverse();
    return (await Promise.all(names.map(get))).filter(Boolean);
  } catch { return []; }
}

// Ask the phone not to clear this app's storage when space runs low.
export async function askToKeep() {
  try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch { /* fine */ }
}

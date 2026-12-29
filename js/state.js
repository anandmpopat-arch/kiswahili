// What is saved on the phone, and how older saves are brought up to date.
//
// RULE: never change the meaning of a saved field without adding a step to MIGRATIONS and raising
// SAVE_VERSION. An update must never erase or reset progress.

export const SAVE_VERSION = 1;

export function freshState(day) {
  return {
    v: SAVE_VERSION,
    created: day,
    settings: { minutes: 15, newPerDay: 4, speed: 'normal', typing: false, hints: true },
    items: {},          // sentence or word id: { met, right: [days], known? }
    cards: {},          // "<id>:L" or "<id>:S": { s, d, due, last, n, bad }
    drills: {},         // drill id: { n, wrong, owed, last, good }
    units: {},          // unit id: { days, last, heard, read, along, role, played, spoken, rule, can: [], finished?, known?, marked?, kept? }
    words: [],          // My Words: { id, sw, en, where, day, copied? }
    flags: [],          // { id, item, sw, kind, note, day }
    mission: null,      // the mission given last: { id, day, done, doneDay? }
    missionLog: {},     // mission id: { n, last }
    speed: {},          // sentence id: day it was last in a speed round
    pace: {},           // seconds each kind of item takes this person
    today: null,        // what has been shown today
    session: null,      // the session in progress
    log: { days: {}, outside: [] },   // days: { secs, sessions, cards, met, drills }; outside: { day, kind, min }
    backup: { last: null, remind: day + 14 },   // undo: true if the last import can be undone
    seenIntro: false,
  };
}

// MIGRATIONS[n] turns a version n save into version n + 1. There are none yet. An example:
//   1: s => { s.settings.newThing = true; return s; },
const MIGRATIONS = {};

export class TooNew extends Error {}

export function migrate(saved, day, steps = MIGRATIONS, target = SAVE_VERSION) {
  if (!saved || typeof saved !== 'object' || !Number.isInteger(saved.v)) throw new Error('This is not a Kiswahili save.');
  if (saved.v > target) throw new TooNew('This save comes from a newer version of the app.');
  let state = structuredClone(saved);
  while (state.v < target) {
    const from = state.v;
    if (!steps[from]) throw new Error(`No way to bring a version ${from} save up to date.`);
    state = steps[from](state);
    state.v = from + 1;
  }
  // Fill in anything missing with its default, without touching what is there.
  const fresh = freshState(state.created ?? day);
  for (const key of Object.keys(fresh)) if (state[key] === undefined) state[key] = fresh[key];
  for (const group of ['settings', 'log', 'backup']) state[group] = { ...fresh[group], ...state[group] };
  return state;
}

// ---------- backup files ----------

export function makeBackup(state, now = new Date()) {
  const { session, ...rest } = state;
  return JSON.stringify({ app: 'kiswahili', saved: now.toISOString(), state: { ...rest, session: null } });
}

export function readBackup(text, day) {
  let file;
  try { file = JSON.parse(text); } catch { throw new Error('This file is not a Kiswahili backup.'); }
  if (file?.app !== 'kiswahili' || !file.state) throw new Error('This file is not a Kiswahili backup.');
  const state = migrate(file.state, day);
  for (const key of ['items', 'cards', 'drills', 'units', 'missionLog']) if (typeof state[key] !== 'object' || Array.isArray(state[key])) throw new Error('This backup file is damaged.');
  for (const key of ['words', 'flags']) if (!Array.isArray(state[key])) throw new Error('This backup file is damaged.');
  return { state, saved: file.saved };
}

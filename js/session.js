// The session engine: decides what comes next. It knows nothing about screens or clocks.
// The screen calls nextStep() to learn what to show, then finishStep() with the result and the
// seconds it took. Everything is kept in state.session as plain data, so a session can be resumed.
//
// "world" is always { state, course, day }.

import { AGAIN, GOOD } from './fsrs.js';
import { cardOf, itemOf, sideOf, hash, todayOf, isMet, meet, markKnown, forgetItem, gradeCard, dueCards, speedItems, missedAtSpeed, answerDrill } from './cards.js';

// How a session is divided. Each part ends at a fixed point on the session clock, so time one
// part does not need flows into the next.
const SHARE = { review: 0.40, learn: 0.25, drill: 0.15, speak: 0.20 };
const LEAST = { learn: 25, drill: 35, speak: 35 };      // every part gets at least this many seconds
const CLOSING = 15;                                     // kept back for the mission
const PARTS = ['open', 'review', 'learn', 'drill', 'speak', 'mission'];
const BATCH = 4;                                        // new sentences met before they are tested

// Seconds each kind of item takes. These are first guesses; the app then learns your own pace.
const PACE = { L: 9, S: 11, N: 22, D: 12, T: 7, mine: 8, read: 45, rule: 30 };
const PACE_LIMITS = { L: [4, 25], S: [5, 35], N: [10, 50], D: [6, 30], T: [4, 12], mine: [4, 20], read: [15, 120], rule: [8, 75] };
export const pace = (state, key) => state.pace[key] ?? PACE[key];
function learnPace(state, key, secs) {
  const [low, high] = PACE_LIMITS[key];
  state.pace[key] = Math.round((pace(state, key) * 0.85 + Math.min(high, Math.max(low, secs)) * 0.15) * 10) / 10;
}

// ---------- units ----------

export const unitState = (state, id) => state.units[id] ||= { days: 0, heard: 0, read: 0, along: 0, role: 0, can: [] };
const isDone = (state, id) => Boolean(state.units[id]?.finished || state.units[id]?.known);

// The unit being studied: the first one that is neither finished nor marked as known.
export const currentUnit = (state, course) => course.units.find(u => !isDone(state, u.id)) || null;

// Units whose dialogue, notes and drills are open: everything up to and including the current one.
export function openUnits(state, course) {
  const now = currentUnit(state, course);
  return course.units.filter(u => u === now || isDone(state, u.id));
}
export const metCount = (state, unit) => unit.sentences.filter(x => isMet(state, x.id)).length;

// How far through the unit we are, as a day number from 1 to 7 or so. At the default pace this is
// simply the day. If someone learns faster, the share of sentences already met moves it on.
export function unitStep(state, unit) {
  return Math.max(state.units[unit.id]?.days || 0, Math.floor(6 * metCount(state, unit) / unit.sentences.length) + 1);
}

export function markUnitKnown({ state, course, day }, id) {
  // Sentences already met keep a copy of their cards, so that Undo can put them back.
  const marked = course.unit(id).sentences.map(x => x.id).filter(item => !state.items[item]?.known), kept = {};
  for (const item of marked) {
    if (isMet(state, item)) kept[item] = [state.items[item], state.cards[cardOf(item, 'L')], state.cards[cardOf(item, 'S')]];
    markKnown(state, item, day, false);
  }
  Object.assign(unitState(state, id), { known: day, marked, kept });
  if (!state.session?.finished) state.session = null;      // any half-done session was planned around the old unit
}
export function undoUnitKnown({ state }, id) {
  const u = unitState(state, id);
  for (const item of u.marked || []) {
    if (!state.items[item]?.known) continue;               // checked since then: it has its own schedule
    forgetItem(state, item);
    if (!u.kept?.[item]) continue;
    const [info, listen, speak] = u.kept[item];
    state.items[item] = info;
    if (listen) state.cards[cardOf(item, 'L')] = listen;
    if (speak) state.cards[cardOf(item, 'S')] = speak;
  }
  for (const key of ['known', 'marked', 'kept']) delete u[key];
  if (!state.session?.finished) state.session = null;
}

// ---------- time estimates ----------

const slow = state => (state.settings.speed === 'slow' ? 1.33 : 1);
const lineSecs = ({ state, course }, l) => course.secs(l.id) * slow(state);
const partOf = (lines, part) => {
  if (part === undefined) return lines;
  const middle = Math.ceil(lines.length / 2);
  return part === 0 ? lines.slice(0, middle) : lines.slice(middle);
};
export const linesFor = (course, step) => partOf(course.unit(step.unit).dialogue, step.part);

function dialogueSecs(world, kind, unit, part) {
  const lines = partOf(unit.dialogue, part);
  const sum = f => lines.reduce((t, l) => t + f(l), 0);
  if (kind === 'listen') return 12 + sum(l => lineSecs(world, l) + 0.4);
  if (kind === 'along') return 5 + sum(l => lineSecs(world, l) * 2 + 0.8);
  return 5 + sum(l => (l.who === unit.you ? pace(world.state, 'mine') : lineSecs(world, l) + 0.6));      // role
}

// ---------- starting ----------

export const exists = ({ state, course }) => item => course.has(item) || state.words.some(w => w.id === item);

// What today looks like, for the Start screen and for planning.
export function outlook(world, minutes) {
  const { state, course, day } = world;
  const work = minutes * 60 - CLOSING;
  const due = dueCards(state, day, exists(world));
  const dueSecs = 1.1 * due.reduce((t, card) => t + pace(state, sideOf(card)), 0);
  const backlog = dueSecs > work * SHARE.review;
  const unit = currentUnit(state, course);
  const left = unit ? unit.sentences.length - metCount(state, unit) : 0;
  const quota = backlog ? 0 : Math.max(0, state.settings.newPerDay - todayOf(state, day).met);
  return { due: due.length, dueSecs, backlog, quota, fresh: Math.min(quota, left), unit };
}

// `more`: it follows straight on from the last one, so there are no opening questions and no new mission.
export function startSession(world, minutes, more = false) {
  const { state, day } = world;
  const work = minutes * 60 - CLOSING;
  const { dueSecs, backlog, quota, unit } = outlook(world, minutes);
  const newUnit = unit && !(state.units[unit.id]?.heard && state.units[unit.id].read);
  state.session = {
    day, minutes, total: minutes * 60, spent: 0, part: 'open', step: null, unit: unit?.id || null, backlog, quota,
    askedMission: more, askedWord: more, gaveMission: more,
    ends: {
      // With a backlog, new sentences wait and reviews get their time.
      review: backlog && !newUnit ? Math.min(dueSecs, work * 0.58) : work * SHARE.review,
      learn: work * (SHARE.review + SHARE.learn),
      drill: work * (SHARE.review + SHARE.learn + SHARE.drill),
      speak: work,
    },
    did: { cards: 0, right: 0, met: 0, known: 0, drills: 0, drillsRight: 0, speed: 0, speedRight: 0, spoke: 0, heard: 0 },
  };
  return state.session;
}

export const canResume = (state, day) => Boolean(state.session && !state.session.finished && state.session.day === day);

// ---------- the parts ----------

const PART = {
  open({ state, course }, s) {
    if (!s.askedMission && state.mission && !state.mission.done && course.has(state.mission.id)) return { kind: 'ask-mission', id: state.mission.id };
    if (!s.askedWord && Object.keys(state.log.days).length) return { kind: 'ask-word' };
    return null;
  },

  // Cards that are due, most overdue first. A missed card returns after four others, or at the end.
  review(world, s) {
    const { state, day } = world;
    const r = s.review ||= { queue: dueCards(state, day, exists(world)), again: [], since: 0 };
    const left = s.ends.review - s.spent;
    const next = r.queue[0];
    const fits = next && left >= pace(state, sideOf(next)) * (0.6 + r.again.length);
    if (r.again.length && (r.since >= 4 || !fits)) return { kind: 'card', card: r.again[0], repeat: true };
    return fits ? { kind: 'card', card: next } : null;
  },

  // The dialogue, then a few new sentences: meet up to four, then recall each one.
  learn(world, s) {
    const { state } = world;
    const p = s.learn ||= planLearn(world, s);
    if (p.steps.length) return p.steps[0];
    if (!p.batch.length) p.testing = false;
    if (!p.testing && p.met < s.quota && p.batch.length < BATCH) {
      const item = nextNew(world, s);
      const room = p.until - s.spent >= pace(state, 'N') + pace(state, 'L') * (p.batch.length + 1);
      if (item && (room || (!p.met && !p.dialogue))) return { kind: 'meet', item };
    }
    if (p.batch.length) { p.testing = true; return { kind: 'card', card: cardOf(p.batch[0], 'L'), first: true }; }
    return p.again.length ? { kind: 'card', card: p.again[0], repeat: true } : null;
  },

  // The rule, then quick items. A wrong one returns after three others, or at the end.
  drill(world, s) {
    const p = s.drill ||= planDrill(world, s);
    if (p.rule) return { kind: 'rule', unit: p.rule, first: !world.state.units[p.rule]?.rule };
    const more = p.queue.length && (s.did.drills < p.least || p.until - s.spent >= pace(world.state, 'D') * (0.6 + p.again.length));
    if (p.again.length && (p.since >= 3 || !more)) return { kind: 'drill', id: p.again[0], repeat: true };
    return more ? { kind: 'drill', id: p.queue[0] } : null;
  },

  speak(world, s) {
    const p = s.speak ||= { steps: planSpeak(world, s) };
    return p.steps[0] || null;
  },

  mission(world, s) {
    if (s.gaveMission) return null;
    const id = pickMission(world, s);
    return id ? { kind: 'mission', id } : null;
  },
};

// The next new sentence: earlier units first (a sentence that failed its "I know this" check),
// then the current unit in order.
function nextNew(world, s) {
  const { state, day } = world, { shown } = todayOf(state, day);
  for (const u of sessionUnits(world, s)) {
    const x = u.sentences.find(y => !isMet(state, y.id) && !shown[y.id]);
    if (x) return x.id;
    if (u.id === s.unit) break;
  }
  return null;
}

const leastHeard = (state, units) => [...units].sort((a, b) => (state.units[a.id]?.played || 0) - (state.units[b.id]?.played || 0))[0];
// The units a session may use: the finished ones and its own. If its own unit is finished half-way
// through, the next one opens from the next session, starting with its dialogue.
const sessionUnits = ({ state, course }, s) => course.units.filter(u => u.id === s.unit || isDone(state, u.id));
const olderUnits = (world, s) => sessionUnits(world, s).filter(u => u.id !== s.unit);

function planLearn(world, s) {
  const { state, course, day } = world;
  // The first day of a unit shows its rule in full. In a short session, leave time for that.
  const ruleDay = s.unit && !unitState(state, s.unit).rule;
  const extra = ruleDay ? Math.max(0, pace(state, 'rule') + 2 * pace(state, 'D') - (s.ends.drill - s.ends.learn)) : 0;
  const p = { steps: [], batch: [], again: [], met: 0, testing: false, dialogue: false, until: Math.max(s.ends.learn - extra, s.spent + LEAST.learn) };
  const newSecs = 0.7 * s.quota * (pace(state, 'N') + pace(state, 'L'));
  const room = p.until - s.spent;
  const older = olderUnits(world, s);
  const add = (kind, unit, part) => p.steps.push(part === undefined ? { kind, unit: unit.id } : { kind, unit: unit.id, part });

  if (!s.unit) {                                   // everything is finished: keep older dialogues alive
    const old = leastHeard(state, older);
    if (old) add('listen', old);
  } else {
    const unit = course.unit(s.unit), u = unitState(state, s.unit);
    if (u.last !== day) { u.days++; u.last = day; }
    const step = unitStep(state, unit);
    const listen = dialogueSecs(world, 'listen', unit), read = pace(state, 'read');
    if (!u.heard) {                                // first without text, then with text
      add('listen', unit);
      if (room >= listen + read * 0.8) add('read', unit);
    } else if (!u.read || step <= 2) {
      if (room >= listen + read + newSecs) add('listen', unit);
      if (!u.read || p.steps.length) add('read', unit);
    } else {                                       // later: once through without text, or an older one
      const old = older.length ? leastHeard(state, older) : unit;
      if (room >= listen + newSecs) add('listen', step % 2 ? unit : old);
      if (old !== unit && room >= 2 * listen + newSecs) add('listen', step % 2 ? old : unit);
    }
  }
  // Some listening in every session, even when it is short and only Speak cards were due.
  if (!p.steps.length && !s.listened && (!s.quota || !nextNew(world, s))) {
    const u = s.unit ? course.unit(s.unit) : older[0];
    if (u) add('listen', u, unitState(state, u.id).heard % 1 ? 1 : 0);
  }
  p.dialogue = p.steps.length > 0;
  return p;
}

function planDrill(world, s) {
  const { state, course, day } = world;
  const open = sessionUnits(world, s);
  const unit = s.unit ? course.unit(s.unit) : [...open].sort((a, b) => (state.units[a.id]?.rule || 0) - (state.units[b.id]?.rule || 0))[0];
  const room = Math.max(s.ends.drill - s.spent, LEAST.drill);
  const p = { rule: null, queue: [], again: [], since: 0, tries: {}, until: s.spent + room };
  if (!unit) return p;
  const first = !state.units[unit.id]?.rule;
  // The rule opens every drill round. In a short session, only the first day and every third day.
  const last = state.units[unit.id]?.rule;
  if (first || s.minutes > 5 || day - last >= 3) p.rule = unit.id;
  const ruleSecs = first ? pace(state, 'rule') : p.rule ? 8 : 0;
  p.least = first && s.minutes <= 5 ? 2 : 3;
  const count = Math.min(10, Math.max(p.least, Math.round((room - ruleSecs) / pace(state, 'D'))));

  const seen = id => state.drills[id];
  const steady = id => hash(id + day);
  const all = open.flatMap(u => u.drills.map(d => d.id)).filter(id => seen(id)?.last !== day);
  const byAge = (a, b) => (seen(a)?.last || 0) - (seen(b)?.last || 0) || steady(a) - steady(b);
  const owed = all.filter(id => seen(id)?.owed).sort(byAge);
  const fresh = unit.drills.map(d => d.id).filter(id => !seen(id));
  const rest = all.filter(id => !seen(id)?.owed && !fresh.includes(id)).sort(byAge);
  p.queue = [...new Set([...owed.slice(0, Math.ceil(count * 0.6)), ...fresh, ...owed, ...rest])].slice(0, count);
  return p;
}

function planSpeak(world, s) {
  const { state, course, day } = world;
  const steps = [];
  let room = Math.max(s.ends.speak - s.spent, LEAST.speak);
  const unit = s.unit ? course.unit(s.unit) : null;
  const older = olderUnits(world, s);
  const step = unit ? unitStep(state, unit) : 0;

  const talk = (kind, u) => {
    if (!u) return;
    const whole = dialogueSecs(world, kind, u);
    let part;                                      // a short session does half a dialogue at a time
    if (whole > room * 1.15) part = (unitState(state, u.id)[kind] % 1) ? 1 : 0;
    const secs = dialogueSecs(world, kind, u, part);
    if (steps.length && secs > room * 1.1) return;
    steps.push(part === undefined ? { kind, unit: u.id } : { kind, unit: u.id, part });
    room -= secs;
  };
  const speed = () => {
    const used = new Set(steps.flatMap(x => x.items || []));
    const items = speedItems(state, day, exists(world)).filter(i => !used.has(i))
      .sort((a, b) => (state.speed[a] || 0) - (state.speed[b] || 0) || hash(a + day) - hash(b + day));
    const least = s.minutes > 5 ? 5 : 4;
    const count = Math.min(12, items.length, Math.max(least, Math.floor(room / pace(state, 'T'))));
    if (count < least || (steps.length && room < least * pace(state, 'T'))) return;
    steps.push({ kind: 'speed', items: items.slice(0, count) });
    room -= count * pace(state, 'T');
  };
  const old = n => [...older].sort((a, b) => (state.units[a.id]?.spoken || 0) - (state.units[b.id]?.spoken || 0))[n];

  if (!unit) { speed(); talk('role', old(0)); }
  else if (step >= 5) {                            // role-play, with my lines hidden
    const roleFirst = unitState(state, unit.id).role < 1 || day % 2 === 0;
    if (roleFirst) { talk('role', unit); speed(); } else { speed(); talk('role', unit); }
    talk('role', old(0));
  } else if (step >= 3) { talk('along', unit); speed(); talk('role', old(0)); }
  else { speed(); talk('role', old(0)); talk('along', unit); }
  // A long session with time to spare: another speed round and more old dialogues.
  speed();
  talk('role', old(1));
  talk('role', old(2));
  // In the first weeks there are no older dialogues yet, so the current one gets the time.
  for (let more = s.minutes > 15 ? 2 : 1; more; more--) talk(step >= 5 ? 'role' : 'along', unit);
  return steps;
}

export function pickMission(world, s) {
  const { state, course } = world, now = state.mission;
  if (now && !now.done && course.has(now.id)) return now.id;
  const log = id => state.missionLog[id] || { n: 0, last: 0 };
  const byUse = (a, b) => log(a.id).n - log(b.id).n || log(a.id).last - log(b.id).last;
  const here = s.unit ? course.unit(s.unit).missions.filter(m => !log(m.id).n) : [];
  const rest = sessionUnits(world, s).flatMap(u => u.missions);
  return (here.sort(byUse)[0] || rest.sort(byUse)[0])?.id || null;
}

export function missionDone(state, day) {
  Object.assign(state.mission, { done: true, doneDay: day });
  const log = state.missionLog[state.mission.id] ||= { n: 0, last: 0 };
  log.n++;
  log.last = day;
}

// ---------- moving along ----------

// For the start of the app. A saved session can refer to a unit that is not here: without a signal the
// phone may fall back to an older copy of the course. The session is then put aside. Every answer in it
// has been saved already, and the progress in that unit stays.
export function checkSession({ state, course }) {
  const units = [...JSON.stringify(state.session || null).matchAll(/"(u\d+)"/g)];
  if (units.some(([, id]) => !course.unit(id))) state.session = null;
}

// A sentence, a drill or one of My Words may have been removed since the session was planned.
function dropRemoved(world, s) {
  const here = exists(world), card = c => here(itemOf(c)) && Boolean(world.state.cards[c]);
  if (s.review) for (const list of ['queue', 'again']) s.review[list] = s.review[list].filter(card);
  if (s.learn) { s.learn.batch = s.learn.batch.filter(item => card(cardOf(item, 'L'))); s.learn.again = s.learn.again.filter(card); }
  if (s.drill) for (const list of ['queue', 'again']) s.drill[list] = s.drill[list].filter(here);
  const full = x => !x.items || (x.items = x.items.filter(here)).length > 0;
  if (s.speak) s.speak.steps = s.speak.steps.filter(full);
  const x = s.step;
  if (x && !((!x.card || card(x.card)) && (!x.item || here(x.item)) && (!x.id || here(x.id)) && full(x))) s.step = null;
}

export function nextStep(world) {
  const s = world.state.session;
  dropRemoved(world, s);
  if (s.step) return s.step;
  while (s.part !== 'end') {
    const step = PART[s.part](world, s);
    if (step) return (s.step = step);
    s.part = PARTS[PARTS.indexOf(s.part) + 1] || 'end';
  }
  if (!s.finished) {
    s.finished = true;
    dayLog(world.state, s.day).sessions++;
  }
  return { kind: 'summary' };
}

export const dayLog = (state, day) => state.log.days[day] ||= { secs: 0, sessions: 0, cards: 0, met: 0, drills: 0 };

// The most time one step can count for, so a phone left on the table does not count as study.
const LONGEST = { card: 60, meet: 90, drill: 60, rule: 180, read: 300, listen: 240, along: 300, role: 360, speed: 180, mission: 90, 'ask-mission': 60, 'ask-word': 90 };

export function finishStep(world, result, seconds) {
  const { state } = world;
  const s = state.session, step = s.step;
  if (!step) return;
  const secs = Math.min(LONGEST[step.kind], Math.max(0, seconds));
  s.step = null;
  s.spent += secs;
  dayLog(state, s.day).secs += secs;
  FINISH[step.kind](world, s, step, result, secs);
  const unit = s.unit && world.course.unit(s.unit);
  if (unit && !isDone(state, unit.id) && metCount(state, unit) === unit.sentences.length && practisedEnough(unitState(state, unit.id))) {
    state.units[unit.id].finished = s.day;
    s.finishedUnit = unit.id;
  }
}

// A unit ends once its dialogue has been role-played. If the role-play is always skipped, it ends
// after ten days of practice, so nobody is stuck in a unit.
const practisedEnough = u => u.role >= 1 || u.days >= 10;

// The likely answer to a step, and the seconds it takes this person.
function likely(world, step) {
  const { state, course } = world;
  switch (step.kind) {
    case 'card': return [GOOD, pace(state, sideOf(step.card))];
    case 'meet': return ['next', pace(state, 'N')];
    case 'read': return ['done', pace(state, 'read')];
    case 'listen': case 'along': case 'role': return ['done', dialogueSecs(world, step.kind, course.unit(step.unit), step.part)];
    case 'speed': return [{ said: step.items, missed: [] }, step.items.length * pace(state, 'T')];
    case 'rule': return ['ok', step.first ? pace(state, 'rule') : 8];
    case 'drill': return [true, pace(state, 'D')];
    case 'mission': return ['ok', 10];
    default: return ['no', 4];                     // the opening questions
  }
}

// Seconds still to come in this session. The rest of it is played through on a copy, because the
// chosen time is not always filled: in the first weeks there is little to review.
export function timeLeft(world) {
  const copy = { ...world, state: structuredClone(world.state) }, s = copy.state.session, before = s.spent;
  for (let step = nextStep(copy); step.kind !== 'summary'; step = nextStep(copy)) finishStep(copy, ...likely(copy, step));
  return s.spent - before;
}

// How many seconds a session of this length would take today.
export function timeNeeded(world, minutes) {
  const copy = { ...world, state: structuredClone(world.state) };
  startSession(copy, minutes);
  return timeLeft(copy);
}

// A sentence of a speed round has been shown, or missed. Noted at once, in case the round is left half-way.
export const shownFast = ({ state, day }, item) => { todayOf(state, day).shown[item] = 'S'; };
export const missedFast = ({ state, day }, item) => missedAtSpeed(state, item, day);

// The most times one card or drill can appear in a session: a miss returns twice, or once if short.
const showings = s => (s.minutes > 5 ? 3 : 2);

// One of a unit's dialogue activities is over. Half a dialogue counts as half.
function practised(world, s, step, kind) {
  const u = unitState(world.state, step.unit);
  u[kind] += step.part === undefined ? 1 : 0.5;
  u[kind === 'heard' || kind === 'read' ? 'played' : 'spoken'] = s.day;
}

const FINISH = {
  'ask-mission'({ state }, s, step, result) {
    s.askedMission = true;
    if (result === 'yes' && !state.mission.done) missionDone(state, s.day);
  },
  'ask-word'(world, s) { s.askedWord = true; },

  card({ state }, s, step, grade, secs) {
    const part = s[s.part];
    const { counted } = gradeCard(state, step.card, grade, s.day);
    if (step.repeat) part.again.shift();
    else if (step.first) part.batch.shift();
    else { part.queue.shift(); part.since++; }
    if (counted) {
      s.did.cards++;
      dayLog(state, s.day).cards++;
      if (grade !== AGAIN) s.did.right++;
    }
    if (sideOf(step.card) === 'L') s.listened = true;
    if (!step.repeat) learnPace(state, sideOf(step.card), secs);
    const tries = part.tries ||= {};
    tries[step.card] = (tries[step.card] || 0) + 1;
    // Missed: it returns later in this part. A sentence that failed its "I know this" check has
    // no card any more; it will be taught from tomorrow.
    if (grade === AGAIN && tries[step.card] < showings(s) && state.cards[step.card]) { part.again.push(step.card); part.since = 0; }
  },

  meet({ state }, s, step, result, secs) {
    if (result === 'known') { markKnown(state, step.item, s.day); s.did.known++; return; }
    meet(state, step.item, s.day);
    s.learn.batch.push(step.item);
    s.learn.met++;
    s.did.met++;
    dayLog(state, s.day).met++;
    learnPace(state, 'N', secs);
  },

  listen(world, s, step, result) { s.learn.steps.shift(); if (result !== 'skip') { practised(world, s, step, 'heard'); s.did.heard++; } },
  read(world, s, step, result, secs) { s.learn.steps.shift(); if (result !== 'skip') { practised(world, s, step, 'read'); learnPace(world.state, 'read', secs); } },
  along(world, s, step, result) { s.speak.steps.shift(); if (result !== 'skip') { practised(world, s, step, 'along'); s.did.spoke++; } },
  role(world, s, step, result, secs) {
    s.speak.steps.shift();
    if (result === 'skip') return;
    practised(world, s, step, 'role');
    s.did.spoke++;
    const unit = world.course.unit(step.unit), lines = linesFor(world.course, step);
    const mine = lines.filter(l => l.who === unit.you), theirs = lines.filter(l => l.who !== unit.you);
    if (mine.length) learnPace(world.state, 'mine', (secs - 5 - theirs.reduce((t, l) => t + lineSecs(world, l) + 0.6, 0)) / mine.length);
  },

  // result: { said: [ids], missed: [ids] }
  speed(world, s, step, result, secs) {
    const { state } = world;
    s.speak.steps.shift();
    if (result === 'skip') return;
    for (const item of [...result.said, ...result.missed]) {
      state.speed[item] = s.day;
      shownFast(world, item);
    }
    result.missed.forEach(item => missedFast(world, item));
    s.did.speed += result.said.length + result.missed.length;
    s.did.speedRight += result.said.length;
    learnPace(state, 'T', secs / step.items.length);
  },

  rule({ state }, s, step, result, secs) {
    s.drill.rule = null;
    if (step.first) learnPace(state, 'rule', secs);
    unitState(state, step.unit).rule = s.day;
  },

  // result: true if right
  drill({ state }, s, step, right, secs) {
    const p = s.drill;
    answerDrill(state, step.id, right, s.day);
    if (step.repeat) p.again.shift(); else { p.queue.shift(); p.since++; s.did.drills++; if (right) s.did.drillsRight++; dayLog(state, s.day).drills++; }
    p.tries[step.id] = (p.tries[step.id] || 0) + 1;
    if (!right && p.tries[step.id] < showings(s)) { p.again.push(step.id); p.since = 0; }
    learnPace(state, 'D', secs);
  },

  // result: 'ok', or 'other' to swap this mission for a different one
  mission({ state }, s, step, result) {
    if (result === 'other') {
      const log = state.missionLog[step.id] ||= { n: 0, last: 0 };
      log.n++;
      log.last = s.day;
      state.mission = null;
      return;
    }
    if (state.mission?.id !== step.id || state.mission.done) state.mission = { id: step.id, day: s.day, done: false };
    s.gaveMission = true;
  },
};

// ---------- streak and totals ----------

const countsAsDay = d => Boolean(d && (d.sessions > 0 || d.secs >= 180));

export function streak(state, day) {
  const on = d => countsAsDay(state.log.days[d]);
  let d = on(day) ? day : day - 1, n = 0;
  while (on(d)) { n++; d--; }
  return n;
}
export const minutesInApp = state => Object.values(state.log.days).reduce((t, d) => t + d.secs, 0) / 60;

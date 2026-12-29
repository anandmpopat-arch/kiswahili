// The rules for cards, drills and "I already know this". No screens in here, only rules.
//
// Every key sentence, and every one of My Words, has two cards:
//   "<id>:L"  Listen: hear the Swahili, recall the meaning
//   "<id>:S"  Speak:  see the English, say the Swahili
// Speak appears once Listen has been right on two different days.
// The two cards of one sentence are never shown on the same day.

import { AGAIN, GOOD, firstReview, nextReview, gapDays } from './fsrs.js';

export const cardOf = (item, side) => `${item}:${side}`;
export const itemOf = card => card.slice(0, -2);
export const sideOf = card => card.slice(-1);

const EARLY_GAP = 3;          // until Speak unlocks, Listen comes back within this many days

// A small, steady number for a piece of text. Used to spread things out without real randomness.
export function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

// What has been shown today. Starts fresh when the day changes.
export function todayOf(state, day) {
  if (!state.today || state.today.day !== day) state.today = { day, shown: {}, met: 0 };
  return state.today;
}

export const isMet = (state, item) => Boolean(state.items[item]);

// A new sentence has been heard for the first time. Its Listen card exists from now on, so it
// is not lost if the session stops before it has been graded.
export function meet(state, item, day) {
  const t = todayOf(state, day);
  t.met++;
  t.shown[item] = 'L';
  state.items[item] = { met: day, right: [] };
  state.cards[cardOf(item, 'L')] = { due: day, n: 0, bad: 0 };
}

// "I already know this": no teaching, just one Speak check about a month from now.
// `heard` is false when a whole unit is marked at once, because its sentences were not played.
export function markKnown(state, item, day, heard = true) {
  if (heard) todayOf(state, day).shown[item] = 'L';
  state.items[item] = { met: day, right: [], known: true };
  delete state.cards[cardOf(item, 'L')];
  state.cards[cardOf(item, 'S')] = { s: 30, d: firstReview(GOOD).d, last: day, due: day + 26 + hash(item) % 9, n: 0, bad: 0 };
}

// One of My Words joins the reviews tomorrow.
export function addWordCard(state, item, day) {
  state.items[item] = { met: day, right: [] };
  state.cards[cardOf(item, 'L')] = { due: day + 1, n: 0, bad: 0 };
}

export function forgetItem(state, item) {
  delete state.items[item];
  delete state.cards[cardOf(item, 'L')];
  delete state.cards[cardOf(item, 'S')];
}

// Grade a card: 1 Again, 2 Hard, 3 Good, 4 Easy. Only the first answer of the day moves the
// schedule. Practising it again later in the same session is just practice.
export function gradeCard(state, card, grade, day) {
  const item = itemOf(card), side = sideOf(card);
  todayOf(state, day).shown[item] = side;
  const c = state.cards[card], info = state.items[item];
  if (!c || !info || c.last === day) return { counted: false };

  if (info.known) {
    if (grade === AGAIN) {                    // not known after all: teach it like any new sentence
      forgetItem(state, item);
      return { counted: true };
    }
    delete info.known;
  }
  if (grade === AGAIN) c.bad++;
  Object.assign(c, c.s ? nextReview(c, day - c.last, grade) : firstReview(grade));
  c.last = day;
  c.n++;

  let gap = gapDays(c.s);
  if (side === 'L' && info.right.length < 2) {
    if (grade !== AGAIN) info.right.push(day);
    if (info.right.length < 2) gap = Math.min(gap, EARLY_GAP);
    else if (!state.cards[cardOf(item, 'S')]) state.cards[cardOf(item, 'S')] = { due: day + 1, n: 0, bad: 0 };
  }
  c.due = day + gap;
  return { counted: true };
}

// Cards to review today, most overdue first, at most one card for each sentence.
// `exists` says whether the sentence is still in the course.
export function dueCards(state, day, exists = () => true) {
  const { shown } = todayOf(state, day);
  const pick = new Map();
  for (const [card, c] of Object.entries(state.cards)) {
    const item = itemOf(card);
    if (c.due > day || shown[item] || !exists(item)) continue;
    const other = pick.get(item);
    if (!other || c.due < state.cards[other].due) pick.set(item, card);
  }
  return [...pick.values()].sort((a, b) => state.cards[a].due - state.cards[b].due || hash(a + day) - hash(b + day));
}

// Sentences known well enough for a speed round: the Speak card is steady (or the sentence was
// marked as known) and the Listen card has not been shown today.
export function speedItems(state, day, exists = () => true) {
  const { shown } = todayOf(state, day);
  return Object.entries(state.cards)
    .filter(([card, c]) => sideOf(card) === 'S' && c.s >= 4 && (c.n >= 2 || state.items[itemOf(card)]?.known))
    .map(([card]) => itemOf(card))
    .filter(item => shown[item] !== 'L' && exists(item) && !item.startsWith('w'));
}

// Missed in a speed round: bring its Speak card forward to tomorrow.
export function missedAtSpeed(state, item, day) {
  const c = state.cards[cardOf(item, 'S')];
  if (c && c.due > day + 1) c.due = day + 1;
}

// Drills. A wrong answer means the item is owed two right answers, at most one a day, so it
// comes back later in the session and again on another day.
export function answerDrill(state, id, right, day) {
  const r = state.drills[id] ||= { n: 0, wrong: 0, owed: 0 };
  r.n++;
  r.last = day;
  if (!right) { r.wrong++; r.owed = 2; }
  else if (r.owed && r.good !== day) r.owed--;
  if (right) r.good = day;
}

// The cards that keep going wrong, worst first.
export function weakSpots(state, exists = () => true) {
  return Object.entries(state.cards)
    .filter(([card, c]) => c.bad >= 2 && c.s < 30 && exists(itemOf(card)))
    .sort((a, b) => b[1].bad - a[1].bad || a[1].s - b[1].s)
    .map(([card]) => card);
}

// "Learned" means the Speak card has been answered right at least once.
export function learnedCount(state) {
  return Object.entries(state.cards)
    .filter(([card, c]) => sideOf(card) === 'S' && c.n > c.bad && !card.startsWith('w')).length;
}

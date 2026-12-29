// The Progress tab: plain numbers, hours of Swahili, can-do lists and weak spots.

import { streak, minutesInApp, exists } from '../session.js';
import { learnedCount, weakSpots, itemOf, sideOf } from '../cards.js';
import { h, button, copy, toast, plural } from './dom.js';
import { canDo, bar, line } from './parts.js';
import { lockedReason } from './today.js';

const MILESTONES = [50, 100, 250, 500];
const oneDecimal = n => (n >= 10 ? Math.round(n) : Math.round(n * 10) / 10).toLocaleString('en-GB');

export function progressScreen(app) {
  const { state, course } = app, day = app.day();
  const finished = course.units.filter(u => state.units[u.id]?.finished || state.units[u.id]?.known).length;
  const tile = (value, name) => h('div', { class: 'tile' }, h('b', {}, value), h('span', {}, name));
  return h('div', { class: 'screen' },
    h('section', { class: 'tiles' },
      tile(String(streak(state, day)), streak(state, day) === 1 ? 'day in a row' : 'days in a row'),
      tile(Math.round(minutesInApp(state)).toLocaleString('en-GB'), 'minutes in the app'),
      tile(String(learnedCount(state)), 'sentences you can say'),
      tile(`${finished} of ${course.units.length}`, 'units finished')),
    hours(app, day),
    weak(app),
    h('h2', { class: 'group' }, 'What you can do'),
    h('p', { class: 'under' }, 'Tick a line when you have really done it with someone.'),
    course.units.filter(u => !lockedReason(app, u)).map(u => h('section', { class: 'box' }, h('small', {}, `Unit ${u.number}`), h('h3', {}, u.title), canDo(app, u))));
}

function hours(app, day) {
  const { state } = app;
  const sum = kind => state.log.outside.filter(x => x.kind === kind).reduce((t, x) => t + x.min, 0) / 60;
  const inApp = minutesInApp(state) / 60, talk = sum('conversation'), listening = sum('listening'), total = inApp + talk + listening;
  const next = MILESTONES.find(m => m > total), goal = next || MILESTONES.at(-1);
  const log = kind => {
    const entry = { day, kind, min: 15 };
    state.log.outside.push(entry);
    app.save();
    app.render();
    toast(`15 minutes of ${kind} added`, { label: 'Undo', run: () => { state.log.outside.splice(state.log.outside.lastIndexOf(entry), 1); app.save(); app.render(); } });
  };
  return h('section', { class: 'box hours' }, h('h2', {}, 'Hours of Swahili'),
    h('p', { class: 'figure' }, h('b', {}, oneDecimal(total)), h('span', {}, next ? `of ${next} hours, your next milestone` : 'hours. Past every milestone.')),
    h('div', {}, bar(total / goal, `${oneDecimal(total)} of ${goal} hours`), h('p', { class: 'ends' }, h('span', {}, '0'), h('span', {}, `${goal} hours`))),
    h('p', { class: 'milestones' }, h('span', {}, 'Milestones'), MILESTONES.map(m => h('span', { class: total >= m ? 'reached' : m === next ? 'next' : '' }, total >= m ? `${m} ✓` : String(m)))),
    h('p', { class: 'under' }, `${oneDecimal(inApp)} in the app, ${oneDecimal(talk)} in conversation, ${oneDecimal(listening)} listening.`),
    h('div', { class: 'pair' }, button('+15 min conversation', () => log('conversation')), button('+15 min listening', () => log('listening'))));
}

function weak(app) {
  const { state, course } = app;
  const cards = weakSpots(state, exists({ state, course })).slice(0, 12), ids = [...new Set(cards.map(itemOf))];
  if (!ids.length) return null;
  const text = ids.map(id => `- ${app.item(id).sw} (${app.item(id).en})`).join('\n');
  return h('section', { class: 'stack' }, h('h2', { class: 'group' }, 'Take these to a native speaker'),
    h('p', { class: 'under' }, `${plural(ids.length, 'sentence')} you keep missing. Ask someone to say them with you.`),
    ids.map(id => line(app, id, { name: cards.some(c => itemOf(c) === id && sideOf(c) === 'S') ? 'Hard to say' : 'Hard to catch' })),
    button('Copy this list', () => copy(text), 'quiet'));
}

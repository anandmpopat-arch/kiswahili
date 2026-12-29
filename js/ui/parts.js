// Pieces used on several screens: sentences, sound buttons, details, flags, grammar notes.

import * as audio from '../audio.js';
import { h, fill, button, icon, sheet, toast, choice, field } from './dom.js';

export const sw = (text, className = '') => h('p', { lang: 'sw', class: `sw ${className}`.trim() }, text);

// ---------- sound ----------

// Only one line sounds at a time, so only one thing is lit. light() moves the light to `el` and gives
// back the way to put it out, which does nothing once something else has been lit.
let lit = null, turns = 0;
export function light(el, name = 'on') {
  const mine = ++turns;
  lit?.classList.remove('on', 'repeat');
  lit = el;
  el?.classList.add(name);
  return () => { if (mine === turns) light(null); };
}

const noSound = () => toast('No sound for this one right now.');

// Plays a line and lights up `el` while it plays. If there is no sound, `instead` is called.
export async function hear(id, el, { slow, instead = noSound } = {}) {
  const off = light(el), how = await audio.play(id, { slow });
  off();
  if (how === 'missing') instead();
  return how;
}

// A round button to hear a line, with a second one for the other speed.
export function soundButtons(app, id, { big = false, instead } = {}) {
  if (!app.course.clip(id)) return null;
  const slow = app.state.settings.speed === 'slow';
  const main = h('button', { type: 'button', class: big ? 'hear big' : 'hear', 'aria-label': 'Play', onclick: () => hear(id, main, { instead }) }, icon('sound'));
  const other = h('button', { type: 'button', class: 'quiet', onclick: () => hear(id, main, { slow: !slow, instead }) }, slow ? 'Normal speed' : 'Slower');
  return h('div', { class: 'sound' }, main, other);
}

// ---------- what sits behind a sentence ----------

// A verb taken apart: each piece with its meaning underneath.
function verb([form, gloss]) {
  const words = form.split(' '), meanings = gloss.split(' ');
  return h('div', { class: 'verb' }, words.map((word, w) => {
    const bits = word.split('-'), sense = (meanings[w] || '').split('-');
    return h('span', { class: 'verb-word' }, bits.map((bit, i) =>
      h('span', { class: 'bit' }, h('b', { lang: 'sw' }, bit), h('small', {}, (sense[i] || '').replace(/\./g, ' ')))));
  }));
}

export function hints(app, text) {
  if (!app.state.settings.hints) return [];
  return app.course.hintsFor(text).map(x => x.kind === 'careful'
    ? h('p', { class: 'hint' }, h('b', {}, 'Careful: '), x.en)
    : h('p', { class: 'hint' }, h('b', {}, 'Hindi: '), `${x.hi} is a relative of ${x.sw} (${x.en})`));
}

// The first two other right answers. (Typing accepts them all.)
const alsoRight = x => x.alt?.length && h('p', { class: 'note' }, h('b', {}, 'Also right: '), h('span', { lang: 'sw' }, x.alt.slice(0, 2).join(' / ')));

export function details(app, id, { also = true } = {}) {
  const x = app.item(id);
  return [
    x.verbs?.map(verb),
    also && alsoRight(x),
    x.note && h('p', { class: 'note' }, x.note),
    x.hear && h('p', { class: 'note' }, h('b', {}, 'Everyday speech: '), x.hear),
    hints(app, x.sw),
  ];
}

// The revealed answer on a card. Notes and verb pieces stay folded unless `open`. With `also`, other
// right answers show at once, so that someone who said one of them can grade themselves fairly.
export function answer(app, id, { open = false, also = false } = {}) {
  const x = app.item(id);
  const extra = h('div', { class: 'details', hidden: !open }, details(app, id, { also: !also }));
  const more = (x.verbs?.length || x.note || x.hear) && !open;
  const text = more
    ? h('button', { type: 'button', class: 'sw big tap', lang: 'sw', 'aria-expanded': 'false', onclick: () => { extra.hidden = !extra.hidden; text.setAttribute('aria-expanded', String(!extra.hidden)); foldedHints.hidden = !extra.hidden; tip.hidden = true; } }, x.sw)
    : sw(x.sw, 'big');
  const foldedHints = h('div', { class: 'details', hidden: open }, hints(app, x.sw));
  const tip = h('p', { class: 'tip', hidden: !more }, x.verbs?.length ? 'Tap the Swahili to see how it is built.' : 'Tap the Swahili for a note.');
  return h('div', { class: 'answer' }, text, h('p', { class: 'en' }, x.en), also && alsoRight(x), extra, foldedHints, tip);
}

// A line in a list. Tap it to hear it and see what it means.
export function line(app, id, { name = '', className = '' } = {}) {
  const x = app.item(id);
  const more = h('div', { class: 'line-more', hidden: true });
  const main = h('button', { type: 'button', class: 'line-main', 'aria-expanded': 'false', onclick: () => {
    if (more.hidden) {
      fill(more, h('p', { class: 'en' }, x.en), details(app, id), x.type && flagButton(app, id));
      more.hidden = false;
      main.setAttribute('aria-expanded', 'true');
    }
    if (app.course.clip(id)) hear(id, box);
  } }, name && h('small', {}, name), h('span', { lang: 'sw', class: 'sw' }, x.sw));
  const box = h('div', { class: `line ${className}`.trim() }, main, more);
  return box;
}

// ---------- flags ----------

export const flagButton = (app, id) => button('Flag', () => flagSheet(app, id), 'quiet', { icon: 'flag', class: 'flag' });

export const FLAG_KINDS = [['wrong', 'Wrong'], ['unnatural', 'Unnatural'], ['audio', 'Bad audio'], ['other', 'Other']];
async function flagSheet(app, id) {
  const x = app.item(id);
  let kind = 'wrong';
  const note = field('Note (optional)', { placeholder: 'What is wrong with it?' });
  const saved = await sheet('Flag this line', close => [
    sw(x.sw),
    choice('What is the problem?', FLAG_KINDS, kind, value => { kind = value; }),
    note.row,
    button('Save flag', () => close(true), 'primary'),
  ]);
  if (!saved) return;
  app.state.flags.push({ id: `f${Date.now()}`, item: id, sw: x.sw, kind, note: note.input.value.trim(), day: app.day() });
  app.save();
  toast('Flagged. Your flags are in Settings.');
}

// ---------- grammar notes ----------

// Turns **bold** and blank lines into real bold text and paragraphs.
export const rich = text => text.split('\n\n').map(p => h('p', {}, p.split('**').map((t, i) => (i % 2 ? h('b', {}, t) : t))));

// On the narrowest screens a wide table moves sideways. With "tabindex" a keyboard can do that, too.
export const patternTable = t => h('div', { class: 'table-box', tabindex: '0' }, h('table', {},
  t.caption && h('caption', {}, t.caption),
  h('thead', {}, h('tr', {}, t.head.map(c => h('th', { scope: 'col' }, c)))),
  h('tbody', {}, t.rows.map(r => h('tr', {}, r.map((c, i) => h(i ? 'td' : 'th', i ? {} : { scope: 'row' }, c)))))));

export const grammarNote = (app, unit) => h('section', { class: 'grammar' },
  rich(unit.grammar.rule),
  unit.grammar.tables.map(patternTable),
  h('p', { class: 'sub' }, 'Examples'),
  unit.grammar.examples.map(x => line(app, x.id)),
  unit.grammar.hear && h('p', { class: 'note' }, h('b', {}, 'Everyday speech: '), unit.grammar.hear));

// ---------- can-do list ----------

export function canDo(app, unit) {
  const ticked = app.unitState(unit.id).can;
  return h('div', { class: 'can-do' }, unit.canDo.map((text, i) => {
    const box = h('input', { type: 'checkbox', checked: ticked.includes(i), onchange: () => {
      const at = ticked.indexOf(i);
      if (box.checked && at < 0) ticked.push(i);
      if (!box.checked && at >= 0) ticked.splice(at, 1);
      app.save();
    } });
    return h('label', {}, box, h('span', {}, text));
  }));
}

// A thin bar: how much of something is done, from 0 to 1.
export function bar(share, label) {
  const inner = h('i');
  inner.style.width = `${Math.round(Math.min(1, Math.max(0, share)) * 1000) / 10}%`;
  return h('div', { class: 'bar', role: 'img', 'aria-label': label }, inner);
}


// The Library: every open unit's dialogue, grammar note and AI prompt, and links to real Swahili.

import { currentUnit, markUnitKnown, undoUnitKnown } from '../session.js';
import { isMet } from '../cards.js';
import * as audio from '../audio.js';
import { h, button, icon, iconButton, ask, copy, toast, plural } from './dom.js';
import { grammarNote, canDo, line } from './parts.js';
import { dialogueLines } from './session.js';
import { lockedReason, unitProgress } from './today.js';

function status(app, unit) {
  const u = app.state.units[unit.id];
  if (u?.known) return 'Marked as known';
  if (u?.finished) return 'Finished';
  if (unit === currentUnit(app.state, app.course)) return `You are here: ${unitProgress(app, unit)}`;
  return lockedReason(app, unit);
}

export function libraryScreen(app) {
  const { course } = app;
  return h('div', { class: 'screen' },
    course.stages.map(stage => [
      h('h2', { class: 'group' }, `Stage ${stage.number}: ${stage.title}`),
      h('div', { class: 'list' }, course.units.filter(u => u.stage === stage.number).map(u => {
        const locked = Boolean(lockedReason(app, u));
        return h('button', { type: 'button', class: locked ? 'row locked' : 'row', onclick: () => app.openUnit(u.id) },
          h('b', { class: 'number' }, String(u.number)),
          h('span', {}, h('strong', {}, u.title), h('small', {}, u.topic), h('small', { class: 'status' }, status(app, u))),
          icon(locked ? 'lock' : 'next'));
      })),
    ]),
    h('h2', { class: 'group' }, 'Real Swahili'),
    h('p', { class: 'under' }, 'These open in your browser and need the internet.'),
    h('div', { class: 'list' }, app.links.links.map(l =>
      h('a', { class: 'row', href: l.url, target: '_blank', rel: 'noopener noreferrer' }, h('span', {}, h('strong', {}, l.name), h('small', {}, l.what), h('small', { class: 'status' }, l.kind)), icon('next')))));
}

export function unitScreen(app, id) {
  const { course, state } = app, unit = course.unit(id), u = state.units[id];
  const locked = Boolean(lockedReason(app, unit)), met = unit.sentences.filter(x => isMet(state, x.id));
  const here = app.token();
  const top = h('div', { class: 'back' }, iconButton('back', 'Back to the Library', () => app.back()), h('p', { class: 'label' }, `Unit ${unit.number}`));

  const known = u?.known
    ? h('section', { class: 'box' }, h('p', {}, 'You marked this unit as known. Each sentence gets one check about a month later.'),
      button('Undo', () => { undoUnitKnown(app.world(), id); app.save(); app.render(); toast('This unit is back in the course.'); }))
    : !u?.finished && h('section', { class: 'box' }, h('p', {}, 'Do you know all of this already? Its sentences then get a single check in about a month, so any gaps still show up.'),
      button('Mark this unit as known', async () => {
        if (!await ask('Mark this unit as known?', `The app will skip teaching unit ${unit.number} and check each sentence once, about a month from now. You can undo this here.`, 'Mark as known')) return;
        markUnitKnown(app.world(), id);
        app.save();
        app.render();
        toast('Marked as known.');
      }));

  if (locked) {
    return h('div', { class: 'screen' }, top, h('h1', {}, unit.title), h('p', {}, unit.topic),
      h('p', { class: 'tip' }, `${lockedReason(app, unit)}.`), h('h2', {}, 'What it teaches'), h('ul', {}, unit.canDo.map(c => h('li', {}, c))), known);
  }
  return h('div', { class: 'screen' }, top, h('h1', {}, unit.title), h('p', {}, unit.scene.en),
    dialogueLines(app, unit, () => app.token() === here, { gap: i => audio.lineSecs(unit.dialogue[i].id) + 0.8 }),
    h('h2', {}, unit.grammar.title), grammarNote(app, unit),
    h('h2', {}, 'Practise with an AI partner'),
    h('p', {}, 'Copies a ready-made role-play. Paste it into the Claude app and speak or type your side.'),
    button('Copy the role-play prompt', () => copy(aiPrompt(app, unit), 'Copied. Now paste it into the Claude app.'), 'primary'),
    h('h2', {}, 'Can you do this?'), canDo(app, unit),
    h('h2', {}, 'Key sentences'),
    met.length < unit.sentences.length && h('p', { class: 'under' }, `${plural(met.length, 'sentence')} met so far, ${unit.sentences.length - met.length} still to come.`),
    met.map(x => line(app, x.id)),
    known);
}

const LEVELS = {
  1: 'a beginner. I know greetings and simple everyday sentences',
  2: 'an advanced beginner. I can manage simple conversations and I am working on noun-class agreement',
  3: 'at a lower intermediate level. I can hold everyday conversations with mistakes',
  4: 'at an intermediate level. I can explain and discuss everyday things',
  5: 'at an upper intermediate level. I want natural, fast and formal Swahili',
};

export function aiPrompt(app, unit) {
  const r = unit.rolePlay, clean = text => text.replace(/\*\*/g, '');
  return [
    'Please role-play with me in Swahili so I can practise speaking.',
    '',
    `Scene: ${r.scene}`,
    `You are ${r.you}.`,
    `I am ${r.me}.`,
    r.extra,
    '',
    'How to do it:',
    `- I am ${LEVELS[unit.stage]}. Speak at my level, and a little above it now and then.`,
    '- Speak standard Swahili the way educated Kenyans speak it in Nairobi.',
    '- Keep every reply to one or two short sentences, then wait for me.',
    '- After each of my turns, correct my mistakes briefly in English, in one or two lines. Then carry on with the scene in Swahili.',
    '- If I get stuck or use English, give me the Swahili for what I wanted to say and let me try it.',
    '- Write numbers, times and prices as Swahili words.',
    '- After about ten turns, end the scene and tell me the two things I should work on most.',
    '',
    `Grammar I am practising: ${unit.grammar.title}.`,
    clean(unit.grammar.rule).split('\n\n').join('\n'),
    '',
    'Phrases I have been learning. Give me chances to use them:',
    ...unit.sentences.map(s => `- ${s.sw} (${s.en})`),
    '',
    'Start now with your first line in Swahili.',
  ].join('\n');
}

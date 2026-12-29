// Settings, and the "Why this works" page.

import { SAVE_VERSION } from '../state.js';
import { VERSION } from '../version.js';
import { dayLabel } from '../dates.js';
import * as audio from '../audio.js';
import { h, fill, button, iconButton, choice, toggle, copy, toast, plural } from './dom.js';
import { line, FLAG_KINDS } from './parts.js';

export function settingsScreen(app) {
  const { state, course } = app, set = state.settings;
  const change = (key, after) => value => { set[key] = value; app.save(); after?.(value); };
  const page = (title, name, count) => h('button', { type: 'button', class: 'row', onclick: () => app.openPage(name) }, h('span', {}, h('strong', {}, title)), count !== undefined && h('b', { class: 'count' }, String(count)));

  const number = h('output', { class: 'stepper-value' }, String(set.newPerDay));
  const step = by => () => { set.newPerDay = Math.min(12, Math.max(0, set.newPerDay + by)); number.textContent = String(set.newPerDay); app.save(); };

  return h('div', { class: 'screen' },
    top(app, 'Settings'),
    h('section', { class: 'box' },
      h('h2', {}, 'Session length'), choice('Session length', [[5, '5 min'], [15, '15 min'], [25, '25 min']], set.minutes, change('minutes')),
      h('h2', {}, 'New sentences a day'),
      h('div', { class: 'stepper' }, h('button', { type: 'button', 'aria-label': 'Fewer', onclick: step(-1) }, '−'), number, h('button', { type: 'button', 'aria-label': 'More', onclick: step(1) }, '+')),
      h('small', {}, 'From 0 to 12. Four is a good pace: each new sentence brings reviews for weeks.'),
      h('h2', {}, 'Audio speed'), choice('Audio speed', [['normal', 'Normal'], ['slow', 'Slower']], set.speed, change('speed', value => audio.setSlow(value === 'slow')))),
    h('section', { class: 'box' },
      toggle('Typing', 'Some Speak cards ask you to type.', set.typing, change('typing')),
      toggle('Hindi hints', 'Shown after the answer.', set.hints, change('hints'))),
    h('section', { class: 'box' }, h('h2', {}, 'Backup'),
      h('p', {}, state.backup.last ? `Last backup: ${dayLabel(state.backup.last)}.` : 'No backup yet. Your progress lives only on this phone.'),
      h('div', { class: 'pair' }, button('Export', () => app.exportBackup()), button('Import', () => app.importBackup())),
      h('small', {}, 'Export opens the share sheet. Choose Save to Files.'),
      state.backup.undo && button('Undo the last import', () => app.undoImport(), 'quiet')),
    h('div', { class: 'list' },
      page('My flags', 'flags', state.flags.length),
      page('Needs check', 'check', course.needsCheck().length),
      page('Why this works', 'why'),
      page('How a session works', 'how')),
    h('p', { class: 'version' }, `Version ${VERSION}. Save format ${SAVE_VERSION}.`),
    button('Check for a new version', async e => {
      const b = e.currentTarget, words = b.textContent;
      b.disabled = true;
      b.textContent = 'Checking…';                                                       // a new version is fetched as well
      const newer = await app.checkVersion(true);
      b.disabled = false;
      b.textContent = words;
      if (newer === true) scrollTo({ top: 0, behavior: 'smooth' });                    // the message is at the top
      else toast(newer === null ? 'No connection. Try again later.' : newer ? 'A new version is on its way. You will see a message when it is ready.' : 'You have the newest version.');
    }, 'quiet'),
    offline(app));                   // the last one: it grows a moment later, and nothing may move away under a finger
}

const top = (app, title) => h('div', { class: 'back' }, iconButton('back', 'Back', () => app.back()), h('h1', {}, title));

function offline(app) {
  const ids = app.course.units.map(u => u.id), text = h('p', {}, 'Checking…'), more = h('div', {});
  const look = async () => {
    const n = await audio.savedUnits(ids), ready = (await navigator.serviceWorker?.getRegistration())?.active;
    text.textContent = `${ready ? 'The app works without a connection.' : 'The app is not saved for offline use yet. Keep it open for a moment.'} ${n === ids.length ? 'All its sound is saved.' : `Sound is saved for ${n} of ${plural(ids.length, 'unit')}. The rest is saved as you open each unit.`}`;
    fill(more, n < ids.length && button('Save all the sound now', async e => {
      const b = e.currentTarget;
      b.disabled = true;
      let missing = 0;
      for (const [i, id] of ids.entries()) { text.textContent = `Saving unit ${i + 1} of ${ids.length}…`; missing += await audio.saveUnit(id); }
      if (missing) toast('Some sound did not load. Try again on a better connection.');
      look();
    }));
  };
  look().catch(() => { text.textContent = 'This browser cannot save sound for offline use.'; });
  return h('section', { class: 'box' }, h('h2', {}, 'Offline'), text, more);
}

export function flagsScreen(app) {
  const { state } = app, kind = k => FLAG_KINDS.find(([v]) => v === k)?.[1] || k;
  const text = () => `Flags from my Swahili app (version ${VERSION}). Please fix these and publish:\n${state.flags.map(f => `- ${f.item} | ${f.sw} | ${kind(f.kind)}${f.note ? ` | ${f.note}` : ''}`).join('\n')}`;
  return h('div', { class: 'screen' }, top(app, 'My flags'),
    state.flags.length
      ? [button('Copy my flags', () => copy(text(), 'Copied. Paste them into a message to Claude.'), 'primary'),
        h('div', { class: 'list' }, state.flags.map(f => h('div', { class: 'row' },
          h('span', {}, h('strong', { class: 'sw', lang: 'sw' }, f.sw), h('small', {}, `${kind(f.kind)}${f.note ? `: ${f.note}` : ''}`), h('small', { class: 'status' }, dayLabel(f.day))),
          iconButton('close', 'Remove this flag', () => { state.flags = state.flags.filter(x => x !== f); app.save(); app.render(); }))))]
      : h('p', {}, 'Nothing flagged. Tap Flag on any card or line that sounds wrong or unnatural.'));
}

export function checkScreen(app) {
  const list = app.course.needsCheck();
  const text = list.map(x => `- ${x.sw || x.id} (${x.en}): ${x.ask}`).join('\n');
  return h('div', { class: 'screen' }, top(app, 'Needs check'),
    h('p', {}, 'Show these to a native speaker. If one is wrong, flag it.'),
    list.map(x => h('section', { class: 'box' }, x.sw ? line(app, x.id) : h('p', {}, x.en), h('p', { class: 'note' }, h('b', {}, 'Ask: '), x.ask))),
    list.length ? button('Copy this list', () => copy(text)) : h('p', {}, 'Nothing is waiting for a check.'));
}

export function whyScreen(app) {
  return h('div', { class: 'screen why' }, top(app, 'Why this works'), h('p', {}, app.why.intro),
    app.why.rules.map((r, i) => h('section', { class: 'box' }, h('h2', {}, `${i + 1}. ${r.title}`), h('p', {}, r.text),
      h('ul', { class: 'sources' }, r.sources.map(s => h('li', {}, h('a', { href: s.url, target: '_blank', rel: 'noopener noreferrer' }, s.name)))))));
}

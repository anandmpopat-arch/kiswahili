// My Words: words the user picks up outside the app. They join the reviews the next day.

import { forgetItem } from '../cards.js';
import { h, button, field, sheet, ask, copy, toast, plural } from './dom.js';

export function wordsScreen(app) {
  const { state } = app, fresh = state.words.filter(w => !w.copied);
  const word = field('In Swahili', { swahili: true }), meaning = field('What it means'), where = field('Where you heard it (optional)');
  const save = () => {
    if (!word.input.value.trim() || !meaning.input.value.trim()) { toast('Add the word and what it means.'); return; }
    app.addWord(word.input.value, meaning.input.value, where.input.value);
    app.render();
    toast('Saved. It joins your reviews tomorrow.');
  };
  const list = words => words.map(w => `- ${w.sw} = ${w.en}${w.where ? ` (${w.where})` : ''}`).join('\n');
  const copyNew = async () => {
    await copy(`New words for my Swahili app. Please add them to the course with example sentences and audio:\n${list(fresh)}`, 'Copied. Paste them into a message to Claude.');
    fresh.forEach(w => { w.copied = true; });
    app.save();
    app.render();
  };
  return h('div', { class: 'screen' },
    h('section', { class: 'box' }, h('h2', {}, 'Add a word or a sentence'), word.row, meaning.row, where.row, button('Add', save, 'primary')),
    fresh.length > 0 && button(`Copy my new words (${fresh.length})`, copyNew),
    h('h2', { class: 'group' }, state.words.length ? plural(state.words.length, 'word') : 'No words yet'),
    !state.words.length && h('p', { class: 'under' }, 'When someone uses a word you do not know, add it here. It joins your reviews.'),
    h('div', { class: 'list' }, [...state.words].reverse().map(w =>
      h('button', { type: 'button', class: 'row', onclick: () => edit(app, w) }, h('span', {}, h('strong', { class: 'sw', lang: 'sw' }, w.sw), h('small', {}, w.en), w.where && h('small', { class: 'status' }, w.where))))),
    state.words.length > fresh.length && button('Copy all my words', () => copy(list(state.words)), 'quiet'));
}

async function edit(app, w) {
  const word = field('In Swahili', { swahili: true, value: w.sw }), meaning = field('What it means', { value: w.en }), where = field('Where you heard it', { value: w.where });
  const choice = await sheet('Change this word', close => [word.row, meaning.row, where.row,
    h('div', { class: 'stack' }, button('Save', () => close('save'), 'primary'), button('Delete', () => close('delete'), 'quiet'))]);
  if (choice === 'save' && word.input.value.trim() && meaning.input.value.trim()) {
    Object.assign(w, { sw: word.input.value.trim(), en: meaning.input.value.trim(), where: where.input.value.trim() });
  } else if (choice === 'delete') {
    if (!await ask('Delete this word?', `"${w.sw}" will leave your list and your reviews.`, 'Delete')) return;
    app.state.words = app.state.words.filter(x => x !== w);
    forgetItem(app.state, w.id);
  } else return;
  app.save();
  app.render();
}

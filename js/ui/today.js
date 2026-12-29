// The Today tab, the first-launch screen and the "add to Home Screen" screen.

import { outlook, canResume, streak, metCount, openUnits, missionDone, dayLog, timeLeft, timeNeeded } from '../session.js';
import { dayLabel } from '../dates.js';
import { h, button, choice, icon, plural, ask } from './dom.js';
import { line, bar } from './parts.js';

export function todayScreen(app) {
  const { state, course } = app, day = app.day(), world = { state, course, day };
  const view = outlook(world, state.settings.minutes), unit = view.unit;
  const days = streak(state, day), log = state.log.days[day], resume = canResume(state, day);
  const doneToday = Boolean(log?.sessions);

  const planText = h('p', { class: 'plan' });
  const tip = h('p', { class: 'tip' }, 'Reviews have piled up, so new sentences wait until they clear. There is nothing to catch up on: just carry on.');
  const plan = () => {
    const v = outlook(world, state.settings.minutes), parts = [];
    if (v.due) parts.push(`${plural(v.due, 'card')} to review`);
    if (v.fresh) parts.push(plural(v.fresh, 'new sentence'));
    const text = parts.length ? parts.join(' and ') : unit ? 'The dialogue, the drill and some speaking' : 'Listening, drills and speaking';
    // Say so when there is not enough to fill the chosen time.
    const need = Math.max(1, Math.round(timeNeeded(world, state.settings.minutes) / 60));
    planText.textContent = need < state.settings.minutes * 0.8 ? `${text}. Today that takes about ${plural(need, 'minute')}.` : text;
    tip.hidden = !v.backlog || !unit || !state.settings.newPerDay;
  };
  plan();

  return h('div', { class: 'screen today' },
    notices(app, day),
    h('section', { class: 'hello' },
      h('p', { class: 'streak' }, days > 1 ? `${days} days in a row` : days === 1 ? (doneToday ? 'Day one done' : 'One day so far. Keep it going.') : 'A few minutes a day is what counts.'),
      doneToday && h('p', {}, `Done for today: ${plural(Math.max(1, Math.round(dayLog(state, day).secs / 60)), 'minute')}. More is welcome, never required.`)),
    unit
      ? h('button', { type: 'button', class: 'box unit-now', onclick: () => app.openUnit(unit.id) },
        h('small', {}, `Unit ${unit.number} of ${course.units.length}`), h('h2', {}, unit.title), h('p', {}, unit.topic),
        bar(metCount(state, unit) / unit.sentences.length, `${metCount(state, unit)} of ${unit.sentences.length} sentences met`),
        h('small', {}, unitProgress(app, unit)))
      : h('section', { class: 'box' }, h('h2', {}, 'You have finished every unit written so far'),
        h('p', {}, 'It is time to ask for the next batch. Until then, reviews, speaking rounds and missions carry on.')),
    mission(app, day),
    h('section', { class: 'start' },
      resume ? null : choice('How long have you got?', [[5, '5 min'], [15, '15 min'], [25, '25 min']], state.settings.minutes, value => {
        state.settings.minutes = value;
        app.save();
        plan();
      }),
      resume ? h('p', { class: 'plan' }, `You stopped part-way: about ${plural(Math.max(1, Math.round(timeLeft({ ...world, day: state.session.day }) / 60)), 'minute')} to go.`) : planText,
      !resume && tip,
      resume
        ? h('div', { class: 'stack' }, button('Carry on', () => app.resumeSession(), 'primary'), button('Start a new session instead', () => { state.session = null; app.save(); app.render(); }, 'quiet'))
        : button(doneToday ? 'Practise some more' : 'Start', () => app.startSession(state.settings.minutes), 'primary', { class: 'go' })));
}

// "8 of 24 sentences met", or what is still missing before the next unit opens.
export function unitProgress({ state }, unit) {
  const met = metCount(state, unit), all = unit.sentences.length;
  return met === all && !(state.units[unit.id]?.role >= 1) ? `All ${all} sentences met. Do the role-play once and the next unit opens.` : `${met} of ${all} sentences met`;
}

function mission(app, day) {
  const { state, course } = app, m = state.mission;
  if (!m || !course.has(m.id)) return null;
  const x = course.item(m.id);
  if (m.done) return m.doneDay === day ? h('section', { class: 'box' }, h('h2', {}, 'Mission done'), h('p', {}, x.task)) : null;
  return h('section', { class: 'box' }, h('h2', {}, 'Your mission'), h('p', {}, x.task),
    h('details', {}, h('summary', {}, 'Lines you can use'), h('div', { class: 'stack' }, x.lines.map(l => line(app, l.id)))),
    button('I did it', () => { missionDone(state, day); app.save(); app.render(); }));
}

function notices(app, day) {
  const { state } = app, list = [];
  if (app.trouble) list.push(h('section', { class: 'box warn' }, h('h2', {}, 'Your progress could not be saved'), h('p', {}, 'The phone refused. Close some apps, then export a backup to be safe.'), button('Export a backup', () => app.exportBackup())));
  if (day >= state.backup.remind && Object.keys(state.items).length) {
    list.push(h('section', { class: 'box' }, h('h2', {}, 'Time for a backup'),
      h('p', {}, state.backup.last ? `Your last one was on ${dayLabel(state.backup.last)}.` : 'Your progress lives only on this phone. Save a copy to Files or iCloud Drive.'),
      h('div', { class: 'pair' }, button('Later', () => { state.backup.remind = day + 2; app.save(); app.render(); }), button('Back up now', () => app.exportBackup(), 'primary'))));
  }
  return list;
}

// ---------- first launch ----------

// `after` runs when the button is tapped. On the first launch it moves on to the Today tab.
export function introScreen(app, after = () => { app.state.seenIntro = true; app.save(); app.render(); }) {
  const step = (name, text) => h('li', {}, h('b', {}, name), h('span', {}, text));
  return h('div', { class: 'screen intro' },
    h('h1', {}, 'How a session works'),
    h('ol', {},
      step('Review', 'Sentences you are about to forget.'),
      step('Listen and learn', 'A short conversation, then a few new sentences.'),
      step('Pattern drill', 'One grammar point, used straight away.'),
      step('Speak', 'Say your side of the conversation aloud.'),
      step('Mission', 'One small thing to do in Swahili today.')),
    h('p', {}, 'Always answer aloud before you tap. Then mark yourself honestly: the app uses your answer to choose when you see the sentence again.'),
    button('Got it', () => after(), 'primary'));
}

// Shown on an iPhone that has opened the link in Safari and not from the Home Screen. Progress
// made in Safari does not carry over to the Home Screen app, so this comes first.
export function installScreen(app) {
  return h('div', { class: 'screen intro' },
    h('h1', {}, 'Add this to your Home Screen first'),
    h('p', {}, 'Then always open it from there. Progress made here in Safari does not move across.'),
    h('ol', { class: 'plain' },
      h('li', {}, icon('share'), h('span', {}, 'Tap the Share button in Safari. If you do not see it, tap the three dots first.')),
      h('li', {}, icon('plusbox'), h('span', {}, 'Scroll down and tap Add to Home Screen, then Add.')),
      h('li', {}, icon('today'), h('span', {}, 'Close Safari and open Kiswahili from its new icon.'))),
    button('Continue in Safari anyway', async () => {
      if (await ask('Stay in Safari?', 'You can look around, but progress made here stays in Safari.', 'Continue here')) app.stayInSafari();
    }, 'quiet'));
}

export const lockedReason = (app, unit) => {
  const open = openUnits(app.state, app.course);
  return open.includes(unit) ? '' : `Opens after unit ${unit.number - 1}`;
};

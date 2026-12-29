// The practice session. js/session.js decides what comes next; this file shows it.
//
// Every kind of step has one function in SCREENS. It fills ctx.stage (the middle) and ctx.dock
// (the big buttons at the bottom) and calls ctx.done(result) when the step is over.
// ctx.live() is false once the step has gone, so late sounds and timers can stop quietly.

import * as audio from '../audio.js';
import { AGAIN, HARD, GOOD, EASY } from '../fsrs.js';
import { itemOf, sideOf, hash } from '../cards.js';
import { checkTyped } from '../checker.js';
import { nextStep, finishStep, timeLeft, linesFor, streak, unitState, shownFast, missedFast } from '../session.js';
import { h, fill, button, iconButton, icon, field, plural, toast } from './dom.js';
import { sw, hear, light, soundButtons, answer, line, flagButton, grammarNote, patternTable, canDo, bar } from './parts.js';

const PART_NAMES = { open: 'Before we start', review: 'Review', learn: 'Listen and learn', drill: 'Pattern drill', speak: 'Speak', mission: 'Mission', end: 'Done' };

// Counts the seconds the step is really on screen.
function stopwatch() {
  let total = 0, since = document.hidden ? null : performance.now();
  const flip = () => {
    if (!document.hidden) since ??= performance.now();
    else if (since !== null) { total += performance.now() - since; since = null; }
  };
  document.addEventListener('visibilitychange', flip);
  return () => {
    document.removeEventListener('visibilitychange', flip);
    return (total + (since === null ? 0 : performance.now() - since)) / 1000;
  };
}

export function openSession(app, root) {
  const { state, course } = app;
  const world = { state, course, day: state.session.day };
  let current = 0, stopClock = () => 0;

  const part = h('span', {}), left = h('span', {}), track = h('div', {});
  const stage = h('main', { class: 'stage', tabIndex: -1 }), dock = h('footer', { class: 'dock' });
  const leave = () => { current++; stopClock(); audio.stop(); audio.keepAwake(false); app.save(); app.closeSession(); };
  fill(root, h('div', { class: 'session' },
    h('header', { class: 'session-top' }, iconButton('close', 'Leave the session', leave), track, h('p', { class: 'part' }, part, left)),
    stage, dock));

  function show() {
    const mine = ++current;
    audio.stop();
    audio.keepAwake(false);
    const step = nextStep(world), s = state.session;
    app.save();
    const rest = timeLeft(world);
    fill(track, bar(step.kind === 'summary' ? 1 : s.spent / (s.spent + rest + 1), 'How far through the session you are'));
    part.textContent = PART_NAMES[s.part];
    left.textContent = step.kind === 'summary' ? '' : rest < 50 ? 'nearly done' : `about ${Math.max(1, Math.round(rest / 60))} min left`;
    stopClock();
    stopClock = stopwatch();
    const ctx = {
      app, world, course, state, stage, dock, step,
      live: () => mine === current,
      done(result) {
        if (mine !== current) return;
        finishStep(world, result, stopClock());
        stopClock = () => 0;
        show();
      },
      leave,
    };
    stage.className = `stage ${step.kind}`;
    fill(stage);
    fill(dock);
    window.scrollTo(0, 0);
    stage.focus({ preventScroll: true });                   // before the step: it may want the cursor in a box
    try { SCREENS[step.kind](ctx, step); } catch (e) {      // never leave an empty screen
      console.error(e);
      fill(stage, h('h1', {}, 'This step could not be shown'), h('p', {}, 'Your answers so far are saved.'));
      fill(dock, button('End this session', () => { state.session = null; leave(); }, 'primary'));
    }
  }
  show();
  return { stop: () => { current++; stopClock(); audio.stop(); audio.keepAwake(false); } };
}

const label = text => h('p', { class: 'label' }, text);
// The small title of a card, with the Flag button beside it (My Words cannot be flagged).
const head = (app, id, text) => h('div', { class: 'card-head' }, h('h1', { class: 'label' }, text), app.course.has(id) && flagButton(app, id));

const SCREENS = {
  // ---------- opening questions ----------

  'ask-mission'({ stage, dock, done, course }, step) {
    fill(stage, label('Your last mission'), h('h1', {}, course.item(step.id).task), h('p', {}, 'Did you do it?'));
    fill(dock, button('Yes, I did it', () => done('yes'), 'primary'), button('Not yet', () => done('no')));
  },

  'ask-word'(ctx) {
    const { app, stage, dock, done } = ctx;
    fill(stage, label('Out and about'), h('h1', {}, 'Did you hear a new Swahili word since last time?'));
    fill(dock, button('Yes, add it', form, 'primary'), button('No', () => done('no')));
    function form() {
      const word = field('In Swahili', { swahili: true }), meaning = field('What it means'), where = field('Where you heard it (optional)');
      const save = () => {
        if (!word.input.value.trim() || !meaning.input.value.trim()) { toast('Add the word and what it means.'); return false; }
        app.addWord(word.input.value, meaning.input.value, where.input.value);
        return true;
      };
      stage.classList.add('typing');
      fill(stage, label('A new word'), word.row, meaning.row, where.row,
        h('div', { class: 'stack' },
          button('Save', () => { if (save()) done('yes'); }, 'primary'),
          button('Save and add another', () => { if (save()) { toast('Saved to My Words'); form(); } })));
      fill(dock, button('Skip', () => done('no'), 'quiet'));
      word.input.focus();
    }
  },

  // ---------- cards ----------

  card(ctx, step) {
    if (sideOf(step.card) === 'L') listenCard(ctx, step, itemOf(step.card));
    else speakCard(ctx, step, itemOf(step.card));
  },

  // A sentence met for the first time: hear it, guess, then see everything about it.
  async meet(ctx, step) {
    const { app, stage, dock, done } = ctx, id = step.item, x = app.item(id);
    const known = button('I already know this', () => done('known'), 'quiet');
    const sound = soundButtons(app, id, { big: true });
    fill(stage, head(app, id, 'New sentence'), sw(x.sw, 'big'), sound, h('p', { class: 'ask' }, 'What do you think it means?'));
    fill(dock, button('Show the meaning', () => {
      fill(stage, head(app, id, 'New sentence'), answer(app, id, { open: true }), sound, h('p', { class: 'ask' }, 'Say it aloud twice.'));
      fill(dock, button('Next', () => done('next'), 'primary'), known);
      autoplay(ctx, id, sound);
    }, 'primary'), known);
    autoplay(ctx, id, sound);
  },

  // ---------- the dialogue ----------

  // First with no text at all.
  listen(ctx, step) {
    const { app, state, course, stage, dock, done } = ctx, unit = course.unit(step.unit), lines = linesFor(course, step);
    const firstTime = !unitState(state, unit.id).heard && step.part === undefined;
    const now = h('div', { class: 'now' }), dots = h('div', { class: 'dots' }, lines.map(() => h('i')));
    const skip = button('Skip', () => done('skip'), 'quiet');
    const play = (from = 0) => {
      fill(dock, button('Stop', () => { audio.stop(); ready('Play again'); }, 'plain', { icon: 'stop' }), skip);
      runLines(ctx, lines, {
        from,
        cutOff: i => fill(dock, button('Carry on', () => play(i), 'primary', { icon: 'play' }), skip),
        onLine(i) {
          mark(dots, i);
          fill(now, h('p', { class: 'who' }, unit.speakers[lines[i].who].name), !course.clip(lines[i].id) && sw(lines[i].sw));
        },
        onGap(i, secs, missing) { if (missing) fill(now, h('p', { class: 'who' }, unit.speakers[lines[i].who].name), sw(lines[i].sw)); },
        finished() { mark(dots, lines.length); fill(now); heard(); },
      });
    };
    const ready = text => { fill(now); mark(dots, -1); fill(dock, button(text, () => play(), 'primary', { icon: 'play' }), skip); };
    const heard = () => {
      if (!firstTime) { fill(dock, button('Next', () => done('done'), 'primary'), button('Play again', () => play())); return; }
      fill(dock, button('Show the answer', () => {
        fill(now, h('p', { class: 'reveal' }, unit.scene.answer));
        fill(dock, button('Next', () => done('done'), 'primary'), button('Play again', () => play()));
      }, 'primary'), button('Play again', () => play()));
    };
    fill(stage, label(`Unit ${unit.number}: just listen`), h('h1', {}, unit.title), h('p', {}, unit.scene.en),
      firstTime
        ? h('p', { class: 'ask' }, h('b', {}, 'Listen for: '), unit.scene.listenFor)
        : h('p', { class: 'ask' }, 'No text this time. Catch as much as you can.'),
      dots, now);
    ready('Play');
  },

  // Then with the text.
  read(ctx, step) {
    const { app, course, stage, dock, done } = ctx, unit = course.unit(step.unit);
    fill(stage, label(`Unit ${unit.number}: with the text`), h('h1', {}, unit.title), h('p', {}, 'Tap a line to hear it again and see what it means.'),
      dialogueLines(app, unit, () => ctx.live()));
    fill(dock, button('Next', () => done('done'), 'primary'));
  },

  // Each line, then a pause of the same length to say it.
  along(ctx, step) {
    const { course, stage, dock, done } = ctx, unit = course.unit(step.unit), lines = linesFor(course, step);
    const now = h('div', { class: 'now' }), dots = h('div', { class: 'dots' }, lines.map(() => h('i')));
    const skip = button('Skip', () => done('skip'), 'quiet');
    const turn = h('p', { class: 'turn' });
    const go = (from = 0) => {
      fill(dock, button('Stop', () => { audio.stop(); ready(); }, 'plain', { icon: 'stop' }), skip);
      runLines(ctx, lines, {
        from,
        cutOff: i => fill(dock, button('Carry on', () => go(i), 'primary', { icon: 'play' }), skip),
        gap: i => audio.lineSecs(lines[i].id) + 0.8,
        onLine(i) {
          const l = lines[i];
          mark(dots, i);
          turn.textContent = 'Listen';
          turn.className = 'turn';
          fill(now, h('p', { class: 'who' }, unit.speakers[l.who].name), sw(l.sw, 'big'), h('p', { class: 'en' }, l.en), turn);
        },
        onGap() { turn.textContent = 'Now say it'; turn.className = 'turn mine'; },
        finished() { mark(dots, lines.length); fill(now, h('p', {}, 'That is the whole conversation.')); fill(dock, button('Next', () => done('done'), 'primary'), button('Once more', () => go())); },
      });
    };
    const ready = () => { fill(now); mark(dots, -1); fill(dock, button('Start', () => go(), 'primary', { icon: 'play' }), skip); };
    fill(stage, label(`Unit ${unit.number}: speak along`), h('h1', {}, unit.title),
      h('p', {}, 'After each line there is a pause. Say the line aloud, and copy the rhythm.'), dots, now);
    ready();
  },

  // My lines are hidden. I say each one, then see and hear it.
  role(ctx, step) {
    const { app, course, stage, dock, done, live } = ctx, unit = course.unit(step.unit), lines = linesFor(course, step);
    const talk = h('div', { class: 'talk' }), skip = button('Skip', () => done('skip'), 'quiet');
    fill(stage, label(`Unit ${unit.number}: role-play`), h('h1', {}, unit.title), h('p', {}, unit.scene.en),
      h('p', { class: 'ask' }, 'You are "You". Say your line in Swahili before you look.'), talk);
    fill(dock, button('Start', () => take(0), 'primary', { icon: 'play' }), skip);
    audio.keepAwake(true);

    const newest = el => { talk.append(el); el.scrollIntoView({ block: 'end', behavior: 'smooth' }); };
    async function take(i) {
      if (!live()) return;
      const l = lines[i];
      if (!l) {
        fill(dock, button('Next', () => done('done'), 'primary'), button('Once more', () => { fill(talk); take(0); }));
        talk.lastChild.scrollIntoView({ block: 'end', behavior: 'smooth' });      // two buttons need more room
        return;
      }
      if (l.who !== unit.you) {
        const el = line(app, l.id, { name: unit.speakers[l.who].name, className: 'theirs' });
        newest(el);
        let moved = false;
        const on = () => { if (!moved) { moved = true; take(i + 1); } };
        fill(dock, button('Next', () => { audio.stop(); on(); }), skip);
        const how = await hear(l.id, el);
        if (!live() || how === 'stopped' || how === 'blocked' || how === 'missing') return;   // the Next button is there
        if (await audio.silence(0.4) === 'ended') on();
        return;
      }
      const cue = h('div', { class: 'line mine' }, h('small', {}, 'You'), h('p', { class: 'en' }, l.en));
      newest(cue);
      fill(dock, button('Show and play', () => {
        const el = line(app, l.id, { name: 'You', className: 'mine' });
        cue.replaceWith(el);
        el.scrollIntoView({ block: 'end', behavior: 'smooth' });
        fill(dock, button(i + 1 < lines.length ? 'Next' : 'Finish', () => { audio.stop(); take(i + 1); }, 'primary'));
        if (course.clip(l.id)) hear(l.id, el);
      }, 'primary'), skip);
    }
  },

  // ---------- quick-fire round with sentences I know well ----------

  speed(ctx, step) {
    const { app, stage, dock, done, live } = ctx, said = [], missed = [];
    const SECONDS = 6;
    fill(stage, label('Say it in Swahili, fast'), h('h1', {}, plural(step.items.length, 'sentence')),
      h('p', {}, `You know these. Say each one aloud before the bar runs out, about ${SECONDS} seconds. Speed is the point.`));
    fill(dock, button('Start', () => take(0), 'primary', { icon: 'play' }), button('Skip', () => done('skip'), 'quiet'));

    function take(i) {
      const id = step.items[i];
      if (!id) { done({ said, missed }); return; }
      const x = app.item(id), fuse = h('div', { class: 'fuse' }, h('i'));
      fuse.firstChild.style.animationDuration = `${SECONDS}s`;
      let shown = false;
      const show = () => {
        if (shown || !live()) return;
        shown = true;
        shownFast(ctx.world, id);
        app.save();
        fill(stage, head(app, id, `${i + 1} of ${step.items.length}`), h('p', { class: 'cue' }, x.en), sw(x.sw, 'big'));
        const next = list => () => { list.push(id); take(i + 1); };
        fill(dock, h('div', { class: 'pair' }, button('Missed it', () => { missedFast(ctx.world, id); next(missed)(); }), button('Said it', next(said), 'primary')));
        if (app.course.clip(id)) audio.play(id);
      };
      fuse.firstChild.addEventListener('animationend', show);
      audio.stop();
      fill(stage, label(`${i + 1} of ${step.items.length}`), h('p', { class: 'cue' }, x.en), fuse);
      fill(dock, button('Show', show, 'primary'));
      if (step.items[i + 1]) audio.preload([id, step.items[i + 1]]);
    }
  },

  // ---------- grammar ----------

  rule({ app, course, stage, dock, done }, step) {
    const unit = course.unit(step.unit);
    fill(dock, button(step.first ? 'Try it out' : 'Start the drill', () => done('ok'), 'primary'));
    if (step.first) { fill(stage, label(`Unit ${unit.number}: the pattern`), h('h1', {}, unit.grammar.title), grammarNote(app, unit)); return; }
    const look = h('div', {}, button('Show the pattern', () => fill(look, unit.grammar.tables.map(patternTable))));
    fill(stage, label('Pattern drill'), h('h1', {}, unit.grammar.title), h('p', { class: 'ask' }, 'Can you say the pattern from memory? Say it, then check.'), look);
  },

  drill(ctx, step) {
    const { app, course, state, stage, dock, done } = ctx, x = course.item(step.id);
    const ways = { gap: 'Fill the gap', pick: 'Which one is right?', change: 'Change the sentence' };
    const seed = (state.drills[x.id]?.n || 0) + state.session.day;
    const options = [...x.options].sort((a, b) => hash(a + seed) - hash(b + seed));
    const top = [head(app, x.id, step.repeat ? `${ways[x.way]} (again)` : ways[x.way]), h('p', { class: 'cue' }, x.cue),
      x.q && h('p', { class: 'sw big', lang: 'sw' }, x.q.split('___').flatMap((t, i) => (i ? [h('span', { class: 'gap', role: 'img', 'aria-label': 'gap' }), t] : [t])))];
    fill(stage, top, h('p', { class: 'ask' }, 'Say your answer aloud first.'));
    fill(dock, button('Show the choices', () => {
      fill(stage, top);
      fill(dock, h('div', { class: 'options' }, options.map(o => h('button', { type: 'button', lang: 'sw', class: 'option', onclick: () => picked(o) }, o))));
    }, 'primary'));

    function picked(o) {
      const right = o === x.answer;
      fill(stage, head(app, x.id, ways[x.way]),
        h('p', { class: right ? 'verdict right' : 'verdict wrong' }, icon(right ? 'check' : 'close'), right ? 'Right' : 'Not this time'),
        !right && h('p', {}, 'You chose ', h('span', { lang: 'sw', class: 'sw crossed' }, o)),
        sw(x.full, 'big'), h('p', { class: 'en' }, x.en), soundButtons(app, x.id), h('p', { class: 'note' }, x.why));
      fill(dock, button('Next', () => done(right), 'primary'));
      if (course.clip(x.id)) audio.play(x.id);
    }
  },

  // ---------- the end ----------

  mission({ app, course, stage, dock, done }, step) {
    const m = course.item(step.id);
    fill(stage, label('Your mission for today'), h('h1', {}, m.task), h('p', {}, 'Lines you can use. Tap to hear them.'), m.lines.map(l => line(app, l.id)));
    fill(dock, button('I will do it', () => done('ok'), 'primary'), button('Give me a different one', () => done('other'), 'quiet'));
  },

  summary(ctx) {
    const { app, state, course, stage, dock } = ctx, s = state.session, d = s.did;
    const days = streak(state, s.day), rows = [];
    const row = (n, text) => rows.push(h('li', {}, h('b', {}, String(n)), h('span', {}, text)));
    const count = (n, one, many, more = '') => n && row(n, (n === 1 ? one : many) + more);
    count(Math.max(1, Math.round(s.spent / 60)), 'minute of practice', 'minutes of practice');
    count(d.cards, 'card reviewed', 'cards reviewed', `, ${d.right} remembered`);
    count(d.met, 'new sentence', 'new sentences');
    count(d.known, 'marked as already known', 'marked as already known');
    count(d.drills, 'drill item', 'drill items', `, ${d.drillsRight} right first time`);
    count(d.heard, 'dialogue heard', 'dialogues heard');
    count(d.spoke, 'dialogue spoken', 'dialogues spoken');
    count(d.speed, 'quick-fire sentence', 'quick-fire sentences', `, ${d.speedRight} said in time`);
    const unit = s.finishedUnit && course.unit(s.finishedUnit);
    fill(stage, h('h1', {}, 'Done for now'),
      h('p', {}, days > 1 ? `That is ${days} days in a row.` : 'Come back tomorrow to start a streak.'),
      h('ul', { class: 'tally' }, rows),
      unit && h('section', { class: 'box' }, h('h2', {}, `You finished unit ${unit.number}: ${unit.title}`), h('p', {}, 'Tick what you can really do now.'), canDo(app, unit)),
      app.finishedAll() && h('p', { class: 'box' }, 'You have finished every unit written so far. It is time to ask for the next batch. Until then, reviews, speaking and missions carry on.'),
      state.mission && !state.mission.done && course.has(state.mission.id) && h('p', { class: 'box' }, h('b', {}, 'Your mission: '), course.item(state.mission.id).task));
    fill(dock, button('Done', () => { state.session = null; ctx.leave(); }, 'primary'),
      button('5 more minutes', () => { state.session = null; app.startSession(5, true); }, 'quiet'));
  },
};

// ---------- card screens ----------

// Plays the sound as soon as the card appears. If there is no sound, `instead` is called.
async function autoplay(ctx, id, sound, instead = () => {}) {
  if (!sound) return;
  const how = await hear(id, sound.querySelector('.hear'), { instead: () => ctx.live() && instead() });
  if (how === 'blocked' && ctx.live()) toast('Tap the speaker to hear it.');
}

function listenCard(ctx, step, id) {
  const { app, stage, dock } = ctx, x = app.item(id);
  const name = step.first ? 'New today: do you still have it?' : step.repeat ? 'Once more' : 'Listen';
  // Without sound the card shows its text. On a weak signal that can come late: never over the answer.
  let shown = false;
  const noSound = why => fill(stage, head(app, id, name), sw(x.sw, 'big'), h('p', { class: 'ask' }, 'What does it mean?'), why && h('p', { class: 'tip' }, why));
  const instead = () => (shown ? toast('No sound for this one right now.') : noSound('The sound would not load, so here is the text.'));
  const sound = soundButtons(app, id, { big: true, instead });
  if (sound) { fill(stage, head(app, id, name), sound, h('p', { class: 'ask' }, 'What does it mean?')); autoplay(ctx, id, sound, () => shown || instead()); }
  else noSound(app.course.has(id) && 'This line has no sound yet, so here is the text.');
  fill(dock, button('Show the answer', () => {
    shown = true;
    fill(stage, head(app, id, name), answer(app, id), sound);
    grades(ctx);
  }, 'primary'));
  preloadNext(ctx);
}

function speakCard(ctx, step, id) {
  const { app, state, stage, dock } = ctx, x = app.item(id), sound = soundButtons(app, id);
  const name = step.repeat ? 'Once more' : 'Say it in Swahili';
  const top = head(app, id, name);
  const reveal = (...above) => {
    stage.classList.remove('typing');
    fill(stage, top, above, answer(app, id, { also: true }), sound);
    autoplay(ctx, id, sound);
  };
  const typed = state.settings.typing && !step.repeat && hash(step.card + state.session.day) % 2 === 0;
  if (!typed) {
    fill(stage, top, h('p', { class: 'cue' }, x.en), h('p', { class: 'ask' }, 'Say it aloud, then check.'));
    fill(dock, button('Show and play', () => { reveal(); grades(ctx); }, 'primary'));
  } else {
    const box = field('Type it in Swahili', { swahili: true, enterkeyhint: 'done' });
    const check = () => {
      if (!box.input.value.trim()) { toast('Type your answer, or tap Show the answer.'); return; }
      box.input.blur();
      const r = checkTyped(box.input.value, [x.sw, ...(x.alt || [])]);
      if (r.right) { reveal(h('p', { class: 'verdict right' }, icon('check'), 'Right')); grades(ctx); return; }
      reveal(h('p', { class: 'verdict wrong' }, icon('close'), 'Not quite'), difference(r));
      fill(dock, button('Show it to me again', () => ctx.done(AGAIN), 'primary'), button('I was right', () => grades(ctx)));
    };
    box.input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); check(); } });
    stage.classList.add('typing');
    fill(stage, top, h('p', { class: 'cue' }, x.en), box.row, h('div', { class: 'stack' }, button('Check', check, 'primary')));
    fill(dock, button('Show the answer', () => { box.input.blur(); reveal(); grades(ctx); }, 'quiet'));
    box.input.focus();
  }
  preloadNext(ctx);
}

// What was typed above the closest right answer, with the differing words marked.
const difference = ({ pieces }) => h('div', { class: 'difference' },
  h('p', {}, h('small', {}, 'You typed'), h('span', { lang: 'sw' }, pieces.filter(p => p.typed).map(p => [h('span', { class: p.same ? '' : 'off' }, p.typed), ' ']))),
  h('p', {}, h('small', {}, 'Closest answer'), h('span', { lang: 'sw' }, pieces.filter(p => p.wanted).map(p => [h('span', { class: p.same ? '' : 'missing' }, p.wanted), ' ']))));

const GRADES = [[AGAIN, 'Again', 'missed it'], [HARD, 'Hard', 'a struggle'], [GOOD, 'Good', 'got it'], [EASY, 'Easy', 'at once']];
const grades = ({ dock, done }) => fill(dock, h('div', { class: 'grades' },
  GRADES.map(([grade, name, note]) => h('button', { type: 'button', class: `grade g${grade}`, onclick: () => done(grade) }, h('b', {}, name), h('small', {}, note)))));

function preloadNext({ state }) {
  const s = state.session, queue = s[s.part]?.queue || s[s.part]?.batch || [];
  audio.preload(queue.slice(0, 3).map(card => (card.includes(':') ? itemOf(card) : card)));
}

// ---------- playing a run of lines ----------

// `cutOff(i)` runs when the phone itself stopped the sound at line i.
function runLines(ctx, lines, { from, gap, onLine, onGap = () => {}, finished, cutOff }) {
  let at = from;
  audio.keepAwake(true);
  audio.playAll(lines.map(l => l.id), {
    from,
    gap,
    onLine: i => { at = i; if (ctx.live()) onLine(i); },
    onGap: (i, secs, missing) => ctx.live() && onGap(i, secs, missing),
  }).then(how => {
    audio.keepAwake(false);
    if (!ctx.live()) return;
    if (how === 'ended') finished();
    if (how === 'blocked') cutOff(at);
  });
}
const mark = (dots, now) => [...dots.children].forEach((dot, i) => { dot.className = i < now ? 'past' : i === now ? 'now' : ''; });

// The dialogue as a list with a "play it all" button. Also used in the Library.
export function dialogueLines(app, unit, live, { gap } = {}) {
  const rows = unit.dialogue.map(l => line(app, l.id, { name: unit.speakers[l.who].name, className: l.who === unit.you ? 'mine' : 'theirs' }));
  let playing = false, at = 0, off = () => {};
  const main = h('div', { class: 'play-all' });
  const draw = () => fill(main, playing
    ? button('Stop', () => { audio.stop(); }, 'plain', { icon: 'stop' })
    : button(at ? 'Carry on' : gap ? 'Play all, with pauses to repeat' : 'Play it all', go, 'plain', { icon: 'play' }));
  async function go() {
    playing = true;
    draw();
    audio.keepAwake(true);
    const how = await audio.playAll(unit.dialogue.map(l => l.id), {
      from: at,
      gap,
      onLine(i) {
        at = i;
        off = light(rows[i]);
        const box = rows[i].getBoundingClientRect();
        if (box.top < 90 || box.bottom > innerHeight - 170) rows[i].scrollIntoView({ block: 'center', behavior: 'smooth' });
      },
      onGap(i) { off = light(gap && rows[i], 'repeat'); },
    });
    playing = false;
    if (how !== 'blocked') at = 0;                       // the phone stopped it: carry on from the same line
    off();
    audio.keepAwake(false);
    if (live()) draw();
  }
  draw();
  return h('div', { class: 'dialogue' }, main, rows);
}

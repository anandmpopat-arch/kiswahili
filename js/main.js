// Start-up and navigation. `app` is handed to every screen: it holds the saved state, the course
// and the few actions that more than one screen needs.

import { VERSION } from './version.js';
import { today, isoDay } from './dates.js';
import { buildCourse } from './course.js';
import { freshState, migrate, makeBackup, readBackup, TooNew } from './state.js';
import { addWordCard, learnedCount } from './cards.js';
import { unitState, currentUnit, startSession, canResume, checkSession, streak } from './session.js';
import * as store from './store.js';
import * as audio from './audio.js';
import { h, fill, button, icon, iconButton, ask, toast, plural } from './ui/dom.js';
import { todayScreen, introScreen, installScreen } from './ui/today.js';
import { libraryScreen, unitScreen } from './ui/library.js';
import { wordsScreen } from './ui/words.js';
import { progressScreen } from './ui/progress.js';
import { settingsScreen, flagsScreen, checkScreen, whyScreen } from './ui/settings.js';
import { openSession } from './ui/session.js';

const root = document.getElementById('app');
const TABS = { today: ['Today', todayScreen], library: ['Library', libraryScreen], words: ['My Words', wordsScreen], progress: ['Progress', progressScreen] };
const PAGES = { unit: unitScreen, settings: settingsScreen, flags: flagsScreen, check: checkScreen, why: whyScreen, how: a => introScreen(a, a.back) };

let view = { tab: 'today', page: null, depth: 0 };
let drawn = 0;                    // goes up with every redraw
let drawnDay = 0;                 // the day it was last drawn for
let session = null;               // the open session screen, if any
let inSafari = false;             // chose to carry on in Safari

const app = {
  state: null, course: null, links: null, why: null,
  trouble: false,                 // the phone refused to save
  newVersion: false,
  day: today,
  world: () => ({ state: app.state, course: app.course, day: today() }),
  item: id => app.course.item(id) || app.state.words.find(w => w.id === id),
  unitState: id => unitState(app.state, id),
  finishedAll: () => !currentUnit(app.state, app.course),
  token: () => drawn,

  save: () => store.saveState(app.state, what => {
    if (what === 'newer') { location.reload(); return; }
    if (!app.trouble) { app.trouble = true; if (!session) render(); }
  }),
  render,
  back: () => (view.depth ? history.back() : go({ page: null })),
  openPage: name => go({ page: name }),
  openUnit(id) {
    audio.saveUnit(id).catch(() => {});
    go({ page: `unit:${id}` });
  },

  startSession(minutes, more) {
    startSession(app.world(), minutes, more);
    app.save();
    if (view.page === 'session') render(); else go({ page: 'session' });
  },
  resumeSession: () => go({ page: 'session' }),
  closeSession: () => app.back(),

  addWord(text, meaning, where) {
    let n = Date.now();
    while (app.state.words.some(w => w.id === `w${n.toString(36)}`)) n++;
    const word = { id: `w${n.toString(36)}`, sw: text.trim(), en: meaning.trim(), where: where.trim(), day: today() };
    app.state.words.push(word);
    addWordCard(app.state, word.id, today());
    app.save();
  },

  exportBackup, importBackup, undoImport, checkVersion,
  stayInSafari() { inSafari = true; render(); },
};

// ---------- drawing ----------

function render() {
  drawn++;
  drawnDay = today();
  document.querySelectorAll('dialog[open]').forEach(sheet => sheet.close());      // it belongs to the page before
  audio.stop();                   // its Stop button is about to be replaced
  session?.stop();
  session = null;
  if (needsHomeScreen()) { fill(root, h('main', { class: 'full' }, installScreen(app))); return; }
  if (!app.state.seenIntro) { fill(root, h('main', { class: 'full' }, introScreen(app))); return; }
  if (view.page === 'session' && !app.state.session) view = { ...view, page: null };
  if (view.page === 'session') { session = openSession(app, root); return; }
  const [name, id] = (view.page || '').split(':');
  fill(root,
    app.newVersion && versionBar(),
    !name && h('header', { class: 'top' }, h('h1', {}, TABS[view.tab][0]), iconButton('settings', 'Settings', () => go({ page: 'settings' }))),
    h('main', {}, name ? PAGES[name](app, id) : TABS[view.tab][1](app)),
    h('nav', { class: 'tabs', 'aria-label': 'Main' }, Object.entries(TABS).map(([tab, [title]]) =>
      h('button', { type: 'button', 'aria-current': tab === view.tab && 'page', onclick: () => { audio.stop(); view = { tab, page: null, depth: view.depth }; history.replaceState(view, ''); render(); scrollTo(0, 0); } }, icon(tab), h('span', {}, title)))));
}


// Every page is an entry in the browser's history, so the iPhone's swipe back works.
function go(change) {
  audio.stop();
  history.replaceState({ ...view, y: scrollY }, '');
  view = { ...view, ...change, depth: view.depth + 1 };
  history.pushState(view, '');
  render();
  scrollTo(0, 0);
}
addEventListener('popstate', e => {
  audio.stop();
  view = e.state || { tab: 'today', page: null, depth: 0 };
  if (view.page === 'session' && !canResume(app.state, today())) view = { ...view, page: null };
  render();
  scrollTo(0, view.y || 0);
});

function needsHomeScreen() {
  const onHomeScreen = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
  return /iPhone|iPod/.test(navigator.userAgent) && !onHomeScreen && !inSafari;
}

// ---------- backup ----------

async function exportBackup() {
  const text = makeBackup(app.state), name = `kiswahili-backup-${isoDay(today())}`;
  // Phones share .json files. Some browsers only share .txt, so that is the second choice.
  const files = [new File([text], `${name}.json`, { type: 'application/json' }), new File([text], `${name}.txt`, { type: 'text/plain' })];
  const file = files.find(f => { try { return navigator.canShare?.({ files: [f] }); } catch { return false; } });
  try {
    if (!file) throw new Error('No share sheet');
    await navigator.share({ files: [file] });
  } catch (e) {
    if (e.name === 'AbortError') return;                    // closed the share sheet
    const url = URL.createObjectURL(files[0]), link = h('a', { href: url, download: files[0].name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  Object.assign(app.state.backup, { last: today(), remind: today() + 14 });
  app.save();
  render();
  toast('Backup made.');
}

function importBackup() {
  const input = h('input', { type: 'file', accept: 'application/json,text/plain,.json,.txt', hidden: true });
  document.body.append(input);
  input.addEventListener('change', async () => {
    const file = input.files[0];
    input.remove();
    if (!file) return;
    let backup;
    try { backup = readBackup(await file.text(), today()); } catch (e) { toast(e.message); return; }
    const yes = await ask('Replace what is on this phone?', [
      `The backup${backup.saved ? ` from ${new Date(backup.saved).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}` : ''} has: ${describe(backup.state)}.`,
      `This phone has: ${describe(app.state)}.`,
      'Importing replaces everything on this phone with the backup.'], 'Import the backup');
    if (!yes) return;
    backup.state.seenIntro = true;
    delete backup.state.backup.undo;
    if (Object.keys(app.state.items).length) {
      try { await store.put('before-import', JSON.parse(JSON.stringify(app.state))); backup.state.backup.undo = true; } catch { /* no way back, then */ }
    }
    await replaceState(backup.state);
    toast('Backup restored.');
  });
  input.click();
}

// Picked the wrong file? What was here before the last import can come back.
async function undoImport() {
  let before;
  try { before = migrate(await store.get('before-import'), today()); } catch { toast('The earlier progress could not be read.'); return; }
  const yes = await ask('Go back to before the import?', [`Before the import this phone had: ${describe(before)}.`, `Now it has: ${describe(app.state)}.`], 'Go back');
  if (!yes) return;
  delete before.backup.undo;
  await replaceState(before);
  toast('Your earlier progress is back.');
}

const describe = s => `${plural(learnedCount(s), 'sentence')} you can say, ${plural(s.words.length, 'word')} of your own, streak ${streak(s, today())}`;
async function replaceState(state) {
  state.rev = Math.max(app.state.rev || 0, state.rev || 0);
  app.state = state;
  audio.setSlow(state.settings.speed === 'slow');
  await app.save();
  render();
}

// ---------- new versions ----------

// Is there a newer version? true (it is on this phone), 'coming' (not all of it has arrived), false, or
// null if the website cannot be reached.
let checked = 0, coming = null;
async function checkVersion(now = false) {
  if (app.newVersion || (!now && Date.now() - checked < 60000)) return app.newVersion;
  try {
    const { version } = await within(10000, fetch('version.json', { cache: 'no-store' }).then(r => r.json()));
    checked = Date.now();
    // Just after an update the website may still give an older number, which is no news.
    if (!(version?.localeCompare(VERSION, 'en', { numeric: true }) > 0)) return false;
    coming ||= fetchVersion(version).catch(() => {}).finally(() => { coming = null; });
    await Promise.race([coming, pause(15000)]);
    return app.newVersion || 'coming';
  } catch { return null; }
}
// On a weak signal the first try can fail, so there are a few more while the app stays open. The message
// appears only when the helper of the new version is in charge. It has all the files, so the tap works
// even without a signal. A tap in the middle of the change could mix two versions.
async function fetchVersion(version) {
  for (const wait of [0, 5000, 20000, 60000]) {
    await pause(wait);
    await newHelper();
    for (let i = 0; i < 5; i++) {
      const inCharge = await within(3000, fetch('helper').then(r => (r.ok ? r.text() : ''))).catch(() => '');
      if (inCharge.localeCompare(version, 'en', { numeric: true }) >= 0) {
        app.newVersion = true;
        if (root.querySelector('.tabs')) root.prepend(versionBar());      // no redraw: someone may be typing
        return;
      }
      await pause(300);
    }
  }
}
const versionBar = () => h('button', { type: 'button', class: 'new-version', onclick: async () => { await app.save(); location.reload(); } }, 'New version, tap to reload');

// While the helpers change over, Safari can lose an answer. So nothing here waits for one for ever.
const pause = ms => new Promise(done => setTimeout(done, ms));
const within = (ms, work) => Promise.race([work, pause(ms).then(() => { throw new Error('No answer'); })]);

// The helper that keeps the offline copy (sw.js). If its first try failed, this gives it another one.
// A new version comes with its own helper. That one saves all of it, and then waits until it is let in
// here. This is only called once all files of this start have arrived, so it never disturbs a start.
async function newHelper() {
  try {
    const helpers = navigator.serviceWorker, helper = await within(20000, helpers.register('sw.js', { updateViaCache: 'none' }));
    await within(30000, helper.update()).catch(() => {});
    for (let i = 0; i < 3000 && (helper.installing || helper.waiting || helper.active?.state === 'activating'); i++) {
      helper.waiting?.postMessage('take over');
      audio.rest(Boolean(helper.waiting));       // it is not let in while clips are on their way through the old one
      await pause(100);
    }
    for (let i = 0; i < 30 && helpers.controller && helpers.controller !== helper.active; i++) await pause(100);      // until this page knows it, too
  } catch { /* no helper here, or no signal: the next start tries again */ }
  audio.rest(false);
}

// ---------- start ----------

const json = async path => {
  const r = await fetch(path);
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.json();
};
async function loadCourse() {
  const [index, clips, hints, links, why] = await Promise.all([
    json('content/course.json'), json('content/audio.json'), json('content/hints.json'), json('content/links.json'), json('content/why.json')]);
  const units = await Promise.all(index.units.map(u => json(`content/units/${u.id}.json`)));
  Object.assign(app, { links, why, course: buildCourse({ index, units, audio: clips, hints }) });
}

async function readSaved() {
  const saved = await store.loadState();
  if (!saved) return freshState(today());
  try { return migrate(saved, today()); } catch (e) {
    if (e instanceof TooNew) throw e;
    for (const copy of await store.copies()) {
      try {
        // From here on the copy is the newest save, or the damaged one would refuse to be replaced.
        const state = { ...migrate(copy, today()), rev: Math.max(copy.rev || 0, Number(saved.rev) || 0) };
        await store.put('damaged', saved).catch(() => { /* it was only kept to look at */ });
        app.fromCopy = true;
        return state;
      } catch { /* try an older one */ }
    }
    throw e;
  }
}

async function start() {
  // Without its style sheet the app would be bare text. If it did not arrive, js/boot.js starts again.
  const dressed = () => getComputedStyle(document.documentElement).getPropertyValue('--bg');
  if (!dressed()) await new Promise(done => document.querySelector('link[rel=stylesheet]').addEventListener('load', done));
  audio.unlockOnTap();
  const loading = loadCourse(), helped = loading.then(() => {
    navigator.serviceWorker?.controller?.postMessage('all here');      // from now on a new helper may take over
    return newHelper();
  }, () => {});
  try { app.state = await readSaved(); } catch (e) {
    loading.catch(() => {});
    if (!(e instanceof TooNew) && window.kiswahiliAgain?.()) return;      // starting again often helps
    window.kiswahiliStarted?.();
    fill(root, h('div', { class: 'trouble' }, h('h1', {}, e instanceof TooNew ? 'Please update the app' : 'Your progress could not be read'),
      h('p', {}, e instanceof TooNew ? 'Your progress was saved by a newer version of this app. Connect to the internet, then try again. Nothing has been lost.' : 'Nothing has been deleted. Close the app fully and open it again. If this stays, tell Claude.'),
      button('Try again', () => location.reload(), 'primary')));
    return;
  }
  await loading;
  audio.useCourse(app.course);
  audio.setSlow(app.state.settings.speed === 'slow');
  checkSession(app.world());
  history.replaceState(view, '');
  render();
  window.kiswahiliStarted?.();
  if (app.fromCopy) toast('The last save was damaged. This is the copy made before it.');

  store.askToKeep();
  store.dailyCopy(app.state, today());
  checkVersion();
  if (needsHomeScreen()) return;                              // do not fill Safari's storage as well
  await Promise.race([helped, pause(15000)]);                 // the app itself first, then its sound
  // The sound of this unit and the next, then of the earlier ones: they are what the reviews play. What
  // is saved already is skipped, so this only has work to do on a new phone or after an update.
  const { units } = app.course, at = units.indexOf(currentUnit(app.state, app.course)), now = at < 0 ? units.length : at;
  try {
    for (const unit of [...units.slice(now, now + 2), ...units.slice(0, now).reverse()]) await audio.saveUnit(unit.id);
    await audio.dropOldClips();
  } catch { /* the sound will be fetched when it is needed */ }
}

document.addEventListener('visibilitychange', async () => {
  if (!app.course || !app.state) return;                     // not started, or the progress could not be read
  if (document.hidden) { app.save(); return; }
  const newDay = drawnDay !== today();
  if (session) {
    if (!newDay) return;
    // A session left open overnight. Every answer is saved, and the new day has its own plan.
    view = { ...view, page: null };
    history.replaceState(view, '');
    render();
  }
  try {                                                      // changed in another window meanwhile?
    const saved = await store.get('state');
    if (saved?.rev > app.state.rev) { location.reload(); return; }
  } catch { /* carry on with what is here */ }
  // Otherwise the screen stays as it was: a half-typed word, or "play all" at the same line.
  const typing = [...root.querySelectorAll('input[type=text]')].some(box => box.value);
  if (newDay && !typing) render();
  checkVersion();
  newHelper();
});

start().catch(e => { console.error(e); document.dispatchEvent(new CustomEvent('kiswahili-trouble', { detail: e.message })); });

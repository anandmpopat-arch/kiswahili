// Plays the Swahili clips through one ordinary <audio> element, and saves them for offline use.
//
// iPhone notes
// - Sound may only start after a tap. The first tap on something that leads to sound "unlocks" the
//   element with a moment of silence. After that, the same element is allowed to play by itself.
//   Other taps make no sound at all, because even silence stops the radio in another app.
// - An <audio> element plays even when the silent switch is on.
// - After the app has been in the background the element can be stuck: it says that it is playing,
//   but nothing moves. That counts as a failure, and the next tap starts a fresh one.
// - There are two ways to a clip: from memory first, and if that fails, from its web address, which
//   the service worker answers from the saved copy. iPhones have had faults with each of the two
//   at different times, so neither is relied on alone. Both work offline.
// - The phone may stop the sound itself: a call, Siri, or the screen locking. Then the answer is
//   'blocked', and "play all" waits for a tap at the same line. The element is paused as well, or the
//   phone would carry on by itself after the call.

const SAVED = 'kiswahili-audio';              // sw.js uses the same name
const SLOW = 0.75;
const LEADS_TO_SOUND = '.session, .start .primary, .line, .sound, .play-all';

let course = null;
let slowly = false;
let player = null;
let unlocked = false;
let playing = false;
let away = false;                             // the app was out of sight while this clip was playing or due
let cancel = null;                            // ends the clip that is playing now
let turn = 0;                                 // goes up with every new clip, so old ones know they are over

export function useCourse(c) { course = c; }
export function setSlow(on) { slowly = on; }

function newPlayer() {
  if (player) { player.onended = player.onerror = player.onplaying = null; player.pause(); player.removeAttribute('src'); }
  player = new Audio();
  player.preload = 'auto';
  player.preservesPitch = player.webkitPreservesPitch = true;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* older phones */ }
}

// Call once at the start. Runs before any button's own tap handler.
export function unlockOnTap() {
  document.addEventListener('click', e => {
    if (unlocked || playing || !e.target.closest(LEADS_TO_SOUND)) return;
    newPlayer();
    player.src = silentClip(0.25);
    player.play().then(() => { unlocked = true; }, () => { /* a real clip took over, or try next tap */ });
  }, true);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { unlocked = false; away = true; } });
}

// Plays one address to its end. `patience` is how long it may take to start, in seconds.
// Resolves with 'ended', 'stopped', 'blocked' or 'failed'.
function run(url, speed, expected, patience) {
  if (!player) newPlayer();
  return new Promise(resolve => {
    let timer, over = false;
    const done = how => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      player.onended = player.onerror = player.onplaying = player.onpause = null;
      if (how !== 'ended') player.pause();
      playing = false;
      cancel = null;
      resolve(how === 'failed' && away ? 'blocked' : how);
    };
    const later = (secs, what) => { clearTimeout(timer); timer = setTimeout(what, secs * 1000); };
    const cutOff = () => player.paused && !player.ended;
    away = document.hidden;
    playing = true;
    cancel = () => done('stopped');
    player.onended = () => done('ended');
    player.onerror = () => done('failed');
    player.onplaying = () => {
      if (!document.hidden) unlocked = true;
      const secs = (Number.isFinite(player.duration) ? player.duration : expected) / speed;
      later(2.5, () => (player.currentTime ? later(secs + 1, () => done(cutOff() ? 'blocked' : 'ended')) : done('failed')));
    };
    player.onpause = () => { if (cutOff()) later(0.4, () => done('blocked')); };
    player.src = url;
    player.defaultPlaybackRate = player.playbackRate = speed;
    later(patience, () => done('failed'));
    player.play().catch(e => {
      if (e.name === 'NotAllowedError') done('blocked');
      else if (e.name !== 'AbortError') done('failed');
    });
  });
}

export function stop() {
  turn++;
  cancel?.();
}

// Plays the clip that belongs to a line. Resolves with:
//   'ended', 'stopped' (something else started), 'missing' (there is no clip, or no way to get it)
//   or 'blocked' (the phone wants a tap first, or stopped the sound itself)
export async function play(id, { slow = slowly } = {}) {
  stop();
  const mine = turn, name = course.clip(id), speed = slow ? SLOW : 1, secs = course.secs(id);
  if (!name) return 'missing';
  let url = ready.get(name);
  if (!url) {
    url = await Promise.race([within(8, hold(name)).catch(() => null), new Promise(over => { cancel = over; })]);
    if (mine !== turn) return 'stopped';
    cancel = null;
    if (!url) return 'missing';
  }
  let how = await run(url, speed, secs, 5);
  if (how === 'failed' && mine === turn) how = await run(clipUrl(name), speed, secs, 8);      // the second way
  if (mine !== turn) return 'stopped';
  if (how !== 'failed') return how;
  unlocked = false;
  return 'missing';
}

const wait = secs => new Promise(done => setTimeout(done, secs * 1000));
const within = (secs, promise) => Promise.race([promise, wait(secs).then(() => { throw new Error('too slow'); })]);

// A pause made of real, silent audio. Unlike a timer, it keeps "play all" going if the screen locks.
export async function silence(secs) {
  stop();
  const mine = turn, how = await run(silentClip(secs), 1, secs, 3);
  if (how === 'failed') await wait(secs);
  return mine !== turn ? 'stopped' : how === 'failed' ? 'ended' : how;
}

// Plays lines one after another. gap(i) is the silence after line i, in seconds. onLine(i) runs
// as line i starts, onGap(i, seconds, missing) as its pause starts. `from` is the line to begin at.
// Resolves with 'ended', 'stopped' or 'blocked'.
export async function playAll(ids, { from = 0, gap = () => 0.35, onLine = () => {}, onGap = () => {} } = {}) {
  for (let i = from; i < ids.length; i++) {
    onLine(i);
    if (ids[i + 1]) preload([ids[i + 1]]);
    const how = await play(ids[i]);
    if (how === 'stopped' || how === 'blocked') return how;
    const secs = how === 'missing' ? 2 : gap(i);
    onGap(i, secs, how === 'missing');
    const quiet = await silence(secs);
    if (quiet !== 'ended') return quiet;
  }
  return 'ended';
}

export const lineSecs = id => course.secs(id) / (slowly ? SLOW : 1);

// Tiny silent sound files, made here so nothing extra has to be loaded.
const silent = new Map();
function silentClip(secs) {
  const quarters = Math.max(1, Math.round(secs * 4));
  if (!silent.has(quarters)) {
    const rate = 8000, n = 2 * quarters * rate / 4;         // two bytes for each moment of sound
    const bytes = new Uint8Array(44 + n), v = new DataView(bytes.buffer);
    const text = (at, s) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
    text(0, 'RIFF'); v.setUint32(4, 36 + n, true); text(8, 'WAVEfmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
    v.setUint32(24, rate, true); v.setUint32(28, 2 * rate, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
    text(36, 'data'); v.setUint32(40, n, true);
    silent.set(quarters, URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' })));
  }
  return silent.get(quarters);
}

// ---------- saving clips for offline use ----------

const clipUrl = name => new URL(`audio/${name}.mp3`, document.baseURI).href;
const saved = async () => new Set((await (await caches.open(SAVED)).keys()).map(r => r.url));

// The saved copy of a clip. If there is none yet, it is fetched and saved first.
async function bring(name) {
  const url = clipUrl(name), cache = 'caches' in window ? await caches.open(SAVED).catch(() => null) : null;
  const copy = await cache?.match(url).catch(() => null);
  if (copy) return copy;
  const answer = await fetch(url);
  if (answer.status !== 200) throw new Error(`${name}: ${answer.status}`);
  try { if (cache && !(await cache.match(url))) await cache.put(url, answer.clone()); } catch { /* no room left: it can still be played */ }
  return answer;
}

// Clips held in memory, ready to start at once: file name -> address in memory. The oldest go first.
const ready = new Map();
async function hold(name) {
  if (!ready.has(name)) {
    const url = URL.createObjectURL(new Blob([await (await bring(name)).arrayBuffer()], { type: 'audio/mpeg' }));
    if (ready.has(name)) URL.revokeObjectURL(url); else ready.set(name, url);
    for (const [old, address] of ready) {
      if (ready.size <= 40) break;
      if (old !== name && address !== player?.src) { URL.revokeObjectURL(address); ready.delete(old); }
    }
  }
  return ready.get(name);
}

let resting = false;
export const rest = yes => { resting = yes; };             // a new version is about to take over (js/main.js)
async function saveClips(names) {
  if (!('caches' in window)) return 0;
  const have = await saved(), todo = names.filter(n => !have.has(clipUrl(n)));
  let failed = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (todo.length) {
      if (resting) await new Promise(done => setTimeout(done, 100));
      else await Promise.race([bring(todo.shift()), new Promise((_, no) => setTimeout(no, 60000))]).catch(() => { failed++; });      // one lost answer must not hold up the rest
    }
  }));
  return failed;
}

// Bring the next clips close, so they start at once.
export async function preload(ids) {
  for (const id of ids) if (course.clip(id)) await hold(course.clip(id)).catch(() => {});
}
export const saveUnit = id => saveClips(course.unitClips(id));

// How many of these units have all their clips saved.
export async function savedUnits(ids) {
  if (!('caches' in window)) return 0;
  const have = await saved();
  return ids.filter(id => course.unitClips(id).every(n => have.has(clipUrl(n)))).length;
}

// Remove clips the course no longer uses (a corrected line gets a new file).
export async function dropOldClips() {
  if (!('caches' in window)) return;
  const wanted = new Set([...course.allClips()].map(clipUrl));
  if (!wanted.size) return;                    // the list itself is missing: keep everything
  const cache = await caches.open(SAVED);
  for (const r of await cache.keys()) if (!wanted.has(r.url)) await cache.delete(r);
}

// ---------- keeping the screen on ----------

let lock = null, awake = false;
export async function keepAwake(on) {
  awake = on;
  try {
    if (on && !lock && !document.hidden) {
      const got = await navigator.wakeLock.request('screen');
      if (!awake) { got.release(); return; }
      lock = got;
      lock.addEventListener('release', () => { lock = null; });
    } else if (!on && lock) { const l = lock; lock = null; await l.release(); }
  } catch { lock = null; /* not available: the sound still carries on if the screen locks */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && awake) keepAwake(true); });

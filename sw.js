// The service worker: makes the app work offline and brings updates in.
//
// App files and course content: every start first asks the website for its version. If that is newer than
// the copy saved here, all files come from the network. If not, the saved ones are the same files, so
// they are used, and also when there is no signal or a very weak one. Audio: always the saved copy first,
// because a clip never changes (a corrected line gets a new file name).
//
// An old screen with new rules could break the app, so files of two versions are never mixed:
// - A saved copy is one whole version. Older ones are deleted only when a newer one is here and whole.
// - Each start of the app uses one version, all through. A newer one is fetched whole before the page opens.
// - For some minutes after an update the website may still hand out an old file here and there. So
//   version.json holds a fingerprint of every file, and a file that does not fit is refused.
// - A new version has its own helper. It saves the copy, then waits until the running app lets it take
//   over (js/main.js). In the middle of a start Safari would lose files that are on their way, or fetch
//   them from the website itself. So the old helper stays busy until the app has all its files: then the
//   phone lets nobody take over.
// - Every helper can work with every copy, and goes on with the version of the start under way.
//
// Other apps on this web address keep their own saved files; this one only ever deletes its own.

const VERSION = '1.0.2';                       // must match version.json and js/version.js
const COPIES = 'kiswahili-app-', APP = COPIES + VERSION;
const AUDIO = 'kiswahili-audio', NOTE = 'kiswahili-start';
const SCOPE = new URL('./', self.location).pathname;
const WAIT = 3000;                             // milliseconds to wait for the website's answer
const WAIT_NEW = 8000;                         // and then for all the files of a newer version

const FILES = [
  './', 'manifest.webmanifest', 'version.json', 'licences.txt',
  'css/app.css',
  'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
  'js/audio.js', 'js/boot.js', 'js/cards.js', 'js/checker.js', 'js/course.js', 'js/dates.js', 'js/fsrs.js',
  'js/main.js', 'js/session.js', 'js/state.js', 'js/store.js', 'js/version.js',
  'js/ui/dom.js', 'js/ui/library.js', 'js/ui/parts.js', 'js/ui/progress.js', 'js/ui/session.js',
  'js/ui/settings.js', 'js/ui/today.js', 'js/ui/words.js',
  'content/course.json', 'content/audio.json', 'content/hints.json', 'content/links.json', 'content/why.json',
  'content/units/u01.json', 'content/units/u02.json', 'content/units/u03.json', 'content/units/u04.json',
  'content/units/u05.json', 'content/units/u06.json', 'content/units/u07.json', 'content/units/u08.json',
];

// A file from the network, all of it: a weak signal can break off half-way.
async function bring(path, print = '', cache = 'no-cache') {
  const answer = await fetch(path, { cache, credentials: 'same-origin' });
  if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
  return fits(new Response(await answer.arrayBuffer(), { headers: { 'Content-Type': answer.headers.get('Content-Type') } }), print);
}
async function fits(answer, print) {
  if (!print) return answer;
  const sum = new Uint8Array(await crypto.subtle.digest('SHA-256', await answer.clone().arrayBuffer()));
  if (!Array.from(sum, b => b.toString(16).padStart(2, '0')).join('').startsWith(print)) throw new Error('A file of another version');
  return answer;
}
const newer = (a, b) => a.localeCompare(b, 'en', { numeric: true }) > 0;      // counts, so that ten is newer than nine
// A file of a saved copy. (Asking all copies at once, with caches.match, fails on iOS 17.0.) If the phone's
// storage refuses, or gives no answer, there is no copy, and the website is asked.
async function saved(path, version) {
  const look = async () => (await caches.has(COPIES + version) ? (await caches.open(COPIES + version)).match(path) : undefined);
  try { return await soon(2 * WAIT, look()); } catch { return undefined; }
}
function soon(ms, work) {
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('too slow')), Math.max(0, ms)); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

// The version number at the end of the address keeps the phone's own stored answers out of this.
const fresh = (file, print) => bring(`${file}?v=${VERSION}`, print, 'reload');

// All files are fetched before the first one is saved. Safari loses files without a word when a second
// try goes on with what a first, failed one has saved, and the app would then not open without a signal.
self.addEventListener('install', event => event.waitUntil((async () => {
  const [best] = await whole();
  if (best?.version === VERSION) return;
  if (best && newer(best.version, VERSION)) throw new Error('A newer version is here already');
  const { version, prints = {} } = await (await fresh('version.json')).json();
  if (version !== VERSION) throw new Error('The website is still changing over');
  const files = await Promise.all(FILES.map(file => fresh(file, prints[file])));
  await caches.delete(APP);
  const cache = await caches.open(APP);
  await Promise.all(FILES.map((file, i) => cache.put(file, files[i])));
  if (!(await whole()).some(copy => copy.version === VERSION)) throw new Error('Not every file was saved');
})()));

// The versions that are saved here whole, the newest first, with their fingerprints. Each copy has its own
// version.json, which lists the files. They are counted, because Safari can lose saved files without a word.
async function whole() {
  const found = [];
  for (const name of await caches.keys()) {
    if (!name.startsWith(COPIES)) continue;
    const version = name.slice(COPIES.length), list = await saved('version.json', version).then(r => r.json()).catch(() => null);
    if (list?.prints && (await (await caches.open(name)).keys()).length > Object.keys(list.prints).length) found.push({ version, save: list.save, prints: list.prints });
  }
  return found.sort((a, b) => (newer(a.version, b.version) ? -1 : 1));
}

// The app says 'all here' to the helper in charge when all files of its start have arrived, and 'take
// over' to a new helper that waits. A page that is just being replaced may say 'all here' as well, so
// the page that is starting is known by its name (an old iPhone may give none).
let arrived = () => {}, starting = '';
const startUnderWay = name => new Promise(done => { arrived(); arrived = done; starting = name; setTimeout(done, 30000); });
self.addEventListener('message', event => {
  if (event.data === 'all here' && (!starting || event.source?.id === starting)) arrived();
  if (event.data === 'take over') self.skipWaiting();
});

// Should a file of the saved copy be missing all the same, it is fetched again.
async function mend(prints = {}) {
  const cache = await caches.open(APP);
  for (const file of FILES) if (!(await cache.match(file))) await cache.put(file, await fresh(file, prints[file]));
}

self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', event => {
  const { request } = event, url = new URL(request.url), path = url.pathname.slice(SCOPE.length);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return;
  if (path.startsWith('audio/')) event.respondWith(audio(request, url));
  else if (path === 'version.json') event.respondWith(askVersion(event));
  else if (path === 'helper') event.respondWith(new Response(VERSION));      // the app asks which version is in charge
  else if (path === '' || path === 'index.html') event.respondWith(page(event));
  else event.respondWith(file(path));
});

// What this start of the app uses, all through: the version, its fingerprints, and, if it is newer than the
// saved copy, the parcel with its files. A file that is missing here is fetched, but only the right one fits.
let start = null, starts = 0;

async function page(event) {
  event.waitUntil(startUnderWay(event.resultingClientId));
  const me = ++starts, asked = soon(WAIT, bring('version.json').then(r => r.json()));
  asked.catch(() => { /* dealt with below */ });
  const [copy] = await soon(2 * WAIT, whole()).catch(() => []);
  let mine = copy || { version: VERSION };
  try {
    const { version, save, prints } = await asked;
    if (version === mine.version) mine.prints ||= prints;
    // Without a copy, or if there is something newer, the website gives everything. But a version that saves
    // the progress in a new way ("save" is its number) first has to be saved here, by its own helper.
    // Otherwise the older copy might have to step in next time, and it cannot read that progress.
    if (!copy || (newer(version, copy.version) && !(save > copy.save))) {
      const names = ['./', ...Object.keys(prints).filter(name => /^(css|js|content)\//.test(name))];
      const files = await soon(WAIT_NEW, Promise.all(names.map(name => bring(`${name}?v=${version}`, prints[name]))));
      mine = { version, prints, parcel: new Map(names.map((name, i) => [name, files[i]])) };
    }
  } catch { /* the saved copy, then */ }
  if (me === starts) {                         // of two starts at once, the later counts
    start = mine;
    await soon(1000, write(mine)).catch(() => { /* it is only a precaution */ });
    event.waitUntil(tidy().catch(() => { /* next time, then */ }));
  }
  return file('./', mine);
}

async function file(path, by = start) {
  if (!by) {
    const before = await written();
    by = start ||= before;                     // a new start may have begun meanwhile
  }
  return by.parcel?.get(path)?.clone() || await saved(path, by.version) || bring(path, by.prints?.[path]).catch(() => Response.error());
}

// The version of the latest start is written down. A helper that takes over in the middle of a start, or
// that the phone has stopped and started again, goes on with that version.
const write = async ({ version, prints }) => { try { await (await caches.open(NOTE)).put('start', new Response(JSON.stringify({ version, prints }))); } catch { /* no room: it is only a precaution */ } };
const written = async () => { try { return await (await (await caches.open(NOTE)).match('start')).json(); } catch { return { version: VERSION }; } };

// Copies older than the newest whole one are of no use any more, except the one that this start uses.
async function tidy() {
  const [best] = await whole();
  for (const name of await caches.keys()) {
    const version = name.slice(COPIES.length);
    if (best && name.startsWith(COPIES) && newer(best.version, version) && version !== start.version) await caches.delete(name);
  }
}

// The running app asks whether there is a newer version. Only the website knows, so there is no saved answer.
async function askVersion(event) {
  try {
    const answer = await soon(2 * WAIT, bring('version.json')), { version, prints } = await answer.clone().json();
    if (version === VERSION) event.waitUntil(mend(prints).catch(() => { /* next time, then */ }));
    return answer;
  } catch { return Response.error(); }
}

async function audio(request, url) {
  const cache = await caches.open(AUDIO).catch(() => null);
  let clip = await cache?.match(url.pathname).catch(() => null);
  if (!clip) {
    clip = await fetch(url.pathname).catch(() => null);
    if (!clip) return Response.error();
    if (clip.status !== 200) return clip;
    await cache?.put(url.pathname, clip.clone()).catch(() => { /* no room left: it can still be played */ });
  }
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  if (!range) return clip;
  // iPhones ask for sound files in pieces and refuse a plain answer.
  const bytes = await clip.arrayBuffer(), size = bytes.byteLength;
  let from = range[1] === '' ? size - Number(range[2]) : Number(range[1]);
  let to = range[1] === '' || range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1);
  from = Math.max(0, from);
  if (from >= size || from > to) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  return new Response(bytes.slice(from, to + 1), {
    status: 206,
    headers: { 'Content-Type': 'audio/mpeg', 'Content-Range': `bytes ${from}-${to}/${size}`, 'Content-Length': String(to - from + 1), 'Accept-Ranges': 'bytes' },
  });
}

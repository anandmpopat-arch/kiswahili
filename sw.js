// The service worker: makes the app work offline and brings updates in.
//
// App files and course content: the network first, so updates always arrive, and the saved copy
// when there is no signal or a very weak one. Audio: the saved copy first, because a clip never
// changes (a corrected line gets a new file name).
//
// An old screen with new rules could break the app, so files of two versions are never mixed:
// - The saved copy is one complete version, saved whole or not at all.
// - Each start of the app uses one version. A newer one is fetched whole before the page opens.
// - For some minutes after an update the website may still hand out an old file here and there. So
//   version.json holds a fingerprint of every file, and a file that does not fit is refused.
// - A new version has its own helper. It waits until the running app lets it take over (js/main.js).
//
// Other apps on this web address keep their own saved files; this one only ever deletes its own.

const VERSION = '1.0.1';                       // must match version.json and js/version.js
const COPIES = 'kiswahili-app-', APP = COPIES + VERSION;
const AUDIO = 'kiswahili-audio';
const SCOPE = new URL('./', self.location).pathname;
const WAIT = 4000;                             // milliseconds to wait for the network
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
const saved = async path => (await caches.open(APP)).match(path);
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
  if ((await caches.keys()).some(name => name.startsWith(COPIES) && newer(name.slice(COPIES.length), VERSION))) throw new Error('A newer version is here already');
  const { version, prints = {} } = await (await fresh('version.json')).json();
  if (version !== VERSION) throw new Error('The website is still changing over');
  const files = await Promise.all(FILES.map(file => fresh(file, prints[file])));
  await caches.delete(APP);
  const cache = await caches.open(APP);
  await Promise.all(FILES.map((file, i) => cache.put(file, files[i])));
})()));

// The app says this when all files of its own start have arrived.
self.addEventListener('message', event => { if (event.data === 'take over') self.skipWaiting(); });

// Should a file of the saved copy be missing all the same, it is fetched again.
async function mend(prints = {}) {
  const cache = await caches.open(APP);
  for (const file of FILES) if (!(await cache.match(file))) await cache.put(file, await fresh(file, prints[file]));
}

self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith(COPIES) && newer(VERSION, name.slice(COPIES.length))) await caches.delete(name);
  await self.clients.claim();
})()));

self.addEventListener('fetch', event => {
  const { request } = event, url = new URL(request.url), path = url.pathname.slice(SCOPE.length);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !url.pathname.startsWith(SCOPE)) return;
  if (path.startsWith('audio/')) event.respondWith(audio(request, url));
  else if (path === 'version.json') event.respondWith(askVersion(event));
  else if (path === '' || path === 'index.html') event.respondWith(page());
  else event.respondWith(file(path));
});

// Where this start of the app gets its files:
//   'same'   the website has the version that is saved here: the network, or the saved copy if it is slow
//   'newer'  it has a newer version, and all of that is here: the parcel
//   'saved'  no signal, a very weak one, or only a part of the newer version: the saved copy
let start = { source: 'same' }, starts = 0;

async function page() {
  const me = ++starts, decide = how => { if (me === starts) start = how; };      // of two starts at once, the later counts
  try {
    const [first, website] = await soon(WAIT, Promise.all([bring('./'), bring('version.json').then(r => r.json())]));
    const { version, prints = {} } = website;
    if (newer(VERSION, version)) throw new Error('An old answer');
    await fits(first, prints['./']);
    if (version === VERSION) decide({ source: 'same', prints });
    else {
      const names = Object.keys(prints).filter(name => /^(css|js|content)\//.test(name));
      const files = await soon(WAIT_NEW, Promise.all(names.map(name => bring(`${name}?v=${version}`, prints[name]))));
      decide({ source: 'newer', parcel: new Map(names.map((name, i) => [name, files[i]])) });
    }
    return first;
  } catch { /* the saved copy, then */ }
  decide({ source: 'saved' });
  return (await saved('./')) || bring('./').catch(() => Response.error());
}

async function file(path) {
  const now = start, { source, prints = {}, parcel } = now;
  if (source === 'newer') return parcel.get(path)?.clone() || bring(path).catch(() => Response.error());
  const copy = await saved(path);
  if (!copy) return bring(path, prints[path]).catch(() => Response.error());
  if (source === 'saved') return copy;
  return soon(WAIT, bring(path, prints[path])).catch(() => {      // one slow or wrong file is enough of a sign
    if (start === now) start = { source: 'saved' };
    return copy;
  });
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
  const cache = await caches.open(AUDIO);
  let clip = await cache.match(url.pathname);
  if (!clip) {
    clip = await fetch(url.pathname).catch(() => null);
    if (!clip) return Response.error();
    if (clip.status !== 200) return clip;
    await cache.put(url.pathname, clip.clone()).catch(() => { /* no room left: it can still be played */ });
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

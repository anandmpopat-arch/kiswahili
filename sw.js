// The service worker: makes the app work offline and brings updates in.
//
// App files and course content: the network first, so updates always arrive, and the saved copy
// when there is no signal or a very weak one. Audio: the saved copy first, because a clip never
// changes (a corrected line gets a new file name).
//
// An old screen with new rules could break the app, so files of two versions are never mixed: the
// saved copy is one complete version, and each start of the app uses one version only.
//
// Other apps on this web address keep their own saved files; this one only ever deletes its own.

const VERSION = '1.0.0';                       // must match version.json and js/version.js
const APP = `kiswahili-app-${VERSION}`;
const AUDIO = 'kiswahili-audio';
const SCOPE = new URL('./', self.location).pathname;
const WAIT = 4000;                             // milliseconds to wait for the network
const WAIT_NEW = 12000;                        // and for all the files of a newer version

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
async function bring(path, cache = 'no-cache') {
  const answer = await fetch(path, { cache, credentials: 'same-origin' });
  if (!answer.ok) throw new Error(`${path}: ${answer.status}`);
  return new Response(await answer.arrayBuffer(), { headers: { 'Content-Type': answer.headers.get('Content-Type') } });
}
const saved = async path => (await caches.open(APP)).match(path);
function soon(ms, work) {
  let timer;
  const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('too slow')), Math.max(0, ms)); });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

// The version number at the end of each address makes sure the website does not answer with an older
// copy just after a new version has been published.
const fresh = file => bring(`${file}?v=${VERSION}`, 'reload');

// All files are fetched before the first one is saved. Safari loses files without a word when a second
// try goes on with what a first, failed one has saved, and the app would then not open without a signal.
self.addEventListener('install', event => event.waitUntil((async () => {
  if ((await (await fresh('version.json')).json()).version !== VERSION) throw new Error('The website is still changing over');
  const files = await Promise.all(FILES.map(fresh));
  await caches.delete(APP);
  const cache = await caches.open(APP);
  await Promise.all(FILES.map((file, i) => cache.put(file, files[i])));
  await self.skipWaiting();
})()));

// Should a file of the saved copy be missing all the same, it is fetched again.
async function mend() {
  const cache = await caches.open(APP);
  for (const file of FILES) if (!(await cache.match(file))) await cache.put(file, await fresh(file));
}

self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const name of await caches.keys()) if (name.startsWith('kiswahili-app-') && name !== APP) await caches.delete(name);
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
//   'newer'  it has a newer version: all from the network, or not at all
//   'saved'  no signal, or a very weak one: all from the saved copy
let source = 'same', newest = '', deadline = 0;
let failed = 0;                                // when a newer version last failed to arrive

async function page() {
  if (Date.now() - failed > 30000) try {
    const [first, version] = await soon(WAIT, Promise.all([bring('./'), bring('version.json')]));
    newest = (await version.json()).version;
    source = newest === VERSION ? 'same' : 'newer';
    deadline = Date.now() + WAIT_NEW;
    return source === 'same' ? first : await soon(WAIT, bring(`./?v=${newest}`));
  } catch { /* the saved copy, then */ }
  source = 'saved';
  return (await saved('./')) || bring('./').catch(() => Response.error());
}

async function file(path) {
  if (source === 'newer') {
    // If one file is missing, the app cannot start. It then starts again by itself (js/boot.js), and
    // page() sees that it failed and turns to the saved copy.
    return soon(Math.max(WAIT, deadline - Date.now()), bring(`${path}?v=${newest}`)).catch(() => { failed = Date.now(); return Response.error(); });
  }
  const copy = await saved(path);
  if (!copy) return bring(path).catch(() => Response.error());
  if (source === 'saved') return copy;
  return soon(WAIT, bring(path)).catch(() => { source = 'saved'; return copy; });      // one slow file is enough of a sign
}

// The running app asks whether there is a newer version. Only the website knows, so there is no saved answer.
async function askVersion(event) {
  try {
    const answer = await soon(2 * WAIT, bring('version.json')), { version } = await answer.clone().json();
    failed = 0;
    if (version === VERSION) event.waitUntil(mend().catch(() => { /* next time, then */ }));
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

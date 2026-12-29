// Small helpers for building screens. Text always goes in as text, never as HTML.

export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  if (tag === 'button') settle(el);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  add(el, kids);
  return el;
}
export function add(el, ...kids) {
  el.append(...kids.flat(Infinity).filter(k => k !== undefined && k !== null && k !== false));
  return el;
}
// A button ignores taps for a moment after it has appeared. Otherwise a quick double tap, or a tap meant
// for the button that was in the same place before, would answer a question nobody has seen yet.
function settle(el) {
  el.born = performance.now();
  el.addEventListener('click', e => { if (e.isTrusted && performance.now() - el.born < 400) e.stopImmediatePropagation(); });
}
export const fill = (el, ...kids) => { el.replaceChildren(); return add(el, kids); };

// ---------- icons (drawn here, nothing to load) ----------

const PATHS = {
  today: 'M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z',
  library: 'M12 6.5C10 5 7.5 4.5 4 4.5v13c3.5 0 6 .5 8 2 2-1.5 4.5-2 8-2v-13c-3.5 0-6 .5-8 2zm0 0v13',
  words: 'M5 19l1-4L16.5 4.5a1.8 1.8 0 0 1 2.6 0l.4.4a1.8 1.8 0 0 1 0 2.6L9 18l-4 1zM14.5 6.5l3 3',
  progress: 'M5 20v-7M12 20V5M19 20v-10',
  settings: 'M10.0 5.6L10.5 3.2L13.5 3.2L14.0 5.6L15.1 6.1L17.1 4.7L19.3 6.9L17.9 8.9L18.4 10.0L20.8 10.5L20.8 13.5L18.4 14.0L17.9 15.1L19.3 17.1L17.1 19.3L15.1 17.9L14.0 18.4L13.5 20.8L10.5 20.8L10.0 18.4L8.9 17.9L6.9 19.3L4.7 17.1L6.1 15.1L5.6 14.0L3.2 13.5L3.2 10.5L5.6 10.0L6.1 8.9L4.7 6.9L6.9 4.7L8.9 6.1zM12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z',
  close: 'M6 6l12 12M18 6 6 18',
  back: 'M14.5 5 8 12l6.5 7',
  next: 'M9.5 5 16 12l-6.5 7',
  flag: 'M6 21V4.5M6 5c4-2 7 2 12 0v8.5c-5 2-8-2-12 0',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  sound: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  play: 'M8 5.5v13l10.5-6.5z',
  stop: 'M7 7h10v10H7z',
  lock: 'M7 11V8.5a5 5 0 0 1 10 0V11M6 11h12v8.5H6z',
  share: 'M12 15V4M8 7.5 12 3.5l4 4M7 11H5.5v9.5h13V11H17',
  plusbox: 'M5 5h14v14H5zM12 8.5v7M8.5 12h7',
};
const SOLID = new Set(['play', 'stop']);
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', SOLID.has(name) ? 'icon solid' : 'icon');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}

// ---------- buttons ----------

// kind: 'primary', 'plain' (outlined), 'quiet' (text only)
export const button = (label, onclick, kind = 'plain', more = {}) =>
  h('button', { type: 'button', ...more, class: `${kind} ${more.class || ''}`.trim(), onclick }, more.icon && icon(more.icon), h('span', {}, label));
export const iconButton = (name, label, onclick, more = {}) =>
  h('button', { type: 'button', ...more, class: `icon-only ${more.class || ''}`.trim(), 'aria-label': label, onclick }, icon(name));

// ---------- sheets, questions and short messages ----------

// A panel that slides up from the bottom. Resolves with whatever close() is given.
export function sheet(title, build) {
  return new Promise(resolve => {
    let answer;
    const close = value => { answer = value; box.close(); };
    const box = h('dialog', { class: 'sheet', 'aria-label': title, onclick: e => { if (e.target === box) close(); } });
    const inner = h('div', { class: 'sheet-in' },
      h('div', { class: 'sheet-top' }, h('h2', { tabIndex: -1, autofocus: true }, title), iconButton('close', 'Close', () => close())));
    add(inner, build(close));
    box.append(inner);
    box.addEventListener('close', () => { box.remove(); resolve(answer); }, { once: true });
    document.body.append(box);
    box.showModal();
  });
}

export const ask = (title, text, yes, no = 'Cancel') => sheet(title, close => [
  [].concat(text).map(t => h('p', {}, t)),
  h('div', { class: 'stack' }, button(yes, () => close(true), 'primary'), button(no, () => close(false), 'plain')),
]).then(Boolean);

let toastTimer;
export function toast(text, action) {
  document.querySelector('.toast')?.remove();
  clearTimeout(toastTimer);
  const box = h('div', { class: 'toast', role: 'status' }, h('span', {}, text),
    action && h('button', { type: 'button', onclick: () => { box.remove(); action.run(); } }, action.label));
  // An open sheet covers the page, so the message goes on top of it.
  (document.querySelector('dialog[open]') || document.body).append(box);
  toastTimer = setTimeout(() => box.remove(), action ? 6000 : 2600);
}

// Copies text. If the phone refuses, shows the text so it can be copied by hand.
export async function copy(text, said = 'Copied') {
  try {
    await navigator.clipboard.writeText(text);
    toast(said);
    return true;
  } catch {
    const area = h('textarea', { rows: 10, readOnly: true, class: 'copy-area' });
    area.value = text;
    await sheet('Copy this text', () => [h('p', {}, 'Press and hold the text, choose Select All, then Copy.'), area]);
    return true;
  }
}

// ---------- form parts ----------

let fieldNumber = 0;
// swahili: true switches off autocorrect, capitals and spellcheck
export function field(label, { swahili = false, value = '', ...more } = {}) {
  const id = `field-${++fieldNumber}`;
  const input = h('input', {
    id, type: 'text', autocomplete: 'off', ...more, class: swahili ? 'sw' : '',
    ...(swahili ? { autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false', lang: 'sw' } : {}),
  });
  input.value = value;
  return { input, row: h('div', { class: 'field' }, h('label', { for: id }, label), input) };
}

// A row of choices where one is picked. options: [[value, label], ...]
export function choice(label, options, current, onpick) {
  const row = h('div', { class: 'choice', role: 'group', 'aria-label': label });
  const draw = () => fill(row, options.map(([value, text]) =>
    h('button', { type: 'button', 'aria-pressed': String(value === current), onclick: () => { current = value; draw(); onpick(value); } }, text)));
  draw();
  return row;
}

export function toggle(label, note, on, onchange) {
  const input = h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: () => onchange(input.checked) });
  return h('label', { class: 'toggle' }, h('span', {}, label, note && h('small', {}, note)), input);
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

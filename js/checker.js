// Checks a typed Swahili answer, kindly. Capitals, punctuation and extra spaces do not matter,
// and straight and curly apostrophes are the same letter (ng'ombe).

export function tidy(text) {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2018\u2019\u201B\u02BC\u02BB\u0060\u00B4\u2032]/g, "'")
    .replace(/[^\p{L}\p{N}' ]+/gu, ' ')       // punctuation becomes a space
    .replace(/(^|\s)'+|'+(?=\s|$)/g, '$1')    // quote marks around a word are not apostrophes
    .replace(/\s+/g, ' ')
    .trim();
}

// Number of single-letter changes between two texts.
function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}

// Lines two word lists up. Each piece is { typed, wanted, same }; either side can be empty.
function compare(typed, wanted) {
  const a = typed.split(' ').filter(Boolean), b = wanted.split(' ').filter(Boolean);
  const cost = Array.from({ length: a.length + 1 }, () => Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) for (let j = 0; j <= b.length; j++) {
    if (!i || !j) cost[i][j] = i + j;
    else cost[i][j] = Math.min(cost[i - 1][j] + 1, cost[i][j - 1] + 1, cost[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 0.5 + distance(a[i - 1], b[j - 1]) / Math.max(a[i - 1].length, b[j - 1].length)));
  }
  const out = [];
  let i = a.length, j = b.length;
  while (i || j) {
    if (i && j) {
      const step = a[i - 1] === b[j - 1] ? 0 : 0.5 + distance(a[i - 1], b[j - 1]) / Math.max(a[i - 1].length, b[j - 1].length);
      if (Math.abs(cost[i][j] - cost[i - 1][j - 1] - step) < 1e-9) {
        out.unshift({ typed: a[--i], wanted: b[--j], same: step === 0 });
        continue;
      }
    }
    if (i && Math.abs(cost[i][j] - cost[i - 1][j] - 1) < 1e-9) out.unshift({ typed: a[--i], wanted: '', same: false });
    else out.unshift({ typed: '', wanted: b[--j], same: false });
  }
  return out;
}

// typed: what was written. answers: the main answer first, then the listed alternatives.
// Returns { right, answer (the closest accepted one), pieces }.
export function checkTyped(typed, answers) {
  const mine = tidy(typed);
  const ranked = answers
    .map((answer, order) => ({ answer, order, off: distance(mine, tidy(answer)) }))
    .sort((a, b) => a.off - b.off || a.order - b.order);
  const best = ranked[0];
  return { right: Boolean(mine) && best.off === 0, answer: best.answer, pieces: compare(mine, tidy(best.answer)) };
}

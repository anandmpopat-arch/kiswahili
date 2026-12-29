// The scheduler: FSRS-6, a published and widely tested spaced-repetition method.
// It keeps two numbers for each card:
//   s  stability: how many days until the chance of remembering falls to 90 percent
//   d  difficulty: from 1 (easy) to 10 (hard)
// Because we aim for 90 percent recall, the gap to the next review is simply s, in whole days.
//
// The formulas and default weights come from the Free Spaced Repetition Scheduler project
// (open-spaced-repetition, MIT licence, see licences.txt). This file is written for this app and
// is tested against that project's own library.

const W = [
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796,
  1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
];
const DECAY = -W[20];
const FACTOR = Math.pow(0.9, 1 / DECAY) - 1;
const LONGEST = 365;                    // never leave a card for more than a year

export const AGAIN = 1, HARD = 2, GOOD = 3, EASY = 4;

const clamp = (x, low, high) => Math.min(high, Math.max(low, x));
const startDifficulty = grade => W[4] - Math.exp(W[5] * (grade - 1)) + 1;

// The chance of remembering a card now, after `days` days.
export const chance = (days, s) => Math.pow(1 + FACTOR * days / s, DECAY);

// The first time a card is graded.
export function firstReview(grade) {
  return { s: W[grade - 1], d: clamp(startDifficulty(grade), 1, 10) };
}

// Every later time. `days` is how long since the last review.
export function nextReview({ s, d }, days, grade) {
  const r = chance(days, s);
  const drift = -W[6] * (grade - 3) * (10 - d) / 9;
  const newD = clamp(W[7] * startDifficulty(EASY) + (1 - W[7]) * (d + drift), 1, 10);
  let newS;
  if (grade === AGAIN) {
    newS = W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp(W[14] * (1 - r));
    newS = Math.min(newS, s);           // forgetting never makes a card stronger
  } else {
    const growth = Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) * (Math.exp(W[10] * (1 - r)) - 1);
    newS = s * (1 + growth * (grade === HARD ? W[15] : 1) * (grade === EASY ? W[16] : 1));
  }
  return { s: clamp(newS, 0.001, 36500), d: newD };
}

// Whole days until the next review.
export const gapDays = s => clamp(Math.round(s), 1, LONGEST);

// Days are plain whole numbers, so scheduling is simple arithmetic.
// A day starts at 3 in the morning, so a late-night session still counts for the day before.

const ROLLOVER = 3 * 3600 * 1000;
const DAY = 24 * 3600 * 1000;

export function dayOf(ms) {
  const d = new Date(ms - ROLLOVER);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;
}

export const today = () => dayOf(Date.now());

export function dayLabel(day) {
  return new Date(day * DAY).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export const isoDay = day => new Date(day * DAY).toISOString().slice(0, 10);

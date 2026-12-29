// Turns the course files into something easy to look things up in.
// course.json lists the units, units/*.json hold them, audio.json says which clip belongs to what.

export function buildCourse({ index, units, audio, hints }) {
  const items = new Map();
  const add = (type, unit, x, more = {}) => items.set(x.id, { ...x, ...more, type, unit: unit.id });
  for (const u of units) {
    u.dialogue.forEach(l => add('line', u, l));
    u.sentences.forEach(s => add('sentence', u, s));
    u.grammar.examples.forEach(e => add('example', u, e));
    u.drills.forEach(d => add('drill', u, d, { sw: d.full, way: d.type }));
    u.missions.forEach(m => { add('mission', u, m); m.lines.forEach(l => add('phrase', u, l)); });
  }
  const byId = new Map(units.map(u => [u.id, u]));
  const clips = audio?.clips || {};
  return {
    stages: index.stages,
    units,
    unit: id => byId.get(id),
    item: id => items.get(id),
    has: id => items.has(id),
    clip: id => clips[id]?.[0] || null,                          // audio file name, or null if there is none
    secs: id => clips[id]?.[1] ?? 1.2 + (items.get(id)?.sw?.length || 0) * 0.07,
    unitClips: id => [...new Set(Object.keys(clips).filter(k => k.startsWith(id)).map(k => clips[k][0]))],
    allClips: () => new Set(Object.values(clips).map(c => c[0])),
    hintsFor: text => findHints(hints, text),
    needsCheck: () => units.flatMap(u => [
      ...[...u.dialogue, ...u.sentences, ...u.grammar.examples, ...u.drills, ...u.missions.flatMap(m => m.lines)].filter(x => x.check).map(x => ({ id: x.id, sw: x.sw || x.full, en: x.en, ask: x.check })),
      ...(u.grammar.check ? [{ id: `${u.id} grammar note`, sw: '', en: u.grammar.title, ask: u.grammar.check }] : []),
    ]),
  };
}

// Hindi and Urdu helpers for the words in a sentence, two at most.
function findHints(hints, text) {
  if (!hints || !text) return [];
  const words = new Set(text.toLowerCase().replace(/[^a-z' ]+/g, ' ').split(/\s+/));
  return hints.hints.filter(h => h.forms.some(f => words.has(f))).slice(0, 2);
}

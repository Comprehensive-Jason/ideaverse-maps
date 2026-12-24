// The views file (saved views, their groups, tours, folder emojis) is written by every device and every open map. Before a map writes over text it
// hasn't seen, it merges the two here, so neither side's work is lost.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), at = (l, x) => l.find(y => y.name === x.name);
const list = l => Array.isArray(l) ? l.filter(x => x && typeof x.name === "string") : [], dict = o => o && typeof o === "object" && !Array.isArray(o) ? o : null;
const pairs = o => Object.entries(dict(o) || {}).map(([name, v]) => ({ name, v }));

/** One list, by name. base is what both sides last had: what only one side changed, added or deleted since then stands, and if both changed it, mine does.
    With no base there's no telling who changed what: theirs stands, and what only mine has is added. */
function mergeList(base, mine, theirs) {
  const was = x => base ? at(base, x) : undefined, kept = theirs.flatMap(t => { const m = at(mine, t), b = was(t);
    if (!base) return [t]; if (!m) return b && same(b, t) ? [] : [t]; return b && same(m, b) ? [t] : [m]; });
  return kept.concat(mine.filter(m => !at(theirs, m) && !(was(m) && same(was(m), m))));
}

/** The whole file: base (or null), mine and theirs are its parsed contents. more: mine has something theirs doesn't, so the file needs writing. */
export function mergeSaved(base, mine, theirs) {
  const out = { more: false };
  for (const k of ["groups", "views", "tours"]) { out[k] = Array.isArray(theirs[k]) ? mergeList(base && list(base[k]), list(mine[k]), list(theirs[k])) : list(mine[k]);
    if (k !== "groups" || base) out.more ||= !same(out[k], list(theirs[k])); }
  // a file from before it held emojis says nothing about them
  out.emojis = dict(theirs.emojis) ? Object.fromEntries(mergeList(base && dict(base.emojis) ? pairs(base.emojis) : null, pairs(mine.emojis), pairs(theirs.emojis)).map(x => [x.name, x.v])) : dict(mine.emojis) || {};
  out.more ||= !same(pairs(out.emojis), pairs(theirs.emojis));
  return out;
}

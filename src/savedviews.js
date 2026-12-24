// Saved views, their groups, tours, and folder emojis. Each device keeps a copy in the plugin's data, and once a folder is picked they're also in one JSON file
// in the vault (the views file). Sync can bring an older or newer version of either at any time, and several maps can be open, so every change is
// stamped with its time, and so is every deletion. Two copies then merge the same way in any order: for each name, the latest change wins. Nothing has
// to remember who saw what, and what only one copy has is never taken for a deletion.
// A collection has an id: the folder of its first views file, or a random one if it was begun before a folder was picked. It keeps the id when it moves.
// Two collections can meet (the folder is set to one that already has a views file): the result has the ids of both. A copy's deletions count only
// where its collection takes in the whole of the other: what was deleted from one folder's views says nothing about views it never held.
const LISTS = ["groups", "views", "tours"], KINDS = [...LISTS, "emojis"], KEY = { groups: "iv-vgroups", views: "iv-views", tours: "iv-tours", emojis: "iv-emofold" }, YEAR = 365 * 864e5, JUST = .001;   // JUST after a time in ms: before any real change that follows it
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), clone = o => JSON.parse(JSON.stringify(o)), names = l => l.map(x => x.name), at = (l, n) => l.find(x => x.name === n);
const dict = o => o && typeof o === "object" && !Array.isArray(o) ? o : null, own = (o, n) => o && Object.prototype.hasOwnProperty.call(o, n) ? o[n] : undefined, time = (t, k, n) => +own(t[k], n) || 0;
const byName = (a, b) => a.name < b.name ? -1 : 1, pairs = o => Object.entries(dict(o) || {}).map(([name, v]) => ({ name, v })).sort(byName),   // one order everywhere, so equal copies read equal
  unpair = l => Object.fromEntries(l.map(x => [x.name, x.v]));
/** The named items of a list. Two with one name (from a file edited by hand) both stay: the second gets a number. */
const list = l => { const out = []; for (let x of Array.isArray(l) ? l : []) { if (!dict(x) || typeof x.name !== "string" || at(out, x.name) && same(at(out, x.name), x)) continue;
  if (at(out, x.name)) { let i = 2; while (at(out, `${x.name} (${i})`)) i++; x = { ...x, name: `${x.name} (${i})` }; } out.push(x); } return out; };
const times = o => Object.fromEntries([...KINDS, "order"].map(k => [k, Object.assign(Object.create(null), dict(dict(o) && o[k]))]));   // no prototype: __proto__ is a name like any other

/** Where they are in the plugin's data. */
export const SAVED_KEYS = [...Object.values(KEY), "iv-savedat"];

/** A copy as it's merged: the lists (emojis as {name, v}), when each item changed (changed), was deleted (deleted), and each list was last reordered (changed.order).
    since: the time for what has no stamp in a views file (an older version wrote it, or it was put in by hand). */
export function copyOf(o, since = 0) {
  const c = { ids: [...new Set((Array.isArray(o.ids) ? o.ids : []).filter(x => typeof x === "string"))].sort(), groups: list(o.groups), views: list(o.views), tours: list(o.tours), emojis: pairs(o.emojis), changed: times(o.changed), deleted: times(o.deleted) };
  if (since) for (const k of KINDS) { for (const n of names(c[k])) if (!time(c.changed, k, n)) c.changed[k][n] = since; if (k !== "emojis" && !dict(o.changed)) c.changed.order[k] = since; }
  return c; }
const inCommon = (a, b) => names(a.filter(x => at(b, x.name)));

function mergeKind(out, k, mine, theirs, file) {
  const all = [], { changed, deleted } = { changed: times().views, deleted: times().views }, A = mine[k], B = theirs[k];
  for (const n of new Set([...names(A), ...names(B), ...Object.keys(mine.deleted[k]), ...Object.keys(theirs.deleted[k])])) {
    const a = at(A, n), b = at(B, n), ta = time(mine.changed, k, n), tb = time(theirs.changed, k, n), gone = Math.max(time(mine.deleted, k, n), time(theirs.deleted, k, n));
    let x = a || b, t = a && b ? Math.max(ta, tb) : a ? ta : tb;
    if (a && b && !same(a, b)) { if (ta !== tb) x = ta > tb ? a : b; else if (file) { x = b; t += JUST; } else x = JSON.stringify(a) > JSON.stringify(b) ? a : b; }   // one time, two contents: the file was edited by hand
    if (x && !(gone && gone >= t)) { all.push(x); if (t) changed[n] = t; } else if (gone > Date.now() - YEAR) deleted[n] = gone; }
  // the order last changed leads, and what only the other copy has goes after the item it follows there
  // (two orders with one time: the same pick on every device, or they'd keep swapping)
  const to = Math.max(time(mine.changed, "order", k), time(theirs.changed, "order", k)), d = time(mine.changed, "order", k) - time(theirs.changed, "order", k);
  const [lead, rest] = d > 0 || !d && names(A).join("\n") > names(B).join("\n") ? [A, B] : [B, A];
  const order = names(lead.filter(x => at(all, x.name))); let prev = -1;
  for (const n of names(rest)) { if (!at(all, n)) continue; if (!order.includes(n)) order.splice(prev + 1, 0, n); prev = order.indexOf(n); }
  out[k] = k === "emojis" ? all.sort(byName) : order.map(n => at(all, n)); out.changed[k] = changed; out.deleted[k] = deleted; if (to && k !== "emojis") out.changed.order[k] = to; }

/** a as it meets b: without the deletions of what b has, unless a's collection takes in all of b's (one with no ids yet is the same as any). */
function meets(a, b) {
  if (!a.ids.length || b.ids.every(x => a.ids.includes(x))) return a;
  const deleted = times(a.deleted); for (const k of KINDS) for (const n of names(b[k])) delete deleted[k][n]; return { ...a, deleted }; }

/** Two copies as one. file: theirs is the views file (what it holds stands if there's no telling which is newer). */
export function mergeCopies(mine, theirs, file = false) {
  [mine, theirs] = [meets(mine, theirs), meets(theirs, mine)];
  const out = { ids: [...new Set([...mine.ids, ...theirs.ids])].sort(), changed: times(), deleted: times() }; for (const k of KINDS) mergeKind(out, k, mine, theirs, file);
  out.views = out.views.map(v => { if (!v.group || at(out.groups, v.group)) return v; const w = { ...v }; delete w.group; return w; });   // its group was deleted
  return out; }

/** Stamp what changed between two versions of this device's copy. */
export function stampChanges(was, is, now = Date.now()) {
  for (const k of KINDS) { const C = is.changed[k], D = is.deleted[k], next = n => Math.max(now, time(is.changed, k, n) + 1, time(is.deleted, k, n) + 1);
    for (const x of is[k]) if (!same(at(was[k], x.name), x)) { C[x.name] = next(x.name); delete D[x.name]; }
    for (const n of names(was[k])) if (!at(is[k], n)) { D[n] = next(n); delete C[n]; }
    if (k !== "emojis" && !same(inCommon(was[k], is[k]), inCommon(is[k], was[k]))) is.changed.order[k] = Math.max(now, time(is.changed, "order", k) + 1); }
  return is; }

const sorted = t => Object.fromEntries(Object.entries(t).map(([k, o]) => [k, Object.fromEntries(Object.entries(o).sort(([a], [b]) => a < b ? -1 : 1))]));
const inFile = c => ({ ids: c.ids, groups: c.groups, views: c.views, tours: c.tours, emojis: unpair(c.emojis), changed: sorted(c.changed), deleted: sorted(c.deleted) });
const SEED = { groups: [{ name: "Base", open: true }], views: [{ name: "Emergence", view: "emergence", mode: "time", group: "Base" }, { name: "Emergence · Space-Time", view: "spacetime", mode: "time", group: "Base" }] };
/** c without the starter views a new device made for itself (while untouched), when the other copy already has views of its own. */
function unseed(c, other) {
  if (!other.views.length || other.views.some(v => v.group === "Base")) return c;
  const views = c.views.filter(v => time(c.changed, "views", v.name) > 1 || !SEED.views.some(s => same(s, v))); if (views.length === c.views.length) return c;
  return { ...c, views, groups: views.some(v => v.group === "Base") ? c.groups : c.groups.filter(g => g.name !== "Base") }; }

/** One for the whole plugin: every open map gets its own copy of the views here and hands its changes back, so a map can close, or another open, at any time.
    io: get(key) and set(key, value) the plugin's data; folder(); read(folder), {text, mtime}, text null for no file, or null if it can't be read now;
    write(folder, text, was), false if the file no longer holds was; later(fn) runs fn soon and returns a cancel. */
export class SavedViews {
  constructor(io) { this.io = io; this.maps = new Map(); this.queue = Promise.resolve(); this.cancel = null; this.owed = null; this.was = clone(this.copy()); }
  /** This device's copy. at: the folder it was last merged in, if any. */
  copy() { const g = k => this.io.get(k), o = dict(g("iv-savedat")) || {}; return { at: o.folder, ...copyOf({ ids: o.ids, groups: g(KEY.groups), views: g(KEY.views), tours: g(KEY.tours), emojis: g(KEY.emojis), changed: o.changed, deleted: o.deleted }) }; }
  get() { const c = clone(this.copy()); return { groups: c.groups, views: c.views, tours: c.tours, emojis: unpair(c.emojis) }; }   // a map's own, to change as it likes until it puts them
  stamps(c, folder) { const o = this.io.get("iv-savedat"), n = { folder: folder || (o && o.folder), ids: c.ids, changed: sorted(c.changed), deleted: sorted(c.deleted) }; if (!same(o, n)) this.io.set("iv-savedat", n); }
  /** Keep c as this device's copy. news: the maps show something else, even if this copy already holds c. */
  keep(c, folder, news = false) { const b = this.copy();
    for (const k of KINDS) if (!same(b[k], c[k])) { news = true; this.io.set(KEY[k], k === "emojis" ? unpair(c[k]) : c[k]); }
    this.stamps(c, folder); this.was = clone(this.copy()); if (news) this.tell(); }
  tell(but) { for (const cb of [...this.maps.keys()]) if (cb !== but) cb(); }

  // a first look at Saved: someone new gets one group, Base, with two views (Emergence and its Space-Time version), so the shape is clear.
  // They stay in the plugin's data, never in a views file, until you change something; delete them and they stay gone.
  seed() { const c = this.copy(); if (c.views.length || c.groups.length || this.io.get("iv-vseeded") === true || this.io.folder()) return;
    this.keep({ ...c, ...clone(SEED) }); this.io.set("iv-vseeded", true); }
  /** A map opens: cb runs when the views change anywhere else. writes: false for one embedded in a note, which never writes the file by itself. */
  open(cb, writes = true) { this.maps.set(cb, writes); return this.sync(); }
  close(cb) { this.maps.delete(cb); }
  /** A map changed some of it: {groups, views, tours, emojis}, any of them. Not one that has closed: it no longer hears of changes, so its lists may be old. */
  put(part, cb) { if (!this.maps.has(cb)) return; for (const k of KINDS) if (part[k]) this.io.set(KEY[k], clone(part[k]));
    const c = stampChanges(this.was, this.copy()); if (same(c, this.was)) return; if (!c.ids.length) c.ids = [this.io.folder() || "~" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)];
    this.stamps(c); this.was = clone(this.copy()); if (this.maps.get(cb)) this.owed = {}; this.tell(cb);   // owed: this one is written even if its map closes first
    if (this.cancel) this.cancel(); this.cancel = this.io.later(() => this.sync()); }
  /** Sync brought other plugin data, already in place: ours is the copy from before. */
  synced(ours) { const theirs = this.copy(), a = this.known(ours), b = this.known(theirs); this.keep(mergeCopies(unseed(a, b), unseed(b, a)), theirs.at || ours.at, true); if (this.maps.size) void this.sync(); }
  /** A copy that was never merged with the file in this folder has the folder for an id only as a guess: the other copy knows. */
  known(c) { return !c.at && c.ids.join() === this.io.folder() ? { ...c, ids: [] } : c; }
  /** Merge with the views file, and write it if this copy has something it doesn't. One at a time. */
  sync() { if (this.cancel) this.cancel(); this.cancel = null; return this.queue = this.queue.then(() => this.run()).catch(e => console.warn("Maps of the Ideaverse: couldn't read or write the saved views file", e)); }
  /** The plugin unloads: don't leave a save waiting. */
  flush() { if (this.cancel) void this.sync(); }

  async run() {
    for (let n = 0; n < 5; n++) { const dir = this.io.folder(), f = dir ? await this.io.read(dir) : null; if (!f) return; if (this.io.folder() !== dir) continue;
      let there = null; if (f.text !== null) { try { there = dict(JSON.parse(f.text)); } catch { /* half-synced */ } if (!there) return; this.take(there, f.mtime, dir); }   // not whole: left alone, and read again when it changes
      const c = this.copy(), owed = this.owed, done = () => { if (this.owed === owed) this.owed = null; }; if (!there && !KINDS.some(k => c[k].length)) return;
      // everything in the file has a time (1: from before changes were stamped), so what has none was put in by hand
      if (!c.ids.length) c.ids = [dir]; for (const k of KINDS) for (const n of names(c[k])) if (!time(c.changed, k, n)) c.changed[k][n] = 1;
      const body = inFile(c); if (there && same(body, inFile(copyOf(there)))) { done(); return; }
      if (!owed && ![...this.maps.values()].includes(true)) return; this.stamps(c, dir); this.was = clone(this.copy());
      if (await this.io.write(dir, JSON.stringify({ about: "Saved views and recorded tours from Maps of the Ideaverse", saved: new Date().toISOString().slice(0, 10), ...body }, null, 1), f.text)) { done(); return; } } }
  take(there, mtime, dir) { const mine = this.known(this.copy()), theirs = copyOf(there, mtime || 1); if (!theirs.ids.length) theirs.ids = [dir];
    // the first merge since changes are stamped: before that, the file's emojis replaced this copy's as a map opened
    if (!mine.at && dict(there.emojis)) mine.emojis = mine.emojis.filter(e => time(mine.changed, "emojis", e.name) || at(theirs.emojis, e.name));
    this.keep(mergeCopies(unseed(mine, theirs), theirs, true), dir); }
}

// Saved views, their groups, tours, and folder emojis. Each device keeps a copy in the plugin's data, and once a folder is picked they're also in one JSON file
// in the vault (the views file). Sync can bring an older or newer version of either at any time, and several maps can be open, so every change is
// stamped with its time, and so is every deletion. Two copies then merge the same way in any order: for each name, the latest change wins. Nothing has
// to remember who saw what, and what only one copy has is never taken for a deletion.
// Each views file is a collection of its own, with an id: the folder it was begun in. It keeps the id when you move to a folder that has no views file
// yet (your views come along). Copies of one collection merge; two collections don't. When the folder is set to one that already has a views file, that
// one opens, once the file in the old folder holds everything this copy does. Views from before any folder was picked (no id yet) are added to the first.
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
  const c = { groups: list(o.groups), views: list(o.views), tours: list(o.tours), emojis: pairs(o.emojis), changed: times(o.changed), deleted: times(o.deleted) };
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

/** Two copies of one collection as one. file: theirs is the views file (what it holds stands if there's no telling which is newer). */
export function mergeCopies(mine, theirs, file = false) {
  const out = { changed: times(), deleted: times() }; for (const k of KINDS) mergeKind(out, k, mine, theirs, file);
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
const inFile = c => ({ id: c.id, groups: c.groups, views: c.views, tours: c.tours, emojis: unpair(c.emojis), changed: sorted(c.changed), deleted: sorted(c.deleted) });
const SEED = { groups: [{ name: "Base", open: true }], views: [{ name: "Emergence", view: "emergence", mode: "time", group: "Base" }, { name: "Emergence · Space-Time", view: "spacetime", mode: "time", group: "Base" }] };
/** c without the starter views a new device made for itself (while untouched), when the other copy already has views of its own. */
function unseed(c, other) {
  if (!other.views.length || other.views.some(v => v.group === "Base")) return c;
  const views = c.views.filter(v => time(c.changed, "views", v.name) > 1 || !SEED.views.some(s => same(s, v))); if (views.length === c.views.length) return c;
  return { ...c, views, groups: views.some(v => v.group === "Base") ? c.groups : c.groups.filter(g => g.name !== "Base") }; }

/** base with what only other has, another collection: all of it, or just the items named in only. Each keeps the time it was last changed; a different view of the same name gets a number. */
function add(base, other, only) {
  const c = clone(base), from = unseed(other, base), added = (k, n, was = n) => { c.changed[k][n] = Math.max(time(other.changed, k, was), time(c.deleted, k, n) + JUST); delete c.deleted[k][n]; }, pick = k => from[k].filter(x => !only || only[k].includes(x.name));
  const group = g => { if (!at(c.groups, g.name)) { c.groups.push(g); added("groups", g.name); } }, bare = ({ name: _n, group: _g, ...x }) => JSON.stringify(x); c.changed = times(c.changed); c.deleted = times(c.deleted);
  pick("groups").forEach(group);
  for (const k of ["views", "tours"]) for (const x of pick(k)) { let { name } = x; for (let i = 2; at(c[k], name) && bare(at(c[k], name)) !== bare(x); i++) name = `${x.name} (${i})`;
    if (at(c[k], name)) continue; const y = { ...x, name }, g = y.group && at(other.groups, y.group); if (g) group(g); else delete y.group; c[k].push(y); added(k, name, x.name); }
  for (const e of pick("emojis")) { const mine = at(c.emojis, e.name), t = time(other.changed, "emojis", e.name); if (!mine) { c.emojis.push(e); added("emojis", e.name); } else if (mine.v !== e.v && t > time(c.changed, "emojis", e.name)) { mine.v = e.v; added("emojis", e.name); } }
  c.emojis.sort(byName); return c; }

/** The id two copies share, or null if they are two collections. One that was never merged in this folder has the folder for an id only as a guess: the other copy knows. */
const shared = (a, b, dir) => a.id === b.id ? a.id : dir && !a.at && a.id === dir ? b.id : dir && !b.at && b.id === dir ? a.id : null;
const merge = (a, b, file) => mergeCopies(unseed(a, b), unseed(b, a), file);
/** Everything in the file has a time (1: from before changes were stamped), so what has none was put in by hand. */
const timed = c => { for (const k of KINDS) for (const n of names(c[k])) if (!time(c.changed, k, n)) c.changed[k][n] = 1; return c; };
const parse = text => { try { return dict(JSON.parse(text)); } catch { return null; } };   // null: half-synced
const fileCopy = (o, mtime, dir) => ({ ...copyOf(o, mtime || 1), id: typeof o.id === "string" && o.id || dir, at: dir });
const textOf = body => JSON.stringify({ about: "Saved views and recorded tours from Maps of the Ideaverse", saved: new Date().toISOString().slice(0, 10), ...body }, null, 1);

/** One for the whole plugin: every open map gets its own copy of the views here and hands its changes back, so a map can close, or another open, at any time.
    io: get(key) and set(key, value) the plugin's data; folder(); read(folder), {text, mtime}, text null for no file, or null if it can't be read now;
    write(folder, text, was), false if the file no longer holds was; later(fn) runs fn soon and returns a cancel; opened(folder, old) another folder's views opened. */
export class SavedViews {
  constructor(io) { this.io = io; this.maps = new Map(); this.queue = Promise.resolve(); this.cancel = null; this.owed = null; this.left = []; this.was = null; }
  /** This device's copy. id: its collection ("" before a folder is picked). at: the folder whose file it was last merged with. from: the folder it moved here from.
      fresh: the names of what changed since the folder was set to another one, or since it moved. */
  copy() { const g = k => this.io.get(k), o = dict(g("iv-savedat")) || {}, f = dict(o.fresh) || {};
    return { id: typeof o.id === "string" ? o.id : this.io.folder() || "", at: o.folder, from: o.from, fresh: Object.fromEntries(KINDS.map(k => [k, Array.isArray(f[k]) ? [...f[k]].sort() : []])),
      ...copyOf({ groups: g(KEY.groups), views: g(KEY.views), tours: g(KEY.tours), emojis: g(KEY.emojis), changed: o.changed, deleted: o.deleted }) }; }
  get() { const c = clone(this.copy()); return { groups: c.groups, views: c.views, tours: c.tours, emojis: unpair(c.emojis) }; }   // a map's own, to change as it likes until it puts them
  stamps(c) { const n = { folder: c.at, from: c.from, id: c.id, fresh: c.fresh && KINDS.some(k => c.fresh[k].length) ? Object.fromEntries(KINDS.map(k => [k, [...c.fresh[k]].sort()])) : undefined, changed: sorted(c.changed), deleted: sorted(c.deleted) }; if (!same(this.io.get("iv-savedat"), n)) this.io.set("iv-savedat", clone(n)); }
  /** Before the first change: which collection this is, while the folder is still the one it was made in. */
  begin() { const o = this.io.get("iv-savedat"); if (!dict(o) || typeof o.id !== "string") this.stamps(this.copy()); this.was ||= clone(this.copy()); }
  /** Keep c as this device's copy. news: the maps show something else, even if this copy already holds c. */
  keep(c, news = false) { const b = this.copy();
    for (const k of KINDS) if (!same(b[k], c[k])) { news = true; this.io.set(KEY[k], k === "emojis" ? unpair(c[k]) : c[k]); }
    this.stamps(c); this.was = clone(this.copy()); if (news) this.tell(); }
  tell(but) { for (const cb of [...this.maps.keys()]) if (cb !== but) cb(); }

  // a first look at Saved: someone new gets one group, Base, with two views (Emergence and its Space-Time version), so the shape is clear.
  // They stay in the plugin's data, never in a views file, until you change something; delete them and they stay gone.
  seed() { this.begin(); const c = this.copy(); if (c.views.length || c.groups.length || this.io.get("iv-vseeded") === true || this.io.folder()) return;
    this.keep({ ...c, ...clone(SEED) }); this.io.set("iv-vseeded", true); }
  /** Groups an older version kept in a base, for a map in that base (with no folder picked): the ones missing here, unless they were deleted since. */
  adopt(groups) { if (this.io.folder()) return; this.begin(); const c = this.copy(), more = list(groups).filter(g => !at(c.groups, g.name) && !time(c.deleted, "groups", g.name)); if (more.length) this.keep({ ...c, groups: [...c.groups, ...clone(more)] }); }
  /** A map opens: cb runs when the views change anywhere else. writes: false for one embedded in a note, which never writes the file by itself. */
  open(cb, writes = true) { this.begin(); this.maps.set(cb, writes); return this.sync(); }
  close(cb) { this.maps.delete(cb); }
  /** A map changed some of it: {groups, views, tours, emojis}, any of them. Not one that has closed: it no longer hears of changes, so its lists may be old. */
  put(part, cb) { if (!this.maps.has(cb)) return; for (const k of KINDS) if (part[k]) this.io.set(KEY[k], clone(part[k]));
    const c = stampChanges(this.was, this.copy()), dir = this.io.folder(); if (same(c, this.was)) return;
    if (dir && c.id && (c.from || (c.at || c.id) !== dir)) for (const k of KINDS) for (const n of names(c[k])) if (time(c.changed, k, n) !== time(this.was.changed, k, n) && !c.fresh[k].includes(n)) c.fresh[k].push(n);
    this.stamps(c); this.was = clone(this.copy()); if (dir && this.maps.get(cb)) this.owed = {}; this.tell(cb);   // owed: this one is written even if its map closes first
    if (this.cancel) this.cancel(); this.cancel = this.io.later(() => this.sync()); }
  /** Sync brought other plugin data, already in place: ours is the copy from before. */
  synced(ours) { const theirs = this.copy(), dir = this.io.folder(), id = shared(ours, theirs, dir), here = c => c.at === dir && !c.from;
    if (id !== null) { const by = theirs.at !== dir && ours.at === dir || !theirs.at ? ours : theirs; this.keep({ ...merge(ours, theirs), id, at: by.at, from: by.from, fresh: Object.fromEntries(KINDS.map(k => [k, [...new Set([...ours.fresh[k], ...theirs.fresh[k]])]])) }, true); }
    else { const first = ours.id < theirs.id ? ours : theirs, base = !theirs.id ? ours : !ours.id ? theirs : here(ours) !== here(theirs) ? here(ours) ? ours : theirs : ours.at === dir && theirs.at === dir ? first : ours.at === dir ? ours : theirs, other = base === ours ? theirs : ours;
      if (!other.id || here(base) && here(other)) this.keep(add(base, other), true); else { this.leave(other); this.keep(base, true); } }
    if (this.maps.size || this.left.length) void this.sync(); }
  leave(c) { this.left.push(clone({ ...c, at: c.from || c.at, from: undefined })); }
  /** Merge with the views file, and write it if this copy has something it doesn't. One at a time. */
  sync() { if (this.cancel) this.cancel(); this.cancel = null; return this.queue = this.queue.then(() => this.run()).catch(e => console.warn("Maps of the Ideaverse: couldn't read or write the saved views file", e)); }
  /** The plugin unloads: don't leave a save waiting. */
  flush() { if (this.cancel || this.left.length) void this.sync(); }

  async run() {
    for (let n = 0; n < 6; n++) { while (this.left.length) await this.settle(this.left.shift());
      const dir = this.io.folder(), f = dir ? await this.io.read(dir) : null; if (!f) return; if (this.io.folder() !== dir) continue;
      const there = f.text === null ? null : parse(f.text); if (f.text !== null) { if (!there) return; if (!this.take(fileCopy(there, f.mtime, dir), dict(there.emojis), dir)) continue; }   // not whole: left alone, and read again when it changes
      const c = this.copy(), owed = this.owed, done = () => { if (this.owed === owed) this.owed = null; }; if (!there && !KINDS.some(k => c[k].length)) return;
      if (!there && !c.id) { c.id = dir; c.deleted = times(); } if (c.at !== dir) { const old = c.at || c.id; c.from = old === dir ? undefined : old; c.at = dir; }   // no views file here yet: this copy is the first
      const body = inFile(timed(c)); if (there && same(body, inFile({ ...copyOf(there), id: there.id }))) { done(); return; }
      if (!owed && ![...this.maps.values()].includes(true)) return; this.stamps(c); this.was = clone(this.copy());
      if (await this.io.write(dir, textOf(body), f.text)) { done(); return; } } }
  /** This copy meets the file in the folder. False if that is another collection, which is now open: the copy that was here still has to be settled. */
  take(theirs, emojis, dir) { const mine = this.copy(), id = shared(mine, theirs, dir);
    if (id !== null) {
      // the first merge since changes are stamped: before that, the file's emojis replaced this copy's as a map opened
      if (!mine.at && emojis) mine.emojis = mine.emojis.filter(e => time(mine.changed, "emojis", e.name) || at(theirs.emojis, e.name));
      const here = mine.at === dir; this.keep({ ...merge(mine, theirs, true), id, at: dir, from: here ? mine.from : undefined, fresh: here ? mine.fresh : undefined }); return true; }
    if (!mine.id) { this.keep(add(theirs, mine)); return true; }
    if (mine.at === dir && !mine.from) { this.keep(mine.id < theirs.id ? add(mine, theirs) : add(theirs, mine)); return true; }   // two files begun in one folder at once
    this.leave(mine); this.keep(theirs); if (this.io.opened) this.io.opened(dir, mine.from || mine.at || mine.id); return false; }
  /** A copy of another collection than the one now open: the file in its own folder gets what it lacks. What was saved here since the folder was set to this one comes along,
      and so does everything if that file isn't there or can't be read. */
  async settle(c) { const home = c.at || c.id, old = clone(c); let held = false;
    for (const k of KINDS) { old[k] = old[k].filter(x => !c.fresh[k].includes(x.name)); } old.changed = times(old.changed); old.deleted = times(old.deleted);
    try { for (let n = 0; n < 4 && !held; n++) { const f = await this.io.read(home), there = f && f.text !== null ? parse(f.text) : null; if (!there) break;
      const theirs = fileCopy(there, f.mtime, home), id = shared(old, theirs, home); if (id === null) break;
      const body = inFile(timed({ ...merge(old, theirs, true), id })); held = same(body, inFile({ ...copyOf(there), id: there.id })) || await this.io.write(home, textOf(body), f.text); } }
    catch (e) { console.warn("Maps of the Ideaverse: couldn't save to the old views file", e); }
    const now = this.copy(), id = shared(now, c, this.io.folder());
    if (id !== null) this.keep({ ...merge(c, now), id, at: now.at, from: now.from, fresh: now.fresh }); else if (!held) this.keep(add(now, c)); else if (KINDS.some(k => c.fresh[k].length)) this.keep(add(now, c, c.fresh)); }
}

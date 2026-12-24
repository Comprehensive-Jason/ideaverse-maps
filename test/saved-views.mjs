// Saved views: how two copies merge, and several devices and maps sharing one views file. Run: node test/saved-views.mjs [random runs] [first seed]
import assert from "node:assert/strict";
import { SavedViews, copyOf, mergeCopies, stampChanges } from "../src/savedviews.js";
const v = (name, mode = "time", more = {}) => ({ name, mode, ...more }), clone = o => JSON.parse(JSON.stringify(o)), shown = c => c.views.map(x => x.name + ":" + x.mode).join(" ");
const c = (views, changed = {}, deleted = {}, more = {}) => copyOf({ views, changed: { views: changed, ...more.changed }, deleted: { views: deleted }, ...more.lists });
const both = (a, b) => { const x = mergeCopies(a, b), y = mergeCopies(b, a); assert.equal(shown(x), shown(y)); assert.deepEqual(mergeCopies(x, b), x); return x; };   // the same either way round, and again changes nothing

// the latest change wins, a deletion too; what only one copy has stays
assert.equal(shown(both(c([v("A", "old")], { A: 1 }), c([v("A", "new")], { A: 2 }))), "A:new");
assert.equal(shown(both(c([v("A")], { A: 1 }), c([], {}, { A: 2 }))), ""); assert.equal(shown(both(c([v("A")], { A: 3 }), c([], {}, { A: 2 }))), "A:time");
assert.equal(shown(both(c([v("A"), v("B")]), c([v("A"), v("C")]))).split(" ").sort().join(" "), "A:time B:time C:time");
// the latest order leads, and an item only the other copy has goes after the one it follows there
assert.equal(shown(both(c([v("C"), v("A"), v("B")], {}, {}, { changed: { order: { views: 5 } } }), c([v("New"), v("A"), v("Y"), v("B"), v("C")]))), "New:time C:time A:time Y:time B:time");
// a view whose group was deleted has none
assert.deepEqual(mergeCopies(copyOf({ groups: [], deleted: { groups: { G: 5 } } }), copyOf({ groups: [{ name: "G" }], views: [v("A", "time", { group: "G" })], changed: { groups: { G: 1 } } })).views, [v("A")]);
// the file, edited by hand: what it holds stands
let r = mergeCopies(c([v("A", "mine"), v("B")], { A: 4 }), c([v("A", "hand"), v("B")], { A: 4 }), true); assert.equal(shown(r), "A:hand B:time"); assert.ok(r.changed.views.A > 4 && r.changed.views.A < 5);
// two views with one name both stay; odd names are only names
assert.equal(shown(copyOf({ views: [v("A"), v("A", "ace"), v("A"), null, 3, { mode: 1 }] })), "A:time A (2):ace"); assert.equal(shown(both(c([v("constructor")]), c([v("toString")]))).length, 30);
// stamps: what's new, changed, moved, and deleted
r = stampChanges(c([v("A"), v("B"), v("C"), v("D")], { D: 7 }), c([v("C"), v("A", "ace"), v("B"), v("E")], { D: 7 }), 5); assert.deepEqual(clone([r.changed.views, r.deleted.views, r.changed.order]), [{ A: 5, E: 5 }, { D: 8 }, { views: 5 }]);
// two collections meet: what was deleted from one says nothing about the other, and neither copy brings its deletion back later; in one collection it stands
{ const T = Date.now(), of = (id, x) => ({ ...x, ids: [id] }), a = c([v("B")], { B: 1 }, { A: T }), b = c([v("A")], { A: 1 }), x = both(of("F", a), of("G", b)); assert.equal(shown(x).split(" ").sort().join(" "), "A:time B:time"); assert.deepEqual(x.ids, ["F", "G"]); assert.equal(shown(both(of("F", a), of("F", b))), "B:time");
  // the two as one: what's deleted from it after that is gone from G's old copy too, F's old deletion still says nothing about A, and G's latest A wins
  const y = { ...x, views: [v("B")], changed: { ...x.changed, views: { B: 1 } }, deleted: { ...x.deleted, views: { A: T + 1 } } }; assert.equal(shown(both(y, of("G", b))), "B:time"); assert.equal(both(x, of("F", a)).views.length, 2); assert.equal(shown(both(x, of("G", c([v("A", "newer")], { A: 5 })))).split(" ").sort()[0], "A:newer"); }
// in a file, what has no time was put in by hand, and has the file's
assert.deepEqual(clone(copyOf({ views: [v("A"), v("B")], changed: { views: { B: 3 } } }, 8).changed.views), { B: 3, A: 8 });

// ---- devices. Each has the plugin's data and the vault's file; a cloud carries either, and the newest file wins, as Obsidian Sync does it
let clock = 1e12; Date.now = () => clock; const tick = () => ++clock, settle = async () => { for (let i = 0; i < 60; i++) await null; };
const json = o => JSON.stringify(o);
class Device {
  constructor(state = {}, folder = "F") { this.state = clone(state); this.folder = folder; this.files = {}; this.timers = new Set(); this.writes = 0; this.maps = []; this.slow = 0; this.start(); }
  start() { this.saved = new SavedViews({ get: k => this.state[k], set: (k, x) => { if (x === undefined) delete this.state[k]; else this.state[k] = x; this.dirty = true; }, folder: () => this.folder && this.state.dir || this.folder,
    later: fn => { const t = { fn }; this.timers.add(t); return () => this.timers.delete(t); },
    read: async d => { const f = this.files[d]; for (let i = 0; i < this.slow; i++) await null; return f ? { ...f } : { text: null }; },
    write: async (d, text, was) => { for (let i = 0; i < this.slow; i++) await null; if ((this.files[d] ? this.files[d].text : null) !== was) return false; this.files[d] = { text, mtime: tick() }; this.writes++; return true; } }); }
  open(writes = true) { const m = { pull: () => { Object.assign(m, this.saved.get()); } }; m.pull(); this.maps.push(m); m.ready = this.saved.open(m.pull, writes); return m; }
  close(m) { this.saved.close(m.pull); this.maps.splice(this.maps.indexOf(m), 1); }
  async due() { const t = [...this.timers]; this.timers.clear(); for (const x of t) x.fn(); await settle(); await this.saved.queue; }
  /** Sync brings a file, or the plugin's data. */
  bring(d, f) { this.files[d] = { ...f }; if (this.maps.length) void this.saved.sync(); }
  data(state) { const ours = this.saved.copy(); this.state = clone(state); this.dirty = false; this.saved.synced(ours); }
  names() { return this.saved.get().views.map(x => x.name).join(); }
}
const file = (views, more = {}) => ({ text: json({ groups: [], views, tours: [], emojis: {}, ...more }), mtime: tick() }), held = d => JSON.parse(d.files.F.text), put = (d, m, part) => d.saved.put(part, m.pull);

{ // a map closed right after a save still saves, merged with what came in meanwhile; first save to a new folder too
  const d = new Device(); d.files.F = file([v("A")]); let m = d.open(); await m.ready; m.views.push(v("Mine")); put(d, m, { views: m.views }); d.close(m); d.files.F = { ...d.files.F, text: json({ ...held(d), views: [v("A"), v("Theirs")] }) }; await d.due();
  assert.deepEqual(held(d).views.map(x => x.name).sort(), ["A", "Mine", "Theirs"]); d.folder = "G"; m = d.open(); await m.ready; assert.equal(JSON.parse(d.files.G.text).views.length, 3); }
{ // an emoji changed while the map that made it is closed, reopened, and still merging (review R1), and a second map open on the old copy (R2)
  const d = new Device({ "iv-emofold": { Gone: "🌙" } }); d.files.F = file([], { emojis: { Gone: "🌙" } }); const a = d.open(), b = d.open(); await a.ready; await b.ready; d.slow = 9;
  put(d, a, { emojis: a.emojis = { ...a.emojis, Mine: "🌊" } }); assert.equal(b.emojis.Mine, "🌊"); d.close(a); const was = held(d); delete was.emojis.Gone; was.deleted.emojis.Gone = tick(); was.emojis.Remote = "🔧"; was.changed.emojis.Remote = tick(); d.files.F = { text: json(was), mtime: clock };
  const run = d.due(); await null; const e = d.open(); await run; await e.ready; assert.deepEqual([e.emojis, held(d).emojis], [{ Mine: "🌊", Remote: "🔧" }, { Mine: "🌊", Remote: "🔧" }]); }
{ // the same with the file still coming in, and Obsidian closed before it's whole
  const d = new Device(); d.files.F = { text: '{"views": [{"na', mtime: tick() }; const a = d.open(), b = d.open(); await a.ready; put(d, a, { emojis: a.emojis = { Mine: "🌊" } }); await d.due(); assert.equal(d.writes, 0); d.close(a); d.close(b); d.start(); d.files.F = file([v("A")], { emojis: {} });
  const e = d.open(); await e.ready; assert.deepEqual([e.emojis, held(d).emojis, d.names()], [{ Mine: "🌊" }, { Mine: "🌊" }, "A"]); }
{ // a group and a view deleted on another device stay deleted here, though this copy still has them (R3), and with no map open when it happened
  const d = new Device(); let m = d.open(); m.groups.push({ name: "Gone", open: false }); m.views.push(v("Gone too"), v("Kept")); put(d, m, { groups: m.groups, views: m.views }); await d.due(); d.close(m); const e = new Device(); e.files.F = d.files.F; const n = e.open(); await n.ready; tick();
  n.groups.splice(0, 1); n.views.splice(0, 1); put(e, n, { groups: n.groups, views: n.views }); await e.due(); d.start(); d.files.F = e.files.F; m = d.open(); await m.ready; assert.deepEqual([m.groups, d.names(), held(d).groups], [[], "Kept", []]); }
{ // a file from before changes were stamped: it stands, what only this copy has is added, and an emoji this copy hadn't changed since goes
  const d = new Device({ "iv-views": [v("A", "copy"), v("B")], "iv-emofold": { Gone: "🌙" }, "iv-vgroups": [{ name: "Mine", open: false }] }); d.files.F = file([v("A", "file")], { emojis: { P: "🔧" } }); const m = d.open(); await m.ready;
  assert.deepEqual([held(d).views, held(d).emojis, held(d).groups], [[v("A", "file"), v("B")], { P: "🔧" }, [{ name: "Mine", open: false }]]); }
{ // another folder: views deleted before the move stay in the file there; the starter views don't go into a file with views; an embedded map writes nothing
  const d = new Device(); d.files.F = file([v("A"), v("B")]); const m = d.open(); await m.ready; m.views.shift(); put(d, m, { views: m.views }); await d.due(); assert.equal(d.names(), "B"); d.files.G = file([v("A")]); d.folder = "G"; await d.saved.sync(); assert.equal(d.names().split(",").sort().join(), "A,B");
  const n = new Device({}, null); n.saved.seed(); assert.equal(n.names(), "Emergence,Emergence · Space-Time"); n.folder = "F"; n.files.F = file([v("A")]); const e = n.open(false); await e.ready; assert.equal(n.names(), "A"); assert.equal(n.writes, 0); }
{ // review R1: views deleted before a move stay in the other folder, whether its settings, its data, or its file comes first; the deletion still holds in the folder it was made in
  const start = async () => { const d = new Device(); d.files.F = file([v("A"), v("B")]); const m = d.open(); await m.ready; m.views.shift(); put(d, m, { views: m.views }); await d.due(); assert.equal(d.names(), "B"); return d; }, G = views => file(views, { ids: ["G"], changed: { views: { A: 5 } }, deleted: {} });
  let d = await start(); d.folder = "G"; d.data({ "iv-views": [v("A")], "iv-savedat": { folder: "G", ids: ["G"], changed: { views: { A: 5 } }, deleted: {} } }); await d.due(); assert.equal(d.names().split(",").sort().join(), "A,B"); d.bring("G", G([v("A")])); await d.due(); assert.deepEqual(JSON.parse(d.files.G.text).views.map(x => x.name).sort(), ["A", "B"]);
  for (const f of [() => G([v("A")]), () => file([v("A")])]) { d = await start(); d.folder = "G"; await d.saved.sync(); assert.equal(JSON.parse(d.files.G.text).views.length, 1); d.bring("G", f()); await d.due(); assert.equal(d.names().split(",").sort().join(), "A,B"); }
  // the same collection, moved here and there: a view deleted offline before the move stays deleted
  d = await start(); const e = new Device(); e.files.F = file([v("A"), v("B")]); e.files.F.mtime = 1; const m = e.open(); await m.ready; e.folder = "G"; await e.saved.sync(); d.folder = "G"; d.bring("G", e.files.G); await d.due(); assert.equal(d.names(), "B"); }
{ // R3: a map that has closed changes nothing
  const d = new Device(); d.files.F = file([]); const a = d.open(), b = d.open(); await b.ready; d.close(a); put(d, b, { emojis: b.emojis = { B: "🌊" } }); put(d, a, { emojis: { Old: "🌙" } }); await d.due(); assert.deepEqual(held(d).emojis, { B: "🌊" }); }
{ // R4: an embedded map doesn't write the file, before or after another map was open; that one's last save still goes out
  const d = new Device(); d.files.F = file([]); const a = d.open(); await a.ready; put(d, a, { emojis: { A: "🌊" } }); d.close(a); const e = d.open(false); await e.ready; await d.due(); assert.deepEqual(held(d).emojis, { A: "🌊" }); const { writes } = d; put(d, e, { emojis: { A: "🌊", E: "🌙" } }); await d.due(); assert.equal(d.writes, writes);
  const b = d.open(); await b.ready; assert.deepEqual(held(d).emojis, { A: "🌊", E: "🌙" }); }
{ // R5: the starter views don't go into a collection you have, data or file first, or after a first save here; changed ones are yours
  for (const how of ["data", "file", "saved"]) { const d = new Device({}, null); d.saved.seed(); const m = d.open(); await m.ready; if (how === "saved") { m.views.push(v("New")); put(d, m, { views: m.views }); } d.folder = "F"; const s = { "iv-views": [v("Mine")], "iv-savedat": { folder: "F", ids: ["F"], changed: { views: { Mine: 5 } }, deleted: {} } };
    if (how === "file") d.bring("F", file([v("Mine")])); else d.data(s); await d.due(); d.bring("F", file([v("Mine")])); await d.due(); assert.equal(d.names().split(",").sort().join(), how === "saved" ? "Mine,New" : "Mine", how); assert.deepEqual(d.saved.get().groups, []); }
  const d = new Device({}, null); d.saved.seed(); const m = d.open(); await m.ready; m.views[0].mode = "ace"; put(d, m, { views: m.views }); d.folder = "F"; d.bring("F", file([v("Mine")])); await d.due(); assert.deepEqual([d.names().split(",").sort(), d.saved.get().groups.length], [["Emergence", "Mine"], 1]); }
{ // R6: a view put into the file by hand, without a time, is as new as the file
  const d = new Device(); d.files.F = file([v("A", "old"), v("B")], { changed: { views: { A: 5, B: 5 } }, deleted: {} }); const m = d.open(); await m.ready; const o = held(d); o.views[0].mode = "hand"; delete o.changed.views.A; d.bring("F", { text: json(o), mtime: tick() }); await d.due(); assert.equal(d.saved.get().views[0].mode, "hand"); assert.ok(held(d).changed.views.A > 5); }
{ // R7: what a map does with its copy stays its own until it saves
  const d = new Device(); d.files.F = file([v("P", "time", { pst: { rng: {} } })]); const m = d.open(); await m.ready; m.views[0].pst.rng.year = [1, 2]; put(d, m, { emojis: { A: "🌊" } }); await d.due(); assert.deepEqual([held(d).views[0].pst.rng, d.state["iv-views"][0].pst.rng], [{}, {}]);
  m.views[0].mode = "ace"; put(d, m, { views: m.views }); m.views[0].mode = "mine"; assert.equal(d.state["iv-views"][0].mode, "ace"); }
{ // R9: any name can be deleted
  for (const n of ["__proto__", "constructor", "toString"]) { const d = new Device(); d.files.F = file([]); const m = d.open(); await m.ready; m.views.push(v(n)); put(d, m, { views: m.views }); await d.due(); assert.equal(held(d).views.length, 1); const old = d.files.F; tick(); m.views.pop(); put(d, m, { views: m.views }); d.files.F = { ...old, mtime: tick() }; await d.due(); assert.equal(held(d).views.length, 0, n); } }

// ---- and at random: 2 or 3 devices, offline or not, any of them half through a file, maps opening and closing, Obsidian restarting
const bare = (k, x) => json(k === "views" ? { ...x, group: undefined } : x);   // a view loses its group when that is deleted
const seeds = +process.argv[2] || 4000, from = +process.argv[3] || 1; let ops = 0;
for (let seed = from; seed < from + seeds; seed++) {
  let s = seed * 7919; const rnd = n => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor(s / 65536) % n; }, carries = [["file", "data"], ["file"], ["data"]][seed % 3], D = Array.from({ length: 2 + rnd(2) }, () => new Device()), truth = {}, cloud = { data: null }, moves = seed % 4 === 0;   // moves: the folder changes too; then a view deleted in one folder may come back from the other, but none is lost
  // some start half through a file, some with a file and data from before changes were stamped, not all the same
  const old = () => { const some = p => Array.from({ length: rnd(5) }, () => "N" + rnd(6)).filter((x, i, l) => l.indexOf(x) === i).map(name => ({ name, ...p, old: rnd(3) })); return { groups: some({ open: true }), views: some({ group: "N" + rnd(6) }), tours: some({}), emojis: Object.fromEntries(some({}).map(x => [x.name, "o" + x.old])) }; };
  for (const d of D) { const how = rnd(4), o = old(); if (!how) d.files.F = { text: '{"vi', mtime: 1 }; else if (how === 1) { d.files.F = file([], old()); d.state = { "iv-views": o.views, "iv-vgroups": o.groups, "iv-tours": o.tours, "iv-emofold": o.emojis }; d.start(); } tick(); }
  const send = d => { for (const f of ["F", "G"]) if (d.files[f] && d.files[f].text !== '{"vi' && (!cloud[f] || d.files[f].mtime > cloud[f].mtime)) cloud[f] = { ...d.files[f] }; if (d.dirty) { cloud.data = { state: clone(d.state), t: tick() }; d.dirty = false; d.dataT = cloud.data.t; } };
  const get = d => { for (const f of ["F", "G"]) if (carries.includes("file") && cloud[f] && (!d.files[f] || cloud[f].mtime > d.files[f].mtime || d.files[f].text === '{"vi')) d.bring(f, cloud[f]); if (carries.includes("data") && cloud.data && cloud.data.t > (d.dataT || 0)) { d.dataT = cloud.data.t; d.data(cloud.data.state); } };
  for (let i = 0; i < 40; i++) { const d = D[rnd(D.length)], m = d.maps[rnd(d.maps.length || 1)], k = ["views", "tours", "groups"][rnd(3)], what = rnd(12); d.slow = rnd(3) * 7; tick(); ops++;
    if (what < 6 && m) { const L = m[k], n = "N" + rnd(6), j = L.findIndex(x => x.name === n), key = k + n;
      if (what < 3) { const x = { name: n, at: clock, ...(k === "views" && rnd(2) ? { group: "N" + rnd(6) } : {}) }; if (j >= 0) L[j] = x; else L.push(x); truth[key] = bare(k, x); } else if (what === 3) { if (j >= 0) { L.splice(j, 1); truth[key] = null; } } else if (what === 4 && L.length > 1) L.unshift(L.pop());
      else { const E = { ...m.emojis }; if (E[n]) { delete E[n]; truth["e" + n] = null; } else { E[n] = "e" + clock; truth["e" + n] = json(E[n]); } put(d, m, { emojis: m.emojis = E }); }
      if (what < 5) put(d, m, { [k]: L }); }
    else if (what < 8) d.open(rnd(5) > 0); else if (what === 8 && m) d.close(m); else if (what === 9) send(d); else if (what === 10) get(d); else if (what === 11 && !d.timers.size) { await d.saved.queue; d.maps = []; d.start(); }
    if (moves && rnd(12) === 0) { d.state.dir = rnd(2) ? "F" : "G"; d.dirty = true; if (rnd(2)) void d.saved.sync(); }
    if (rnd(3) === 0) await d.due(); else if (rnd(2)) await null; }
  // all quiet, every device online with a map open: they settle on the latest change of everything
  for (const d of D) { if (moves) { d.state.dir = "G"; d.dirty = true; } d.slow = 0; if (d.files.F && d.files.F.text === '{"vi') delete d.files.F; d.open(); await d.due(); d.open(); await d.due(); }
  const quiet = async () => { let round = 0, before = ""; for (;; round++) { assert.ok(round < 40, `seed ${seed}: never settles`); for (const d of D) { send(d); await d.due(); } for (const d of D) { get(d); await d.due(); }
    const now = json([cloud, D.map(d => [d.state, d.files])]); if (now === before) break; before = now; } };
  await quiet();
  // the folders are one collection now: what's deleted from it goes everywhere, though a device comes back with its copy from before
  if (moves) { const old = clone(D[1].state), m = D[0].maps[0], n = m.views[0]; if (n) { tick(); m.views.shift(); put(D[0], m, { views: m.views }); truth["views" + n.name] = null; await quiet(); D[1].data(old); D[1].dirty = true; await quiet(); for (const d of D) assert.ok(!d.saved.get().views.some(x => x.name === n.name), `seed ${seed}: ${n.name} came back`); } }
  for (const d of D) { const g = d.saved.get(), at = { ...Object.fromEntries(["views", "tours", "groups"].flatMap(k => g[k].map(x => [k + x.name, bare(k, x)]))), ...Object.fromEntries(Object.entries(g.emojis).map(([n, x]) => ["e" + n, json(x)])) };
    assert.ok(g.views.every(x => !x.group || g.groups.some(y => y.name === x.group)), `seed ${seed}: a group that's gone`); for (const [n, x] of Object.entries(truth)) if (x || !moves) assert.equal(at[n] || null, x, `seed ${seed} (${carries}): ${n}`); assert.deepEqual(g, D[0].saved.get(), `seed ${seed}: devices differ`); for (const m of d.maps) assert.deepEqual({ views: m.views, tours: m.tours, groups: m.groups, emojis: m.emojis }, { views: g.views, tours: g.tours, groups: g.groups, emojis: g.emojis }, `seed ${seed}: a map differs`);
    const { text } = d.files[moves ? "G" : "F"] || { text: "{}" }; assert.deepEqual(copyOf(JSON.parse(text)).views, g.views, `seed ${seed}: the file differs`); }
}
console.log(`saved views: all ok (${seeds} random runs, ${ops} steps)`);

// Merging the views file when another device, or another open map, wrote it too. Run: node test/saved-views.mjs
import assert from "node:assert/strict";
import { mergeSaved } from "../src/savedviews.js";
const v = (name, mode = "time") => ({ name, mode }), f = (views, more = {}) => ({ groups: [], views, tours: [], emojis: {}, ...more }), names = o => o.views.map(x => x.name + ":" + x.mode).join(" ");
const m = (base, mine, theirs) => mergeSaved(base && f(base), f(mine), f(theirs));

// no base: theirs stands, mine's extras are added and written back
let r = m(null, [v("A"), v("B", "ace")], [v("B"), v("C")]); assert.equal(names(r), "B:time C:time A:time"); assert.equal(r.more, true);
r = m(null, [v("A")], [v("A")]); assert.equal(r.more, false);
// only theirs changed: added, edited and deleted, nothing to write
r = m([v("A"), v("B")], [v("A"), v("B")], [v("A", "ace"), v("C")]); assert.equal(names(r), "A:ace C:time"); assert.equal(r.more, false);
// only mine changed
r = m([v("A"), v("B")], [v("A", "ace"), v("C")], [v("A"), v("B")]); assert.equal(names(r), "A:ace C:time"); assert.equal(r.more, true);
// both added, both edited (mine stands), deleted here but edited there (kept), edited here but deleted there (kept)
r = m([v("A"), v("D"), v("E")], [v("A", "mine"), v("E", "mine"), v("X")], [v("A", "theirs"), v("D", "theirs"), v("Y")]); assert.equal(names(r), "A:mine D:theirs Y:time E:mine X:time");
// their order stands when nothing changed here
assert.equal(names(m([v("A"), v("B")], [v("A"), v("B")], [v("B"), v("A")])), "B:time A:time");
// …and mine does when only mine moved, with theirs added in place; if both moved, theirs
r = m([v("A"), v("B"), v("C")], [v("C"), v("A"), v("B"), v("X")], [v("New"), v("A"), v("Y"), v("B"), v("C")]); assert.equal(names(r), "New:time C:time A:time Y:time B:time X:time"); assert.equal(r.more, true);
assert.equal(names(m([v("A"), v("B"), v("C")], [v("B"), v("A"), v("C")], [v("C"), v("A"), v("B")])), "C:time A:time B:time");
r = m([v("A"), v("B")], [v("A"), v("B")], [v("X"), v("A"), v("Y"), v("Z"), v("B")]); assert.equal(names(r), "X:time A:time Y:time Z:time B:time"); assert.equal(r.more, false);
// emojis: the same rules by folder, and a file from before it held them leaves them alone
const e = (base, mine, theirs) => mergeSaved(base === null ? null : f([], { emojis: base }), f([], { emojis: mine }), f([], { emojis: theirs }));
assert.deepEqual(e(null, { P: "🚀", A: "🌱" }, { A: "🌿" }).emojis, { A: "🌿", P: "🚀" }); assert.deepEqual(e(null, { P: "🚀" }, {}).emojis, { P: "🚀" });
assert.deepEqual(e({ P: "🚀" }, { P: "🚀" }, {}).emojis, {}); assert.deepEqual(e({ P: "🚀" }, {}, { P: "🚀" }).emojis, {});
r = e(null, { P: "🚀" }, undefined); assert.deepEqual(r.emojis, { P: "🚀" }); assert.equal(r.more, true);
// groups and tours follow along; a list the file doesn't have is left alone
r = mergeSaved(null, f([], { groups: [{ name: "Mine" }], tours: [{ name: "T" }] }), { views: [], groups: [{ name: "Theirs" }] }); assert.deepEqual([r.groups.map(x => x.name), r.tours.map(x => x.name)], [["Theirs", "Mine"], ["T"]]);
// a group only this map has gets written, even when nothing else differs
r = mergeSaved(null, f([], { groups: [{ name: "Mine", open: false }] }), f([])); assert.equal(r.more, true); assert.deepEqual(r.groups, [{ name: "Mine", open: false }]);
// a base that only holds emojis (a map opening) says nothing about the rest: theirs stands there, and an emoji changed here since stays
r = mergeSaved({ emojis: { P: "🚀", Q: "🌙" } }, f([v("A", "mine"), v("B")], { emojis: { P: "🚀", Q: "🌊", N: "💡" } }), f([v("A", "theirs")], { emojis: { Q: "🌙", R: "📚" } }));
assert.equal(names(r), "A:theirs B:time"); assert.deepEqual(r.emojis, { Q: "🌊", R: "📚", N: "💡" });
console.log("saved views: all ok");

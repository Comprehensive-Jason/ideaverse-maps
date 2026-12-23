// Folder colors (Settings → Folder colors): "folder: color" lines, read forgivingly. Run: node test/folder-colors.mjs
import assert from "node:assert/strict";
import { folderColorMap } from "../src/scan.js";

const m = folderColorMap(["2 - 📌Areas: #3F7FD0", "3 - 📖Resources:2f9f78", "  Inbox :  #abc ", "Bad: not a color", "no colon", "", "Projects/Sub: #112233", "Zettel: #12345"]);
// keys in lower case, colors as lower-case #rrggbb, with or without # and 3-digit shorthand
assert.equal(m.get("2 - 📌areas"), "#3f7fd0");
assert.equal(m.get("3 - 📖resources"), "#2f9f78");
assert.equal(m.get("inbox"), "#aabbcc");
// bad colors, lines without a color, and blanks are skipped; only the top folder of a path counts
assert.equal(m.has("bad"), false);
assert.equal(m.has("zettel"), false);
assert.equal(m.get("projects"), "#112233");
assert.equal(m.size, 4);
assert.equal(folderColorMap(undefined).size, 0);

console.log("folder colors: ok");

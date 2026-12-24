import { PluginSettingTab, Setting, TFolder, debounce, normalizePath } from "obsidian";
import { DEFAULTS, dateKeys, folderColorMap, isTag, statusSet } from "./scan.js";
import { BaseQ } from "./baseq.js";
import { FieldSuggest, VaultNames, notIn } from "./suggest.js";

const list = v => String(v || "").split(/[\n,]/).map(s => s.trim()).filter(Boolean).map(s => isTag(s) ? s.replace(/\/+$/, "") : normalizePath(s)).filter(s => s && s !== "/");   // folders, and #tags kept as written
const one = v => { const s = String(v || "").trim(), f = s ? normalizePath(s) : ""; return f === "/" ? "" : f; };   // one folder, its name kept whole (commas too)
const words = v => v.split(",").map(x => x.trim()).filter(Boolean);
const LINES = /[\n,]/, COMMAS = /,/;

/** Sensible first-run settings, read from the vault's folders and note names. */
export function detectDefaults(app) {
  const folders = app.vault.getAllLoadedFiles().filter(f => f instanceof TFolder && f.path !== "/");
  const names = new Set(app.vault.getMarkdownFiles().map(f => f.basename.toLowerCase()));
  return {
    homeNotes: ["Home", "Home Base", "Home Pro"].filter(h => names.has(h.toLowerCase())),
    mapFolders: folders.filter(f => f.name.toLowerCase() === "maps").map(f => f.path),
  };
}

export class MapsSettingTab extends PluginSettingTab {
  constructor(app, plugin) { super(app, plugin); this.plugin = plugin; }

  display() {
    const { containerEl } = this, p = this.plugin, s = p.settings;
    containerEl.empty();
    const save = async () => { await p.saveSettings(); p.setDirty(); p.graph = null; };
    const has = new VaultNames(this.app);
    // a line under a field naming what it holds that isn't in the vault
    const warn = (st, text) => { let el = st.descEl.querySelector(".ivm-miss"); if (!el) el = st.descEl.createDiv({ cls: "ivm-miss mod-warning" }); el.setText(text); };
    const missing = l => l.length ? `Not found in this vault: ${l.join(", ")}` : "";
    // a field that offers choices() as you type (one per entry when it holds a list split by sep), saves with set(text), and shows what check() says is wrong
    const field = (st, { area, hint, value, set, choices, sep, check }) => { const change = async v => { const w = set(v); warn(st, check()); await w; };
      st[area ? "addTextArea" : "addText"](c => { c.setPlaceholder(hint).setValue(value).onChange(change); new FieldSuggest(this.app, c.inputEl, choices, v => { void change(v); }, sep); });
      warn(st, check()); return st; };
    const row = (name, desc) => new Setting(containerEl).setName(name).setDesc(desc);
    const set = (key, read, then = save) => v => { s[key] = read(v); return then(); }, keep = () => p.saveSettings();
    // folders and #tags (a tag counts if it or a tag nested under it is used)
    const places = () => [...has.folders(), ...(has.tags() || [])];
    const lost = l => { const tags = has.tags(); return [...notIn(l.filter(v => !isTag(v)), has.folders()), ...(tags ? notIn(l.filter(isTag), tags) : [])]; };
    const folderList = (name, desc, key, exact) => field(row(name, desc), { area: true, hint: "Folder/path or #tag, one per line", value: (s[key] || []).join("\n"), set: set(key, list), choices: places, sep: LINES,
      check: () => { const l = s[key] || [], all = exact ? new Set(has.folders()) : null; return missing(all ? l.filter(v => isTag(v) ? lost([v]).length : !all.has(v)) : lost(l)); } });
    const folderOne = (name, desc, key) => field(row(name, desc), { hint: "Folder/path", value: s[key] || "", set: set(key, one), choices: () => has.folders(), check: () => missing(s[key] ? notIn([s[key]], has.folders()) : []) });
    // property names, split by commas; the names the plugin starts with don't count as missing
    const props = (name, desc, key, def, { hint, now, then, numbers } = {}) => field(row(name, desc), { hint: hint || def.join(", "), value: (now || (s[key] && s[key].length ? s[key] : def)).join(", "),
      set: set(key, v => { const l = words(v); return l.length ? l : def; }, then), choices: () => has.props(numbers), sep: COMMAS, check: () => missing(notIn(s[key] || [], [...has.props(), ...def, ...(DEFAULTS[key] || [])])) });
    const fileOne = (name, desc, key, hint, ...ext) => field(row(name, desc), { hint, value: s[key] || "", set: set(key, one, keep), choices: () => has.files(...ext), check: () => missing(s[key] && !has.isFile(s[key]) ? [s[key]] : []) });

    new Setting(containerEl).setName("Rescan").setDesc("Changes here take effect on the next scan. The map also offers a rescan when notes change.")
      .addButton(b => b.setButtonText("Rescan now").setCta().onClick(() => { void p.rescan(); }));

    new Setting(containerEl).setName("What's on the map").setHeading();
    folderList("Leave out", "Folders or #tags left off the map entirely (templates, system folders).", "exclude");
    field(row("Main folders", "The folders the maps group your notes by, one per line, in the order you want them. A folder deeper in, like Areas/Health, becomes a group of its own. Top folders you don't list follow these, and the Hidden until picked folder keeps its own switch. Empty: your top folders, as they are."), { area: true, hint: "Folder/path, one per line", value: (s.mainFolders || []).join("\n"), set: set("mainFolders", list), choices: () => has.folders(), sep: LINES,
      check: () => missing(notIn(s.mainFolders || [], has.folders())) });
    folderOne("Archive folder", "An old archive shown as its own layer. Its links never lift notes outside it.", "archive");
    folderOne("Hidden until picked", "A folder that's on the map but switched off by default, and never scored against the rest (for example, imported learning packs).", "packs");
    folderList("Big maps only", "Private folders or #tags: only their maps (Level 3 and up) appear.", "privateFolders");

    props("Date property", "The property that says when a note was made, in any capitalization (created, Created, CREATED). The first one a note has wins; the list starts with the common names (created, createdAt, date created… and date last), and you can add your own or reorder them. Reads 2024-05-01, [[2024-05-01]], 2024-05-01T09:30, May 1, 2024 and more; a month or year alone (2024-05, 2024) counts as its first day. Rescan after changing.", "dateProps", ["created"], { hint: "created, createdAt, date created", now: dateKeys(s), then: keep });

    new Setting(containerEl).setName("Dates from files").setDesc("A note with no date property and no date in its name is placed by when its file was made. File dates change when notes are copied, synced, restored or checked out with git; if that's your vault, turn this off and list your own date property above instead.")
      .addToggle(t => t.setValue(s.fileDates !== false).onChange(async v => { s.fileDates = v; await save(); }));

    new Setting(containerEl).setName("Markdown links").setDesc("Also count markdown-style links to notes, [text](folder/Note.md), the kind some tools write. Off by default: most vaults link with [[wikilinks]].")
      .addToggle(t => t.setValue(!!s.mdLinks).onChange(async v => { s.mdLinks = v; await save(); }));

    new Setting(containerEl).setName("Opening notes").setHeading();
    new Setting(containerEl).setName("New tab").setDesc("Where Ctrl-click (⌘-click on a Mac) and middle-click on a note open it. It opens in the background when “Always focus new tabs” is off in the editor settings.")
      .addDropdown(d => d.addOptions({ left: "Left sidebar, top", "left-bottom": "Left sidebar, bottom", right: "Right sidebar, top", "right-bottom": "Right sidebar, bottom", main: "Main window" })
        .setValue(s.newTabWhere || "left").onChange(async v => { s.newTabWhere = v; await p.saveSettings(); }));

    new Setting(containerEl).setName("Tags").setHeading();
    { const remount = debounce(() => { if (p.remountMaps) p.remountMaps(); }, 1000, true);
      field(row("Status tags", "The last part of a nested tag that marks a status, like 🟥 or done. When Treemap, Bookshelf or Chord show nested tags, #input/video/🟥 then groups with #input/video instead of getting its own box. One per line; a # is optional."), { area: true, hint: "🟥\n🟨\n🟩", value: (s.statusTags || []).join("\n"),
        set: set("statusTags", v => v.split(LINES).map(x => x.trim()).filter(Boolean), async () => { await p.saveSettings(); remount(); }), choices: () => has.tagEnds(), sep: LINES,
        check: () => missing(has.tags() ? (s.statusTags || []).filter(v => notIn([...statusSet([v])], has.tagEnds()).length) : []) }); }

    new Setting(containerEl).setName("Colors").setHeading();
    new Setting(containerEl).setName("Color notes by").setDesc("On the maps that color notes (Treemap, Mosaic, Bookshelf, and Skyline), each note takes its top folder's color, or the color of the first graph view color group it matches, so the two views agree. Groups using tag: and path: searches count; notes no group matches keep their folder's color, and archived notes stay gray. Chord and Tesla stay by folder, since their arcs and wedges are folders. Changes in graph view show up here on their own.")
      .addDropdown(d => d.addOption("folder", "Folder").addOption("graph", "Graph view groups").setValue(s.colorBy === "graph" ? "graph" : "folder")
        .onChange(async v => { s.colorBy = v; await p.saveSettings(); p.recolorMaps(); }));
    { const remount = debounce(() => { if (p.remountMaps) p.remountMaps(); }, 1000, true);
      field(row("Folder colors", "Your own color for a top folder on the maps that color notes by folder (Treemap, Mosaic, Bookshelf, Chord, Tesla). One per line, folder then color: 2 - Areas: #3f7fd0. Folders you leave out take the next color from the built-in list."), { area: true, hint: "Projects: #d0503f\nAreas: #2f9f78", value: (s.folderColors || []).join("\n"),
        set: set("folderColors", v => v.split("\n").map(x => x.trim()).filter(Boolean), async () => { await p.saveSettings(); remount(); }), choices: () => has.topFolders().map(f => f + ": "), sep: /\n/,
        check: () => { const l = s.folderColors || [], bad = l.filter(v => !folderColorMap([v]).size); return [missing(notIn(l.filter(v => !bad.includes(v)).map(v => v.slice(0, v.lastIndexOf(":")).split("/")[0].trim()), has.topFolders())), bad.length ? `Not a folder and a color: ${bad.join(", ")}` : ""].filter(Boolean).join(". "); } }); }

    new Setting(containerEl).setName("Emoji labels").setHeading();
    const cols = async () => { const f = s.emojiBase ? null : this.app.vault.getFiles().find(x => x.extension === "base" && x.basename.toLowerCase() === "recents"), path = s.emojiBase || (f ? f.path : "");   // the base the map will read
      return path ? await (p.baseQ || (p.baseQ = new BaseQ(this.app))).columns(path) : null; };
    field(row("Base", "A base with a column of emojis per note (a formula that picks one by folder, say). Linear Calendar can show them beside the dots. Empty: a base called Recents, if there is one."), { hint: "Atlas/Bases/Recents.base", value: s.emojiBase || "", choices: () => has.files("base"),
      set: set("emojiBase", v => v.trim(), () => { void checkCol(); return keep(); }), check: () => missing(s.emojiBase && !has.isFile(s.emojiBase) ? [s.emojiBase] : []) });
    const colSt = row("Column", "The column to read, like formula.✨ or a property name. Empty: the first column of the base's first view.");
    // a plain name may be any property, in the base or not; only a formula. (or file. or note.) name can be known to be wrong
    const checkCol = async () => { const all = await cols(), c = s.emojiCol || ""; warn(colSt, all && /^(formula|file|note)\./.test(c) && !all.includes(c) ? `Not a column the maps can read in this base: ${c}` : ""); };
    field(colSt, { hint: "formula.✨", value: s.emojiCol || "", choices: cols, set: set("emojiCol", v => v.trim(), keep), check: () => { void checkCol(); return ""; } });

    new Setting(containerEl).setName("Property names").setHeading();
    // the names this vault uses for up, related, collections and rank (any capitalization; a note may use any name in a list)
    props("Up", "The property that links a note up to its parent maps. Comma-separated if your notes use more than one name. Rescan after changing.", "upProps", ["up"]);
    props("Related", "The property that links a note sideways to related notes.", "relatedProps", ["related"]);
    props("Collections", "The property that lists the collections a note belongs to (for example collections, or collection). Map collections below read it.", "collectionProps", ["collections"]);
    props("Rank", "A number property that ranks notes (the first name a note has wins).", "rankProps", ["rank"], { numbers: true });

    field(row("Properties to plot", "Number properties offered under By → More… (comma-separated), for example year, rating, pages. Each becomes an axis: notes line up left to right by its value. Rescan after changing."), { hint: "year, rating", value: (s.axisProps || ["year"]).join(", "), set: set("axisProps", words, keep), choices: () => has.props(true), sep: COMMAS,
      check: () => missing(notIn(s.axisProps || [], [...has.props(), ...DEFAULTS.axisProps])) });

    new Setting(containerEl).setName("Sensemakers").setHeading();
    // the folders or #tags that play each role; Efforts, Atlas/Sources, Calendar and + count without being listed (folders here match capitals and all)
    folderList("Projects", "Notes you're making something with: they lean toward Expression. A #tag takes in every note carrying it, or a tag nested under it.", "senseProjects", true);
    folderList("Sources", "Highlights, clippings and notes on what you read or watched: Reflection, and a little Top-down.", "senseSources", true);
    folderList("Daily notes", "Daily notes and journals: Reflection, and strongly Bottom-up.", "senseDaily", true);
    folderList("Inbox", "Fleeting notes and captures still waiting to be processed: a little Bottom-up.", "senseInbox", true);

    new Setting(containerEl).setName("PKM Planet").setHeading();
    fileOne("Map image", "A full-size PKM Planet image in your vault (PNG, JPG or WebP). Left empty, the map uses the smaller image built into the plugin.", "planetImage", "Folder/PKM Planet.png", "png", "jpg", "jpeg", "webp");
    fileOne("Creator's Continent image", "The far side of the PKM Planet globe: a full-size Creator's Continent image in your vault (PNG, JPG or WebP). Left empty, the globe uses the smaller image built into the plugin.", "creatorImage", "Folder/Creator's Continent.png", "png", "jpg", "jpeg", "webp");

    new Setting(containerEl).setName("Show the way home").setHeading();
    // filled in with the note it heads for now, so it's clear what goes here
    const wayNow = s.wayHome || (s.homeNotes || []).find(h => !isTag(h)) || "Home";
    field(row("Default note", "The note Display → Show the way home heads for, unless you pick another on the map. A note name (or its path). Left empty, it's your first home note."), { hint: "Home", value: wayNow, set: set("wayHome", v => v.trim(), keep), choices: () => has.notes(),
      check: () => { const w = (s.wayHome || "").replace(/\.md$/i, ""); return missing(w && notIn([w], [...has.noteNames(), ...has.files("md").map(f => f.replace(/\.md$/i, ""))]).length ? [s.wayHome] : []); } });

    new Setting(containerEl).setName("Saved views and tours").setHeading();
    field(row("Folder", "The folder that keeps your saved views and tours (one JSON file, updated as you save). Left empty, the map asks before your first save. Use / for the vault root."), { hint: "Folder/path", value: s.viewsFolder || "", set: set("viewsFolder", v => v.trim() === "/" ? "/" : one(v), keep), choices: () => ["/", ...has.folders()],
      check: () => s.viewsFolder && s.viewsFolder !== "/" && notIn([s.viewsFolder], has.folders()).length ? `Not found in this vault: ${s.viewsFolder}. Your next save makes it.` : "" });

    new Setting(containerEl).setName("Idea Emergence levels").setHeading();
    field(row("Home notes", "Always Level 5. Note names or #tags, one per line."), { area: true, hint: "Home", value: (s.homeNotes || []).join("\n"), set: set("homeNotes", list), sep: LINES,
      choices: () => [...has.noteNames(), ...(has.tags() || [])], check: () => { const l = s.homeNotes || []; return missing([...notIn(l.filter(v => !isTag(v)), has.noteNames()), ...lost(l.filter(isTag))]); } });
    folderList("Map folders and tags", "Every note in these folders, or tagged with one of these #tags (or a tag nested under it, #map/draft), counts as a map (Level 3 or higher). Notes with MOC in the title, or made mostly of links, count too.", "mapFolders");
    const colls = () => has.linkedFrom(s.collectionProps && s.collectionProps.length ? s.collectionProps : ["collections"]);
    field(row("Map collections", "Notes listed in these collections (the collections property) count as maps."), { hint: "Maps, Views", value: (s.mapCollections || []).join(", "), set: set("mapCollections", list), choices: colls, sep: COMMAS,
      check: () => missing(notIn(s.mapCollections || [], [...colls(), ...DEFAULTS.mapCollections])) });
    new Setting(containerEl).setName("Tell maps from busy notes").setDesc("Draw notes that reached Level 3 or higher by their links alone pale, with a colored edge, so the notes you named as maps (by folder, MOC in the title, or a map collection) and home notes stand out. Notes that count as maps only because they are mostly links are drawn pale too. The Filter panel's MOCs list then shows only those.")
      .addToggle(t => t.setValue(!!s.markEarned).onChange(async v => { s.markEarned = v; await save(); }));
    new Setting(containerEl).setName("Level 5 seats").setDesc("How many top-scoring notes join the home notes at Level 5. 0 scales with the size of the vault.").addText(t => t
      .setPlaceholder("0").setValue(String(s.l5Top || 0)).onChange(async v => { const n = parseInt(v, 10); s.l5Top = isFinite(n) && n > 0 ? n : 0; await save(); }));
  }
}

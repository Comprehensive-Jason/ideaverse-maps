import { ExtraButtonComponent, Notice, PluginSettingTab, Setting, SliderComponent, TFolder, TextComponent, debounce, getAllTags, normalizePath } from "obsidian";
import { DEFAULTS, colorPreview, dateKeys, folderColorMap, isTag, quickNodes, statusSet } from "./scan.js";
import { BaseQ } from "./baseq.js";
import { LEAN_MAX, SENSE_DEFAULTS, leanName, readSense, suggestLean } from "./sense.js";
import { FieldSuggest, VaultNames, notIn } from "./suggest.js";

const list = v => String(v || "").split(/[\n,]/).map(s => s.trim()).filter(Boolean).map(s => isTag(s) ? s.replace(/\/+$/, "") : normalizePath(s)).filter(s => s && s !== "/");   // folders, and #tags kept as written
const one = v => { const s = String(v || "").trim(), f = s ? normalizePath(s) : ""; return f === "/" ? "" : f; };   // one folder, its name kept whole (commas too)
const words = v => v.split(",").map(x => x.trim()).filter(Boolean);
const place = v => isTag(v.trim()) ? v.trim().replace(/\/+$/, "") : one(v);   // one #tag or folder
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

  /** Stop redrawing the color preview when graph view saves its groups. */
  unwatch() { if (this.onGroups) this.plugin.recolor.delete(this.onGroups); this.onGroups = null; }
  hide() { this.unwatch(); super.hide(); }

  display() {
    const { containerEl } = this, p = this.plugin, s = p.settings;
    containerEl.empty();
    let preview = () => {};   // Color notes by: redraws its preview
    const save = async () => { await p.saveSettings(); p.setDirty(); p.graph = null; preview(); };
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
    { const st = new Setting(containerEl).setName("Color notes by"), line = (el, bold, text) => { const d = el.createDiv(); if (bold) d.createEl("b", { text: bold + " " }); d.appendText(text); return d; };
      st.descEl.addClass("ivm-steps");
      line(st.descEl, "", "Where notes get their colors on Treemap, Mosaic, Bookshelf, and Skyline.");
      line(st.descEl, "Folder:", "each note takes its folder's color. Set those in Folder colors, below.");
      line(st.descEl, "Graph view groups:", "each note takes the color it has in Obsidian's own graph view. Notes in no group keep their folder's color, and archived notes stay gray.");
      line(st.descEl, "To add or change groups:", "open Obsidian's graph view, click the gear at its top right, then Groups → New group. Type a search, like tag:#project or path:Areas, and pick a color. A note in several groups takes the first one's color. The maps can read tag: and path: searches, alone or joined by OR.");
      line(st.descEl, "", "This changes colors only. To change which folders the maps group notes by, use Main folders, above. Chord and Tesla don't use graph view groups.");
      const now = st.descEl.createDiv({ cls: "ivm-cprev" });   // a preview: the groups and colors the maps will use, as they are now
      const chips = (name, list) => { if (!list.length) return; const d = line(now, name, ""); for (const x of list) { const c = d.createSpan({ cls: "ivm-gg" }); c.createEl("i").setCssProps({ "--gg": x.hex }); c.appendText(x.label); } };
      preview = () => { const byG = s.colorBy === "graph", g = p.graphGroups || { groups: [], skipped: [], match: () => -1 }, mc = this.app.metadataCache;
        const q = p.graph ? { nodes: p.graph.nodes, main: p.graph.settings.main_folders }   // the last scan, or the vault's paths and tags while there's none with these settings
          : quickNodes(this.app.vault.getFiles().filter(f => f.extension === "md" || f.extension === "txt").map(f => { const c = mc.getFileCache(f); return { path: f.path, tags: (c && getAllTags(c) || []).map(t => t.replace(/^#/, "")) }; }), s);
        const r = colorPreview(q.nodes, q.main, s.folderColors, byG ? g : null); now.empty();
        if (byG && !r.groups.length) line(now, "", "No graph view groups to use yet, so every note takes its folder's color.").addClass("mod-warning");
        chips("Graph view groups, first match wins:", r.groups); chips(r.groups.length ? "Notes in no group, by folder:" : "Folders:", r.folders);
        if (byG && g.skipped.length) line(now, "", `Skipped, because the maps can't read these searches: ${g.skipped.join("; ")}`).addClass("mod-warning"); };
      this.unwatch(); this.onGroups = preview; p.recolor.add(preview);   // graph view saved its groups: show them right away
      st.addDropdown(d => d.addOption("folder", "Folder").addOption("graph", "Graph view groups").setValue(s.colorBy === "graph" ? "graph" : "folder")
        .onChange(async v => { s.colorBy = v; await p.saveSettings(); p.recolorMaps(); }));
      preview(); }
    { const remount = debounce(() => { if (p.remountMaps) p.remountMaps(); }, 1000, true), st = row("Folder colors", "Your own color for a folder on the maps that color notes by folder (Treemap, Mosaic, Bookshelf, Chord, Tesla). One per line, folder then color: 2 - Areas: #3f7fd0. It can be a top folder, or one deeper in that you listed in Main folders, by its whole path: 2 - Areas/Health: #d0503f. Folders you leave out take the next color from the built-in list.");
      const deep = () => (s.mainFolders || []).filter(f => f.includes("/"));   // only top folders and main folders are groups, so only they have a color
      const check = () => { const l = s.folderColors || [], bad = l.filter(v => !folderColorMap([v]).size), names = l.filter(v => !bad.includes(v)).map(v => v.slice(0, v.lastIndexOf(":")).trim().replace(/^\/+|\/+$/g, "").trim());
        const gone = notIn(names, has.folders()), idle = notIn(names, [...gone, ...has.topFolders(), ...deep()]);
        return [missing(gone), idle.length ? `Not a top folder or in Main folders, so its color isn't used: ${idle.join(", ")}` : "", bad.length ? `Not a folder and a color: ${bad.join(", ")}` : ""].filter(Boolean).join(". "); };
      field(st, { area: true, hint: "Projects: #d0503f\nAreas: #2f9f78", value: (s.folderColors || []).join("\n"), choices: () => [...has.topFolders(), ...deep()].map(f => f + ": "), sep: /\n/, check,
        set: set("folderColors", v => v.split("\n").map(x => x.trim()).filter(Boolean), async () => { preview(); await p.saveSettings(); remount(); }) });
      const chips = preview; preview = () => { chips(); warn(st, check()); }; }   // Main folders changed: this list may read differently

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
    this.sensemakers(containerEl, { has, lost, missing });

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

  /** Settings → Sensemakers: a row per tag or folder with a slider each way, and how strongly each kind of clue counts. An open map follows the sliders. */
  sensemakers(containerEl, { has, lost, missing }) {
    const p = this.plugin, s = p.settings, { lean, ...strength } = readSense(s);
    const keep = debounce(() => { void p.saveSettings(); }, 400, true), show = debounce(() => p.resenseMaps(), 60, false), changed = () => { keep(); show(); };
    const slider = (el, label, [lo, hi, step], value, set) => { const c = new SliderComponent(el).setLimits(lo, hi, step).setValue(value).setDynamicTooltip(); c.sliderEl.setAttr("aria-label", label);
      c.sliderEl.addEventListener("input", () => set(c.getValue())); c.onChange(set); return c; };   // input: while it's dragged, on every Obsidian version

    const intro = new Setting(containerEl).setName("Where each kind of note leans"), say = text => intro.descEl.createDiv({ text }); intro.descEl.addClass("ivm-steps");
    say("Give a #tag or folder a row and drag its sliders. An open Sensemakers map moves as you do; no rescan needed.");
    say("A note takes the first row that covers it, so move the more important rows up. A nested tag or folder beats the one above it. Notes no row covers go by the ACE folders, collections and maps.");
    const list = containerEl.createDiv({ cls: "ivm-leans" });
    const store = () => { s.senseLean = lean; changed(); };
    const draw = focus => { list.empty(); lean.forEach((r, i) => {
      const el = list.createDiv({ cls: "ivm-lean" }), top = el.createDiv({ cls: "ivm-lean-top" }), name = new TextComponent(top).setPlaceholder("#tag or Folder/path").setValue(r.on), miss = createDiv({ cls: "ivm-miss mod-warning" });
      const spot = top.createSpan({ cls: "ivm-lean-q" }), sync = () => spot.setText(leanName(r)), check = () => { const gone = r.on && (isTag(r.on) ? lost([r.on]).length : !has.folders().includes(r.on)); miss.setText(gone ? missing([r.on]) : ""); };
      const on = v => { r.on = place(v); check(); store(); }; name.onChange(on); name.inputEl.setAttr("aria-label", "Tag or folder"); new FieldSuggest(this.app, name.inputEl, () => [...(has.tags() || []), ...has.folders()], on);
      const btn = (icon, tip, act) => new ExtraButtonComponent(top).setIcon(icon).setTooltip(tip).onClick(act);
      btn("arrow-up", "Move up", () => { if (i) { lean.splice(i - 1, 0, ...lean.splice(i, 1)); draw(); store(); } }).setDisabled(!i);
      btn("trash-2", "Remove", () => { lean.splice(i, 1); draw(); store(); });
      for (const [k, lo, hi] of [["x", "Reflection", "Expression"], ["y", "Bottom-up", "Top-down"]]) { const line = el.createDiv({ cls: "ivm-lean-ax" }); line.createSpan({ text: lo });
        slider(line, `${lo} to ${hi}`, [-LEAN_MAX, LEAN_MAX, 1], r[k], v => { if (r[k] === v) return; r[k] = v; sync(); store(); }); line.createSpan({ text: hi }); }
      el.append(miss); sync(); check(); if (focus === i) name.inputEl.focus(); }); };
    draw();
    new Setting(containerEl).setDesc("Suggest rows adds one for each common kind of note your tags or top folders name, like zettels, maps, projects and sources, and leaves your own rows as they are.")
      .addButton(b => b.setButtonText("Add a row").onClick(() => { lean.push({ on: "", x: 0, y: 0 }); draw(lean.length - 1); store(); }))
      .addButton(b => b.setButtonText("Suggest rows").setCta().onClick(() => { const next = suggestLean(lean, has.tags() || [], has.topFolders()), more = next.length - lean.length;
        new Notice(more ? `Added ${more} row${more === 1 ? "" : "s"}` : "No other common kinds of notes found in your tags or top folders"); if (more) { lean.splice(0, lean.length, ...next); draw(); store(); } }));

    const pct = v => Math.round(v * 100) + "%", strong = (name, desc, key, now, hi) => { const st = new Setting(containerEl).setName(name).setDesc(desc), val = st.controlEl.createSpan({ cls: "ivm-pct", text: pct(now) });
      const set = v => { val.setText(pct(v / 100)); if (s[key] === v / 100) return; s[key] = v / 100; changed(); }, c = slider(st.controlEl, name, [0, hi, 5], now * 100, set);
      st.addExtraButton(b => b.setIcon("rotate-ccw").setTooltip(`Back to ${pct(SENSE_DEFAULTS[key])}`).onClick(() => { c.setValue(SENSE_DEFAULTS[key] * 100); set(SENSE_DEFAULTS[key] * 100); })); };
    strong("How it's written", "How much a note's own clues move it from its row: headings, lists and links (against your usual note), checkboxes, dates, questions, first-person writing. 0% goes by your rows alone.", "senseWriting", strength.writing, 200);
    strong("Pull toward linked notes", "How far each note is drawn toward the notes it's linked with. It gives a note with few clues of its own a place.", "sensePull", strength.pull, 100);
    strong("Even spacing", "Spreads crowded notes apart by how they rank against your other notes. No note changes sides. At 0%, distance from the center shows only how strong a note's clues are.", "senseSpread", strength.spread, 100);
  }
}

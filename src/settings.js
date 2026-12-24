import { AbstractInputSuggest, PluginSettingTab, Setting, TFile, TFolder, debounce, getAllTags, normalizePath, prepareFuzzySearch, renderResults, sortSearchResults } from "obsidian";
import { DEFAULTS, colorPreview, dateKeys, isTag, quickNodes } from "./scan.js";
import { BaseQ } from "./baseq.js";

const list = v => String(v || "").split(/[\n,]/).map(s => s.trim()).filter(Boolean).map(s => isTag(s) ? s.replace(/\/+$/, "") : normalizePath(s)).filter(s => s && s !== "/");   // folders, and #tags kept as written

/** Sensible first-run settings, read from the vault's folders and note names. */
export function detectDefaults(app) {
  const folders = app.vault.getAllLoadedFiles().filter(f => f instanceof TFolder && f.path !== "/");
  const names = new Set(app.vault.getMarkdownFiles().map(f => f.basename.toLowerCase()));
  return {
    homeNotes: ["Home", "Home Base", "Home Pro"].filter(h => names.has(h.toLowerCase())),
    mapFolders: folders.filter(f => f.name.toLowerCase() === "maps").map(f => f.path),
  };
}

/** Choices offered under a text field as you type. choices() gives them all; pick(text) hears the one chosen. */
class FieldSuggest extends AbstractInputSuggest {
  constructor(app, inputEl, choices, pick) { super(app, inputEl); this.choices = choices; this.onSelect(x => { this.setValue(x.text); this.close(); pick(x.text); }); }
  async getSuggestions(q) { q = q.trim(); const all = await this.choices() || [];
    if (!q || all.includes(q)) return all.map(text => ({ text, match: { score: 0, matches: [] } }));   // empty, or one already picked: offer them all
    const find = prepareFuzzySearch(q), out = all.map(text => ({ text, match: find(text) })).filter(x => x.match); sortSearchResults(out); return out; }
  renderSuggestion(x, el) { renderResults(el, x.text, x.match); }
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
    // a line under folder fields naming any folder or #tag that isn't in the vault (capitals don't matter; a tag counts if it or a tag nested under it is used)
    const folders = new Set(this.app.vault.getAllLoadedFiles().filter(f => f instanceof TFolder).map(f => f.path.toLowerCase()));
    let tags = null; const tagUsed = v => { const mc = this.app.metadataCache;   // getTags isn't in the public API: without it, take the tag as found
      if (!tags) { if (typeof mc.getTags !== "function") return true; tags = Object.keys(mc.getTags() || {}).map(t => t.toLowerCase()); }
      const w = v.toLowerCase(); return tags.some(t => t === w || t.startsWith(w + "/")); };
    const check = (setting, vals, tagsOk) => { const miss = vals.filter(v => tagsOk && isTag(v) ? !tagUsed(v) : !folders.has(v.toLowerCase()));
      let el = setting.descEl.querySelector(".ivm-miss"); if (!el) el = setting.descEl.createDiv({ cls: "ivm-miss mod-warning" });
      el.setText(miss.length ? `Not found in this vault: ${miss.join(", ")}` : ""); };
    const folderList = (name, desc, key) => { const st = new Setting(containerEl).setName(name).setDesc(desc); st.addTextArea(t => t
      .setPlaceholder("Folder/path or #tag, one per line").setValue((s[key] || []).join("\n"))
      .onChange(async v => { s[key] = list(v); check(st, s[key], true); await save(); })); check(st, s[key] || [], true); return st; };
    const folderOne = (name, desc, key) => { const st = new Setting(containerEl).setName(name).setDesc(desc); st.addText(t => t
      .setPlaceholder("Folder/path").setValue(s[key] || "")
      .onChange(async v => { s[key] = list(v)[0] || ""; check(st, s[key] ? [s[key]] : []); await save(); })); check(st, s[key] ? [s[key]] : []); return st; };

    new Setting(containerEl).setName("Rescan").setDesc("Changes here take effect on the next scan. The map also offers a rescan when notes change.")
      .addButton(b => b.setButtonText("Rescan now").setCta().onClick(() => { void p.rescan(); }));

    new Setting(containerEl).setName("What's on the map").setHeading();
    folderList("Leave out", "Folders or #tags left off the map entirely (templates, system folders).", "exclude");
    folderList("Main folders", "The folders the maps group your notes by, one per line, in the order you want them. A folder deeper in, like Areas/Health, becomes a group of its own. Top folders you don't list follow these, and the Hidden until picked folder keeps its own switch. Empty: your top folders, as they are.", "mainFolders");
    folderOne("Archive folder", "An old archive shown as its own layer. Its links never lift notes outside it.", "archive");
    folderOne("Hidden until picked", "A folder that's on the map but switched off by default, and never scored against the rest (for example, imported learning packs).", "packs");
    folderList("Big maps only", "Private folders or #tags: only their maps (Level 3 and up) appear.", "privateFolders");

    new Setting(containerEl).setName("Date property").setDesc("The property that says when a note was made, in any capitalization (created, Created, CREATED). The first one a note has wins; the list starts with the common names (created, createdAt, date created… and date last), and you can add your own or reorder them. Reads 2024-05-01, [[2024-05-01]], 2024-05-01T09:30, May 1, 2024 and more; a month or year alone (2024-05, 2024) counts as its first day. Rescan after changing.").addText(t => t
      .setPlaceholder("created, createdAt, date created").setValue(dateKeys(s).join(", "))
      .onChange(async v => { const l = v.split(",").map(x => x.trim()).filter(Boolean); s.dateProps = l.length ? l : ["created"]; await p.saveSettings(); }));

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
      new Setting(containerEl).setName("Status tags").setDesc("The last part of a nested tag that marks a status, like 🟥 or done. When Treemap, Bookshelf or Chord show nested tags, #input/video/🟥 then groups with #input/video instead of getting its own box. One per line; a # is optional.")
        .addTextArea(t => t.setPlaceholder("🟥\n🟨\n🟩").setValue((s.statusTags || []).join("\n"))
          .onChange(async v => { s.statusTags = v.split(/[\n,]/).map(x => x.trim()).filter(Boolean); await p.saveSettings(); remount(); })); }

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
    { const remount = debounce(() => { if (p.remountMaps) p.remountMaps(); }, 1000, true), st = new Setting(containerEl).setName("Folder colors")
        .setDesc("Your own color for a folder on the maps that color notes by folder (Treemap, Mosaic, Bookshelf, Chord, Tesla). One per line, folder then color: 2 - Areas: #3f7fd0. It can be a top folder, or one deeper in that you listed in Main folders, by its whole path: 2 - Areas/Health: #d0503f. Folders you leave out take the next color from the built-in list.");
      st.addTextArea(t => t.setPlaceholder("Projects: #d0503f\nAreas: #2f9f78").setValue((s.folderColors || []).join("\n"))
        .onChange(async v => { s.folderColors = v.split("\n").map(x => x.trim()).filter(Boolean); preview(); await p.saveSettings(); remount(); })); }

    new Setting(containerEl).setName("Emoji labels").setHeading();
    const bases = () => this.app.vault.getFiles().filter(f => f.extension === "base");
    const cols = async () => { const f = s.emojiBase ? null : bases().find(x => x.basename.toLowerCase() === "recents"), path = s.emojiBase || (f ? f.path : "");   // the base the map will read
      return path ? await (p.baseQ || (p.baseQ = new BaseQ(this.app))).columns(path) : null; };
    const baseSt = new Setting(containerEl).setName("Base").setDesc("A base with a column of emojis per note (a formula that picks one by folder, say). Linear Calendar can show them beside the dots. Empty: a base called Recents, if there is one.");
    const baseMiss = baseSt.descEl.createDiv({ cls: "ivm-miss mod-warning" }), setBase = async v => { s.emojiBase = v.trim(); checkBase(); void checkCol(); await p.saveSettings(); };
    const checkBase = () => baseMiss.setText(s.emojiBase && !(this.app.vault.getAbstractFileByPath(s.emojiBase) instanceof TFile) ? `Not found in this vault: ${s.emojiBase}` : "");
    baseSt.addText(t => { t.setPlaceholder("Atlas/Bases/Recents.base").setValue(s.emojiBase || "").onChange(setBase);
      new FieldSuggest(this.app, t.inputEl, () => bases().map(f => f.path).sort((a, b) => a.localeCompare(b)), v => { void setBase(v); }); });
    const colSt = new Setting(containerEl).setName("Column").setDesc("The column to read, like formula.✨ or a property name. Empty: the first column of the base's first view.");
    const colMiss = colSt.descEl.createDiv({ cls: "ivm-miss mod-warning" }), setCol = async v => { s.emojiCol = v.trim(); void checkCol(); await p.saveSettings(); };
    // a plain name may be any property, in the base or not; only a formula. (or file. or note.) name can be known to be wrong
    const checkCol = async () => { const all = await cols(), c = s.emojiCol || ""; colMiss.setText(all && /^(formula|file|note)\./.test(c) && !all.includes(c) ? `Not a column the maps can read in this base: ${c}` : ""); };
    colSt.addText(t => { t.setPlaceholder("formula.✨").setValue(s.emojiCol || "").onChange(setCol); new FieldSuggest(this.app, t.inputEl, cols, v => { void setCol(v); }); });
    checkBase(); void checkCol();

    new Setting(containerEl).setName("Property names").setHeading();
    // the names this vault uses for up, related, collections and rank (any capitalization; a note may use any name in a list)
    const names = (name, desc, key, def) => new Setting(containerEl).setName(name).setDesc(desc).addText(t => t
      .setPlaceholder(def).setValue((s[key] && s[key].length ? s[key] : def.split(", ")).join(", "))
      .onChange(async v => { const l = v.split(",").map(x => x.trim()).filter(Boolean); s[key] = l.length ? l : def.split(", "); await save(); }));
    names("Up", "The property that links a note up to its parent maps. Comma-separated if your notes use more than one name. Rescan after changing.", "upProps", "up");
    names("Related", "The property that links a note sideways to related notes.", "relatedProps", "related");
    names("Collections", "The property that lists the collections a note belongs to (for example collections, or collection). Map collections below read it.", "collectionProps", "collections");
    names("Rank", "A number property that ranks notes (the first name a note has wins).", "rankProps", "rank");

    new Setting(containerEl).setName("Properties to plot").setDesc("Number properties offered under By → More… (comma-separated), for example year, rating, pages. Each becomes an axis: notes line up left to right by its value. Rescan after changing.").addText(t => t
      .setPlaceholder("year, rating").setValue((s.axisProps || ["year"]).join(", "))
      .onChange(async v => { s.axisProps = v.split(",").map(x => x.trim()).filter(Boolean); await p.saveSettings(); }));

    new Setting(containerEl).setName("Sensemakers").setHeading();
    // the folders or #tags that play each role; Efforts, Atlas/Sources, Calendar and + count without being listed
    const roleList = (name, desc, key) => { const st = new Setting(containerEl).setName(name).setDesc(desc); st.addTextArea(t => t
      .setPlaceholder("Folder/path or #tag, one per line").setValue((s[key] || []).join("\n"))
      .onChange(async v => { s[key] = list(v); check(st, s[key].filter(x => !x.startsWith("#"))); await save(); })); check(st, (s[key] || []).filter(x => !x.startsWith("#"))); return st; };
    roleList("Projects", "Notes you're making something with: they lean toward Expression. A #tag takes in every note carrying it, or a tag nested under it.", "senseProjects");
    roleList("Sources", "Highlights, clippings and notes on what you read or watched: Reflection, and a little Top-down.", "senseSources");
    roleList("Daily notes", "Daily notes and journals: Reflection, and strongly Bottom-up.", "senseDaily");
    roleList("Inbox", "Fleeting notes and captures still waiting to be processed: a little Bottom-up.", "senseInbox");

    new Setting(containerEl).setName("PKM Planet").setHeading();
    new Setting(containerEl).setName("Map image").setDesc("A full-size PKM Planet image in your vault (PNG, JPG or WebP). Left empty, the map uses the smaller image built into the plugin.").addText(t => t
      .setPlaceholder("Folder/PKM Planet.png").setValue(s.planetImage || "")
      .onChange(async v => { s.planetImage = v.trim() ? normalizePath(v.trim()) : ""; await p.saveSettings(); }));
    new Setting(containerEl).setName("Creator's Continent image").setDesc("The far side of the PKM Planet globe: a full-size Creator's Continent image in your vault (PNG, JPG or WebP). Left empty, the globe uses the smaller image built into the plugin.").addText(t => t
      .setPlaceholder("Folder/Creator's Continent.png").setValue(s.creatorImage || "")
      .onChange(async v => { s.creatorImage = v.trim() ? normalizePath(v.trim()) : ""; await p.saveSettings(); }));

    new Setting(containerEl).setName("Show the way home").setHeading();
    // filled in with the note it heads for now, so it's clear what goes here
    const wayNow = s.wayHome || (s.homeNotes || []).find(h => !isTag(h)) || "Home";
    new Setting(containerEl).setName("Default note").setDesc("The note Display → Show the way home heads for, unless you pick another on the map. A note name (or its path). Left empty, it's your first home note.").addText(t => t
      .setPlaceholder("Home").setValue(wayNow)
      .onChange(async v => { s.wayHome = v.trim(); await p.saveSettings(); }));

    new Setting(containerEl).setName("Saved views and tours").setHeading();
    new Setting(containerEl).setName("Folder").setDesc("The folder that keeps your saved views and tours (one JSON file, updated as you save). Left empty, the map asks before your first save. Use / for the vault root.").addText(t => t
      .setPlaceholder("Folder/path").setValue(s.viewsFolder || "")
      .onChange(async v => { const x = v.trim(); s.viewsFolder = x === "/" ? "/" : list(x)[0] || ""; await p.saveSettings(); }));

    new Setting(containerEl).setName("Idea Emergence levels").setHeading();
    new Setting(containerEl).setName("Home notes").setDesc("Always Level 5. Note names or #tags, one per line.").addTextArea(t => t
      .setPlaceholder("Home").setValue((s.homeNotes || []).join("\n")).onChange(async v => { s.homeNotes = list(v); await save(); }));
    folderList("Map folders and tags", "Every note in these folders, or tagged with one of these #tags (or a tag nested under it, #map/draft), counts as a map (Level 3 or higher). Notes with MOC in the title, or made mostly of links, count too.", "mapFolders");
    new Setting(containerEl).setName("Map collections").setDesc("Notes listed in these collections (the collections property) count as maps.").addText(t => t
      .setPlaceholder("Maps, Views").setValue((s.mapCollections || []).join(", ")).onChange(async v => { s.mapCollections = list(v); await save(); }));
    new Setting(containerEl).setName("Tell maps from busy notes").setDesc("Draw notes that reached Level 3 or higher by their links alone pale, with a colored edge, so the notes you named as maps (by folder, MOC in the title, or a map collection) and home notes stand out. Notes that count as maps only because they are mostly links are drawn pale too. The Filter panel's MOCs list then shows only those.")
      .addToggle(t => t.setValue(!!s.markEarned).onChange(async v => { s.markEarned = v; await save(); }));
    new Setting(containerEl).setName("Level 5 seats").setDesc("How many top-scoring notes join the home notes at Level 5. 0 scales with the size of the vault.").addText(t => t
      .setPlaceholder("0").setValue(String(s.l5Top || 0)).onChange(async v => { const n = parseInt(v, 10); s.l5Top = isFinite(n) && n > 0 ? n : 0; await save(); }));
  }
}

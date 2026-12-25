# Tests

End-to-end checks that run the plugin inside real Obsidian (Linux build, under Xvfb) on a made-up vault, driven by Playwright over the Chrome DevTools port.

```
python3 test/make-ace-vault.py /tmp/vaults/synth 2500     # ACE folders, maps, links, up/related, dates
python3 test/make-films.py /tmp/vaults/synth                # + 160 made-up films with posters (Posters, README)
# README images: node test/obs.js /tmp/vaults/synth test/scenarios/readme-shots2.js  (SHOTS=<dir>)
python3 test/make-plain-vault.py /tmp/vaults/plain 600    # no ACE, no frontmatter
npm run build
OBSIDIAN=/path/to/obsidian-1.x/obsidian xvfb-run -a -s "-screen 0 1600x1000x24" \
  node test/obs.js /tmp/vaults/synth test/scenarios/open-note.js
```

`obs.js` copies the built plugin into the vault, starts Obsidian, trusts and enables the plugin, then runs the scenario. `FRESH=1` clears the plugin's saved data first. Screenshots go to `$SHOTS` (default `<tmp>/ivm-shots`).

## Visual regression

Before a styling change, take a baseline; after it, take another and compare. The baseline walks through 18 states (three maps, 3D, note panel, focus, collapsed bars, filters, three window widths) and records screenshots plus the position of every key element.

```
TAG=before FRESH=1 xvfb-run … node test/obs.js /tmp/vaults/synth test/scenarios/visual-baseline.js
# change things, rebuild
TAG=after  FRESH=1 xvfb-run … node test/obs.js /tmp/vaults/synth test/scenarios/visual-baseline.js
python3 test/visual-compare.py before after
```

Only one Obsidian can run at a time (the debugging port is fixed).

## Scanner checks

`node test/scan-tags.mjs` runs the scan on a few in-memory notes, without Obsidian, and checks that the folder settings also take #tags.

`node test/scan-tidy.mjs` runs the scan on a few in-memory notes, without Obsidian, and checks emoji tags in the text, headings, questions, and status and due properties.

`node test/status-tags.mjs` checks, without Obsidian, how Status tags fold a last level like 🟥 into the tag above it.

`node test/main-folders.mjs` checks, without Obsidian, which folder group a note belongs to (Settings → Main folders) and how Filter → Folders' ticks carry over when a main folder is listed or unlisted. `test/scenarios/main-folders.js` checks the same in Obsidian, along with live moves and saved views, on `python3 test/make-para-vault.py /tmp/vaults/para 900`; `PART=1`, `2` or `3` runs a third of it.

`node test/sense.mjs` checks, without Obsidian, where Sensemakers puts notes: leanings (Settings → Sensemakers), how much the writing counts, the pull of linked notes, even spacing, and the reasons the note panel gives. `test/scenarios/sense-lean.js` checks the settings and that an open map follows them, in Obsidian, on any vault (`MOB=1` for a phone).

`test/scenarios/settings-pages.js` checks the settings tab in Obsidian: every setting is on its page once, settings search finds them, and a redraw or a Sync read doesn't interrupt typing. It also runs on Obsidian before 1.13, which shows the same settings on one long page.

`test/scenarios/settings-sync.js` checks, in Obsidian, that a setting changed while Sync brings the settings file in is saved along with the other device's changes, that a file that can't be read is not written over, and that the color preview follows synced main folders.

`test/scenarios/saved-folder-synced.js` checks, in Obsidian, that when the saved views folder changes under an open map (by Sync or in Settings) the new folder's views open and yours stay with the old one, and that when another device writes the views file nothing is lost on either side, also in the middle of a drag or a rename (`PART=1`, `2`, `3` or `4` runs that part). `test/scenarios/saved-folder-settings.js` checks the folder typed in Settings: it changes once you're done, not as you type. `node test/saved-views.mjs` checks the merge rules without Obsidian, then thousands of random runs of 2 or 3 simulated devices (offline, half-synced files, older versions, maps opening and closing): they must settle, with the latest change to everything kept. `node test/saved-views.mjs 12000 48001` runs 12,000 others.

`test/scenarios/display-switches.js` flips Display's switches on each map and compares the picture: a switch the menu shows must change something, one it hides must not, and Starfield link colors must not move the map. `VIEWS=v:emergence,gotreemap` picks the maps (two or three a run keeps it near a minute), `ROWS='Edit mode|HUD opacity'` the switches. Maps that never hold still (Starfield, Star Chart, the Starship) are printed but not judged.

`test/scenarios/hud-options.js` checks that Display's Recents HUD and Links HUD choices (icons, scores, previews) work and that changing one HUD never changes the other, that older settings carry over, and that the outlines are upright and round-cornered at 100% opacity, or square on one arc with HUD shape set to Curved. `PART=1` icons, `2` scores and previews, `3` outlines, `4` the Starship. It writes to its vault, so give it a copy.

`test/scenarios/hud-blink.js` picks notes from Recents and Links and checks every painted frame: the two lists are rebuilt on each pick, and must never show without their outline or, with HUD shape set to Curved, their tilt. `ARC=1` Curved, `MODE=ship` the Starship, `EDITM=1` Edit mode on.

`test/scenarios/hud-center.js` picks notes by search, from Links, from Recents, and on the map, and checks that each lands in the middle of what the primary note, the open HUDs, and the open Legend and Animations leave free, and that tucking the HUDs gives the whole width back. `VIEWS` picks the maps, `EDITM=0` Edit mode off, `RECW` the HUDs' width, `DOCK=0` Legend and Animations tucked, `LOOSE=1` for maps that frame more than the note (Compass, Arena, globes, domes, or Edit mode off).

`test/scenarios/recents-everywhere.js` checks that Display → Recents HUD works on every map: its tab shows, opens the list, a row picks its note, and the switch takes it away. `EDITM=0` turns Edit mode off, `VIEWS=emergence,gotreemap` picks the maps (about eight a run keeps it near a minute), `NARROW=1` adds a 700px pane, `SYNC=1` a row opening its note in a tab.

`node test/emoji.mjs` checks, without Obsidian, which emoji a note gets: from its name, your written list, its tags or a base. `test/scenarios/folder-emojis.js` checks the same in Obsidian through Settings → Colors and labels → Emoji labels: what you type reaches an open map, the Links pane and the views file, another device's lines aren't lost, and Display no longer has Assign emojis. `MOB=1` for a phone.

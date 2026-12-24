// A setting you change while Sync brings data.json in: it's never lost, the other device's changes aren't either, and a file that can't be read is
// never written over by it. After a Sync, the color preview shows the new main folders. Makes its own notes, so any vault will do
module.exports = async ({ page, sleep }) => {
  const r = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms)), p = app.plugins.plugins['ideaverse-maps'], t = p.settingTab, load = p.loadData, save = p.saveData, out = []; let writes = 0;
    const ok = (what, pass, got) => out.push([what, pass, got]), disk = async () => (await load.call(p)).settings.archive, type = v => { p.settings.archive = v; t.changed('archive'); };
    p.settings; await p.saveSettings(); await wait(300); p.saveData = function (d) { writes++; return save.call(this, d); };
    try {
      // an older read finishes after a newer one; you type and close settings in between
      let slow; p.loadData = () => { const d = load.call(p); return new Promise(r => { slow = async () => r(await d); }); };
      const a = p.onExternalSettingsChange(); await wait(20); p.loadData = load; await p.onExternalSettingsChange();
      type('between'); t.hide(); await wait(600); await slow(); await a; await wait(2600); ok('two overlapping reads: what you typed is saved', await disk() === 'between' && !p.unsavedSettings, await disk());
      // three tries, a second apart, all fail: typed at the start of them, or just before the last
      for (const [when, close] of [[20, true], [1800, true], [1800, false]]) { p.loadData = async () => { throw new Error('half-written'); };
        const b = p.onExternalSettingsChange(); await wait(when); writes = 0; type('typed at ' + when); await b; await wait(50); if (close) t.hide(); await wait(1500);
        ok(`an unreadable file, typed at ${when} ms, ${close ? 'settings closed' : 'left open'}: not written over`, writes === 0, writes); }
      // readable again: the next read merges what you typed with what the other device changed
      p.loadData = async () => { p.loadData = load; const d = await load.call(p); d.settings.exclude = ['Theirs']; return d; };
      await p.onExternalSettingsChange(); await wait(2600); const s = (await load.call(p)).settings; ok('readable again: both changes are saved', s.archive === 'typed at 1800' && JSON.stringify(s.exclude) === '["Theirs"]', [s.archive, s.exclude]);
    } finally { p.loadData = load; p.saveData = save; }
    return out; });
  // a toggle flipped, or a menu picked, while the file is being read: only that setting is held
  const click = async (path, name, what) => { await page.evaluate(path => { app.setting.open(); app.setting.openTabById('ideaverse-maps'); if (app.setting.openPagePath) app.setting.openPagePath('ideaverse-maps', path); }, path); await sleep(900); let at = null;
    for (const q of page.context().pages()) { const l = q.locator('.setting-item').filter({ has: q.locator('.setting-item-name', { hasText: new RegExp('^' + name + '$') }) }).last(); if (await l.count().catch(() => 0)) at = l; }
    await page.evaluate(() => { const p = app.plugins.plugins['ideaverse-maps'], load = p.loadData; p.loadData = async () => { p.loadData = load; const d = await load.call(p); d.settings.exclude = ['Theirs ' + Date.now()]; window.theirs = d.settings.exclude[0]; await new Promise(r => setTimeout(r, 1200)); return d; }; void p.onExternalSettingsChange(); });
    await what(at); await sleep(2900); return page.evaluate(async () => { const p = app.plugins.plugins['ideaverse-maps'], d = (await p.loadData()).settings; return { ...d, both: d.exclude[0] === window.theirs && p.settings.exclude[0] === window.theirs }; }); };
  { const was = await page.evaluate(() => !!app.plugins.plugins['ideaverse-maps'].settings.mdLinks), s = await click(["What's on the map"], 'Markdown links', l => l.locator('.checkbox-container').click());
    r.push(['a toggle during a Sync read: it and the other device\'s change are saved', s.mdLinks === !was && s.both, [was, s.mdLinks, s.exclude]]); }
  { const s = await click([], 'New tab', l => l.locator('select').first().selectOption('right')); r.push(['a menu during a Sync read: both are saved', s.newTabWhere === 'right' && s.both, [s.newTabWhere, s.exclude]]); }
  // main folders changed on another device: the preview drops the old scan and shows them
  { await page.evaluate(async () => { for (const d of ['Zoo', 'Zoo/Deep']) if (!app.vault.getAbstractFileByPath(d)) await app.vault.createFolder(d); for (const f of ['Zoo/a.md', 'Zoo/Deep/b.md']) if (!app.vault.getAbstractFileByPath(f)) await app.vault.create(f, 'x'); await new Promise(r => setTimeout(r, 800));
      const p = app.plugins.plugins['ideaverse-maps']; p.settings.mainFolders = []; await p.saveSettings('mainFolders'); await p.rescan(); }); await sleep(2500);
    await page.evaluate(() => { app.setting.open(); app.setting.openTabById('ideaverse-maps'); if (app.setting.openPagePath) app.setting.openPagePath('ideaverse-maps', ['Colors and labels']); }); await sleep(900);
    const chips = async () => { for (const q of page.context().pages()) { const t = await q.locator('.ivm-cprev .ivm-gg').allTextContents().catch(() => []); if (t.length) return t; } return []; };
    const scanned = await page.evaluate(() => !!app.plugins.plugins['ideaverse-maps'].graph), was = await chips();
    await page.evaluate(async () => { const p = app.plugins.plugins['ideaverse-maps'], load = p.loadData; p.loadData = async () => { p.loadData = load; const d = await load.call(p); d.settings.mainFolders = ['Zoo/Deep']; return d; }; await p.onExternalSettingsChange(); }); await sleep(900);
    const now = await chips(), deep = l => l.some(x => /Deep/.test(x)); r.push(['main folders synced: the color preview shows them', scanned && was.length > 0 && !deep(was) && deep(now), [scanned, was, now]]); }
  let bad = 0; for (const [what, pass, got] of r) { if (!pass) bad++; console.log(pass ? 'ok  ' : 'FAIL', what, pass ? '' : JSON.stringify(got)); }
  console.log(bad ? bad + ' FAILED' : 'all ok');
};

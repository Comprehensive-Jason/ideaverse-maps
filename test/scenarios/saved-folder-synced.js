// The saved views folder changes under an open map: the views file already in the new folder keeps its own views and gets this map's.
// Makes its own folders, so any vault will do
module.exports = async ({ page, sleep }) => {
  await page.evaluate(() => app.setting.close()); await sleep(500);   // a leftover settings window would take the folder picker
  const out = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms)), p = app.plugins.plugins['ideaverse-maps'], name = 'Maps of the Ideaverse - saved views.json', load = p.loadData, V = app.vault, proc = V.process, out = [];
    const text = views => JSON.stringify({ groups: [], tours: [], views: views.map(n => ({ name: n, view: 'emergence', mode: 'time' })) });
    const put = async (dir, t) => { if (!V.getAbstractFileByPath(dir)) await V.createFolder(dir); if (t != null) await V.create(`${dir}/${name}`, t); };
    const raw = dir => V.adapter.read(`${dir}/${name}`), read = async dir => { try { return JSON.parse(await raw(dir)).views.map(v => v.name).sort().join(); } catch (e) { return String(e.message); } };
    const save = n => { const q = s => document.querySelector('.ivm ' + s); q('#vname').value = n; q('#vsave').click(); };
    const synced = dir => { p.loadData = async () => { p.loadData = load; const d = await load.call(p); d.settings.viewsFolder = dir; return d; }; return p.onExternalSettingsChange(); };
    let writes = []; V.process = function (f, fn, ...a) { return proc.call(this, f, t => { const n = fn(t); writes.push([f.parent.path, JSON.parse(n).views.map(v => v.name)]); return n; }, ...a); };
    const start = async (k, there = text(['Theirs'])) => { for (const l of app.workspace.getLeavesOfType('ideaverse-maps')) l.detach(); p.data.state['iv-views'] = []; await put('Old' + k, text(['Ours'])); await put('New' + k, there); p.settings.viewsFolder = 'Old' + k; await p.saveSettings('viewsFolder'); await p.openMap(); await wait(2500); writes = []; };
    const check = async (what, k, want = 'Just saved,Ours,Theirs') => { const got = await read('New' + k), old = await read('Old' + k), bad = writes.filter(([d, v]) => d === 'New' + k && !v.includes('Theirs')); out.push([what, got === want && old === 'Ours' && !bad.length, [got, old, bad]]); };
    try {
      await start(1); save('Just saved'); void synced('New1'); await wait(3000); await check('a save waiting when Sync moves the folder', 1);
      // a map in a base is still reloading, so this one still shows the old folder's views when you save
      await start(2); const slow = { map: {}, reload: () => wait(1500), showStale() {} }; (p.basesViews ||= new Set()).add ? p.basesViews.add(slow) : p.basesViews.push(slow); void synced('New2'); await wait(300); save('Just saved'); await wait(4000);
      if (p.basesViews.delete) p.basesViews.delete(slow); else p.basesViews.splice(p.basesViews.indexOf(slow), 1); await check('a save after it, before the map reloads', 2);
      // the folder typed in Settings: the open map isn't reloaded
      await start(3); p.settings.viewsFolder = 'New3'; await p.saveSettings('viewsFolder'); save('Just saved'); await wait(1200); await check('the folder changed in Settings', 3);
      // the file there is still coming in: left alone, then merged once it's whole
      await start(4, '{"views": [{"na'); p.settings.viewsFolder = 'New4'; await p.saveSettings('viewsFolder'); save('Just saved'); await wait(1200); const half = await raw('New4');
      out.push(['a half-synced file there is left alone', half === '{"views": [{"na', half]);
      // no file there yet
      await start(5, null); p.settings.viewsFolder = 'New5'; await p.saveSettings('viewsFolder'); save('Just saved'); await wait(1200); const e = await read('New5'); out.push(['a folder with no views file gets one', e === 'Just saved,Ours', e]);
    } finally { V.process = proc; p.loadData = load; }
    return out; });
  let bad = 0; for (const [what, pass, got] of out) { if (!pass) bad++; console.log(pass ? 'ok  ' : 'FAIL', what, pass ? '' : JSON.stringify(got)); } console.log(bad ? bad + ' FAILED' : 'all ok');
};

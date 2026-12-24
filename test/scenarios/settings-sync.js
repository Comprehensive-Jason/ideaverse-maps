// A setting you're typing while Sync brings data.json in: it's never lost, and a file that can't be read is never written over by it.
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
  let bad = 0; for (const [what, pass, got] of r) { if (!pass) bad++; console.log(pass ? 'ok  ' : 'FAIL', what, pass ? '' : JSON.stringify(got)); }
  console.log(bad ? bad + ' FAILED' : 'all ok');
};

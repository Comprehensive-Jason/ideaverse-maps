// Another device moves the saved views folder just after you save a view here: the views file in that folder keeps its own views and gets yours.
// Makes its own folders, so any vault will do
module.exports = async ({ page, sleep }) => {
  const r = await page.evaluate(async () => {
    const wait = ms => new Promise(r => setTimeout(r, ms)), p = app.plugins.plugins['ideaverse-maps'], name = 'Maps of the Ideaverse - saved views.json', load = p.loadData, V = app.vault, J = JSON.stringify;
    const put = async (dir, view) => { if (!V.getAbstractFileByPath(dir)) await V.createFolder(dir); const f = V.getAbstractFileByPath(`${dir}/${name}`), t = J({ groups: [], tours: [], views: [{ name: view, view: 'emergence', mode: 'time' }] }); if (f) await V.process(f, () => t); else await V.create(`${dir}/${name}`, t); };
    const read = async dir => JSON.parse(await V.adapter.read(`${dir}/${name}`)).views.map(v => v.name).sort();
    await put('ViewsA', 'From A'); await put('ViewsB', 'From B'); p.settings.viewsFolder = 'ViewsA'; await p.saveSettings('viewsFolder'); await p.openMap(); await wait(5000);
    const root = document.querySelector('.ivm'), q = s => root.querySelector(s), writes = []; q('#vname').value = 'Just saved'; q('#vsave').click();
    const proc = V.process; V.process = function (f, fn, ...a) { return proc.call(this, f, t => { const n = fn(t); if (f.path === `ViewsB/${name}`) writes.push(JSON.parse(n).views.map(v => v.name)); return n; }, ...a); };
    p.loadData = async () => { p.loadData = load; const d = await load.call(p); d.settings.viewsFolder = 'ViewsB'; return d; }; void p.onExternalSettingsChange(); await wait(6000); V.process = proc;
    return { folder: p.settings.viewsFolder, writes, b: await read('ViewsB'), a: await read('ViewsA') }; });
  let bad = 0; const ok = (what, pass, got) => { if (!pass) bad++; console.log(pass ? 'ok  ' : 'FAIL', what, pass ? '' : JSON.stringify(got)); };
  ok('the folder changed', r.folder === 'ViewsB', r.folder); ok("no write to its file drops the other device's view", r.writes.length > 0 && r.writes.every(w => w.includes('From B')), r.writes);
  ok('both views end up there', r.b.includes('From B') && r.b.includes('Just saved'), r.b); ok("the old folder's file is left alone", r.a.join() === 'From A', r.a); console.log(bad ? bad + ' FAILED' : 'all ok');
};

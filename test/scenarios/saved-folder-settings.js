// Settings → Saved views folder, typed with a map open: a folder that has a views file opens it, half-typed names make nothing, and yours stay in the old file. Makes its own folders, so any vault will do
module.exports = async ({ page: main, sleep }) => {
  let page = main; const name = 'Maps of the Ideaverse - saved views.json', views = d => main.evaluate(async p => JSON.parse(await app.vault.adapter.read(p)).views.map(v => v.name).join(), `${d}/${name}`), count = () => main.evaluate(() => app.vault.getAllLoadedFiles().filter(x => x.children).length);
  const shown = () => main.evaluate(() => [...document.querySelectorAll('.ivm #vlist .vgo b')].map(b => b.textContent).join());
  await main.evaluate(async name => { app.setting.close(); const V = app.vault, p = app.plugins.plugins['ideaverse-maps'], f = n => JSON.stringify({ groups: [], tours: [], views: [{ name: n, view: 'emergence', mode: 'time' }] });
    for (const [d, n] of [['OldF', 'Ours'], ['NewF', 'Theirs']]) { await V.createFolder(d); await V.create(`${d}/${name}`, f(n)); } p.settings.viewsFolder = 'OldF'; await p.saveSettings('viewsFolder'); await p.openMap(); }, name); await sleep(3000);
  const was = await shown(), n0 = await count(); await main.evaluate(() => { app.setting.open(); app.setting.openTabById('ideaverse-maps'); }); await sleep(1500);
  for (const q of main.context().pages()) if (await q.locator('.setting-item-name', { hasText: 'New tab' }).count().catch(() => 0)) page = q;   // newer Obsidians open settings in their own window
  const box = page.locator('.setting-item').filter({ has: page.locator('.setting-item-name', { hasText: /^Saved views folder$/ }) }).locator('input[type=text]').first(); await box.scrollIntoViewIfNeeded(); await box.click(); await box.fill(''); await page.keyboard.type('NewF', { delay: 250 }); await sleep(1500);
  const got = [was, await shown(), await count() - n0, await views('OldF'), await views('NewF')]; console.log(JSON.stringify(got) === JSON.stringify(['Ours', 'Theirs', 0, 'Ours', 'Theirs']) ? 'all ok' : 'FAIL ' + JSON.stringify(got));
};

import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

assert.equal(process.cwd(), '/lab');
assert.ok(existsSync('/lab/.isolated-sidebar-test'));
assert.equal(process.env.PASEO_RELAY_ENABLED, '0');
const appVersion = process.argv[2] ?? '0.21.3';
const coldMode = process.argv.includes('--cold-only');
const executable = '/lab/app/Paseo.bin';
assert(existsSync(executable), executable);
const backendVersion = JSON.parse(readFileSync('node_modules/@getpaseo/cli/package.json')).version;
const report = { appVersion, backendVersion, startedAt: new Date().toISOString(), rounds: [] };
const children = [];
function logged(name, exe, args, env = process.env) {
  const child = spawn(exe, args, { cwd: '/lab', env, stdio: ['ignore', 'pipe', 'pipe'] });
  const entry = { name, child, out: [], err: [], closed: once(child, 'close') };
  child.stdout.on('data', bytes => entry.out.push(bytes.toString()));
  child.stderr.on('data', bytes => entry.err.push(bytes.toString()));
  children.push(entry);
  return entry;
}
async function stop(entry) {
  if (entry.child.exitCode === null && entry.child.signalCode === null) {
    entry.child.kill('SIGTERM');
    await Promise.race([entry.closed, delay(3000)]);
    if (entry.child.exitCode === null && entry.child.signalCode === null) entry.child.kill('SIGKILL');
  }
  await entry.closed;
  writeFileSync(`/lab/evidence/${appVersion}-${entry.name}.stdout.log`, entry.out.join(''));
  writeFileSync(`/lab/evidence/${appVersion}-${entry.name}.stderr.log`, entry.err.join(''));
}
let currentBrowser, currentPage, settingsWatcher;
try {
  for (const host of ['A', 'B']) logged('daemon-' + host, './cmd', [host, 'daemon', 'run']);
  for (const host of ['A', 'B']) {
    let ready = false;
    for (let attempt = 0; attempt < 50; attempt++) {
      try {
        const info = JSON.parse(execFileSync('./cmd', [host, '--json', 'daemon', 'status'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 3000 }));
        if (info.daemonVersion === backendVersion && info.localDaemon === 'running' && info.connectedDaemon === 'reachable') { ready = true; break; }
      } catch {}
      await delay(200);
    }
    assert(ready, host + ' daemon became ready');
  }
  if (!existsSync('/lab/hosts.json')) console.log(execFileSync('node', ['/lab/seed.mjs'], { encoding: 'utf8' }));
  for (const host of ['A', 'B']) {
    const existing = JSON.parse(execFileSync("./cmd", [host, "plugin", "ls", "--json"], { encoding: "utf8" }))
      .filter((entry) => entry.id === "sidebar-plus-dev");
    if (!existing?.length) {
      const result = execFileSync('./cmd', [host, 'plugin', 'install', '/lab/subject-' + host, '--id', 'sidebar-plus-dev', '--json'], { encoding: 'utf8', timeout: 60000 });
      writeFileSync(`/lab/evidence/${appVersion}-${host}-install.json`, result);
    }
  }
  const b = await import('./browser.mjs');
  const c = await import('./checks.mjs');
  const { hosts, registry, selection, approve, plugin } = b;
  const { ui, selected, choose, panel, title, button, text, styleOf, expectSingle, state, beginWatch } = c;
  report.before = state();
  settingsWatcher = beginWatch();
  for (const order of ['AB', 'BA']) {
    const round = { order, approvals: [], appearances: {}, links: [] };
    report.rounds.push(round);
    const [first, second] = order;
    if (!coldMode) {
      if (plugin(first)[0].status !== 'running') plugin(first, 'enable');
      if (plugin(second)[0].status !== 'disabled') plugin(second, 'disable');
    } else {
      for (const host of ['A', 'B']) assert.equal(plugin(host)[0].status, 'running');
    }
    const previous = readdirSync('/lab/e2e-profiles').filter(name => name.startsWith(appVersion + '-' + order + '-')).sort().at(-1);
    assert(!coldMode || previous, 'saved desktop profile exists');
    const profile = coldMode ? '/lab/e2e-profiles/' + previous : `/lab/e2e-profiles/${appVersion}-${order}-${Date.now()}`;

    if (!coldMode) {
      mkdirSync(profile, { recursive: true });
      writeFileSync(profile + '/desktop-settings.json', readFileSync('/lab/user-data/desktop-settings.json'));
    }
    const port = 45174;
    const desktop = logged('desktop-' + order, executable, ['--no-sandbox'], {
      ...process.env,
      PASEO_ELECTRON_USER_DATA_DIR: profile,
      PASEO_ELECTRON_FLAGS: `--no-sandbox --ozone-platform=x11 --disable-gpu --disable-dev-shm-usage --remote-debugging-address=127.0.0.1 --remote-debugging-port=${port}`,
    });
    try {
      const deadline = Date.now() + 35000;
      while (Date.now() < deadline) {
        if (desktop.child.exitCode !== null || desktop.child.signalCode !== null) throw new Error('desktop failed: ' + desktop.err.join(''));
        const info = await fetch(`http://127.0.0.1:${port}/json/version`).then(r => r.json()).catch(() => null);
        if (info) { round.endpoint = { 'User-Agent': info['User-Agent'] }; break; }
        await delay(200);
      }
      assert(round.endpoint, 'CDP available');
      assert(round.endpoint['User-Agent'].includes('Paseo/' + appVersion));
      assert(round.endpoint['User-Agent'].includes('Electron/'));
      currentBrowser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 10000 });
      while (Date.now() < deadline) {
        currentPage = currentBrowser.contexts().flatMap(ctx => ctx.pages()).find(page => page.url().startsWith('paseo://'));
        if (currentPage) break;
        await delay(200);
      }
      assert(currentPage, 'Paseo renderer appeared');
      let page = currentPage;
      page.setDefaultTimeout(20000);
      round.pageErrors = [];
      page.on('pageerror', error => round.pageErrors.push(error.message));
      await page.waitForLoadState('domcontentloaded');
      if (coldMode) {
        await selected(page, 'all');
        await text(panel(page, 'A'), 'A studio').waitFor();
        await text(panel(page, 'B'), 'B studio').waitFor();
        assert.equal(await title(ui(page)).count(), 2);
        assert.equal((await styleOf(panel(page, 'A'))).icon, 'blue');
        assert.equal((await styleOf(panel(page, 'B'))).icon, 'orange');
        assert.equal(await page.getByTestId('plugin-execution-approval').count(), 0);
        assert.deepEqual(round.pageErrors, []);
        await ui(page).screenshot({ path: `/lab/evidence/${appVersion}-${order}-cold-all.png` });
        round.status = 'passed';
        console.log('PASS', appVersion, order, 'cold process restart restored All, own groups and icons without a new permission prompt');
        continue;
      }
      await page.getByText('Welcome to Paseo', { exact: true }).waitFor({ timeout: 30000 });
      await page.addInitScript(({ records, view }) => {
        if (location.protocol === 'paseo:' && !localStorage.getItem('desktop-lab-fixture')) {
          localStorage.setItem('desktop-lab-fixture', '1');
          localStorage.setItem('@paseo:daemon-registry', JSON.stringify(records));
          localStorage.setItem('sidebar.view', view);
        }
      }, { records: registry(order), view: selection });
      await page.reload({ waitUntil: 'domcontentloaded' });
      for (const host of [first, second]) {
        if (host === second) plugin(second, 'enable');
        await page.getByTestId('plugin-execution-approval').waitFor({ timeout: 30000 });
        await page.screenshot({ path: `/lab/evidence/${appVersion}-${order}-allow-${host}.png` });
        await approve(page, host);
        round.approvals.push({ host, action: 'clicked real Allow button', runtimeId: 'sidebar-plus-dev' });
        await ui(page).waitFor({ state: 'attached' });
      }
      await selected(page, first);
      for (const host of ['A', 'B', 'A']) {
        await choose(page, host, host + ' studio');
        await expectSingle(page, host);
        const look = await styleOf(ui(page));
        assert.equal(look.icon, host === 'A' ? 'blue' : 'orange');
        if (round.appearances[host]) assert.deepEqual(look, round.appearances[host]);
        round.appearances[host] = look;
        await ui(page).screenshot({ path: `/lab/evidence/${appVersion}-${order}-single-${host}.png` });
      }
      assert.notEqual(round.appearances.A.color, round.appearances.B.color);
      await choose(page, 'all', 'A studio');
      await text(panel(page, 'B'), 'B studio').waitFor();
      assert.equal(await title(ui(page)).count(), 2);
      for (const host of ['A', 'B']) assert.deepEqual(await styleOf(panel(page, host)), round.appearances[host]);
      assert.equal(await ui(page).getByRole('button', { name: /actions|archive|preferences|New group|New workspace/i }).count(), 0);
      await ui(page).screenshot({ path: `/lab/evidence/${appVersion}-${order}-all.png` });
      if (order === "AB") {
        assert.equal(process.env.DISPLAY, ":93");
        const xdo = (...args) => execFileSync("xdotool", args, { encoding: "utf8", timeout: 4000 }).trim();
        const handles = xdo("search", "--onlyvisible", "--pid", String(desktop.child.pid)).split("\n");
        const handle = handles.find((id) => xdo("getwindowname", id).includes("Paseo")) ?? handles.at(-1);
        assert.match(handle, /^\d+$/);
        const other = logged("focus-window", "xmessage", ["-title", "SidebarLabFocus", "Temporary test window"]);
        try {
          const otherId = xdo("search", "--sync", "--onlyvisible", "--name", "^SidebarLabFocus$").split("\n")[0];
          xdo("windowfocus", "--sync", handle);
          await page.waitForFunction(() => document.hasFocus());
          // Playwright 1.66.1 emulates focus even with noDefaults. Detach during the X11
          // transition and record whether the previous list unmounts before reconnecting.
          await title(panel(page, "A")).evaluate((row) => {
            window.focusEvents = [];
            window.backgroundErrors = [];
            window.addEventListener("error", event => window.backgroundErrors.push(event.message));
            for (const type of ["blur", "focus"]) {
              window.addEventListener(type, event => {
                window.focusEvents.push([type, event.isTrusted, row.isConnected]);
                if (type === "focus") {
                  setTimeout(() => { window.refreshedOnFocus = !row.isConnected; }, 600);
                }
              });
            }
          });
          await currentBrowser.close();
          currentBrowser = null;
          currentPage = null;
          xdo("windowfocus", "--sync", otherId);
          await delay(500);
          xdo("windowfocus", "--sync", handle);
          await delay(1000);
          currentBrowser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 10000 });
          page = currentPage = currentBrowser.contexts().flatMap(ctx => ctx.pages()).find(p => p.url().startsWith("paseo://"));
          assert(page, "same renderer after native focus switch");
          page.setDefaultTimeout(20000);
          page.on("pageerror", error => round.pageErrors.push(error.message));
          round.focus = await page.evaluate(() => window.focusEvents);
          console.log("Electron window focus", round.focus);
          assert.deepEqual(round.focus.slice(-2), [["blur", true, true], ["focus", true, true]]);
          assert.deepEqual(await page.evaluate(() => window.backgroundErrors), []);
          assert.equal(await page.evaluate(() => window.refreshedOnFocus), true);
          await title(panel(page, "A")).waitFor();
          await title(panel(page, "B")).waitFor();
        } finally {
          await stop(other);
        }
        round.refreshOnReturn = true;
      }
      for (const host of ['B', 'A']) {
        await button(panel(page, host), 'Open workspace Twin workspace').click();
        await page.waitForURL(url => url.href.includes(hosts[host].serverId) && url.href.includes(hosts[host].workspaceId));
        round.links.push({ host, matchedHostAndWorkspace: true });
        await selected(page, 'all');
      }
      const search = ui(page).getByRole('textbox', { name: 'Search workspaces' });
      await search.fill('Lab A');
      await title(panel(page, 'B')).waitFor({ state: 'hidden' });
      assert.equal(await title(panel(page, 'A')).count(), 1);
      await search.fill('');
      await choose(page, 'B', 'B studio');
      await expectSingle(page, 'B');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await selected(page, 'B');
      await expectSingle(page, 'B');
      await choose(page, 'all', 'A studio');
      await text(panel(page, 'B'), 'B studio').waitFor();
      await page.reload({ waitUntil: 'domcontentloaded' });
      await selected(page, 'all');
      await text(panel(page, 'A'), 'A studio').waitFor();
      await text(panel(page, 'B'), 'B studio').waitFor();
      assert.deepEqual(round.pageErrors, []);
      round.status = 'passed';
      console.log('PASS', appVersion, order, 'real permissions, A/B/A, all, icons, colors, links, search and reload');
    } catch (error) {
      round.status = 'failed';
      round.error = error.stack;
      if (currentPage) {
        round.body = await currentPage.locator('body').innerText().catch(() => '');
        await currentPage.screenshot({ path: `/lab/evidence/${appVersion}-${order}-failure.png` }).catch(() => {});
      }
      throw error;
    } finally {
      if (currentBrowser) await currentBrowser.close();
      currentBrowser = null;
      currentPage = null;
      await stop(desktop);
    }
  }
  report.after = state();
  report.writes = settingsWatcher.changes;
  settingsWatcher.stop(); settingsWatcher = null;
  assert.deepEqual(report.before, report.after);
  assert.deepEqual(report.writes, []);
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error = error.stack;
  console.error(error);
  process.exitCode = 1;
} finally {
  settingsWatcher?.stop();
  for (const entry of children.reverse()) await stop(entry);
  report.finishedAt = new Date().toISOString();
  writeFileSync(`/lab/evidence/desktop-${coldMode ? 'cold' : 'ab'}-${appVersion}.json`, JSON.stringify(report, null, 2) + '\n');
}

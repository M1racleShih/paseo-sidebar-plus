import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { hosts, open, cli, plugin } from "./browser.mjs";
import { setup, ui, button, panel, title, selected, choose, validate, state, beginWatch, eventually, expectSingle, styleOf } from "./checks.mjs";

const old = JSON.parse(readFileSync("node_modules/@getpaseo/cli/package.json")).version;
const latest = JSON.parse(readFileSync("next/node_modules/@getpaseo/cli/package.json")).version;
const report = { old, latest, before: state(), steps: [] };
const watcher = beginWatch();
async function upgrade(key) {
  const daemon = () => JSON.parse(cli(key, "--json", "daemon", "status"));
  const info = daemon();
  assert.equal(info.daemonVersion, old);
  assert.equal(info.serverId, hosts[key].serverId);
  assert.equal(info.home, "/lab/home-" + key + "/paseo");
  cli(key, "daemon", "stop", "--force");
  writeFileSync("home-" + key + "/use-upgrade", latest, { flag: "wx" });
  const child = spawn("./cmd", [key, "daemon", "run"], { stdio: "ignore" });
  child.unref();
  await eventually(async () => {
    const response = await fetch("http://127.0.0.1:" + hosts[key].port + "/api/status");
    return response.ok && (await response.json()).version === latest;
  }, 35000);
  await eventually(() => daemon().daemonVersion === latest && plugin(key)[0].status === "running", 30000);
  const after = daemon();
  assert.equal(after.daemonVersion, latest);
  assert.equal(after.serverId, info.serverId);
  assert.equal(after.home, info.home);
  assert.equal(after.relay.enabled, false);
  assert.equal(plugin(key)[0].status, "running");
  assert.deepEqual(state(), report.before);
  console.log("PASS upgraded", key, old, "to", latest, "same home, identity and settings");
}
try {
  const first = await setup();
  try {
    await choose(first.page, "B", "B studio");
    await button(ui(first.page), "Collapse group B studio").click();
    await title(ui(first.page)).waitFor({ state: "hidden" });
  } finally { await first.ctx.close(); }
  for (const key of "BA") {
    await upgrade(key);
    const { ctx, page, errors } = await open("AB", { profile: first.profile });
    try {
      await validate(page, async () => {
        await selected(page, "B");
        await expectSingle(page, "B");
        assert.equal(await page.getByTestId("plugin-execution-approval").count(), 0);
        await button(ui(page), "Expand group B studio").click();
        assert.equal((await styleOf(ui(page))).icon, "orange");
        await choose(page, "A", "A studio");
        assert.equal((await styleOf(ui(page))).icon, "blue");
        await choose(page, "all", "A studio");
        assert.equal((await styleOf(panel(page, "A"))).icon, "blue");
        assert.equal((await styleOf(panel(page, "B"))).icon, "orange");
        await choose(page, "B", "B studio");
        await button(ui(page), "Collapse group B studio").click();
        await title(ui(page)).waitFor({ state: "hidden" });
        assert.deepEqual(errors, []);
        report.steps.push({ web: key === "B" ? old : latest, A: key === "B" ? old : latest, B: latest,
          preservedIdentity: true, retainedScope: "B", retainedCollapse: true, distinctIcons: true });
      });
    } finally { await ctx.close(); }
  }
  report.after = state();
  report.changes = watcher.changes;
  assert.deepEqual(report.after, report.before);
  assert.deepEqual(report.changes, []);
  writeFileSync("upgrade-evidence.json", JSON.stringify(report, null, 2) + "\n");
  console.log("PASS upgrade with unchanged client profile, permissions, choice and collapse, zero settings writes");
} finally { watcher.stop(); }

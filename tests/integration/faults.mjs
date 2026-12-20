import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { cli, hosts, plugin, registry } from "./browser.mjs";
import { setup, ui, text, title, pick, button, panel, selected, choose, validate, state, beginWatch, eventually, backup, fixture, keyFor, deviceDoc, expectSingle } from "./checks.mjs";

const report = {};
async function permissions() {
  const before = state();
  const watcher = beginWatch();
  const { page, ctx } = await setup("AB", { allowSecond: false });
  try {
    await validate(page, async () => {
      await choose(page, "B");
      await ui(page).getByText(/not ready/).waitFor();
      assert.equal(await title(ui(page)).count(), 0);
      assert.equal(await text(ui(page), "A studio").count(), 0);
      await choose(page, "all", "A studio");
      await panel(page, "B").getByText(/not ready/).waitFor();
      assert.equal(await text(panel(page, "B"), "B studio").count(), 0);
      await choose(page, "A", "A studio");
      await expectSingle(page, "A");
      report.blocked = "declined second execution, no fallback, other section remains available";
    });
  } finally {
    await ctx.close();
    watcher.stop();
    assert.deepEqual(watcher.changes, []);
    assert.deepEqual(before, state());
  }
  console.log("PASS real plugin denial");
}

async function documents() {
  const restore = backup("B");
  for (const name of ["display", "workspace-order", "pinned-order", "appearance", "groups"]) fixture("B", name, null);
  const old = {
    [keyFor("display")]: deviceDoc({ showSearchField: false, filters: { hosts: [hosts.A.serverId] } }),
    [keyFor("pinned-order")]: deviceDoc({ order: ["old-device-value"] }),
    [keyFor("workspace-order")]: deviceDoc({ projects: { historical: ["old-device-value"] } }),
  };
  const watcher = beginWatch();
  const before = state();
  const { page, ctx } = await setup("AB", { extra: old });
  try {
    await validate(page, async () => {
      await choose(page, "B");
      await title(ui(page)).waitFor();
      assert.equal(await text(ui(page), "A studio").count(), 0);
      assert.equal(await ui(page).getByRole("textbox", { name: "Search workspaces" }).count(), 1);
      await choose(page, "all", "A studio");
      await title(panel(page, "B")).waitFor();
      assert.deepEqual(state(), before);
      assert.deepEqual(watcher.changes, []);
      report.missing = { writes: [], preservedLegacyValues: true };
      for (const [key, value] of Object.entries(old)) {
        assert.equal(await page.evaluate((k) => localStorage.getItem(k), key), value);
      }
      console.log("PASS missing host documents and historical device data");
      watcher.stop();
      restore();
      fixture("B", "groups", { groups: [{ id: "broken", name: "" }] });
      const invalid = state();
      await button(ui(page), "Refresh").click();
      await panel(page, "B").getByText(/Could not read/).waitFor();
      await text(panel(page, "A"), "A studio").waitFor();
      await choose(page, "B");
      await ui(page).getByText(/Could not read/).waitFor();
      assert.equal(await button(ui(page), "New group").count(), 0);
      assert.equal(await title(ui(page)).count(), 0);
      assert.deepEqual(state(), invalid);
      restore();
      await button(ui(page), "Retry").click();
      await expectSingle(page, "B");
      report.invalid = "isolated read failure, no editing or reset, retry recovered";
      console.log("PASS invalid localized to B and retry");
    });
  } finally {
    watcher.stop();
    await ctx.close();
    restore();
    plugin("B", "reload");
  }
}

async function connectivity() {
  const before = state();
  const watcher = beginWatch();
  const { page, ctx, errors } = await setup();
  let stopped = false;
  const startB = async () => {
    const child = spawn("./cmd", ["B", "daemon", "run"], { stdio: "ignore" });
    child.unref();
    await eventually(async () => {
      const response = await fetch("http://127.0.0.1:44174/api/status");
      return response.ok && (await response.json()).serverId === hosts.B.serverId;
    }, 30000);
    stopped = false;
  };
  try {
    await validate(page, async () => {
      await choose(page, "B", "B studio");
      await button(ui(page), "Group B studio actions").click();
      await text(page, "Edit group…").click();
      await page.getByRole("textbox", { name: "Group name" }).fill("Do not persist");
      // A synthetic click exercises a queued switch even while the modal's scrim covers the bar.
      await pick(page, "A").evaluate((el) => el.click());
      await expectSingle(page, "A");
      await page.getByRole("textbox", { name: "Group name" }).waitFor({ state: "hidden" });
      await choose(page, "B", "B studio");
      cli("B", "daemon", "stop", "--force");
      stopped = true;
      await ui(page).getByText(/offline/).waitFor({ timeout: 25000 });
      await selected(page, "B");
      assert.equal(await title(ui(page)).count(), 0);
      await choose(page, "all", "A studio");
      await panel(page, "B").getByText(/offline/).waitFor();
      await startB();
      await text(panel(page, "B"), "B studio").waitFor({ timeout: 45000 });
      await choose(page, "B", "B studio");
      console.log("PASS offline shell, cancelled edit, reconnect and All refresh");
      for (let i = 0; i < 3; i++) {
        plugin("B", "reload");
        await expectSingle(page, "B");
        await selected(page, "B");
        await page.waitForFunction(() => {
          const c = globalThis[Symbol.for("sidebar-plus-dev.hosts.v1")];
          return c?.members.size === 2 && c.readers.size === 2 && c.listeners.size === 3 &&
            c.members.get(c.owner)?.hostId === c.selected && !c.saving;
        });
      }
      report.listenerCounts = await page.evaluate(() => {
        const c = globalThis[Symbol.for("sidebar-plus-dev.hosts.v1")];
        return { instances: c.members.size, readers: c.readers.size, listeners: c.listeners.size };
      });
      plugin("B", "disable");
      await ui(page).getByText(/not ready/).waitFor();
      assert.equal(await title(ui(page)).count(), 0);
      await selected(page, "B");
      plugin("B", "enable");
      await expectSingle(page, "B");
      console.log("PASS reload cleanup, disabled peer and return");
      await page.evaluate((entries) => localStorage.setItem("@paseo:daemon-registry", JSON.stringify(entries)), registry("A"));
      await page.reload();
      await ui(page).getByText(/selected host was removed/).waitFor();
      assert.equal(await title(ui(page)).count(), 0);
      await choose(page, "A", "A studio");
      assert.equal(await page.getByTestId("sidebar-host-switcher").count(), 0);
      await page.evaluate(() => localStorage.setItem("sidebar.view", "default"));
      await page.reload();
      await page.getByTestId("sidebar-settings").waitFor();
      assert.equal(await ui(page).count(), 0);
      assert.equal(await page.evaluate(() => localStorage.getItem("sidebar.view")), "default");
      report.connectivity = "offline, reconnect, reload, disabled, removed, leave default view alone";
      console.log("PASS removal requires explicit selection, no hijacking");
      assert.deepEqual(errors, []);
    });
  } finally {
    await ctx.close();
    if (stopped) await startB();
    if (plugin("B")[0].status !== "running") plugin("B", "enable");
    watcher.stop();
    report.hostWrites = watcher.changes;
    assert.deepEqual(watcher.changes, []);
    assert.deepEqual(state(), before);
  }
}

await permissions();
await documents();
await connectivity();
writeFileSync("faults-evidence.json", JSON.stringify(report, null, 2) + "\n");

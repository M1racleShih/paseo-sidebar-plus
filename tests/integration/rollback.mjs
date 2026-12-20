import assert from "node:assert/strict";
import { cpSync, mkdtempSync, renameSync, writeFileSync } from "node:fs";
import { hosts, plugin, open, approve } from "./browser.mjs";
import { setup, ui, text, title, choose, validate, state, beginWatch, styleOf, expectSingle } from "./checks.mjs";

const before = state();
const watcher = beginWatch();
const report = { before, single: {}, rollback: {}, mixed: [] };
function swap(key, directory) {
  const target = "/lab/subject-" + key;
  const previous = mkdtempSync("/lab/old-build-");
  renameSync(target, previous + "/files");
  cpSync("/lab/" + directory, target, { recursive: true });
  plugin(key, "reload");
  assert.equal(plugin(key)[0].status, "running");
}
async function checkOne(key, baseline) {
  const { page, ctx, errors } = await open(key, { origin: "http://127.0.0.1:" + hosts[key].port });
  try {
    await validate(page, async () => {
      await approve(page, key);
      const sidebar = page.getByTestId("plugin-sidebar-view");
      await text(sidebar, key + " studio").waitFor();
      assert.equal(await page.getByTestId("sidebar-host-switcher").count(), 0);
      assert.equal(await ui(page).count(), baseline ? 0 : 1);
      const result = { look: await styleOf(sidebar), text: await sidebar.innerText() };
      if (baseline) {
        assert.deepEqual(result, report.single[key]);
        report.rollback[key] = result;
      } else report.single[key] = result;
      assert.deepEqual(errors, []);
      console.log("PASS", baseline ? "original Dev" : "single without switch bar", key);
    });
  } finally { await ctx.close(); }
}
try {
  for (const key of "AB") await checkOne(key, false);
  const [early, late] = [..."AB"].sort((a,b) => hosts[a].serverId.localeCompare(hosts[b].serverId));
  for (const legacy of [late, early]) {
    const modern = legacy === early ? late : early;
    const { page, ctx } = await setup(modern + legacy);
    try {
      await validate(page, async () => {
        await choose(page, modern, modern + " studio");
        swap(legacy, "baseline");
        // Both plugins keep the same installation and sidebar IDs. No change to device trust.
        if (legacy === late) {
          await choose(page, legacy);
          await ui(page).getByText(/same version/).waitFor();
          assert.equal(await title(ui(page)).count(), 0);
          await choose(page, modern, modern + " studio");
          report.mixed.push("new shell warns about peer version and permission, never substitutes the old data");
        } else {
          await ui(page).waitFor({ state: "hidden" });
          await text(page.getByTestId("plugin-sidebar-view"), early + " studio").waitFor();
          report.mixed.push("old entry wins catalog, switcher unavailable until both are upgraded");
        }
        console.log("PASS mixed", legacy, report.mixed.at(-1));
        swap(legacy, "current");
        await expectSingle(page, modern);
      });
    } finally { await ctx.close(); }
  }
  for (const key of "AB") swap(key, "baseline");
  for (const key of "AB") await checkOne(key, true);
  assert.deepEqual(state(), before);
  report.after = state();
  report.changes = watcher.changes;
  assert.deepEqual(watcher.changes, []);
  writeFileSync("rollback-evidence.json", JSON.stringify(report, null, 2) + "\n");
  console.log("PASS rollback through original ID and settings, zero writes");
} finally {
  watcher.stop();
  for (const key of "AB") swap(key, "current");
}

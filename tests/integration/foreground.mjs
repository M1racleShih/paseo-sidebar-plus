import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { hosts, plugin } from "./browser.mjs";
import { setup, ui, panel, text, choose, validate, button, state, beginWatch, backup, fixture, doc } from "./checks.mjs";

const restore = backup("B");
const display = doc("B", "display");
fixture("B", "display", { ...display, hostColors: { [hosts.A.serverId]: "red", [hosts.B.serverId]: "purple" } });
const { page, ctx, errors } = await setup();
try {
  await validate(page, async () => {
    await choose(page, "all", "B studio");
    const b = panel(page, "B");
    const a = panel(page, "A");
    await text(a, "A studio").waitFor();
    const header = button(b, "Switch to Lab B to edit");
    const swatch = await header.locator("svg").first().evaluate((el) => getComputedStyle(el).stroke);
    assert.equal(swatch, "rgb(168, 85, 247)");
    // Firefox headless keeps all tabs visible. Exercise RN Web's real AppState listener
    // with an explicit active event. Electron's separate test switches real window focus.
    const group = doc("B", "groups");
    group.groups[0].name = "Changed in background";
    fixture("B", "groups", group);
    const expected = state();
    const watcher = beginWatch();
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await text(b, "Changed in background").waitFor();
    await text(a, "A studio").waitFor();
    watcher.stop();
    assert.deepEqual(state(), expected);
    assert.deepEqual(watcher.changes, []);
    console.log("PASS simulated web foreground event, host-specific header color");
    fixture("B", "groups", { groups: "invalid" });
    await button(ui(page), "Refresh").click();
    await b.getByText(/Could not read/).waitFor();
    const healthy = await text(a, "A studio").elementHandle();
    restore();
    await button(b, "Retry").click();
    await text(b, "B studio").waitFor();
    assert.ok(await healthy.evaluate((el) => el.isConnected), "healthy partition must remain mounted");
    assert.deepEqual(errors, []);
    writeFileSync("foreground-evidence.json", JSON.stringify({ swatch, simulatedActiveEvent: true,
      healthyPartitionPreserved: true, hostWrites: watcher.changes }, null, 2) + "\n");
    console.log("PASS retry only failed partition");
  });
} finally {
  await ctx.close();
  restore();
  plugin("B", "reload");
}

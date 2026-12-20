import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { hosts } from "./browser.mjs";
import {
  setup, ui, text, title, pick, button, panel, selected, choose, validate, state,
  beginWatch, keyFor, deviceDoc, expectSingle,
} from "./checks.mjs";

const key = keyFor("host-scope");
const before = state();
const watcher = beginWatch();
const { page, ctx, errors } = await setup("AB", { extra: { [key]: "invalid" } });
try {
  await validate(page, async () => {
    const area = ui(page);
    const notice = area.getByText(/this device’s sidebar selection/);
    const saved = () => page.evaluate((k) => localStorage.getItem(k), key);
    const replace = (value) => page.evaluate(([k, v]) => localStorage.setItem(k, v), [key, value]);
    await notice.waitFor();
    assert.equal(await title(area).count(), 0);
    assert.equal(await button(area, "New group").count(), 0);
    assert.equal(await saved(), "invalid");
    await replace(deviceDoc({ selected: hosts.B.serverId }));
    await button(area, "Retry").click();
    await expectSingle(page, "B");
    await selected(page, "B");
    console.log("PASS invalid device selection is not overwritten, reloading restores B");

    // A different writer wins the shared device revision before a new selection is saved.
    const winner = deviceDoc({ selected: "all" });
    await replace(winner);
    await pick(page, "A").click();
    await area.getByText(/Could not save this device/).waitFor();
    assert.equal(await pick(page, "B").getAttribute("aria-disabled"), "true");
    assert.equal(await title(area).count(), 0);
    assert.equal(await button(area, "New group").count(), 0);
    assert.equal(await saved(), winner);
    await button(area, "Retry").click();
    await text(panel(page, "A"), "A studio").waitFor();
    await text(panel(page, "B"), "B studio").waitFor();
    await selected(page, "all");
    await choose(page, "B", "B studio");
    await expectSingle(page, "B");
    assert.deepEqual(errors, []);
    assert.deepEqual(state(), before);
    assert.deepEqual(watcher.changes, []);
    writeFileSync("device-evidence.json", JSON.stringify({
      invalidPreserved: true, restoredAfterRepair: "B", concurrentSelectionPreserved: "all", writes: watcher.changes,
    }, null, 2) + "\n");
    console.log("PASS concurrent device selection survives stale write, scope and buttons recover");
  });
} finally {
  watcher.stop();
  await ctx.close();
}

import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { createPaseoClient } from "@getpaseo/client";
import { hosts } from "./browser.mjs";
import { setup, ui, panel, button, choose, validate, state, beginWatch, styleOf } from "./checks.mjs";

// A project file can change without a matching push event for the app's cached ProjectRef.
const source = hosts.B.dir + "/icon.svg";
assert.equal(source, "/lab/home-B/Twin/icon.svg");
const original = readFileSync(source, "utf8");
assert.ok(original.includes('fill="orange"'));
const api = createPaseoClient({ url: "ws://127.0.0.1:44174/ws" });
await api.connect();
assert.equal((await api.hosts.list()).self.serverId, hosts.B.serverId);
const revision = async () => (await api.projects.list()).projects.find((p) => p.projectRootPath === hosts.B.dir).projectIconRevision;
// 0.22.1 caches automatic icons in the daemon for five minutes. Keep the process
// and client alive, and wait for the public API to report each revision before refreshing.
async function waitForRevision(predicate) {
  const deadline = Date.now() + 360000;
  do {
    const found = await revision();
    if (predicate(found)) return found;
    await delay(5000);
  } while (Date.now() < deadline);
  throw new Error("Daemon has not published the expected icon revision");
}
const first = await revision();
const before = state();
const watch = beginWatch();
const { page, ctx, errors } = await setup();
try {
  await validate(page, async () => {
    await choose(page, "all", "B studio");
    const a = panel(page, "A"), b = panel(page, "B");
    assert.equal((await styleOf(b)).icon, "orange");
    assert.equal((await styleOf(a)).icon, "blue");
    writeFileSync(source, original.replace('fill="orange"', 'fill="purple"'));
    const updated = await waitForRevision((value) => value !== first);
    assert.match(updated, /^automatic:[0-9a-f]{64}$/);
    console.log("B published changed revision", updated);
    const previous = await b.locator("img").first().elementHandle();
    await button(ui(page), "Refresh").click();
    await page.waitForFunction((old) => !old.isConnected, previous);
    assert.equal((await styleOf(b)).icon, "purple");
    assert.equal((await styleOf(a)).icon, "blue");
    await choose(page, "B", "B studio");
    assert.equal((await styleOf(ui(page))).icon, "purple");
    await choose(page, "all", "B studio");
    assert.equal((await styleOf(b)).icon, "purple");
    const row = await b.locator("img").first().elementHandle();
    writeFileSync(source, original);
    await waitForRevision((value) => value === first);
    console.log("B published restored revision", first);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await page.waitForFunction((old) => !old.isConnected, row);
    assert.equal((await styleOf(b)).icon, "orange");
    assert.equal((await styleOf(a)).icon, "blue");
    assert.deepEqual(errors, []);
    assert.deepEqual(state(), before);
    assert.deepEqual(watch.changes, []);
    writeFileSync("icons-evidence.json", JSON.stringify({
      initial: first, changed: updated, restored: await revision(), single: "purple",
      refreshed: "purple", foreground: "orange", otherHost: "blue", writes: watch.changes,
    }, null, 2) + "\n");
    console.log("PASS changed B icon refreshed by revision in All, single and return to foreground");
  });
} finally {
  watch.stop();
  await ctx.close();
  if (readFileSync(source, "utf8") !== original) writeFileSync(source, original);
  await api.close();
}

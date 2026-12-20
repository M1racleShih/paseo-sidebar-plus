import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { approve, debug, hosts, id, open, plugin, selection, snapshot } from "./browser.mjs";

const initial = { A: snapshot("A"), B: snapshot("B") };
const evidence = { initial, rounds: [] };
for (const order of ["AB", "BA"]) {
  const [first, second] = order;
  const before = { A: snapshot("A"), B: snapshot("B") };
  for (const key of order) {
    const [entry] = plugin(key);
    assert.equal(entry.id, id);
    if (key === first && entry.status !== "running") plugin(key, "enable");
    if (key === second && entry.status !== "disabled") plugin(key, "disable");
  }
  const { page, ctx, errors, events } = await open(order);
  const round = { order, mounted: [], panels: [] };
  try {
    const mounted = page.getByTestId("mounted");
    const select = async (key) => {
      await page.getByTestId("pick-" + hosts[key].label).click();
      await verify(key);
    };
    const verify = async (key) => {
      const file = hosts[key].settings + "/groups.json";
      const group = JSON.parse(readFileSync(file)).values.groups[0];
      const hash = snapshot(key)["groups.json"].hash;
      const expected = [hosts[key].label, key + " studio", group.color, key === "A" ? "blue" : "orange", hash].join("|");
      await page.getByTestId("mounted").filter({ hasText: expected }).waitFor();
      assert.equal(await mounted.innerText(), expected);
      assert.equal(await page.getByTestId("plugin-sidebar-view").count(), 1);
      assert.equal(await page.evaluate(() => localStorage.getItem("sidebar.view")), selection);
      round.mounted.push(expected);
      console.log("Verified", expected.slice(0, 32));
    };
    await approve(page, first);
    await verify(first);
    plugin(second, "enable");
    await approve(page, second);
    await page.waitForFunction(() => {
      const bus = globalThis[Symbol.for("sidebar-plus-dev.p0.v1")];
      return bus?.markers.size === 2 && [...bus.markers.values()].every((m) => m.mark.includes("automatic:"));
    });
    await verify(first);
    await select("A");
    await select("B");
    if (order === "AB") {
      await page.getByTestId("recolor").click();
      await mounted.filter({ hasText: "B studio|green|orange" }).waitFor();
      assert.notEqual(snapshot("B")["groups.json"].hash, initial.B["groups.json"].hash);
      await verify("B");
    }
    await select("A");
    await page.getByTestId("pick-All").click();
    for (const key of "AB") {
      const panel = await page.getByTestId("marker-" + key + " studio").innerText();
      assert.ok(panel.startsWith(key === "A" ? "A studio|blue|blue|automatic:" : "B studio|green|orange|automatic:"), panel);
      round.panels.push(panel);
    }
    assert.notEqual(round.panels[0].split(":").pop(), round.panels[1].split(":").pop());
    assert.equal(await page.getByTestId("recolor").count(), 0);
    await select("B");
    await select("A");
    const after = { A: snapshot("A"), B: snapshot("B") };
    assert.deepEqual(after.A, before.A);
    const expectedB = { ...before.B };
    if (order === "AB") expectedB["groups.json"] = after.B["groups.json"];
    assert.deepEqual(after.B, expectedB);
    assert.deepEqual(errors, []);
    round.registrations = events.filter((e) => e.includes("P0 registered") || e.includes("P0 released"));
    assert.equal(round.registrations.filter((e) => e.includes("registered")).length -
      round.registrations.filter((e) => e.includes("released")).length, 1);
    evidence.rounds.push(round);
    console.log("PASS", order, "A unchanged, B " + (order === "AB" ? "only group color" : "unchanged"));
  } catch (err) {
    await debug(page);
    throw err;
  } finally {
    await ctx.close();
  }
}
evidence.final = { A: snapshot("A"), B: snapshot("B") };
writeFileSync("p0-evidence.json", JSON.stringify(evidence, null, 2) + "\n");

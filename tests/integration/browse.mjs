import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { hosts, open } from "./browser.mjs";
import { setup, ui, pick, selected, choose, panel, title, button, text, validate, styleOf, expectSingle, keyFor, deviceDoc, state, beginWatch } from "./checks.mjs";

const legacy = deviceDoc({ filters: { hosts: [hosts.B.serverId], projects: [hosts.B.projectKey], labels: ["old"] } });
const report = { before: state(), rounds: [] };
const watcher = beginWatch();
for (const order of ["AB", "BA"]) {
  const driver = await setup(order, { extra: { [keyFor("display")]: legacy } });
  const { page, errors, profile } = driver;
  const round = { order, links: [], appearances: {} };
  try {
    await validate(page, async () => {
      await selected(page, order[0]);
      for (const key of "ABA") {
        await choose(page, key, key + " studio");
        await expectSingle(page, key);
        const look = await styleOf(ui(page));
        assert.equal(look.icon, key === "A" ? "blue" : "orange");
        if (round.appearances[key]) assert.deepEqual(look, round.appearances[key]);
        round.appearances[key] = look;
      }
      assert.notEqual(round.appearances.A.color, round.appearances.B.color);
      const search = ui(page).getByRole("textbox", { name: "Search workspaces" });
      await search.fill("No such label");
      await text(ui(page), "No workspaces match").waitFor();
      await choose(page, "B", "B studio");
      assert.equal(await search.inputValue(), "");
      await button(ui(page), "Collapse group B studio").click();
      await button(ui(page), "Expand group B studio").waitFor();
      await choose(page, "A", "No workspaces match");
      assert.equal(await search.inputValue(), "No such label");
      await search.fill("");
      await title(ui(page)).waitFor();
      await choose(page, "B", "B studio");
      await button(ui(page), "Expand group B studio").click();
      await title(ui(page)).waitFor();
      await choose(page, "all", "A studio");
      await text(panel(page, "B"), "B studio").waitFor();
      assert.equal(await title(ui(page)).count(), 2);
      assert.equal(await ui(page).getByRole("button", { name: /actions|archive|preferences|New group|New workspace/i }).count(), 0);
      for (const key of "AB") assert.deepEqual(await styleOf(panel(page, key)), round.appearances[key]);
      await ui(page).screenshot({ path: "browse-" + order + ".png" });
      await search.fill("Lab A");
      await title(panel(page, "B")).waitFor({ state: "hidden" });
      await choose(page, order[1], order[1] + " studio");
      await choose(page, "all", "A studio");
      assert.equal(await search.inputValue(), "Lab A");
      await title(panel(page, "B")).waitFor({ state: "hidden" });
      assert.equal(await title(panel(page, "A")).count(), 1);
      await search.fill("");
      for (const key of "BA") {
        await button(panel(page, key), "Open workspace Twin workspace").click();
        await page.waitForURL((url) => url.href.includes(hosts[key].serverId) && url.href.includes(hosts[key].workspaceId));
        round.links.push({ expectedHost: key, hostAndWorkspaceMatched: true });
        await selected(page, "all");
      }
      await button(ui(page), "Refresh").click();
      await text(panel(page, "A"), "A studio").waitFor();
      await text(panel(page, "B"), "B studio").waitFor();
      // Exercise fast input while a new provider is mounting and storage writes are pending.
      for (const key of ["B", "A", "all", "B", "A", "B"]) {
        await pick(page, key).evaluate((element) => element.click());
      }
      await selected(page, "B");
      await expectSingle(page, "B");
      assert.equal(await page.evaluate((k) => localStorage.getItem(k), keyFor("display")), legacy);
      assert.deepEqual(errors, []);
    });
  } finally {
    await driver.ctx.close();
  }
  const reopened = await open(order, { profile });
  try {
    await validate(reopened.page, async () => {
      await selected(reopened.page, "B");
      await expectSingle(reopened.page, "B");
      await choose(reopened.page, "all", "B studio");
      await reopened.page.reload();
      await text(panel(reopened.page, "A"), "A studio").waitFor();
      await text(panel(reopened.page, "B"), "B studio").waitFor();
      await selected(reopened.page, "all");
      assert.deepEqual(reopened.errors, []);
      round.restored = ["B", "all"];
    });
  } finally {
    await reopened.ctx.close();
  }
  report.rounds.push(round);
  console.log("PASS", order, "switches, search, collapses, colors, icons, links, rapid taps, restart");
}
report.after = state();
watcher.stop();
report.writes = watcher.changes;
assert.deepEqual(report.before, report.after);
assert.deepEqual(report.writes, []);
writeFileSync("browse-evidence.json", JSON.stringify(report, null, 2) + "\n");

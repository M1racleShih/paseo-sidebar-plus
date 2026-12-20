import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createPaseoClient } from "@getpaseo/client";
import { hosts, plugin } from "./browser.mjs";
import { setup, ui, title, button, text, choose, validate, state, beginWatch, eventually, backup, fixture, doc } from "./checks.mjs";

const before = state();
const restore = backup("B");
const extra = [];
const result = {};
const api = createPaseoClient({ url: "ws://127.0.0.1:44174/ws" });
await api.connect();
assert.equal((await api.hosts.list()).self.serverId, hosts.B.serverId);
const color = async (node) => node.evaluate((el) => getComputedStyle(el).color);
try {
  const directory = "/lab/home-B/Second project";
  mkdirSync(directory, { recursive: true });
  for (const [path, name] of [[directory, "Other workspace"], [hosts.B.dir, "Temporary one"], [hosts.B.dir, "Temporary two"]]) {
    const ws = await api.workspaces.create({ source: { kind: "directory", path }, title: name });
    extra.push(ws);
    await ws.setLabel("For B", { assigned: true });
  }
  fixture("B", "display", { ...doc("B", "display"), sectionRowLimit: 1 });
  const initial = state();
  const watch = beginWatch();
  const { page, ctx, errors } = await setup();
  try {
    await validate(page, async () => {
      const root = ui(page);
      const options = () => button(root, "Display preferences").click();
      const sw = (label) => page.getByRole("switch", { name: label, exact: true });
      const overlay = page.locator("#overlay-root");
      const close = async () => {
        await page.keyboard.press("Escape");
        await sw("Search field").waitFor({ state: "hidden" });
      };
      await choose(page, "B", "B studio");
      await button(root, "Show 2 more").click();
      await text(root, "Temporary one").waitFor();
      await text(root, "Temporary two").waitFor();
      await title(root).waitFor();
      const on = await color(title(root));
      await options();
      assert.equal(await page.getByRole("button", { name: /^Host filter:/ }).count(), 0);
      await button(page, "Project filter: All projects").click();
      await overlay.getByRole("checkbox", { name: "Twin", exact: true }).click();
      await close();
      await text(root, "Other workspace").waitFor({ state: "hidden" });
      await options();
      await button(page, "Labels filter: All labels").click();
      await overlay.getByRole("checkbox", { name: "Shared label", exact: true }).click();
      await close();
      await text(root, "Temporary one").waitFor({ state: "hidden" });
      await title(root).waitFor();
      await choose(page, "A", "A studio");
      assert.equal(await button(root, "Clear filters").count(), 0);
      await choose(page, "B", "B studio");
      await button(root, "Clear filters").waitFor();
      assert.equal(await text(root, "Other workspace").count(), 0);
      assert.equal(await text(root, "Temporary one").count(), 0);
      await button(root, "Clear filters").click();
      await text(root, "Other workspace").waitFor();
      await button(root, "Show 2 more").waitFor();
      assert.deepEqual(state(), initial);
      assert.deepEqual(watch.changes, []);
      result.deviceFiltersAndCap = true;
      console.log("PASS pagination, project and label filter isolation, no host writes");
      await options();
      await sw("Use project colors for workspace titles").click();
      await eventually(() => doc("B", "display").useProjectColorForTitles === false);
      await close();
      if (await button(root, "Show 2 more").isVisible()) await button(root, "Show 2 more").click();
      await title(root).waitFor();
      const off = await color(title(root));
      assert.notEqual(on, off);
      await options();
      await sw("Use project colors for workspace titles").click();
      await eventually(() => doc("B", "display").useProjectColorForTitles === true);
      await close();
      assert.equal(await color(title(root)), on);
      result.titleToggle = { on, off };
      await button(root, "Project Twin actions").click();
      await text(page, "Edit project…").click();
      await page.getByRole("radio", { name: "Color: none" }).click();
      await button(page, "Save").click();
      await eventually(() => doc("B", "appearance").projects[hosts.B.projectKey].color === null);
      assert.equal(await color(title(root)), off);
      result.noColorFallback = true;
      console.log("PASS #39 toggle and fallback");
      const original = await title(root).boundingBox();
      const moved = text(root, "Temporary two");
      await moved.hover();
      const from = await moved.boundingBox();
      await page.mouse.move(from.x + 10, from.y + 6);
      await page.mouse.down();
      await page.mouse.move(from.x + 10, from.y - 8, { steps: 4 });
      await page.mouse.move(original.x + 12, original.y > from.y ? original.y + 20 : original.y - 4, { steps: 16 });
      await page.mouse.up();
      await eventually(() => doc("B", "workspace-order").projects[hosts.B.projectKey].length === 3);
      result.workspaceDrag = true;
      await button(root, "Project Twin actions").click();
      await text(page, "Archive workspaces…").click();
      await overlay.getByRole("checkbox", { name: "Temporary one", exact: true }).waitFor();
      assert.equal(await overlay.getByRole("checkbox", { name: "Twin workspace", exact: true }).count(), 1);
      assert.equal(await overlay.getByRole("checkbox", { name: "Other workspace", exact: true }).count(), 0);
      await text(overlay, "None").click();
      for (const name of ["Temporary one", "Temporary two"]) {
        await overlay.getByRole("checkbox", { name, exact: true }).click();
      }
      await button(overlay, "Archive 2 workspaces").click();
      await eventually(async () => {
        const ids = new Set((await api.workspaces.list()).entries.map((e) => e.id));
        return ids.has(hosts.B.workspaceId) && ids.has(extra[0].id) && !ids.has(extra[1].id) && !ids.has(extra[2].id);
      });
      await choose(page, "A", "A studio");
      await title(root).waitFor();
      assert.deepEqual(state().A, before.A);
      assert.ok(watch.changes.every(([key, name]) => key === "B" &&
        ["display.json", "appearance.json", "workspace-order.json"].includes(name)));
      assert.deepEqual(errors, []);
      result.archivedOnlySelectedTwo = true;
      result.writes = watch.changes;
      writeFileSync("preferences-evidence.json", JSON.stringify(result, null, 2) + "\n");
      console.log("PASS workspace drag and two-item archive scoped to B only");
    });
  } finally { watch.stop(); await ctx.close(); }
} finally {
  const active = new Set((await api.workspaces.list()).entries.map((row) => row.id));
  for (const item of extra) if (active.has(item.id)) await item.archive();
  await api.close();
  restore();
  plugin("B", "reload");
}

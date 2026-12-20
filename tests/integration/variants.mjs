import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { createPaseoClient } from "@getpaseo/client";
import { hosts, plugin } from "./browser.mjs";
import { setup, ui, button, text, panel, title, choose, validate, state, beginWatch, eventually, backup, fixture, doc } from "./checks.mjs";

const collision = "wks_" + randomBytes(8).toString("hex");
const rows = {};
const cleanup = [];
const restore = [backup("A"), backup("B")];
const report = {};
async function prepare(k) {
  const h = hosts[k];
  const api = createPaseoClient({ url: "ws://127.0.0.1:" + h.port + "/ws" });
  await api.connect();
  cleanup.push(() => api.close());
  const add = async (path, name, options = {}) => {
    const w = await api.workspaces.create({ source: { kind: "directory", path }, title: name, ...options });
    cleanup.push(() => w.archive());
    return w;
  };
  const other = await add(h.dir, "Collision", { workspaceId: collision });
  assert.equal(other.id, collision);
  assert.equal(other.projectId, JSON.parse(h.projectKey)[1]);
  const original = api.workspaces.ref(h.workspaceId);
  cleanup.push(() => original.setPinned(false));
  await other.setLabel("Special", { assigned: true });
  const local = "/lab/home-" + k;
  const repo = local + "/Same repo";
  mkdirSync(repo, { recursive: true });
  if (!existsSync(repo + "/.git")) {
    execFileSync("git", ["init", "-q", repo]);
    execFileSync("git", ["-C", repo, "remote", "add", "origin", "https://example.invalid/synthetic/twin.git"]);
  }
  const remote = await add(repo, "Shared remote");
  const backgroundDir = local + "/Background only";
  mkdirSync(backgroundDir, { recursive: true });
  await add(backgroundDir, "Hidden " + k, { background: true });
  const ref = (w) => JSON.stringify([h.serverId, w.id]);
  const workspaceOrder = k === "A" ? [ref(other), ref(original)] : [ref(original), ref(other)];
  const pinOrder = [...workspaceOrder].reverse();
  const remoteKey = JSON.stringify([h.serverId, remote.projectId]);
  const g = doc(k, "groups");
  g.membership[remoteKey] = "shared";
  g.projectOrder = k === "A" ? [remoteKey, h.projectKey] : [h.projectKey, remoteKey];
  g.groups.push({ id: "empty", name: "Empty " + k });
  fixture(k, "groups", g);
  fixture(k, "workspace-order", { projects: { [h.projectKey]: workspaceOrder } });
  fixture(k, "pinned-order", { order: [pinOrder[0], "invisible", pinOrder[1]] });
  fixture(k, "display", { ...doc(k, "display"), showSearchField: k !== "A", showBackground: k === "B" });
  rows[k] = { original, other, remote, pinOrder };
}
const colorOf = (row) => row.evaluate((el) => getComputedStyle(el).color);
const beforeIn = async (root, first, second) => {
  const labels = (await root.innerText()).split("\n");
  assert.ok(labels.includes(first) && labels.includes(second) && labels.indexOf(first) < labels.indexOf(second),
    JSON.stringify({ labels, first, second }));
};
const checkOnlyBrowse = (start, watch) => {
  watch.stop();
  assert.deepEqual(start, state());
  assert.deepEqual(watch.changes, []);
};
try {
  for (const k of "AB") await prepare(k);
  const start = state();
  const watch = beginWatch();
  const { page, ctx, errors } = await setup();
  try {
    await validate(page, async () => {
      const root = ui(page);
      await choose(page, "A", "Collision");
      assert.equal(await root.getByRole("textbox", { name: "Search workspaces" }).count(), 0);
      assert.equal(await text(root, "Hidden A").count(), 0);
      await text(root, "Empty A").waitFor();
      await text(root, "No projects yet").waitFor();
      await beforeIn(root, "Collision", "Twin workspace");
      await beforeIn(root, "Same repo", "Twin");
      await choose(page, "B", "Hidden B");
      assert.equal(await text(root, "Hidden A").count(), 0);
      await beforeIn(root, "Twin workspace", "Collision");
      await beforeIn(root, "Twin", "Same repo");
      await choose(page, "all", "Empty A");
      await text(panel(page, "B"), "Empty B").waitFor();
      for (const k of "AB") {
        const part = panel(page, k);
        await text(part, "Shared remote").waitFor();
        assert.equal(await text(part, "Collision").count(), 1);
        await text(part, "Collision").click();
        await page.waitForURL((u) => u.href.includes(hosts[k].serverId) && u.href.includes(collision));
      }
      await beforeIn(panel(page, "A"), "Collision", "Twin workspace");
      await beforeIn(panel(page, "B"), "Twin workspace", "Collision");
      report.project = "shared local workspace ID and Git remote, reverse manual project/row order, empty group, hidden search, background policy";
      console.log("PASS", report.project);
      for (const k of "AB") {
        await rows[k].original.setPinned(true);
        await rows[k].other.setPinned(true);
      }
      for (const k of "AB") {
        const part = panel(page, k);
        await text(part, "Pinned").waitFor();
        await text(part, "Twin").first().waitFor();
        await eventually(async () => await button(part, "Collapse project Twin").count() === 1);
        assert.equal(await colorOf(title(part)), await colorOf(text(part, "Collision")));
      }
      await beforeIn(panel(page, "A"), "Twin workspace", "Collision");
      await beforeIn(panel(page, "B"), "Collision", "Twin workspace");
      assert.notEqual(await colorOf(title(panel(page, "A"))), await colorOf(title(panel(page, "B"))));
      await choose(page, "B", "Pinned");
      await button(root, "New workspace in Twin").waitFor();
      await button(root, "Collapse pinned workspaces").click();
      await title(root).waitFor({ state: "hidden" });
      await choose(page, "A", "Pinned");
      await title(root).waitFor();
      await choose(page, "B", "Pinned");
      await button(root, "Expand pinned workspaces").click();
      await title(root).waitFor();
      report.pinned = "fully pinned project retained, distinct order, independent pin collapse and title colors";
      console.log("PASS", report.pinned);
      checkOnlyBrowse(start, watch);
      const pinnedSource = text(root, "Twin workspace");
      await pinnedSource.hover();
      const from = await pinnedSource.boundingBox();
      const to = await text(root, "Collision").boundingBox();
      await page.mouse.move(from.x + 8, from.y + 6);
      await page.mouse.down();
      await page.mouse.move(from.x + 9, from.y - 8, { steps: 4 });
      await page.mouse.move(to.x + 10, to.y + 2, { steps: 12 });
      await page.mouse.up();
      await eventually(() => doc("B", "pinned-order").order[0] === rows.B.pinOrder[1]);
      assert.deepEqual(doc("B", "pinned-order").order, [rows.B.pinOrder[1], "invisible", rows.B.pinOrder[0]]);
      assert.deepEqual(start.A, state().A);
      console.log("PASS drop retained hidden pinned slot");
      report.pinDrag = true;
      for (const k of "AB") {
        await rows[k].original.setPinned(false);
        await rows[k].other.setPinned(false);
        fixture(k, "display", { ...doc(k, "display"), grouping: k === "A" ? "status" : "label", sectionRowLimit: 1 });
      }
      const modeState = state();
      const modeWatch = beginWatch();
      await page.reload();
      await button(root, "Collapse Shared label").waitFor();
      await choose(page, "all");
      const a = panel(page, "A"), b = panel(page, "B");
      await button(a, "Collapse Done").waitFor();
      await button(b, "Collapse Shared label").waitFor();
      await button(b, "Collapse Special").waitFor();
      assert.equal(await button(a, "Collapse Shared label").count(), 0);
      assert.equal(await colorOf(title(a)), await colorOf(text(a, "Collision")));
      assert.equal(await colorOf(title(b)), await colorOf(text(b, "Collision")));
      assert.notEqual(await colorOf(title(a)), await colorOf(title(b)));
      await root.screenshot({ path: "status-label.png" });
      checkOnlyBrowse(modeState, modeWatch);
      report.flat = "status and label sections independently scoped and colored";
      console.log("PASS", report.flat);
      assert.deepEqual(errors, []);
    });
  } finally {
    watch.stop();
    await ctx.close();
  }
  writeFileSync("variants-evidence.json", JSON.stringify(report, null, 2) + "\n");
} finally {
  for (const fn of cleanup.reverse()) await fn();
  for (const fn of restore) fn();
  for (const k of "AB") plugin(k, "reload");
}

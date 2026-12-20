import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { hosts, cli, plugin } from "./browser.mjs";
import { setup, ui, button, text, pick, selected, choose, validate, state, beginWatch, eventually, backup, fixture, doc } from "./checks.mjs";

// Pause only the sole test plugin child of B, within the isolated PID and network namespaces.
function pluginPid() {
  assert.equal(execFileSync("ip", ["-o", "link", "show"], { encoding: "utf8" }).trim().split("\n").length, 1);
  const info = JSON.parse(cli("B", "--json", "daemon", "status"));
  assert.equal(info.home, "/lab/home-B/paseo");
  assert.equal(info.serverId, hosts.B.serverId);
  const children = readFileSync("/proc/" + info.workerPid + "/task/" + info.workerPid + "/children", "utf8");
  const candidates = children.trim().split(/\s+/).filter((pid) => {
    if (!pid) return false;
    try {
      const args = readFileSync("/proc/" + pid + "/cmdline", "utf8").split("\0");
      return args[0] === "/lab/bin/node" && args[1]?.startsWith("/lab/") && args[1].endsWith("/plugins/plugin-process.js");
    } catch { return false; }
  });
  assert.equal(candidates.length, 1);
  return Number(candidates[0]);
}
const restore = backup("B");
const group = doc("B", "groups");
group.groups.push({ id: "another", name: "Another B" });
fixture("B", "groups", group);
const before = state();
const watch = beginWatch();
const route = "/h/" + hosts.B.serverId + "/workspace/" + hosts.B.workspaceId;
const { page, ctx, errors } = await setup("AB", { route });
const result = {};
try {
  await validate(page, async () => {
    const root = ui(page);
    await selected(page, "B");
    await text(root, "B studio").waitFor();
    console.log("PASS first multi-host load follows active B despite A executing first");
    result.activeWorkspace = "B";
    const source = text(root, "Another B");
    await source.hover();
    const from = await source.boundingBox();
    const to = await text(root, "B studio").boundingBox();
    await page.mouse.move(from.x + 10, from.y + 6);
    await page.mouse.down();
    await page.mouse.move(from.x + 10, from.y - 9, { steps: 4 });
    await page.mouse.move(to.x + 12, to.y - 3, { steps: 18 });
    await pick(page, "A").evaluate((el) => el.click());
    await page.mouse.up();
    await text(root, "A studio").waitFor();
    await choose(page, "B", "B studio");
    assert.deepEqual(state(), before);
    assert.deepEqual(watch.changes, []);
    result.interruptedDragWrites = [];
    console.log("PASS switched during drag, no stale or cross-host drop");
    await button(root, "Group B studio actions").click();
    await text(page, "Edit group…").click();
    await page.getByRole("textbox", { name: "Group name" }).fill("Committed on B");
    const pid = pluginPid();
    process.kill(pid, "SIGSTOP");
    try {
      await button(page, "Save").click({ timeout: 2500 });
      await page.waitForFunction(() => globalThis[Symbol.for("sidebar-plus-dev.hosts.v1")].saving !== null,
        undefined, { timeout: 2500 });
      await pick(page, "A").evaluate((el) => el.click());
      await selected(page, "B");
      assert.deepEqual(state(), before);
      result.locked = true;
    } finally {
      process.kill(pid, "SIGCONT");
    }
    await text(root, "Committed on B").waitFor();
    await eventually(() => doc("B", "groups").groups[0].name === "Committed on B");
    await choose(page, "A", "A studio");
    assert.deepEqual(state().A, before.A);
    assert.ok(watch.changes.length > 0 && watch.changes.every(([host, name]) => host === "B" && name === "groups.json"));
    result.writes = [...watch.changes];
    console.log("PASS B save locks switching until acknowledged, A untouched");
    // Hold a genuine preview request past a switch and ensure its reply is ignored.
    process.kill(pid, "SIGSTOP");
    try {
      await pick(page, "all").click({ timeout: 2500 });
      await text(root, "A studio").waitFor({ timeout: 3500 });
      assert.equal(await text(root, "Committed on B").count(), 0);
      await pick(page, "A").click({ timeout: 2000 });
    } finally {
      process.kill(pid, "SIGCONT");
    }
    await text(root, "A studio").waitFor();
    await selected(page, "A");
    assert.equal(await text(root, "Committed on B").count(), 0);
    await choose(page, "all", "Committed on B");
    await text(root, "A studio").waitFor();
    assert.deepEqual(errors, []);
    result.staleReplyIgnored = true;
    writeFileSync("guard-evidence.json", JSON.stringify(result, null, 2) + "\n");
    console.log("PASS delayed All read isolated from current A");
  });
} finally {
  watch.stop();
  await ctx.close();
  restore();
  plugin("B", "reload");
}

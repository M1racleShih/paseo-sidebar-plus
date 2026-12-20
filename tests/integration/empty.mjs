import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { createPaseoClient } from "@getpaseo/client";
import { hosts, cli } from "./browser.mjs";
import { setup, ui, panel, text, choose, validate, state, beginWatch, fixture, doc, backup } from "./checks.mjs";

// Terminal case in a fresh disposable run. Only archive the exact workspace created by seed.mjs.
assert.equal(process.env.SIDEBAR_TERMINAL_CASE, "disposable");
const host = hosts.B;
const info = JSON.parse(cli("B", "--json", "daemon", "status"));
assert.equal(info.home, "/lab/home-B/paseo");
assert.equal(info.serverId, host.serverId);
const api = createPaseoClient({ url: "ws://127.0.0.1:44174/ws" });
await api.connect();
assert.equal((await api.hosts.list()).self.serverId, host.serverId);
const first = api.workspaces.ref(host.workspaceId);
const details = await first.refresh();
assert.equal(details.id, host.workspaceId);
assert.equal(details.title, "Twin workspace");
const restore = backup("B");
const before = state();
const watch = beginWatch();
const result = {};
try {
  assert.equal((await first.archive()).error, null);
  assert.equal((await api.workspaces.list()).entries.length, 0);
  const { page, ctx, errors } = await setup();
  try {
    await validate(page, async () => {
      const root = ui(page);
      await choose(page, "B", "B studio");
      await text(root, "No projects yet").waitFor();
      assert.equal(await text(root, "Twin workspace").count(), 0);
      assert.equal(await text(root, "A studio").count(), 0);
      result.emptyGroup = true;
      await choose(page, "all", "A studio");
      await text(panel(page, "B"), "No projects yet").waitFor();
      await text(panel(page, "A"), "Twin workspace").waitFor();
      const dir = "/lab/home-B/Only background";
      mkdirSync(dir, { recursive: true });
      const w = await api.workspaces.create({ source: { kind: "directory", path: dir },
        background: true, title: "Background B" });
      await choose(page, "B", "B studio");
      assert.equal(await text(root, "Background B").count(), 0);
      watch.stop();
      assert.deepEqual(before, state());
      assert.deepEqual(watch.changes, []);
      result.emptyAndHiddenWrites = watch.changes;
      fixture("B", "display", { ...doc("B", "display"), showBackground: true });
      const visible = state();
      await page.reload();
      await text(root, "Background B").waitFor();
      await choose(page, "all", "Background B");
      await text(panel(page, "A"), "A studio").waitFor();
      assert.equal(await text(panel(page, "A"), "Background B").count(), 0);
      assert.deepEqual(state(), visible);
      assert.deepEqual(errors, []);
      result.backgroundOnly = true;
      await w.archive();
      writeFileSync("empty-evidence.json", JSON.stringify(result, null, 2) + "\n");
      console.log("PASS no workspaces, existing empty group, hidden/visible only-background project");
    });
  } finally { await ctx.close(); }
} finally {
  watch.stop();
  restore();
  await api.close();
}

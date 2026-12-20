import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { hosts, cli } from "./browser.mjs";
import { setup, ui, panel, button, text, choose, validate, state, beginWatch } from "./checks.mjs";

const version = JSON.parse(readFileSync("node_modules/@getpaseo/cli/package.json")).version;
const [major, minor] = version.split(".").map(Number);
assert.ok(major > 0 || minor >= 22);
const find = () => JSON.parse(cli("A", "workspace", "ls", "--json")).find((w) => w.name === "Standalone A");
const managed = find() ?? JSON.parse(cli("A", "workspace", "create", "--isolation", "managed", "--title", "Standalone A", "--json"));
assert.equal(managed.isolation, "managed");
const before = state();
const watch = beginWatch();
const { page, ctx, errors } = await setup();
try {
  await validate(page, async () => {
    await choose(page, "A", "Standalone A");
    await text(ui(page), "No project").waitFor();
    assert.equal(await button(ui(page), "Project No project actions").count(), 0);
    const search = ui(page).getByRole("textbox", { name: "Search workspaces" });
    await search.fill("Standalone");
    await text(ui(page), "Twin workspace").waitFor({ state: "hidden" });
    await text(ui(page), "Standalone A").waitFor();
    await search.fill("");
    await button(ui(page), "Workspace Standalone A actions").click();
    await text(page, "Pin").click();
    await text(ui(page), "Pinned").waitFor();
    await choose(page, "B", "B studio");
    assert.equal(await text(ui(page), "Standalone A").count(), 0);
    await choose(page, "all", "Standalone A");
    await text(panel(page, "A"), "Pinned").waitFor();
    assert.equal(await text(panel(page, "B"), "Standalone A").count(), 0);
    await text(panel(page, "A"), "Standalone A").click();
    await page.waitForURL((u) => u.href.includes(hosts.A.serverId) && u.href.includes(managed.workspaceId));
    await choose(page, "A", "Standalone A");
    await button(ui(page), "Workspace Standalone A actions").click();
    await text(page, "Unpin").click();
    await text(ui(page), "No project").waitFor();
    await ui(page).screenshot({ path: "projectless.png" });
    assert.deepEqual(errors, []);
    assert.deepEqual(before, state());
    assert.deepEqual(watch.changes, []);
    writeFileSync("projectless-evidence.json", JSON.stringify({ version, managed: true, search: true,
      scopedPinAndUnpin: true, correctRoute: true, hostSettingsWrites: watch.changes }, null, 2) + "\n");
    console.log("PASS projectless", version);
  });
} finally {
  watch.stop();
  await ctx.close();
}

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createPaseoClient } from "@getpaseo/client";

assert.equal(process.cwd(), "/lab");
assert.equal(process.env.PASEO_RELAY_ENABLED, "0");
const fixtures = {};
for (const [key, port] of [["A", 44173], ["B", 44174]]) {
  const home = "/lab/home-" + key;
  const base = home + "/paseo";
  const info = JSON.parse(execFileSync("./cmd", [key, "--json", "daemon", "status"]));
  assert.equal(info.home, base);
  assert.equal(info.listen, "127.0.0.1:" + port);
  assert.equal(info.relay.enabled, false);
  assert.equal(info.daemonVersion, JSON.parse(readFileSync("node_modules/@getpaseo/cli/package.json")).version);
  const api = createPaseoClient({ url: "ws://" + info.listen + "/ws" });
  await api.connect();
  try {
    const { self } = await api.hosts.list();
    assert.equal(self.serverId, info.serverId);
    assert.notEqual(self.serverId, fixtures.A?.serverId);
    const dir = home + "/Twin";
    mkdirSync(dir, { recursive: true });
    const color = key === "A" ? "blue" : "orange";
    const mark = key === "A" ? "◆" : "●";
    writeFileSync(dir + "/icon.svg", '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="' + color + '"/></svg>');
    assert.equal((await api.workspaces.list()).entries.length, 0, "use fresh fixtures for seeding");
    const w = await api.workspaces.create({
      source: { kind: "directory", path: dir },
      title: "Twin workspace",
    });
    await w.setTitle("Twin workspace");
    await w.setLabel("Shared label", { assigned: true });
    const project = (await api.projects.list()).projects.find((p) => p.projectRootPath === dir);
    assert.ok(project?.projectId);
    const projectKey = JSON.stringify([self.serverId, project.projectId]);
    const settings = base + "/plugin-settings/sidebar-plus-dev";
    mkdirSync(settings, { recursive: true });
    const values = {
      groups: {
        groups: [{ id: "shared", name: key + " studio", color, icon: { kind: "emoji", value: mark }, parentId: null }],
        membership: { [projectKey]: "shared" },
        projectOrder: [projectKey],
      },
      appearance: {
        projects: { [projectKey]: { color, icon: { kind: "emoji", value: mark } } },
        pinned: { color, icon: null },
      },
      display: { useProjectColorForTitles: true, projectIcons: "paseo", manualOrder: true },
      "workspace-order": { projects: { [projectKey]: [JSON.stringify([self.serverId, w.id])] } },
      "pinned-order": { order: [] },
    };
    for (const [name, doc] of Object.entries(values)) {
      writeFileSync(settings + "/" + name + ".json", JSON.stringify({ version: name === "display" ? 2 : 1, values: doc }) + "\n");
    }
    fixtures[key] = { serverId: self.serverId, label: "Lab " + key, port, projectKey, dir, workspaceId: w.id, settings };
    console.log(key, info.daemonVersion, info.listen, "icon:", project.projectIconRevision?.split(":")[0], "relay off");
  } finally {
    await api.close();
  }
}
writeFileSync("hosts.json", JSON.stringify(fixtures));

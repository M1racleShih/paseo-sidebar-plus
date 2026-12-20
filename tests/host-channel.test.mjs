import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { setImmediate } from "node:timers/promises";
import test from "node:test";
import {
  ALL,
  createChannel,
  isCurrentHost,
  join,
  memberFor,
  notify,
  persistScope,
  requestPreview,
  requestRetry,
  selectScope,
  subscribe,
  withWriteLock,
} from "../client/host-channel.ts";
import { mergeVisibleOrder, retainHiddenOrder } from "../shared/filters.ts";

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function iconRequest(hostId) {
  return {
    kind: "icon",
    project: { kind: "project", hostId, id: "same-project", key: JSON.stringify([hostId, "same-project"]) },
    revision: "fixture-icon",
  };
}

async function settle() {
  await setImmediate();
}

function harness(t, selected = "A") {
  const channel = createChannel();
  channel.online = new Set(["A", "B"]);
  selectScope(channel, selected);
  const views = new Map();
  const catalogSizes = [];
  const releases = [];
  function attach(name, options = {}) {
    const reads = [];
    let token;
    const stop = join(channel, {
      identify: options.identify ?? (async () => name),
      register(nextToken) {
        options.register?.(nextToken);
        token = nextToken;
        views.set(token, name);
        catalogSizes.push(views.size);
        let active = true;
        return () => {
          if (!active) return;
          active = false;
          views.delete(nextToken);
          releases.push(nextToken);
          catalogSizes.push(views.size);
        };
      },
      read(request) {
        reads.push(request);
        return options.read?.(request) ?? Promise.resolve({ kind: "icon", icon: "data:image/png;base64," + name });
      },
    });
    t.after(stop);
    return { stop, reads, get token() { return token; } };
  }
  function owner(name) {
    assert.equal(views.size, 1, "one final provider after handoff");
    assert.equal(views.get(channel.owner), name);
    const member = memberFor(channel, name);
    assert.ok(member);
    assert.equal(member.token, channel.owner);
    assert.equal(isCurrentHost(channel, name, member.token, channel.generation, false), true);
    return member.token;
  }
  return { channel, views, catalogSizes, releases, attach, owner };
}

for (const order of ["AB", "BA"]) {
  test("handoff keeps a catalog provider with load order " + order, async (t) => {
    const h = harness(t);
    h.attach(order[0]);
    await settle();
    h.attach(order[1]);
    await settle();
    h.owner("A");
    for (const name of ["B", "A", "B", "A"]) {
      const previousGeneration = h.channel.generation;
      selectScope(h.channel, name);
      h.owner(name);
      assert.ok(h.channel.generation > previousGeneration);
    }
    assert.ok(h.catalogSizes.every((size) => size >= 1), "target registers before previous provider is removed");
  });
}

test("same-host replacement survives old cleanup and late identity", async (t) => {
  const h = harness(t);
  const identity = deferred();
  const old = h.attach("old A", { identify: () => identity.promise });
  const fresh = h.attach("A");
  await settle();
  const token = h.owner("A");
  assert.equal(token, fresh.token);
  identity.resolve("A");
  await settle();
  assert.equal(memberFor(h.channel, "A").token, token);
  old.stop();
  h.owner("A");
  assert.equal(h.views.has(token), true);
  assert.equal(h.channel.readers.size, 1);
});

test("unloaded unidentified peer cannot return through its late identity", async (t) => {
  const h = harness(t);
  const identity = deferred();
  const peer = h.attach("A", { identify: () => identity.promise });
  peer.stop();
  identity.resolve("A");
  await settle();
  assert.equal(h.channel.members.size, 0);
  assert.equal(h.channel.readers.size, 0);
  assert.equal(h.channel.listeners.size, 0);
  assert.equal(memberFor(h.channel, "A"), undefined);
  assert.equal(h.views.size, 0);
  assert.equal(h.channel.selected, null);
});

test("owner unload retains another shell and a rejoining target takes over", async (t) => {
  const h = harness(t);
  const first = h.attach("A");
  h.attach("B");
  await settle();
  h.owner("A");
  first.stop();
  assert.equal(h.channel.selected, "A", "unavailable selection remains selected");
  assert.equal(h.views.size, 1, "remaining instance keeps a switchable shell");
  assert.equal(isCurrentHost(h.channel, "A", first.token, h.channel.generation, false), false);
  h.attach("A");
  await settle();
  h.owner("A");
  assert.ok(h.catalogSizes.every((size) => size >= 1));
});

test("a broken first registration cannot hide a healthy instance", async (t) => {
  const h = harness(t);
  h.attach("A", { register: () => { throw new Error("registration failed"); } });
  await settle();
  h.attach("B");
  await settle();
  assert.equal(h.views.size, 1);
  assert.equal(h.views.get(h.channel.owner), "B");
  assert.equal(h.channel.selected, "A", "retain selection in the surviving shell");
  selectScope(h.channel, "B");
  h.owner("B");
});

test("identification failure can retry while retaining the existing shell", async (t) => {
  const h = harness(t);
  h.attach("A");
  let attempts = 0;
  h.attach("B", { identify: async () => {
    if (++attempts === 1) throw new Error("temporarily unavailable");
    return "B";
  } });
  await settle();
  selectScope(h.channel, "B");
  assert.equal(memberFor(h.channel, "B"), undefined);
  assert.equal(h.views.size, 1);
  requestRetry(h.channel);
  await settle();
  assert.equal(attempts, 2);
  h.owner("B");
});

test("failed registration preserves the shell and retries without leaking a provider", async (t) => {
  const h = harness(t);
  h.attach("A");
  let attempts = 0;
  h.attach("B", { register: () => {
    if (++attempts === 1) throw new Error("cannot register yet");
  } });
  await settle();
  selectScope(h.channel, "B");
  assert.equal(h.views.size, 1);
  assert.equal(h.views.get(h.channel.owner), "A");
  requestRetry(h.channel);
  await settle();
  h.owner("B");
  assert.equal(attempts, 2);
  assert.ok(h.catalogSizes.every((size) => size >= 1));
});

test("retry supersedes an earlier unresolved identification", async (t) => {
  const h = harness(t);
  const first = deferred();
  let calls = 0;
  h.attach("A", { identify: () => ++calls === 1 ? first.promise : Promise.resolve("A") });
  requestRetry(h.channel);
  await settle();
  const token = h.owner("A");
  first.resolve("B");
  await settle();
  assert.equal(memberFor(h.channel, "B"), undefined);
  assert.equal(h.owner("A"), token);
});

test("last provider reload preserves an in-flight device selection without replaying the old scope", async (t) => {
  const h = harness(t);
  const previous = h.attach("A");
  await settle();
  const token = h.owner("A");
  const pending = deferred();
  const saves = [];
  selectScope(h.channel, "B");
  const writing = persistScope(h.channel, token, (id) => {
    saves.push(id);
    return pending.promise;
  });
  previous.stop();
  assert.equal(h.channel.persisting, true);
  const replacement = h.attach("A");
  await settle();
  assert.equal(h.channel.selected, "B", "do not reinitialize from a stale A while the device is writing B");
  await persistScope(h.channel, replacement.token, async (id) => { saves.push(id); return true; });
  pending.resolve(true);
  await writing;
  assert.deepEqual(saves, ["B"]);
  assert.equal(h.channel.selected, "B");
  assert.equal(h.channel.persisting, false);
  assert.equal(h.channel.deviceError, false);
});

test("a delayed save never overwrites a newer tap and failure is not retried implicitly", async (t) => {
  const h = harness(t);
  h.attach("A");
  h.attach("B");
  await settle();
  selectScope(h.channel, "B");
  const pending = deferred();
  const writing = persistScope(h.channel, h.owner("B"), () => pending.promise);
  selectScope(h.channel, "A");
  pending.resolve(true);
  await writing;
  assert.equal(h.channel.selected, "A");
  const token = h.owner("A");
  await persistScope(h.channel, token, async () => { throw new Error("unavailable"); });
  assert.equal(h.channel.deviceError, true);
  assert.equal(h.channel.persisting, false);
  let retried = false;
  await persistScope(h.channel, token, async () => { retried = true; return true; });
  assert.equal(retried, false);
});

test("an abandoned device write releases its state after the last instance leaves", async (t) => {
  const h = harness(t);
  const peer = h.attach("A");
  await settle();
  const pending = deferred();
  const writing = persistScope(h.channel, h.owner("A"), () => pending.promise);
  peer.stop();
  pending.resolve(false);
  await writing;
  assert.equal(h.channel.selected, null);
  assert.equal(h.channel.deviceError, false);
  assert.equal(h.channel.persisting, false);
  assert.equal(h.channel.listeners.size, 0);
});

test("write lock synchronously prevents switching and concurrent writes", async (t) => {
  const h = harness(t);
  h.attach("A");
  h.attach("B");
  await settle();
  const token = h.owner("A");
  const hold = deferred();
  const writing = withWriteLock(h.channel, token, () => hold.promise);
  const generation = h.channel.generation;
  assert.equal(h.channel.saving, token);
  selectScope(h.channel, "B");
  assert.equal(h.channel.selected, "A");
  assert.equal(h.channel.generation, generation);
  let otherWrite = false;
  await assert.rejects(withWriteLock(h.channel, token, async () => { otherWrite = true; }), /busy/);
  assert.equal(otherWrite, false);
  hold.resolve("saved");
  assert.equal(await writing, "saved");
  assert.equal(h.channel.saving, null);
  selectScope(h.channel, "B");
  h.owner("B");
});

test("write failure releases the switch lock", async (t) => {
  const h = harness(t);
  h.attach("A");
  h.attach("B");
  await settle();
  const token = h.owner("A");
  await assert.rejects(withWriteLock(h.channel, token, async () => { throw new Error("conflict"); }), /conflict/);
  assert.equal(h.channel.saving, null);
  selectScope(h.channel, "B");
  h.owner("B");
});

test("late completion of an unloaded writer leaves a replacement write lock intact", async (t) => {
  const h = harness(t);
  const old = h.attach("A");
  h.attach("B");
  await settle();
  const first = deferred();
  const writing = withWriteLock(h.channel, h.owner("A"), () => first.promise);
  old.stop();
  selectScope(h.channel, "B");
  const token = h.owner("B");
  const second = deferred();
  const replacement = withWriteLock(h.channel, token, () => second.promise);
  first.resolve();
  await writing;
  assert.equal(h.channel.saving, token);
  second.resolve();
  await replacement;
  assert.equal(h.channel.saving, null);
});

test("All reads route to their own instance and prohibit write ownership", async (t) => {
  const h = harness(t);
  const a = h.attach("A");
  const b = h.attach("B");
  await settle();
  selectScope(h.channel, ALL);
  const generation = h.channel.generation;
  const result = new Map();
  for (const host of ["A", "B"]) {
    const token = memberFor(h.channel, host).token;
    assert.equal(isCurrentHost(h.channel, host, token, generation, false), false);
    assert.equal(isCurrentHost(h.channel, host, token, generation, true), true);
    t.after(requestPreview(h.channel, host, token, generation, iconRequest(host), (value) => result.set(host, value)));
  }
  await settle();
  assert.equal(a.reads.length, 1);
  assert.equal(b.reads.length, 1);
  assert.equal(result.get("A").icon, "data:image/png;base64,A");
  assert.equal(result.get("B").icon, "data:image/png;base64,B");
});

test("cross-host token and stale generation requests reach no reader", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = harness(t);
  const a = h.attach("A");
  const b = h.attach("B");
  await settle();
  selectScope(h.channel, ALL);
  const generation = h.channel.generation;
  const received = [];
  t.after(requestPreview(h.channel, "A", memberFor(h.channel, "B").token, generation, iconRequest("A"), (value) => received.push(value)));
  t.after(requestPreview(h.channel, "A", memberFor(h.channel, "A").token, generation - 1, iconRequest("A"), (value) => received.push(value)));
  await settle();
  t.mock.timers.tick(15000);
  assert.equal(a.reads.length, 0);
  assert.equal(b.reads.length, 0);
  assert.deepEqual(received, []);
});

test("scope changes and instance replacement invalidate pending preview results", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = harness(t);
  const pending = deferred();
  const old = h.attach("A", { read: () => pending.promise });
  h.attach("B");
  await settle();
  selectScope(h.channel, ALL);
  const received = [];
  t.after(requestPreview(h.channel, "A", memberFor(h.channel, "A").token, h.channel.generation, iconRequest("A"), (value) => received.push(value)));
  h.attach("A");
  await settle();
  old.stop();
  selectScope(h.channel, "B");
  pending.resolve({ kind: "icon", icon: "old" });
  await settle();
  t.mock.timers.tick(15000);
  assert.deepEqual(received, []);
});

test("cancelled reads and timed-out reads do not publish late results", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = harness(t, ALL);
  const pending = [];
  h.attach("A", { read: () => { const read = deferred(); pending.push(read); return read.promise; } });
  await settle();
  const token = memberFor(h.channel, "A").token;
  const received = [];
  const cancel = requestPreview(h.channel, "A", token, h.channel.generation, iconRequest("A"), (value) => received.push(value));
  cancel();
  cancel();
  t.after(requestPreview(h.channel, "A", token, h.channel.generation, iconRequest("A"), (value) => received.push(value)));
  t.mock.timers.tick(14999);
  assert.deepEqual(received, []);
  t.mock.timers.tick(1);
  assert.deepEqual(received, [null]);
  for (const read of pending) read.resolve({ kind: "icon", icon: "late" });
  await settle();
  t.mock.timers.tick(60000);
  assert.deepEqual(received, [null]);
});

test("read failure produces a single local failure without affecting another host", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const h = harness(t, ALL);
  h.attach("A", { read: async () => { throw new Error("unreadable"); } });
  h.attach("B");
  await settle();
  const received = new Map();
  for (const host of ["A", "B"]) {
    t.after(requestPreview(h.channel, host, memberFor(h.channel, host).token, h.channel.generation, iconRequest(host), (value) => received.set(host, value)));
  }
  await settle();
  assert.equal(received.get("A"), null);
  assert.equal(received.get("B").icon, "data:image/png;base64,B");
  t.mock.timers.tick(15000);
  assert.equal(received.size, 2);
});

test("offline and removed members cannot supply current data", async (t) => {
  const h = harness(t, ALL);
  const a = h.attach("A");
  await settle();
  const token = memberFor(h.channel, "A").token;
  const generation = h.channel.generation;
  h.channel.online.delete("A");
  notify(h.channel);
  assert.equal(isCurrentHost(h.channel, "A", token, generation, true), false);
  a.stop();
  h.channel.online.add("A");
  notify(h.channel);
  assert.equal(isCurrentHost(h.channel, "A", token, generation, true), false);
});

test("subscriptions detach cleanly and incompatible channels fail before joining", () => {
  const channel = createChannel();
  let changes = 0;
  const unsubscribe = subscribe(channel, () => changes++);
  notify(channel);
  unsubscribe();
  unsubscribe();
  notify(channel);
  assert.equal(changes, 1);
  channel.version = 2;
  assert.throws(() => join(channel, { identify: async () => "A", register: () => () => {}, read: async () => null }), /Incompatible/);
  assert.equal(channel.members.size, 0);
});

test("partial reorders preserve hidden, background and disconnected keys", () => {
  const stored = ["A:first", "A:hidden", "B:disconnected", "A:second"];
  assert.deepEqual(mergeVisibleOrder(stored, ["A:second", "A:first"]), ["A:second", "A:hidden", "B:disconnected", "A:first"]);
  assert.deepEqual(retainHiddenOrder(stored, ["A:second", "A:first", "A:new"]), ["A:second", "A:hidden", "B:disconnected", "A:first", "A:new"]);
  assert.deepEqual(retainHiddenOrder(stored, []), stored);
  assert.deepEqual(retainHiddenOrder(stored, ["A:first"]), stored);
  assert.deepEqual(stored, ["A:first", "A:hidden", "B:disconnected", "A:second"], "inputs remain intact");
});

test("saved offline and removed scopes win over a different active workspace", async () => {
  const { initialScope } = await import("../shared/host-scope.ts");
  const hosts = [{ serverId: "A", status: "online" }, { serverId: "B", status: "offline" }];
  const ready = (id) => id === "A";
  assert.equal(initialScope("B", "A", hosts, ready), "B");
  assert.equal(initialScope("removed", "A", hosts, ready), "removed");
  assert.equal(initialScope(ALL, "A", hosts, ready), ALL);
  assert.equal(initialScope(null, "B", hosts, ready), "B");
  assert.equal(initialScope(null, undefined, hosts, ready), "A");
  assert.equal(initialScope(null, undefined, hosts, () => false), null);
});

test("device IDs cannot collide for case-sensitive host identities, sections or All", async () => {
  const { forScope, hostScopeSettings } = await import("../shared/host-scope.ts");
  const names = ["test", "Test", "test-test", "test_test", "测", "🖥️"];
  const ids = names.flatMap((name) => [false, true].map((all) => forScope(hostScopeSettings, name, all).id));
  assert.equal(new Set(ids).size, 2 * names.length);
  assert.ok(ids.every((id) => /^[a-z][a-z0-9_-]*$/.test(id)));
});

test("projectless workspaces never inherit a project's key or remote host", async () => {
  const { projectBucket, matchesFilters } = await import("../shared/filters.ts");
  const a = { project: null, hostId: "A" };
  const b = { project: null, hostId: "B" };
  const key = projectBucket(a);
  assert.notEqual(key, projectBucket(b));
  assert.notEqual(key, projectBucket({ ...a, project: { key: '["A","no-project"]' } }));
  assert.equal(matchesFilters(a, { hosts: [], projects: [key], labels: [] }), true);
  assert.equal(matchesFilters(b, { hosts: [], projects: [key], labels: [] }), false);
});

test("all supported locales have the same host controls and interpolation placeholders", () => {
  const folder = new URL("../client/locales/", import.meta.url);
  const controls = (file) => JSON.parse(readFileSync(new URL(file, folder), "utf8")).hostScope;
  const english = controls("en.json");
  const parameters = (value) => value.match(/{{[^}]+}}/g)?.sort() ?? [];
  for (const file of readdirSync(folder).filter((name) => name.endsWith(".json"))) {
    const localized = controls(file);
    assert.deepEqual(Object.keys(localized).sort(), Object.keys(english).sort(), file);
    for (const [key, value] of Object.entries(localized)) {
      assert.ok(value.trim(), file + "/" + key);
      assert.deepEqual(parameters(value), parameters(english[key]), file + "/" + key);
    }
  }
});

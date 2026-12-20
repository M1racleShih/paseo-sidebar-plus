import assert from "node:assert/strict";
import { watch, readFileSync, writeFileSync, existsSync, unlinkSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { id, hosts, open, plugin, approve, selection, snapshot, debug } from "./browser.mjs";

export const keyFor = (doc) => "@paseo:plugin-device-settings:" + id + "/" + doc;
export const deviceDoc = (values) => JSON.stringify({ version: 1, values });
export const ui = (page) => page.getByTestId("sidebar-plus-dev");
export const text = (root, label) => root.getByText(label, { exact: true });
export const button = (root, label) => root.getByRole("button", { name: label, exact: true });
export const pick = (page, key) => page.getByTestId("sidebar-host-" + (hosts[key]?.serverId ?? key));
export const panel = (page, key) => page.getByTestId("sidebar-partition-" + hosts[key].serverId);
export const title = (root) => text(root, "Twin workspace");
export const state = () => ({ A: snapshot("A"), B: snapshot("B") });
export const dataPath = (key, doc) => hosts[key].settings + "/" + doc + ".json";
export const doc = (key, name) => JSON.parse(readFileSync(dataPath(key, name))).values;

export function beginWatch() {
  const changes = [];
  const watchers = Object.entries(hosts).map(([key, h]) => watch(h.settings, (event, name) => {
    if (name?.endsWith(".json")) changes.push([key, name, event]);
  }));
  return { changes, stop() { watchers.forEach((w) => w.close()); } };
}

/** All fixture edits are confined to the two lab settings folders under /lab. */
export function backup(key) {
  const files = Object.keys(snapshot(key)).map((name) => [hosts[key].settings + "/" + name, readFileSync(hosts[key].settings + "/" + name)]);
  return () => {
    for (const [file, bytes] of files) {
      if (!existsSync(file) || !readFileSync(file).equals(bytes)) writeFileSync(file, bytes);
    }
  };
}

export function fixture(key, name, values) {
  const file = dataPath(key, name);
  if (values === null) unlinkSync(file);
  else writeFileSync(file, JSON.stringify({ version: name === "display" ? 2 : 1, values }) + "\n");
}

export async function setup(order = "AB", opts = {}) {
  const [first, second] = order;
  if (plugin(first)[0].status !== "running") plugin(first, "enable");
  if (second && plugin(second)[0].status !== "disabled") plugin(second, "disable");
  const driver = await open(order, opts);
  const { page, ctx } = driver;
  try {
    await approve(page, first);
    if (second) {
      await ui(page).waitFor({ state: "attached" });
      plugin(second, "enable");
      await approve(page, second, opts.allowSecond !== false);
    }
    return driver;
  } catch (err) {
    await debug(page);
    await ctx.close();
    throw err;
  }
}

export async function selected(page, key) {
  const expected = hosts[key]?.serverId ?? key;
  await page.waitForFunction(({ storeKey, expected }) => {
    return JSON.parse(localStorage.getItem(storeKey) ?? "{}").values?.selected === expected;
  }, { storeKey: keyFor("host-scope"), expected });
  assert.equal(await page.evaluate(() => localStorage.getItem("sidebar.view")), selection);
}

export async function choose(page, key, expectedText) {
  await pick(page, key).click();
  await selected(page, key);
  if (expectedText) await text(ui(page), expectedText).waitFor();
}

export async function expectSingle(page, key) {
  const other = key === "A" ? "B" : "A";
  await text(ui(page), key + " studio").waitFor();
  assert.equal(await text(ui(page), other + " studio").count(), 0);
  assert.equal(await page.getByTestId("plugin-sidebar-view").count(), 1);
}

export async function styleOf(root) {
  const row = title(root);
  await row.waitFor();
  const project = text(root, "Twin");
  const color = await row.evaluate((e) => getComputedStyle(e).color);
  assert.equal(await project.evaluate((e) => getComputedStyle(e).color), color);
  const img = root.locator('img[src^="data:image/svg+xml;base64,"]').first();
  await img.waitFor({ state: "attached" });
  const svg = Buffer.from((await img.getAttribute("src")).split(",")[1], "base64").toString();
  return { color, icon: svg.match(/fill="([^"]+)"/)?.[1] };
}

export async function eventually(check, ms = 8000) {
  const end = Date.now() + ms;
  let error;
  do {
    try { if (await check()) return; } catch (e) { error = e; }
    await delay(100);
  } while (Date.now() < end);
  throw error ?? new Error("Expected " + String(check));
}

export async function validate(page, task) {
  try { await task(); } catch (error) { await debug(page); throw error; }
}

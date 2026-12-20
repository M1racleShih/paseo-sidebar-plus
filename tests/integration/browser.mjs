import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, statSync } from "node:fs";
import { firefox } from "playwright";

assert.equal(process.cwd(), "/lab");
assert.equal(process.env.PASEO_RELAY_ENABLED, "0");
export const id = "sidebar-plus-dev";
export const hosts = JSON.parse(readFileSync("hosts.json"));
export const selection = id + "/sidebar-plus";
export const url = "http://127.0.0.1:44173";
export const cli = (host, ...args) => execFileSync("./cmd", [host, ...args], { encoding: "utf8", timeout: 30000 });
export function plugin(host, action = "ls") {
  return JSON.parse(cli(host, "plugin", action, id, "--json"));
}
export function snapshot(key) {
  const dir = hosts[key].settings;
  return Object.fromEntries(readdirSync(dir).filter((name) => name.endsWith(".json")).sort().map((name) => {
    const path = dir + "/" + name;
    const bytes = readFileSync(path);
    return [name, { hash: createHash("sha256").update(bytes).digest("hex"), mtime: statSync(path).mtimeMs }];
  }));
}

export function registry(order = "AB") {
  const now = new Date().toISOString();
  return [...order].map((key) => {
    const { serverId, label, port } = hosts[key];
    const endpoint = "127.0.0.1:" + port;
    const connection = { id: "direct:" + endpoint, type: "directTcp", endpoint };
    return { serverId, label, connections: [connection], preferredConnectionId: connection.id, createdAt: now, updatedAt: now };
  });
}

export async function open(order = "AB", opts = {}) {
  const origin = opts.origin ?? url;
  assert.ok([url, "http://127.0.0.1:44174"].includes(origin));
  const profile = opts.profile ?? mkdtempSync("/lab/browser-home/session-");
  const ctx = await firefox.launchPersistentContext(profile, {
    headless: true, viewport: opts.viewport ?? { width: 1280, height: 850 }, locale: opts.locale ?? "en-US",
    colorScheme: opts.scheme ?? "light", hasTouch: Boolean(opts.touch),
  });
  const page = ctx.pages()[0] ?? await ctx.newPage();
  const errors = [];
  const events = [];
  page.setDefaultTimeout(15000);
  page.on("pageerror", e => { errors.push(String(e)); console.error("Page error", String(e).slice(0, 400)); });
  page.on("console", msg => {
    const line = msg.text();
    if (line.includes("P0 ") || line.includes("[Plugins]") || msg.type() === "error") {
      events.push(line);
      console.log("Web:", line.slice(0, 320));
    }
  });
  if (!opts.profile) {
    await page.addInitScript(({ selection, registry, extra, origin }) => {
      if (location.origin === origin && !localStorage.getItem("fixture")) {
        localStorage.setItem("fixture", "1");
        localStorage.setItem("@paseo:daemon-registry", JSON.stringify(registry));
        localStorage.setItem("sidebar.view", selection);
        for (const [key, value] of Object.entries(extra)) localStorage.setItem(key, value);
      }
    }, { selection, registry: registry(order), extra: opts.extra ?? {}, origin });
  }
  await page.goto(origin + (opts.route ?? "/"), { waitUntil: "domcontentloaded" });
  return { ctx, page, profile, errors, events };
}

export async function approve(page, key, allow = true) {
  const prompt = page.getByTestId("plugin-execution-approval");
  await prompt.waitFor({ timeout: 25000 });
  const name = await page.getByTestId("plugin-execution-approval-plugin").innerText();
  const target = await page.getByTestId("plugin-execution-approval-host").innerText();
  assert.ok(name.includes(id), name);
  if (key) assert.ok(target.includes(hosts[key].label), target);
  console.log(allow ? "Allow" : "Decline", id, target);
  await page.getByRole("button", { name: allow ? /^(Allow|允许)$/ : /^(Don't allow|不允许)$/ }).click();
  await prompt.waitFor({ state: "hidden" });
}
export async function debug(page) {
  console.log("UI:", (await page.locator("body").innerText()).slice(0, 1150));
  console.log("test ids", (await page.locator("[data-testid]").evaluateAll(els => els.map(e => e.getAttribute("data-testid")))).filter(x => /approval|sidebar|pick-|mounted|marker/.test(x)).slice(0, 45));
  await page.screenshot({ path: "/lab/failure.png" });
}

import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { hosts, registry } from "./browser.mjs";
import { setup, ui, pick, panel, title, selected, validate, state, text, beginWatch } from "./checks.mjs";

const initial = state();
const watch = beginWatch();
const results = [];
for (const scheme of ["light", "dark"]) {
  const { page, ctx, errors } = await setup("AB", { touch: true, locale: "zh-CN", scheme });
  try {
    await validate(page, async () => {
      await text(ui(page), "A studio").waitFor();
      const peers = registry();
      if (scheme === "dark") {
        peers[0].label = "研发主机 · 长名称测试 · Studio-Linux-A";
        peers[1].label = "研发主机 · 长名称测试 · Studio-Windows-B";
        await page.evaluate((entries) => localStorage.setItem("@paseo:daemon-registry", JSON.stringify(entries)), peers);
        await page.reload();
        await text(ui(page), "A studio").waitFor();
      }
      const width = scheme === "dark" ? 320 : 360;
      await page.setViewportSize({ width, height: 780 });
      await page.getByRole("button", { name: /^(打开菜单|Open menu)$/ }).tap();
      await page.waitForFunction(() => {
        const area = document.querySelector('[data-testid="sidebar-plus-dev"]')?.getBoundingClientRect();
        return area && area.x >= -1;
      });
      const metrics = [];
      for (const key of ["A", "B", "all"]) {
        const option = pick(page, key);
        await option.scrollIntoViewIfNeeded();
        const box = await option.boundingBox();
        assert.ok(box.height >= 44 && box.width >= 44, JSON.stringify(box));
        const label = await option.getAttribute("aria-label");
        if (key !== "all") assert.ok(label.includes(peers[key === "A" ? 0 : 1].label));
        await option.tap();
        await selected(page, key);
        if (key === "all") {
          await title(panel(page, "A")).waitFor();
          await title(panel(page, "B")).waitFor();
        } else {
          await title(ui(page)).waitFor();
        }
        const active = await option.evaluate(e => e.getAttribute("aria-selected") ?? e.getAttribute("aria-pressed"));
        assert.equal(active, "true");
        metrics.push({ key, width: Math.round(box.width), height: Math.round(box.height), label });
        if (key === "B" || key === "all") {
          await page.screenshot({ path: "phone-" + scheme + "-" + key + ".png" });
        }
      }
      const titleInB = title(panel(page, "B"));
      await titleInB.tap();
      await page.waitForURL((u) => u.href.includes(hosts.B.workspaceId) && u.href.includes(hosts.B.serverId));
      assert.deepEqual(errors, []);
      results.push({ width, scheme, metrics, opened: "B" });
      console.log("PASS phone viewport", width, scheme);
    });
  } finally { await ctx.close(); }
}
watch.stop();
assert.deepEqual(watch.changes, []);
assert.deepEqual(initial, state());
writeFileSync("mobile-evidence.json", JSON.stringify({ results, changes: watch.changes }, null, 2) + "\n");

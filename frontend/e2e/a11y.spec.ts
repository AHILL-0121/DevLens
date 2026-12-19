import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const report = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "report.json"), "utf8"));
const axeSource = fs.readFileSync(
  path.join(__dirname, "..", "node_modules", "axe-core", "axe.min.js"),
  "utf8",
);

async function serious(page: Page) {
  await page.evaluate(axeSource);
  const result = await page.evaluate(async () => {
    // @ts-expect-error axe is injected at runtime
    const r = await window.axe.run(document, { resultTypes: ["violations"] });
    return r.violations
      .filter((v: { impact: string }) => v.impact === "serious" || v.impact === "critical")
      .map((v: { id: string; impact: string; help: string; nodes: { target: unknown[] }[] }) => ({
        id: v.id,
        impact: v.impact,
        help: v.help,
        targets: v.nodes.slice(0, 5).map((n) => n.target.join(" ")),
      }));
  });
  return result;
}

async function setTheme(page: Page, theme: "light" | "dark") {
  await page.evaluate((t) => {
    document.documentElement.dataset.theme = t;
  }, theme);
}

for (const theme of ["light", "dark"] as const) {
  test(`axe: home has no serious/critical violations (${theme})`, async ({ page }) => {
    await page.goto("/");
    await setTheme(page, theme);
    await page.waitForTimeout(600); // let entrance animations settle so contrast is measured on final colours
    expect(await serious(page)).toEqual([]);
  });

  test(`axe: mocked report has no serious/critical violations (${theme})`, async ({ page }) => {
    // Fixed 2026-12-19: copy-button names now contain their visible text; evidence links are underlined.
    await page.route("**/_next/image**", (r) =>
      r.fulfill({
        status: 200,
        contentType: "image/png",
        body: Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
          "base64",
        ),
      }),
    );
    await page.route("**/api/analyze", (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(report) }),
    );
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await page.locator("#u").fill("octo-dev");
    await page.getByRole("button", { name: "Analyze" }).click();
    await expect(page.locator("#rt")).toBeVisible();
    await setTheme(page, theme);
    await page.waitForTimeout(800);
    expect(await serious(page)).toEqual([]);
  });
}

for (const url of ["/privacy", "/compare", "/account", "/auth/signin"]) {
  for (const theme of ["light", "dark"] as const) {
    test(`axe: ${url} has no serious/critical violations (${theme})`, async ({ page }) => {
      await page.goto(url);
      await setTheme(page, theme);
      await page.waitForTimeout(600);
      expect(await serious(page)).toEqual([]);
    });
  }
}

test("theme toggle: accessible name always contains its visible text, before and after a real click", async ({
  page,
}) => {
  await page.goto("/privacy");
  const btn = page.getByRole("button", { name: /switch to (dark|light) theme/i });
  for (let i = 0; i < 3; i++) {
    const { label, text } = await btn.evaluate((e) => ({
      label: e.getAttribute("aria-label") ?? "",
      text: (e.textContent ?? "").trim(),
    }));
    expect(label.toLowerCase()).toContain(text.toLowerCase());
    expect(await serious(page)).toEqual([]);
    await btn.click();
    await page.waitForTimeout(300);
  }
});

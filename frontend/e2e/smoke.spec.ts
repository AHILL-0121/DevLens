import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const report = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "report.json"), "utf8"));

async function mockAnalyze(page: Page) {
  await page.route("**/api/analyze", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(report) }),
  );
}

async function runAnalysis(page: Page, name = "octo-dev") {
  await page.goto("/");
  await page.locator("#u").fill(name);
  await page.getByRole("button", { name: "Analyze" }).click();
  await expect(page.locator("#rt")).toContainText("octo-dev");
}

test.describe("home", () => {
  test("loads with exactly one h1 and the hero text", async ({ page }) => {
    const res = await page.goto("/");
    expect(res?.status()).toBe(200);
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator("h1")).toContainText("Your repos, read honestly.");
    await expect(page.getByText("Paste a username.")).toBeVisible();
  });

  test("theme toggle flips data-theme and persists across reload", async ({ page }) => {
    await page.goto("/");
    const html = page.locator("html");
    const before = await html.getAttribute("data-theme");
    const toggle = page.getByRole("button", { name: /switch to (dark|light) theme/i });
    await toggle.click();
    const after = await html.getAttribute("data-theme");
    expect(after).not.toBe(before);
    await page.reload();
    await expect(html).toHaveAttribute("data-theme", after as string);
  });

  test("invalid username shows the error and applies the shake class", async ({ page }) => {
    await page.goto("/");
    await page.locator("#u").fill("-bad--name");
    // The class is removed again when the animation ends, so record it rather than poll for it.
    await page.evaluate(() => {
      const form = document.querySelector("form.search")!;
      (window as unknown as { __shook: boolean }).__shook = false;
      new MutationObserver(() => {
        if (form.classList.contains("shake")) (window as unknown as { __shook: boolean }).__shook = true;
      }).observe(form, { attributes: true, attributeFilter: ["class"] });
    });
    await page.getByRole("button", { name: "Analyze" }).click();
    await expect(page.locator("#err")).not.toBeEmpty();
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { __shook: boolean }).__shook))
      .toBe(true);
  });

  test("Ctrl+K focuses the input", async ({ page }) => {
    await page.goto("/");
    await page.locator("body").click({ position: { x: 5, y: 300 } });
    await page.keyboard.press("Control+k");
    await expect(page.locator("#u")).toBeFocused();
  });
});

test.describe("report (API mocked)", () => {
  test("renders strength, stats and repo table", async ({ page }) => {
    await mockAnalyze(page);
    await runAnalysis(page);
    await expect(page.getByRole("img", { name: "Profile strength 74 out of 100" })).toBeVisible();
    await expect(page.getByRole("list", { name: "Key numbers" })).toContainText("Stars received");
    const table = page.getByRole("table", { name: "Top repositories" });
    await expect(table).toBeVisible();
    await expect(table.getByRole("link", { name: "ui-kit" })).toBeVisible();
    await expect(table).toContainText("dotfiles");
  });

  test("reduced motion shows final numbers immediately", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mockAnalyze(page);
    await runAnalysis(page);
    const strip = page.getByRole("list", { name: "Key numbers" });
    // Read straight away, no waiting for a count-up animation to finish.
    await expect(strip).toContainText("342", { timeout: 1500 });
    await expect(strip).toContainText("812", { timeout: 1500 });
    // The odometer renders every digit in a reel; the visible value is the reel's `--n` position.
    const cols = page.locator(".score .num b .col");
    await expect(cols.nth(0)).toHaveCSS("--n", "7", { timeout: 1500 });
    await expect(cols.nth(1)).toHaveCSS("--n", "4", { timeout: 1500 });
    // ...and under reduced motion nothing animates: the reel has no transition.
    const durations = await cols.evaluateAll((els) => els.map((e) => getComputedStyle(e).transitionDuration));
    for (const d of durations) expect(d.split(",").every((x) => parseFloat(x) === 0)).toBe(true);
  });

  test("copy summary button writes to the clipboard", async ({ page, context, browserName }) => {
    test.skip(browserName !== "chromium", "clipboard permissions are chromium-only");
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await mockAnalyze(page);
    await runAnalysis(page);
    await page.getByRole("button", { name: "Copy summary" }).click();
    await expect(page.getByRole("button", { name: "Copied" }).first()).toBeVisible();
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toContain("@octo-dev");
    expect(text).toContain("74/100");
  });
});

test.describe("other pages", () => {
  test("/privacy responds 200", async ({ request }) => {
    expect((await request.get("/privacy")).status()).toBe(200);
  });
  test("/compare responds 200", async ({ request }) => {
    expect((await request.get("/compare")).status()).toBe(200);
  });
});

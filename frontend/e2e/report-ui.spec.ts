import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const report = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "report.json"), "utf8"));

// 1x1 transparent PNG, served for next/image requests so the tests need no network.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

async function mock(page: Page, body: unknown = report) {
  await page.route("**/_next/image**", (r) =>
    r.fulfill({ status: 200, contentType: "image/png", body: PNG }),
  );
  await page.route("**/api/analyze", (r) =>
    r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) }),
  );
}

async function run(page: Page) {
  await page.goto("/");
  await page.locator("#u").fill("octo-dev");
  await page.getByRole("button", { name: "Analyze" }).click();
  await expect(page.locator("#rt")).toBeVisible();
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test.describe("narrow layout (390px)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("home has no horizontal overflow", async ({ page }) => {
    await page.goto("/");
    await page.waitForTimeout(500);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });

  test("mocked report has no horizontal overflow and the table scrolls inside its box", async ({ page }) => {
    await mock(page);
    await run(page);
    await page.waitForTimeout(800);
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    const wrap = page.getByRole("table", { name: "Top repositories" }).locator("xpath=..");
    const ov = await wrap.evaluate((e) => getComputedStyle(e).overflowX);
    expect(["auto", "scroll"]).toContain(ov);
  });
});

test.describe("new report sections", () => {
  test("render when the API provides them", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("response", (r) => r.status() >= 400 && /_next\/image/.test(r.url()) && errors.push(r.url()));
    await mock(page);
    await run(page);
    await expect(
      page.getByRole("img", { name: /Contribution heatmap: .* longest streak 9 days/ }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: /Profile README/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Repos worth pinning" })).toBeVisible();
    await expect(page.getByRole("link", { name: "ui-kit" }).first()).toBeVisible();
    await expect(page.getByText("2 of 4 lines written by")).toBeVisible();
    await expect(page.getByText("2 of 4 lines written by")).toContainText("2 from templates");
    await expect(page.getByText("Template line, not written by the model.")).toHaveCount(2);
    expect(errors).toEqual([]);
  });

  test("heatmap, README card, pins and note are absent without data", async ({ page }) => {
    const slim = structuredClone(report);
    delete slim.contributions;
    delete slim.profileReadme;
    delete slim.pinnedSuggestions;
    delete slim.insights.toppedUp;
    for (const b of slim.insights.bullets) delete b.source;
    await mock(page, slim);
    await run(page);
    await expect(page.getByRole("img", { name: /Contribution heatmap/ })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: /Profile README/ })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Repos worth pinning" })).toHaveCount(0);
    await expect(page.getByText(/lines written by/)).toHaveCount(0);
  });

  test("a failed avatar falls back to initials with no layout change", async ({ page }) => {
    test.setTimeout(60_000); // the image error event arrives late under parallel load
    await page.route("**/_next/image**", (r) => r.fulfill({ status: 502, body: "no" }));
    await page.route("**/api/analyze", (r) =>
      r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(report) }),
    );
    await run(page);
    const av = page.locator(".avatar");
    await expect(av).toContainText("OD", { timeout: 30_000 });
    const box = await av.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(58);
  });
});

test.describe("Save as PDF", () => {
  test("downloads a real PDF for a Latin name", async ({ page }) => {
    test.setTimeout(60_000); // jsPDF loads lazily; slow under parallel load
    await mock(page);
    await run(page);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: "Save as PDF" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/\.pdf$/);
    const file = await download.path();
    const bytes = fs.readFileSync(file);
    expect(bytes.length).toBeGreaterThan(1000);
    expect(bytes.subarray(0, 4).toString("latin1")).toBe("%PDF");
  });

  for (const name of ["Анна Мария", "李雷"]) {
    test(`non-Latin name "${name}" uses the print fallback`, async ({ page }) => {
      test.setTimeout(60_000); // the PDF module is imported lazily on click; slow under parallel load
      const r = structuredClone(report);
      r.user.name = name;
      await mock(page, r);
      await page.addInitScript(() => {
        (window as unknown as { __printed: number }).__printed = 0;
        window.print = () => {
          (window as unknown as { __printed: number }).__printed++;
        };
      });
      await run(page);
      await page.getByRole("button", { name: "Save as PDF" }).click();
      await expect(page.locator("p.banner")).toContainText("print dialog opened", { timeout: 30_000 });
      expect(await page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(1);
    });
  }
});

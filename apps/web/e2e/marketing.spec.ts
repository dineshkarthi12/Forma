import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { trackConsole } from "./helpers";

test("home page renders, navigates to products and has no serious a11y violations", async ({ page }) => {
  const errors = trackConsole(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Edit. Grade.");
  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(axe.violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0]?.target}`)).toEqual([]);
  await page.getByRole("link", { name: /FORMA Photo/ }).first().click();
  await expect(page.getByRole("heading", { name: "Available now" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "In development" })).toBeVisible();
  for (const path of ["/pricing", "/features", "/solutions", "/resources", "/docs", "/about", "/contact"]) {
    const r = await page.goto(path);
    expect(r?.status(), path).toBe(200);
  }
  expect(errors).toEqual([]);
});

test("mobile navigation works at phone width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("banner").getByRole("link", { name: "Pricing" }).click();
  await expect(page.getByRole("heading", { name: /Simple plans/ })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
});

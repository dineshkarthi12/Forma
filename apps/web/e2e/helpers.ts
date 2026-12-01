import { expect, type Page } from "@playwright/test";

export async function signUp(page: Page) {
  const email = `e2e${Date.now()}${Math.floor(Math.random() * 1000)}@forma.test`;
  await page.goto("/signup");
  await page.getByLabel("Full name").fill("Mira Okafor");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("aurora borealis 77");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.getByRole("heading", { name: "Welcome, Mira" })).toBeVisible();
  return email;
}

export async function createProject(page: Page, name: string, type: "Photo" | "Video") {
  await page.getByRole("button", { name: "New project" }).first().click();
  await page.getByLabel("Project name").fill(name);
  await page.getByLabel("Type").selectOption({ label: type });
  await page.getByRole("button", { name: "Create project" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
}

/** Collects console errors so tests can assert a clean console. */
export function trackConsole(page: Page) {
  const errors: string[] = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`); });
  return errors;
}

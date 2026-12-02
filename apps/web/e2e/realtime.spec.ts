import { expect, test } from "@playwright/test";
import { createProject, signUp } from "./helpers";

test("live updates: comment from another session appears without reload", async ({ page, browser }) => {
  const email = await signUp(page);
  await expect(page.getByText("Live", { exact: true })).toBeVisible({ timeout: 15_000 });
  await createProject(page, "Realtime", "Photo");
  const projectId = page.url().split("/").pop()!;
  await page.getByRole("tab", { name: "Review" }).click();
  await expect(page.getByText("No comments yet.")).toBeVisible();

  // A second, independent session (another device) posts a comment through the API.
  const other = await browser.newContext({ baseURL: "http://localhost:3000" });
  const r = await other.request.post("/api/auth/signin", { data: { email, password: "aurora borealis 77" } });
  expect(r.ok()).toBe(true);
  const c = await other.request.post(`/api/projects/${projectId}/comments`, { data: { body: "Posted from my phone" }, headers: { "X-Forma-Client": "web" } });
  expect(c.status()).toBe(201);

  // Polling fallback is 10 s; the event must land well before that.
  await expect(page.getByText("Posted from my phone")).toBeVisible({ timeout: 4_000 });
  await other.close();
});

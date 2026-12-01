/**
 * The AI assistant as an experimental developer feature, off by default
 * (#179, #200), against the real backend.
 *
 * Off means absent: no Assistant tab, no AI assistant section in Settings,
 * and the backend's assistant routes answer 404. The one switch is in
 * Settings ▸ Developer; turning it on shows the warning and needs an
 * explicit Turn on, then says a restart starts it; turning it off is at once.
 */
import { mutatingTest as test, expect } from "./test-base";

type Request = import("@playwright/test").APIRequestContext;

async function feature(request: Request) {
  return ((await (await request.get("/api/settings/experimental")).json()) as {
    assistant: { enabled: boolean; active: boolean; restart_needed: boolean; forced: boolean };
  }).assistant;
}

async function putOff(request: Request) {
  const { secret, header } = (await (await request.get("/api/test/page-secret")).json()) as { secret: string; header: string };
  const origin = new URL(test.info().project.use.baseURL ?? "http://127.0.0.1").origin;
  await request.put("/api/settings/experimental", {
    headers: { [header]: secret, origin },
    data: { assistant: false },
  });
}

test.describe("AI assistant, experimental and off by default (#200)", { tag: "@ci" }, () => {
  test.beforeEach(async ({ request }) => {
    const f = await feature(request);
    test.skip(f.active || f.forced, "this run starts the backend with the assistant set by PSYNEUVIEW_ASSISTANT_EXPERIMENTAL");
  });

  test("off, the assistant is absent from the page and the backend", async ({ page, request }) => {
    expect((await feature(request)).enabled).toBe(false);
    expect((await request.get("/api/assistant/settings")).status()).toBe(404);
    expect((await request.get("/api/assistant/mcp/setup")).status()).toBe(404);

    await page.goto("/");
    await expect(page.getByTestId("tab-inspector")).toBeVisible();
    await expect(page.getByTestId("tab-assistant")).toHaveCount(0);
    await page.getByTestId("settings-button").click();
    await expect(page.getByTestId("settings-panel")).toBeVisible();
    await expect(page.getByTestId("settings-section-folders")).toBeVisible();
    await expect(page.getByTestId("settings-section-assistant")).toHaveCount(0);

    await page.getByTestId("settings-section-developer").click();
    const toggle = page.getByTestId("setting-experimental-assistant");
    await expect(toggle).toBeVisible();
    await expect(toggle).not.toBeChecked();
    await expect(page.getByTestId("setting-assistant-agent-model-id")).toHaveCount(0);
  });

  test("turning it on warns and needs Turn on, then says a restart starts it; off is at once", async ({ page, request }) => {
    try {
      await page.goto("/");
      await page.getByTestId("settings-button").click();
      await page.getByTestId("settings-section-developer").click();
      const toggle = page.getByTestId("setting-experimental-assistant");

      // Cancel leaves it off, and nothing is saved.
      await toggle.click();
      const warning = page.getByTestId("experimental-assistant-warning");
      await expect(warning).toContainText("not yet been security-reviewed");
      await page.getByTestId("experimental-assistant-cancel").click();
      await expect(warning).toHaveCount(0);
      await expect(toggle).not.toBeChecked();
      expect((await feature(request)).enabled).toBe(false);

      // Turn on: saved, and the assistant starts at the next start.
      await toggle.click();
      await page.getByTestId("experimental-assistant-confirm").click();
      await expect(toggle).toBeChecked();
      await expect(page.getByTestId("experimental-assistant-restart")).toContainText("Restart PsyNeuView");
      const on = await feature(request);
      expect(on).toMatchObject({ enabled: true, active: false, restart_needed: true });
      // Still absent until then.
      expect((await request.get("/api/assistant/settings")).status()).toBe(404);
      await expect(page.getByTestId("tab-assistant")).toHaveCount(0);

      // Off again, at once.
      await toggle.click();
      await expect(toggle).not.toBeChecked();
      await expect(page.getByTestId("experimental-assistant-restart")).toHaveCount(0);
      expect((await feature(request)).enabled).toBe(false);
    } finally {
      await putOff(request);
    }
  });
});

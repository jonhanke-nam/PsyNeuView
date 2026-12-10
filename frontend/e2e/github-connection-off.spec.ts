/**
 * Settings ▸ General ▸ GitHub ▸ Connect to GitHub (#639).
 *
 * Turned off from Settings, the GitHub features say plainly that GitHub is
 * off and how to turn it on, and ask nothing of the backend's GitHub routes;
 * turned on again, they work as before. That nothing reaches GitHub itself
 * is the backend's network guard test (backend/tests/test_github_connection.py).
 */
import { readOnlyTest as test, expect } from "./test-base";

const OFF_MESSAGE = "GitHub is turned off. To use it, turn on Settings ▸ General ▸ GitHub ▸ Connect to GitHub.";

test.describe("Connect to GitHub off", { tag: "@ci" }, () => {
  test.afterEach(async ({ page }) => {
    await page.request.post("/api/settings/github", { data: { enabled: true } });
  });

  test("Open from GitHub says GitHub is off, and Settings turns it back on", async ({ page }) => {
    await page.request.post("/api/settings/github", { data: { enabled: true } });
    const githubCalls: string[] = [];
    page.on("request", (r) => {
      if (/\/api\/(model\/github|settings\/install\/branches)/.test(r.url())) githubCalls.push(r.url());
    });

    await page.goto("/");
    await expect(page.getByTestId("app-toolbar")).toBeVisible();

    // Off, from its one control.
    await page.getByTestId("settings-button").click();
    await page.getByTestId("settings-section-general").click();
    const sw = page.getByTestId("setting-github-connection");
    await expect(sw).toBeChecked();
    await sw.uncheck();
    await expect
      .poll(async () => (await (await page.request.get("/api/settings/github")).json()).enabled, { timeout: 5000 })
      .toBe(false);
    await page.keyboard.press("Escape");

    // The dialog says so instead of offering a form, and asks nothing.
    await page.getByTestId("open-menu").click();
    await page.getByTestId("file-menu-import").click(); // File ▸ Import (#712)
    await page.getByTestId("file-menu-import-github").click();
    const modal = page.getByTestId("github-file-loader-modal");
    await expect(modal.getByTestId("github-file-loader-off")).toContainText(OFF_MESSAGE);
    await expect(modal.getByPlaceholder("path/to/file.py")).toHaveCount(0);
    expect(githubCalls).toEqual([]);

    // Its way to the switch opens Settings ▸ General at it; turn it on there.
    await modal.getByTestId("github-file-loader-off-open-settings").click();
    await expect(page.getByTestId("setting-github-connection")).toBeVisible();
    await page.getByTestId("setting-github-connection").check();
    await expect
      .poll(async () => (await (await page.request.get("/api/settings/github")).json()).enabled, { timeout: 5000 })
      .toBe(true);
  });

  test("the backend refuses GitHub routes with the same words while off", async ({ page }) => {
    await page.request.post("/api/settings/github", { data: { enabled: false } });
    const r = await page.request.get("/api/model/github/tree?repo=PrincetonUniversity/PsyNeuLink&ref=devel");
    expect(r.status()).toBe(409);
    expect((await r.json()).detail).toEqual({ reason: "github_off", message: OFF_MESSAGE });
  });
});

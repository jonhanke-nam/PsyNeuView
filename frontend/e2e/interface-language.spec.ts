/**
 * Settings ▸ General ▸ Language and region ▸ Interface language (#660).
 *
 * US English is the default. Choosing English (UK) respells PsyNeuView's own
 * words at once, without a reload, and the choice is kept. Settings search
 * finds a setting by either spelling, under either choice, with the same
 * results. The page's `lang` follows the choice.
 */
import { mutatingTest as test, expect } from "./test-base";

type Page = import("@playwright/test").Page;

async function openSettings(page: Page) {
  await page.getByTestId("settings-button").click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
}

const search = (page: Page) => page.getByTestId("settings-search");
const resultIds = (page: Page) =>
  page.getByTestId("settings-search-result").evaluateAll((els) => els.map((e) => e.getAttribute("data-setting")));

async function idsFor(page: Page, query: string): Promise<(string | null)[]> {
  await search(page).fill(query);
  await expect(page.getByTestId("settings-search-result").first()).toBeVisible();
  return resultIds(page);
}

test.describe("Interface language (#660)", { tag: "@ci" }, () => {
  test("US by default; UK respells the interface at once; search finds either spelling", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "en-US");
    await openSettings(page);

    // The default, and US sample labels.
    await page.getByTestId("settings-section-general").click();
    const choice = page.getByTestId("setting-interface-language");
    await expect(choice).toHaveValue("en-US");
    await expect(choice.locator("option")).toHaveText(["English (US) (default)", "English (UK)"]);
    await page.getByTestId("settings-section-appearance").click();
    await expect(page.getByTestId("setting-busy-timer").locator("option").nth(2)).toHaveText("In the center of the wheel");
    await page.getByTestId("settings-section-tutorials-voice").click();
    await expect(page.getByTestId("setting-tour-ring-color")).toHaveAttribute("aria-label", "Ring color");

    // Search: either spelling, the same results.
    const usColor = await idsFor(page, "ring color");
    expect(usColor[0]).toBe("tour-ring-color");
    expect(await idsFor(page, "ring colour")).toEqual(usColor);
    await expect(page.locator('[data-testid="settings-search-result"][data-setting="tour-ring-color"]')).toContainText("Ring color");
    await search(page).fill("");

    // Switch to UK: no reload, the words change.
    await page.getByTestId("settings-section-general").click();
    await choice.selectOption("en-GB");
    await expect(page.locator("html")).toHaveAttribute("lang", "en-GB");
    await page.getByTestId("settings-section-appearance").click();
    await expect(page.getByTestId("setting-busy-timer").locator("option").nth(2)).toHaveText("In the centre of the wheel");
    await page.getByTestId("settings-section-tutorials-voice").click();
    await expect(page.getByTestId("setting-tour-ring-color")).toHaveAttribute("aria-label", "Ring colour");

    // Search under UK: the same results for either spelling, shown in UK.
    expect(await idsFor(page, "ring color")).toEqual(usColor);
    expect(await idsFor(page, "ring colour")).toEqual(usColor);
    await expect(page.locator('[data-testid="settings-search-result"][data-setting="tour-ring-color"]')).toContainText("Ring colour");
    expect(await idsFor(page, "favourite")).toEqual(await idsFor(page, "favorite"));

    // Kept across a reload.
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "en-GB");
    await openSettings(page);
    await page.getByTestId("settings-section-general").click();
    await expect(page.getByTestId("setting-interface-language")).toHaveValue("en-GB");
  });

  test("a walkthrough's on-screen instruction is respelled", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("psyneuview.interfaceLanguage", "en-GB"));
    await page.goto("/?tour=conflict");
    const instruction = page.getByTestId("tour-instruction");
    // US: "… (2001). Color and word pathways compete for a response, …"
    await expect(instruction).toContainText("Colour and word pathways compete", { timeout: 30_000 });
    await expect(instruction).toContainText("Conflict Monitoring");
  });
});

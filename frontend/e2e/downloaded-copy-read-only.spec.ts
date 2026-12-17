/**
 * A copy of PsyNeuLink that PsyNeuView downloaded is read only whether or not
 * it is the one in use (#815).
 *
 * Its file could be changed once another PsyNeuLink was selected: with the
 * file open at the time, or opened later from Recent. A checkout the user
 * protected lost its protection the same way. The stand-in copies are in the
 * run's own temporary home, and selecting one is declared as in
 * own-checkout-editable.spec.ts.
 */
import type { Page } from "@playwright/test";
import { copyFileSync, mkdirSync, readFileSync, rmSync } from "fs";
import path from "path";
import { readOnlyTest as test, expect } from "./test-base";
import { fixturePath } from "./fixtures";
import { checkoutTree, declareInstall, openModelFromPath, STANDIN } from "./pnl-install";
import { showModelTags } from "./modelTags";
import { readOnlyBox, tryToType } from "./readOnlyBox";

test.beforeEach(async ({ page }) => showModelTags(page));

const badge = (page: Page) => page.getByTestId("pnl-source-badge");

/** Select a checkout in Settings ▸ Developer, as far as the page can tell. */
async function select(page: Page, root: string) {
  await declareInstall(page, "local", root);
  const asked = page.waitForResponse((r) => r.url().endsWith("/api/model/pnl-source"));
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("psyneuview:pnl-source-changed")));
  await asked;
}

async function save(page: Page, model: string) {
  const source = readFileSync(model, "utf8");
  return page.request.post("/api/model/save-source", {
    data: { file_path: model, source: `${source}\n# edited\n`, base_source: source },
  });
}

test("a downloaded copy stays read only when another PsyNeuLink is selected (#815)", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(180_000);
  const copy = path.join(process.env.HOME!, ".psyneuview", "sources", "PsyNeuLink-Test815");
  const model = path.join(copy, "psyneulink", "library", "models", STANDIN);
  mkdirSync(path.dirname(model), { recursive: true });
  copyFileSync(fixturePath("two_mech_projection"), model);
  const original = readFileSync(model, "utf8");
  const mine = checkoutTree("mine-815");
  const stillReadOnly = async () => {
    await expect(badge(page)).toHaveText("PsyNeuLink from GitHub · read only");
    await tryToType(page);
    await expect(readOnlyBox(page)).toContainText("installed from GitHub");
    await expect(readOnlyBox(page).getByRole("button", { name: /Save a copy as/ })).toBeVisible();
    const refused = await save(page, model);
    expect(refused.status()).toBe(409);
    expect((await refused.json()).detail).toContain("PsyNeuLink-Test815");
    expect(readFileSync(model, "utf8")).toBe(original);
  };
  try {
    await declareInstall(page, "local", copy);
    await openModelFromPath(page, model);
    await expect(badge(page)).toHaveText("PsyNeuLink from GitHub · read only");

    // Open while another one is selected.
    await select(page, mine.root);
    await stillReadOnly();

    // Opened again later, from Recent.
    await page.goto("/");
    await page.getByTestId("open-menu").click();
    await page.getByTestId("file-menu-recent").click();
    await page.getByTestId("file-menu-recent-item").filter({ hasText: STANDIN }).first().click();
    await expect(page.locator(".react-flow__node").first()).toBeVisible({ timeout: 60_000 });
    await stillReadOnly();
  } finally {
    await declareInstall(page, null);
    rmSync(copy, { recursive: true, force: true });
  }
});

test("a protected checkout stays protected when another is selected, and can be allowed edits (#815)", { tag: "@ci" }, async ({ page }) => {
  test.setTimeout(180_000);
  const first = checkoutTree("first-815");
  const second = checkoutTree("second-815");
  const editor = page.locator(".cm-content");
  try {
    await declareInstall(page, "local", first.root);
    await openModelFromPath(page, first.model);
    await badge(page).click();
    await expect(badge(page)).toHaveText("your PsyNeuLink checkout · protected");

    await select(page, second.root);
    await expect(badge(page)).toHaveText("your PsyNeuLink checkout · protected");
    expect((await save(page, first.model)).status()).toBe(409);

    await badge(page).click();
    await expect(badge(page)).toHaveText("your PsyNeuLink checkout · editing");
    await expect(editor).not.toHaveAttribute("aria-readonly", "true");
    expect((await save(page, first.model)).status()).toBe(200);

    // And protected again, without selecting it.
    await badge(page).click();
    await expect(badge(page)).toHaveText("your PsyNeuLink checkout · protected");
    expect((await save(page, first.model)).status()).toBe(409);
  } finally {
    await declareInstall(page, null);
  }
});

test("your own checkout, never protected, stays editable when another is selected (#815)", async ({ page }) => {
  const first = checkoutTree("open-815");
  const second = checkoutTree("other-815");
  try {
    await declareInstall(page, "local", first.root);
    await openModelFromPath(page, first.model);
    await expect(badge(page)).toHaveText("your PsyNeuLink checkout · editing");
    await select(page, second.root);
    await expect(page.locator(".cm-content")).not.toHaveAttribute("aria-readonly", "true");
    expect((await save(page, first.model)).status()).toBe(200);
  } finally {
    await declareInstall(page, null);
  }
});

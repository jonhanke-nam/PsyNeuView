/**
 * A slow open says it is still building, and Cancel stops it (#509).
 *
 * On a slow or busy computer a model can take a long time to build, and the
 * model runner used to give up after 30 seconds. Now, after 10 seconds, the
 * status bar says "Still building the model (it can take a while on a busy
 * machine)…" with a Cancel button. Cancel drops the open, says the model that
 * was open is still open, and really stops the build: the next model opens at
 * once rather than waiting for the slow one to finish.
 *
 * The slow model sleeps for 100 seconds while it builds, standing in for a
 * slow computer; under the old 30-second limit it would have failed.
 */
import { mutatingTest as test, expect } from "./test-base";
import type { Page } from "@playwright/test";
import { mkdtempSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { fileURLToPath } from "url";
import { fixturePath } from "./fixtures";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STROOP = path.resolve(__dirname, "..", "..", "backend", "reference_models", "stroop_reference_basic.py");

const SLOW_MODEL = `import time

import psyneulink as pnl

time.sleep(100)  # a slow build, as on a slow or busy computer

slow_a = pnl.ProcessingMechanism(name="slow_a")
slow_comp = pnl.Composition(name="slow_comp", pathways=[[slow_a]])
`;

async function openFromPath(page: Page, file: string) {
  await page.getByTestId("open-menu").click();
  await page.getByTestId("open-menu-open-from-path").click();
  const prompt = page.locator('input[placeholder*="/path/to/model.py"]');
  await prompt.fill(file);
  await prompt.press("Enter");
}

test.describe("a slow open can be waited for or cancelled (#509)", () => {
  test("says it is still building after 10 seconds, and Cancel stops the build", { tag: "@ci" }, async ({ page }) => {
    test.setTimeout(150_000);
    const slow = path.join(mkdtempSync(path.join(tmpdir(), "slow-open-509-")), "slow_build_model.py");
    writeFileSync(slow, SLOW_MODEL);
    const answers: number[] = [];
    page.on("response", (r) => {
      if (r.url().endsWith("/api/model/cancel-open")) answers.push(r.status());
    });

    await page.goto("/");
    await openFromPath(page, STROOP);
    const title = page.getByTestId("model-title");
    await expect(title).toHaveAttribute("data-model-file", "stroop_reference_basic.py", { timeout: 60_000 });

    await openFromPath(page, slow);
    const status = page.getByTestId("status-message");
    await expect(status).toContainText("Loading model: slow_build_model.py…");
    // Not before 10 seconds...
    await expect(page.getByTestId("status-cancel-open")).toHaveCount(0);
    // ...and then it says so, with Cancel.
    await expect(status).toHaveText("Still building the model (it can take a while on a busy machine)…", { timeout: 20_000 });
    const cancel = page.getByTestId("status-cancel-open");
    await expect(cancel).toBeVisible();

    await cancel.click();
    await expect(page.getByTestId("status-bar")).toHaveCount(0);
    await expect.poll(() => answers).toEqual([200]);
    await expect(page.getByTestId("notification-message").filter({ hasText: "Opening cancelled" })).toContainText(
      "stroop_reference_basic.py is still the open model",
    );
    // Nothing new was opened, and it isn't marked as a failure.
    await expect(title).toHaveAttribute("data-model-file", "stroop_reference_basic.py");
    await expect(page.getByTestId("failed-open-banner")).toHaveCount(0);

    // The build really stopped: the next open is not stuck behind the slow
    // model's 100 seconds.
    const next = fixturePath("two_mech_projection");
    await openFromPath(page, next);
    await expect(title).toHaveAttribute("data-model-file", path.basename(next), { timeout: 45_000 });
    await expect(page.getByTestId("failed-open-banner")).toHaveCount(0);
  });
});

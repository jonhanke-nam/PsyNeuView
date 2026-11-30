/**
 * The walkthrough driver on a page that stops responding (#487).
 *
 * Four one-off walkthrough failures on loaded machines were reported as
 * broken steps ("✓ Done." the moment a step opened, a bar still there after
 * the last step) when the page had in fact stopped drawing for tens of
 * seconds. This freezes the page on purpose, from inside it, and checks the
 * driver (e2e/tourDriver.ts) tells the two apart:
 *
 *  - a page that stalls for 20 s between steps, leaving the previous step's
 *    "✓ Done." on the bar, still walks to the end: the driver reads which
 *    step the bar is on, not only its words;
 *  - a page that stalls for longer than a check's budget fails with "the
 *    page stopped responding for N s", not with the step's own check.
 *
 * Not in CI: slow: each case waits out a page frozen for 20–40 s; run it
 * when changing tourDriver.ts.
 */
import { mutatingTest as test, expect } from "./test-base";
import { loadWalkthrough, runWalkthrough } from "./tourDriver";

const part = loadWalkthrough("orientation-developers");

test.use({ viewport: { width: 1600, height: 1000 } });

/** Keep the page's main thread busy for `ms`, starting just after this returns. */
async function freezeSoon(page: import("@playwright/test").Page, ms: number) {
  await page.evaluate((busy) => {
    setTimeout(() => {
      const until = Date.now() + busy;
      while (Date.now() < until) {
        // Nothing: a page that runs no timers, draws nothing, answers nobody.
      }
    }, 50);
  }, ms);
}

test("a 20 s stall between steps is waited out, not read as a step done on arrival", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto(`/?tour=${part.id}`);
  // Just before step 3's Next: the bar keeps step 3's "✓ Done." for the
  // whole stall, where step 4's words should be.
  await runWalkthrough(page, part, async (_step, index) => {
    if (index === 2) await freezeSoon(page, 20_000);
  });
});

test("a stall longer than a check's budget is reported as the page not responding", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto(`/?tour=${part.id}`);
  const failure = await runWalkthrough(page, part, async (_step, index) => {
    if (index === 2) await freezeSoon(page, 45_000);
  }).then(
    () => null,
    (e: Error) => e,
  );
  expect(failure, "the walkthrough should not finish on a frozen page").not.toBeNull();
  expect(failure!.message).toMatch(/^walkthrough step "developer-section" \(3 of \d+\), [^:]+: the page stopped responding for \d+ s/);
});

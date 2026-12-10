/**
 * The examples in models/custom are in the Open menu wherever the models folder is (#543).
 *
 * The e2e harness's models folder is a temp folder, not the checkout's
 * models/, which is how a Mac install looks: before #543 the labels example
 * could then be reached only with Open from path. Now it is listed under an
 * Examples heading in the Demos section, and opens as a working copy (with
 * its element names), never the shipped file.
 */
import { mutatingTest as test, expect } from "./test-base";

test("the labels example is in the Open menu, and opens as a working copy", { tag: "@ci" }, async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("open-menu").click();
  // The catalogs are in File ▸ Open (#712).
  await page.getByTestId("file-menu-open").click();
  await expect(page.getByTestId("open-menu-examples-heading")).toHaveText("Examples");
  const example = page.getByTestId("open-menu-example-stroop_with_labels");
  await expect(example).toBeVisible();

  const [reset] = await Promise.all([
    page.waitForResponse((r) => r.url().includes("/api/demos/reset") && r.request().method() === "POST"),
    example.click(),
  ]);
  expect(reset.ok()).toBe(true);
  const body = await reset.json();
  expect(body.file_path).toMatch(/stroop_with_labels\.py$/);
  expect(body.file_path).not.toContain("/models/custom/");
  expect(body.identity.workingCopy).toBe(true);
  await expect(page.locator('.react-flow__node[data-id="task_input"]')).toBeVisible({ timeout: 60_000 });

  // It is the labels example: the task input takes its labels.
  await page.locator('.react-flow__node[data-id="task_input"]').click();
  await page.getByTestId("tab-inspector").click();
  await expect(page.getByTestId("labels-input-section").getByTestId("labels-input-row")).toHaveText([
    "color naming = [1, 0]",
    "word reading = [0, 1]",
  ]);
});

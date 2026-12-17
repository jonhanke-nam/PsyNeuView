/**
 * The code editor's read-only box (#767): hidden until someone tries to
 * change the text. What brings it up and what doesn't is
 * read-only-box.spec.ts's; other specs try to type and read what it says.
 */
import { mkdtempSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import type { Page } from "@playwright/test";
import { expect } from "@playwright/test";
import { fixturePath } from "./fixtures";
import { checkoutTree, declareInstall } from "./pnl-install";

const FIXTURE = readFileSync(fixturePath("two_mech_projection"), "utf8");

export const readOnlyBox = (page: Page) => page.getByTestId("read-only-box");

/** Nothing until now; then type a letter, and the box is there. */
export async function tryToType(page: Page): Promise<void> {
  await expect(page.locator(".cm-content")).toHaveAttribute("aria-readonly", "true");
  await expect(readOnlyBox(page)).toHaveCount(0);
  await page.locator(".cm-line").nth(5).click();
  await page.keyboard.type("x");
  await expect(readOnlyBox(page)).toBeVisible();
}

function scratch(protection?: string): string {
  const file = path.join(mkdtempSync(path.join(tmpdir(), "box767-")), "my_model.py");
  const lines = FIXTURE.split("\n");
  if (protection) lines.splice(2, 0, protection);
  writeFileSync(file, lines.join("\n"));
  return file;
}

/** A model locked with File ▸ Lock this model. */
export async function locked(page: Page): Promise<string> {
  const model = scratch();
  const resp = await page.request.post("/api/model/edit-mode", { data: { file_path: model, mode: "viewOnly" } });
  expect(resp.ok()).toBe(true);
  return model;
}

export interface ReadOnlyReasonCase {
  name: string;
  reason: string;
  model: (page: Page) => Promise<string>;
  says: RegExp;
  button: string;
}

const managed = (kind: "github" | "pypi") => async (page: Page) => {
  const { root, model } = checkoutTree(`${kind}-767`);
  await declareInstall(page, kind, root);
  return model;
};

/** Every reason a model can be read only (#767), and the button that helps. */
export const READ_ONLY_REASONS: ReadOnlyReasonCase[] = [
  {
    name: "a PsyNeuLink from PyPI", reason: "managed", model: managed("pypi"),
    says: /the PsyNeuLink that PsyNeuView installed from PyPI/, button: "Save a copy as…",
  },
  {
    name: "a PsyNeuLink from GitHub", reason: "managed", model: managed("github"),
    says: /the PsyNeuLink that PsyNeuView installed from GitHub/, button: "Save a copy as…",
  },
  {
    name: "edits to the checkout turned off", reason: "checkout",
    model: async (page) => {
      const { root, model } = checkoutTree("local-767");
      await declareInstall(page, "local", root);
      const resp = await page.request.post("/api/model/pnl-source/protect", { data: { file_path: model, protect: true } });
      expect(resp.ok()).toBe(true);
      return model;
    },
    says: /you turned off edits to that checkout/, button: "Allow edits to this checkout",
  },
  {
    name: "locked by the user", reason: "lock", model: locked,
    says: /It is locked/, button: "Unlock this model",
  },
  {
    name: "a protected file", reason: "protected", model: async () => scratch("# PsyNeuView: protected"),
    says: /"# PsyNeuView: protected" line/, button: "Unlock this model",
  },
  {
    name: "a permanently protected file", reason: "permanent", model: async () => scratch("# PsyNeuView: protected permanently"),
    says: /can.t be unlocked here/, button: "Save a copy as…",
  },
];

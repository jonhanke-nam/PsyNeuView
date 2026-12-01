/**
 * The AI assistant is an experimental feature, off by default (#179, #200).
 *
 * Specs that stub the assistant's routes (page.route) stub the switch too, so
 * they run with the real backend's assistant off. Specs against the real
 * backend's assistant need it on (PSYNEUVIEW_ASSISTANT_EXPERIMENTAL=1, the
 * "e2e (assistant on)" job) and skip otherwise.
 */
import type { APIRequestContext, Page } from "@playwright/test";

export const FEATURE_ON = {
  enabled: true, active: true, started_on: true, restart_needed: false, available: true, forced: false,
};

/** Answer GET /api/settings/experimental with the assistant on, for a stubbed assistant. */
export async function stubAssistantFeatureOn(page: Page): Promise<void> {
  await page.route("**/api/settings/experimental", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { assistant: FEATURE_ON, warning: "" } })
      : route.continue(),
  );
}

/** Whether the real backend has the assistant on in this run. */
export async function realAssistantIsOn(request: APIRequestContext): Promise<boolean> {
  const resp = await request.get("/api/settings/experimental").catch(() => null);
  if (!resp || !resp.ok()) return false;
  const body = (await resp.json()) as { assistant?: { active?: boolean } };
  return Boolean(body.assistant?.active);
}

export const NEEDS_ASSISTANT_ON =
  "the experimental AI assistant is off in this run; the e2e (assistant on) job runs this with PSYNEUVIEW_ASSISTANT_EXPERIMENTAL=1";

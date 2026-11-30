/**
 * The status bar has no spinner of its own (#222 follow-up): the busy wheel
 * is the one spinner on screen. The message and its elapsed time stay.
 *
 * A model being opened that is still building after 10 seconds says so and
 * offers Cancel (#509); any other status, however long, does not.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { STILL_BUILDING_MESSAGE, StatusBar } from "./StatusBar";

type State = { message: string; startedAt: number; opening: boolean };
let state: State;

// Rendered on the server, a real store would show its starting state (idle).
vi.mock("@/stores/statusStore", () => ({
  useStatusStore: <T,>(pick: (s: State) => T) => pick(state),
}));

beforeEach(() => {
  state = { message: "Loading model…", startedAt: Date.now(), opening: false };
});

describe("StatusBar", () => {
  it("shows the message with no spinning glyph", () => {
    const html = renderToStaticMarkup(createElement(StatusBar));
    expect(html).toContain("Loading model…");
    expect(html).not.toContain("◠");
    expect(html).not.toContain("statusSpin");
  });

  it("an open still building after 10 seconds says so and offers Cancel (#509)", () => {
    state = { message: "Loading demo: EGO…", startedAt: Date.now() - 11_000, opening: true };
    const html = renderToStaticMarkup(createElement(StatusBar));
    expect(html).toContain(STILL_BUILDING_MESSAGE);
    expect(html).toContain('data-testid="status-cancel-open"');
  });

  it("not before 10 seconds, and never for a status that isn't an open", () => {
    state = { message: "Loading demo: EGO…", startedAt: Date.now() - 5_000, opening: true };
    let html = renderToStaticMarkup(createElement(StatusBar));
    expect(html).toContain("Loading demo: EGO…");
    expect(html).not.toContain("status-cancel-open");

    state = { message: "Running model…", startedAt: Date.now() - 60_000, opening: false };
    html = renderToStaticMarkup(createElement(StatusBar));
    expect(html).not.toContain(STILL_BUILDING_MESSAGE);
    expect(html).not.toContain("status-cancel-open");
  });
});

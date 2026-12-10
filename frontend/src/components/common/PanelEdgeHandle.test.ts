/**
 * The panel-edge handle (#418): its ARIA, its arrow, its keys, and how it
 * tells a click on the tab from a drag of the line. The behaviour in a real
 * browser is e2e/expand-collapse-standard.spec.ts.
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  DRAG_THRESHOLD_PX,
  KEY_STEP_LARGE_PX,
  KEY_STEP_PX,
  PanelEdgeHandle,
  PressTracker,
  arrowDirection,
  separatorKeyAction,
  type PanelEdgeHandleProps,
} from "./PanelEdgeHandle";
import { DisclosureArrow, DisclosureDetails } from "./Disclosure";

const resize = {
  valueNow: 25,
  valueMin: 14,
  valueMax: 79,
  onDragStart: () => {},
  onDragMove: () => {},
  onDragEnd: () => {},
  onStep: () => {},
};

function render(props: Partial<PanelEdgeHandleProps> = {}) {
  return renderToStaticMarkup(
    createElement(PanelEdgeHandle, {
      orientation: "vertical",
      foldToward: "left",
      expanded: true,
      onToggle: () => {},
      controls: "pane-code",
      collapseLabel: "Collapse the code editor",
      expandLabel: "Show the code editor",
      resizeLabel: "Resize the code editor",
      resize,
      ...props,
    }),
  );
}

describe("PanelEdgeHandle markup", () => {
  it("is a focusable separator with its value, and a separate tab button", () => {
    const html = render();
    expect(html).toMatch(/role="separator"/);
    expect(html).toMatch(/tabindex="0"/);
    expect(html).toMatch(/aria-orientation="vertical"/);
    expect(html).toMatch(/aria-valuenow="25"/);
    expect(html).toMatch(/aria-valuemin="14"/);
    expect(html).toMatch(/aria-valuemax="79"/);
    expect(html).toMatch(/aria-label="Resize the code editor"/);
    // The tab is a sibling of the separator, not inside it: a separator's
    // children are presentational and would hide the button.
    expect(html).toMatch(/<div role="separator"[^>]*><\/div><button/);
    expect(html).toMatch(/<button type="button" class="pnv-handle__tab"[^>]*aria-expanded="true"[^>]*aria-controls="pane-code"/);
    expect(html).toMatch(/aria-label="Collapse the code editor"/);
  });

  it("collapsed: the tab says so, names the other action, and its arrow points into the window", () => {
    const html = render({ expanded: false });
    expect(html).toMatch(/aria-expanded="false"/);
    expect(html).toMatch(/aria-label="Show the code editor"/);
    expect(html).toMatch(/data-direction="right"/);
  });

  it("collapsed, the separator stays focusable (Enter restores), its value 0, and the line inert", () => {
    const html = render({ expanded: false });
    expect(html).toMatch(/role="separator" tabindex="0"/);
    expect(html).toMatch(/aria-valuenow="0"/);
    expect(html).not.toMatch(/pnv-handle--resizable/);
  });

  it("open: the arrow points to the edge the pane folds into", () => {
    expect(render()).toMatch(/data-direction="left"/);
    expect(render({ orientation: "horizontal", foldToward: "down" })).toMatch(/data-direction="down"/);
  });

  it("without resize, the line is decorative and only the tab acts", () => {
    const html = render({ resize: undefined });
    expect(html).not.toMatch(/role="separator"/);
    expect(html).toMatch(/aria-hidden="true" class="pnv-handle__line"/);
    expect(html).toMatch(/aria-expanded="true"/);
  });

  it("can put the tab wholly on one side of the line, never over the pane beyond it", () => {
    expect(render({ tabSide: "after" })).toMatch(/pnv-handle--side-after/);
    expect(render({ tabSide: "before", tabCross: 7 })).toMatch(/--tab-cross:7px/);
    expect(render()).toMatch(/pnv-handle--side-center/);
  });

  it("centres the tab along the edge by default, on either orientation (#530)", () => {
    expect(render()).toMatch(/pnv-handle--tab-center/);
    expect(render({ orientation: "horizontal", foldToward: "down" })).toMatch(/pnv-handle--tab-center/);
    expect(render({ tabAt: "start" })).toMatch(/pnv-handle--tab-start/);
  });
});

describe("arrowDirection", () => {
  it("points the way the content will move", () => {
    expect(arrowDirection("left", true)).toBe("left");
    expect(arrowDirection("left", false)).toBe("right");
    expect(arrowDirection("down", true)).toBe("down");
    expect(arrowDirection("down", false)).toBe("up");
  });
});

describe("separatorKeyAction", () => {
  it("Enter collapses or restores", () => {
    expect(separatorKeyAction("Enter", false, "vertical")).toBe("toggle");
    expect(separatorKeyAction("Enter", false, "horizontal")).toBe("toggle");
  });
  it("arrow keys along the axis resize, Shift for a bigger step", () => {
    expect(separatorKeyAction("ArrowLeft", false, "vertical")).toBe(-KEY_STEP_PX);
    expect(separatorKeyAction("ArrowRight", true, "vertical")).toBe(KEY_STEP_LARGE_PX);
    expect(separatorKeyAction("ArrowUp", false, "horizontal")).toBe(-KEY_STEP_PX);
    expect(separatorKeyAction("ArrowDown", false, "horizontal")).toBe(KEY_STEP_PX);
  });
  it("arrow keys across the axis do nothing", () => {
    expect(separatorKeyAction("ArrowUp", false, "vertical")).toBeNull();
    expect(separatorKeyAction("ArrowLeft", false, "horizontal")).toBeNull();
    expect(separatorKeyAction("a", false, "vertical")).toBeNull();
  });
  it("Home and End go to the limits", () => {
    expect(separatorKeyAction("Home", false, "vertical")).toBeLessThan(-10000);
    expect(separatorKeyAction("End", false, "vertical")).toBeGreaterThan(10000);
  });  it("a handle can set its own steps (#718: the Components panel's 16 and 64 px)", () => {
    const steps = { small: 16, large: 64 };
    expect(separatorKeyAction("ArrowRight", false, "vertical", steps)).toBe(16);
    expect(separatorKeyAction("ArrowLeft", true, "vertical", steps)).toBe(-64);
  });
});

describe("PressTracker tells a click from a drag", () => {
  it("a press that barely moves is a click", () => {
    const t = new PressTracker(true);
    t.down(100, 100, 1);
    expect(t.move(100 + DRAG_THRESHOLD_PX - 1, 140, 1)).toBeNull(); // movement across the axis doesn't count
    expect(t.up(1)).toEqual({ wasDrag: false });
  });
  it("a press that moves the threshold along the axis is a drag, reported from where it began", () => {
    const t = new PressTracker(false);
    t.down(50, 200, 7);
    expect(t.move(50, 200 + DRAG_THRESHOLD_PX, 7)).toEqual({ delta: DRAG_THRESHOLD_PX, began: true });
    expect(t.move(50, 260, 7)).toEqual({ delta: 60, began: false });
    expect(t.up(7)).toEqual({ wasDrag: true });
  });
  it("ignores another pointer, and a move with no press", () => {
    const t = new PressTracker(true);
    expect(t.move(10, 10, 1)).toBeNull();
    t.down(0, 0, 1);
    expect(t.move(50, 0, 2)).toBeNull();
    expect(t.up(2)).toBeNull();
    expect(t.up(1)).toEqual({ wasDrag: false });
  });
});

describe("row arrows", () => {
  it("DisclosureArrow is one chevron, turned when open", () => {
    const closed = renderToStaticMarkup(createElement(DisclosureArrow, { open: false }));
    const open = renderToStaticMarkup(createElement(DisclosureArrow, { open: true }));
    expect(closed).toMatch(/data-open="false"/);
    expect(open).toMatch(/data-open="true"/);
    expect(closed).toMatch(/aria-hidden="true"/);
    expect(closed).toMatch(/data-direction="right"/);
    // Open, the chevron itself points down (#463): the direction is the turn.
    expect(open).toMatch(/data-direction="down"/);
    // No inline transform, which would beat the CSS turn.
    expect(closed + open).not.toMatch(/transform/);
  });
  it("DisclosureDetails puts aria-expanded on its summary", () => {
    const html = renderToStaticMarkup(
      createElement(DisclosureDetails, { summary: "Inherited (3)", defaultOpen: true, children: "x" }),
    );
    expect(html).toMatch(/<details open=""/);
    expect(html).toMatch(/<summary aria-expanded="true" class="pnv-disclosure-summary"/);
  });
});

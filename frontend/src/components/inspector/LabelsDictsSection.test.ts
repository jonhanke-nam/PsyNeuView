/**
 * The Inspector's "Input labels" / "Output labels" sections (#459): grouped by
 * port, one `label = value` row each, the shorthand and a key that names no
 * port called out, and nothing at all for a node without labels.
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LabelsDictsSection, formatLabelValue } from "./LabelsDictsSection";
import type { LabelsDicts } from "@/types/model";

const render = (labelsDicts?: LabelsDicts | null) =>
  renderToStaticMarkup(createElement(LabelsDictsSection, { labelsDicts }));

const text = (html: string) => html.replace(/<[^>]+>/g, "").replace(/&quot;/g, '"');

describe("LabelsDictsSection (#459)", () => {
  it("renders nothing for a node without labels", () => {
    expect(render(undefined)).toBe("");
    expect(render(null)).toBe("");
    expect(render({ input: [], output: [] })).toBe("");
  });

  it("groups input labels by port, one `label = value` row each", () => {
    const html = render({
      input: [
        { portIndex: 0, portName: "RED_task", fromShorthand: false,
          labels: [{ label: "name_colour", value: [1, 0] }, { label: "name_word", value: [0, 1] }] },
        { portIndex: 1, portName: "WORD_task", fromShorthand: false,
          labels: [{ label: "on", value: [1] }] },
      ],
      output: [],
    });
    expect(html).toContain('data-testid="labels-input-section"');
    expect(html).not.toContain("labels-output-section");
    expect(text(html)).toContain("Input labels (3)");
    expect(html).toContain('data-testid="labels-input-port-0"');
    expect(html).toContain('data-testid="labels-input-port-1"');
    expect(text(html)).toContain("RED_taskport 0");
    expect(text(html)).toContain("name_colour = [1, 0]");
    expect(text(html)).toContain("on = [1]");
    // The ▸/▾ fold, open by default.
    expect(html).toContain("data-disclosure-arrow");
    expect(html).toMatch(/<details[^>]*open/);
  });

  it("marks the port-0 shorthand, and a key that names no port", () => {
    const html = render({
      input: [
        { portIndex: 0, portName: "InputPort-0", fromShorthand: true,
          labels: [{ label: "red", value: [[1, 0, 0]] }] },
        { portIndex: null, portName: null, portKey: "NOPE", fromShorthand: false,
          labels: [{ label: "y", value: [2] }] },
      ],
      output: [
        { portIndex: 0, portName: "RESULT", fromShorthand: true,
          labels: [{ label: "odd", value: null, valueText: "[<object>]" }] },
      ],
    });
    expect(text(html)).toContain("port 0 (shorthand)");
    expect(text(html)).toContain("red = [[1, 0, 0]]");
    expect(html).toContain('data-testid="labels-input-port-key-NOPE"');
    expect(text(html)).toContain("no such port");
    expect(text(html)).toContain("Output labels (1)");
    expect(html).toContain("odd");
    // Colours come from tokens only.
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,6}\b/);
  });

  it("formats values as the model writes them", () => {
    expect(formatLabelValue([1, 0, 0])).toBe("[1, 0, 0]");
    expect(formatLabelValue([[1, 0], [0]])).toBe("[[1, 0], [0]]");
    expect(formatLabelValue(3)).toBe("3");
    expect(formatLabelValue(null, "array(['a'])")).toBe("array(['a'])");
  });
});

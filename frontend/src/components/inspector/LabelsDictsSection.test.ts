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
    expect(text(html)).toContain("RED_taskfirst port");
    expect(text(html)).toContain("name_colour = [1, 0]");
    expect(text(html)).toContain("on = [1]");
    // The ▸/▾ fold, open by default.
    expect(html).toContain("data-disclosure-arrow");
    expect(html).toMatch(/<details[^>]*open/);
  });

  it("names the port the node's own labels go to in plain words, and a key that names no port", () => {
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
    // #544: "first port", not "port 0 (shorthand)"; the detail is in the tooltip.
    expect(text(html)).toContain("first port");
    expect(text(html)).not.toContain("shorthand");
    expect(html).toContain("given to the node itself");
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

describe("LabelsDictsSection, editable (#459, step 4)", () => {
  const edit = {
    node: "task_demand",
    inputPorts: [{ name: "RED_task", shape: [2] }, { name: "WORD_task", shape: [1] }],
    outputPorts: [{ name: "OutputPort-0", shape: [2] }, { name: "OutputPort-1", shape: [1] }],
    onEdit: async () => null,
  };
  const renderEditable = (labelsDicts: LabelsDicts | null) =>
    renderToStaticMarkup(createElement(LabelsDictsSection, { labelsDicts, edit }));

  it("offers to add the first labels on a node without any", () => {
    const html = renderEditable(null);
    expect(html).toContain('data-testid="labels-input-start"');
    expect(html).toContain('data-testid="labels-output-start"');
    expect(html).not.toContain("labels-input-section");
  });

  it("gives each label edit and remove, and each port an add, rows unchanged", () => {
    const html = renderEditable({
      input: [{ portIndex: 0, portName: "RED_task", fromShorthand: false, labels: [{ label: "name_colour", value: [1, 0] }] }],
      output: [{ portIndex: 0, portName: "OutputPort-0", fromShorthand: true, labels: [{ label: "warm", value: [1, 0] }] }],
    });
    expect(html).toContain('data-testid="labels-input-edit-name_colour"');
    expect(html).toContain('data-testid="labels-input-remove-name_colour"');
    expect(html).toContain('data-testid="labels-input-add-0"');
    // WORD_task has no labels yet: its own add.
    expect(html).toContain('data-testid="labels-input-add-1"');
    // Output: port 0 only, with the note why.
    expect(html).toContain('data-testid="labels-output-add-0"');
    expect(html).not.toContain("labels-output-add-1");
    expect(html).toContain('data-testid="labels-output-port-note"');
    // The row itself still reads `label = value` alone.
    expect(html).toMatch(/data-testid="labels-input-row"[^>]*>(<span[^>]*>[^<]*<\/span>){3}<\/div>/);
  });

  it("leaves a set it can't write back as it is, and says why", () => {
    const html = renderEditable({
      input: [{ portIndex: null, portName: null, portKey: "NOPE", fromShorthand: false, labels: [{ label: "y", value: [2] }] }],
      output: [],
    });
    expect(html).toContain('data-testid="labels-input-not-editable"');
    expect(html).not.toContain("labels-input-edit-y");
  });
});

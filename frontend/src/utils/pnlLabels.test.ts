import { describe, expect, it } from "vitest";
import type { LabelsDicts } from "@/types/model";
import {
  inputText,
  labelValueText,
  nodePortLabels,
  parseLabeledPortInput,
  portLabels,
  portSendValue,
  resolveTrialLabels,
  unquote,
  unfinishedLabel,
} from "./pnlLabels";

// The fixture model's two labelled nodes (backend/tests/fixtures/value_labels.py).
const COLOR: LabelsDicts = {
  input: [
    {
      portIndex: 0,
      portName: "InputPort-0",
      fromShorthand: true,
      labels: [
        { label: "red", value: [1, 0, 0] },
        { label: "green", value: [0, 1, 0] },
        { label: "blue", value: [0, 0, 1] },
        { label: "short", value: [1, 0] },
      ],
    },
  ],
  output: [{ portIndex: 0, portName: "OutputPort-0", fromShorthand: true, labels: [{ label: "red", value: [1, 0, 0] }] }],
};
const TASK: LabelsDicts = {
  input: [
    { portIndex: 0, portName: "RED_task", fromShorthand: false, labels: [{ label: "name_colour", value: [1, 0] }] },
    { portIndex: 1, portName: "WORD_task", fromShorthand: false, labels: [{ label: "on", value: [1] }, { label: "off", value: [0] }] },
    { portIndex: null, portName: null, fromShorthand: false, portKey: "NOPE", labels: [{ label: "lost", value: [1] }] },
  ],
  output: [],
};

describe("PsyNeuLink labels as inputs (#459)", () => {
  it("finds each port's own labels, and none for a key that names no port", () => {
    expect(portLabels(COLOR, "input", 0).map((l) => l.label)).toEqual(["red", "green", "blue", "short"]);
    expect(portLabels(COLOR, "output", 0).map((l) => l.label)).toEqual(["red"]);
    const [p0, p1] = nodePortLabels(TASK, "input", 2);
    expect(p0.map((l) => l.label)).toEqual(["name_colour"]);
    expect(p1.map((l) => l.label)).toEqual(["on", "off"]);
    expect(nodePortLabels(undefined, "input", 1)).toEqual([[]]);
  });

  it("reads a label as the value it stands for", () => {
    const labels = portLabels(COLOR, "input", 0);
    expect(parseLabeledPortInput("red", [3], labels)).toEqual({ ok: true, value: [1, 0, 0], label: "red" });
    expect(parseLabeledPortInput(' "blue" ', [3], labels)).toEqual({ ok: true, value: [0, 0, 1], label: "blue" });
    expect(labelValueText(parseLabeledPortInput("green", [3], labels))).toBe("[0, 1, 0]");
  });

  it("still takes numbers on a port with labels", () => {
    const labels = portLabels(COLOR, "input", 0);
    expect(parseLabeledPortInput("[0, 1, 0]", [3], labels)).toEqual({ ok: true, value: [0, 1, 0] });
    expect(labelValueText(parseLabeledPortInput("[0, 1, 0]", [3], labels))).toBeNull();
  });

  it("flags an unknown label, naming the port's labels", () => {
    const r = parseLabeledPortInput("purple", [3], portLabels(COLOR, "input", 0));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toContain('"purple" isn\'t a label of this port (red, green, blue, short)');
    // A label of another port is not this port's.
    const word = parseLabeledPortInput("name_colour", [1], portLabels(TASK, "input", 1));
    expect(word.ok).toBe(false);
  });

  it("flags a label whose value doesn't fit the port", () => {
    const r = parseLabeledPortInput("short", [3], portLabels(COLOR, "input", 0));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.error).toBe('"short" stands for [1, 0], but this port needs 3 numbers');
  });

  it("keeps the plain number error on a port with no labels", () => {
    const r = parseLabeledPortInput("red", [3], []);
    expect(!r.ok && r.error).toBe('"red" isn\'t a number');
  });

  it("sends the label text for Run, and numbers when asked (Learn targets)", () => {
    const parsed = parseLabeledPortInput("red", [3], portLabels(COLOR, "input", 0));
    expect(portSendValue(parsed)).toBe("red");
    expect(portSendValue(parsed, true)).toEqual([1, 0, 0]);
    expect(portSendValue(parseLabeledPortInput("[1, 0, 0]", [3], []))).toEqual([1, 0, 0]);
  });

  it("swaps labels back for numbers, per port, to show what ran", () => {
    expect(resolveTrialLabels("red", nodePortLabels(COLOR, "input", 1))).toEqual([1, 0, 0]);
    expect(resolveTrialLabels(["name_colour", "off"], nodePortLabels(TASK, "input", 2))).toEqual([[1, 0], [0]]);
    expect(resolveTrialLabels([[0, 1], "on"], nodePortLabels(TASK, "input", 2))).toEqual([[0, 1], [1]]);
    expect(resolveTrialLabels([1, 0, 0], nodePortLabels(COLOR, "input", 1))).toEqual([1, 0, 0]);
  });

  it("writes a saved label back as itself, so it round-trips", () => {
    const labels = portLabels(COLOR, "input", 0);
    for (const saved of ["red", [0, 1, 0]] as const) {
      const text = inputText(saved);
      expect(portSendValue(parseLabeledPortInput(text, [3], labels))).toEqual(saved);
    }
    expect(inputText("red")).toBe("red");
    expect(unquote("'on'")).toBe("on");
  });
});

describe("a label still being typed (#542)", () => {
  const task = [
    { label: "color naming", value: [1, 0] },
    { label: "word reading", value: [0, 1] },
  ];
  it("lists the labels the text may still become", () => {
    const r = parseLabeledPortInput("co", [2], task);
    expect(r.ok).toBe(false);
    expect(unfinishedLabel(r)).toEqual(["color naming"]);
    expect(unfinishedLabel(parseLabeledPortInput("color nam", [2], task))).toEqual(["color naming"]);
  });
  it("lists none once no label begins with the text, or when it's valid", () => {
    expect(unfinishedLabel(parseLabeledPortInput("cx", [2], task))).toEqual([]);
    expect(unfinishedLabel(parseLabeledPortInput("Color", [2], task))).toEqual([]);
    expect(unfinishedLabel(parseLabeledPortInput("color naming", [2], task))).toEqual([]);
    expect(unfinishedLabel(parseLabeledPortInput("[1, 0]", [2], task))).toEqual([]);
  });
});

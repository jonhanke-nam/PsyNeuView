/**
 * #893: the ParameterEstimationComposition dialog shows `parameters` the way
 * the PsyNeuLink in use wants it: a bare list up to PsyNeuLink 0.21, a
 * dictionary per parameter on its devel since Dec 2026.
 */
import { describe, expect, it } from "vitest";

import { DEFAULT_PEC_OPTIMIZATION, parametersField, parametersWarning } from "./ParameterEstimationDialog";

describe("parametersField", () => {
  it("shows the list form for PsyNeuLink that takes one", () => {
    const f = parametersField("list");
    expect(f.placeholder).toBe('{("slope", my_mechanism): [1, 2]}');
    expect(f.kinds).toBeUndefined();
  });

  it("shows the list form until the model runner has answered", () => {
    expect(parametersField(null).placeholder).toBe(parametersField("list").placeholder);
  });

  it("shows a range, which the default solver needs, for PsyNeuLink that wants dictionaries", () => {
    const f = parametersField("dict");
    expect(f.placeholder).toBe(`{("slope", my_mechanism): {'bounds': (1, 2)}}`);
    expect(f.kinds?.map((k) => k.code)).toEqual([
      "{'bounds': (1, 2)}",
      "{'bounds': (1, 2), 'step': 0.5}",
      "{'values': [1, 2, 5]}",
    ]);
    expect(f.kinds?.[0].meaning).toMatch(/Differential evolution, the default solver, needs this kind/);
  });
});

describe("parametersWarning", () => {
  it("says nothing for PsyNeuLink that takes a list", () => {
    expect(parametersWarning("list", '{("slope", m): [1, 2]}', DEFAULT_PEC_OPTIMIZATION)).toBeNull();
    expect(parametersWarning(null, '{("slope", m): [1, 2]}', DEFAULT_PEC_OPTIMIZATION)).toBeNull();
  });

  it("flags a bare list or tuple where a dictionary is wanted", () => {
    expect(parametersWarning("dict", '{("slope", m): [1, 2]}', DEFAULT_PEC_OPTIMIZATION)).toMatch(/refuses a bare list/);
    expect(parametersWarning("dict", '{("slope", m):(1, 2)}', DEFAULT_PEC_OPTIMIZATION)).toMatch(/refuses a bare list/);
  });

  it("accepts a range with differential evolution", () => {
    expect(parametersWarning("dict", "{(\"slope\", m): {'bounds': (1, 2)}}", DEFAULT_PEC_OPTIMIZATION)).toBeNull();
  });

  it("flags a grid or choices with differential evolution, but not with another solver", () => {
    const grid = "{(\"slope\", m): {'bounds': (1, 2), 'step': 0.5}}";
    const choices = "{(\"slope\", m): {'values': [1, 2]}}";
    expect(parametersWarning("dict", grid, DEFAULT_PEC_OPTIMIZATION)).toMatch(/searches a range/);
    expect(parametersWarning("dict", choices, DEFAULT_PEC_OPTIMIZATION)).toMatch(/searches a range/);
    const optuna = "pnl.PECOptimizationFunction(method=optuna.samplers.RandomSampler())";
    expect(parametersWarning("dict", grid, optuna)).toBeNull();
    expect(parametersWarning("dict", choices, optuna)).toBeNull();
  });
});

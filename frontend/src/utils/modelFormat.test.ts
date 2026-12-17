import { describe, expect, it } from "vitest";
import { isStandardFormat, modelFormat } from "./modelFormat";

describe("the standard format's header (#806)", () => {
  it("is found on top, and below the lines that only work on top", () => {
    expect(isStandardFormat("# PsyNeuLink Model File\n")).toBe(true);
    expect(isStandardFormat("\n  # PsyNeuLink Model File\n")).toBe(true);
    expect(isStandardFormat("#!/usr/bin/env python\r\n# -*- coding: utf-8 -*-\r\n# PsyNeuLink Model File\r\n")).toBe(true);
  });

  it("isn't found further down", () => {
    expect(isStandardFormat("# My model\n# PsyNeuLink Model File\n")).toBe(false);
    expect(modelFormat("import psyneulink as pnl\n# PsyNeuLink Model File\n", false)).toBe("script");
  });
});

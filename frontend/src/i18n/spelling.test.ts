/**
 * The spelling layer (#660): the US/UK map, respelling interface text, and
 * the search normaliser.
 */
import { describe, expect, it } from "vitest";
import { matchesSearch, normalizeSpelling, respell, UK_TO_US, US_TO_UK } from "./spelling";
import { searchSettings } from "@/components/common/settings/settingsSearchIndex";

describe("the US/UK map", () => {
  it("is one-to-one, lower case, and every pair really differs", () => {
    const uk = Object.values(US_TO_UK);
    expect(new Set(uk).size).toBe(uk.length);
    for (const [us, gb] of Object.entries(US_TO_UK)) {
      expect(us).toBe(us.toLowerCase());
      expect(gb).toBe(gb.toLowerCase());
      expect(us).not.toBe(gb);
      expect(UK_TO_US[gb]).toBe(us);
    }
  });
});

describe("respell", () => {
  it("leaves US text alone in US English, the default", () => {
    expect(respell("Color by role", "en-US")).toBe("Color by role");
  });

  it("respells whole words in UK English, keeping their case", () => {
    expect(respell("Color by role", "en-GB")).toBe("Colour by role");
    expect(respell("Input, output, control… colors; off, by type", "en-GB")).toBe(
      "Input, output, control… colours; off, by type",
    );
    expect(respell("Show favorite and recently used components", "en-GB")).toBe(
      "Show favourite and recently used components",
    );
    expect(respell("COLOR", "en-GB")).toBe("COLOUR");
    expect(respell("the color-naming pathway", "en-GB")).toBe("the colour-naming pathway");
    expect(respell("Opening canceled", "en-GB")).toBe("Opening cancelled");
  });

  it("never touches a PsyNeuLink name or code", () => {
    // Joined to an underscore, a dot, a backtick or a call: part of a name.
    for (const name of ["color_hidden", "color_input", "node.color", "`color`", "color(", "Colors2"]) {
      expect(respell(name, "en-GB")).toBe(name);
    }
    expect(respell("Select color_hidden — the color-naming pathway.", "en-GB")).toBe(
      "Select color_hidden — the colour-naming pathway.",
    );
    // Words that only contain a mapped word are not it.
    expect(respell("TransferMechanism discolored centerline", "en-GB")).toBe("TransferMechanism discolored centerline");
  });
});

describe("normalizeSpelling and search", () => {
  it("folds UK spellings onto US ones", () => {
    expect(normalizeSpelling("Colour")).toBe("color");
    expect(normalizeSpelling("Favourites")).toBe("favorites");
    expect(normalizeSpelling("In the centre")).toBe("in the center");
  });

  it("matches either spelling in either direction", () => {
    expect(matchesSearch("Color by role", "colour")).toBe(true);
    expect(matchesSearch("Colour by role", "color")).toBe(true);
    expect(matchesSearch("Recent and favorite components", "FAVOURITE")).toBe(true);
    expect(matchesSearch("Color by role", "size")).toBe(false);
  });

  it("finds PsyNeuLink names by the same query under any spelling", () => {
    for (const name of ["TransferMechanism", "color_hidden", "LCAMechanism"]) {
      expect(matchesSearch(name, name.toLowerCase())).toBe(true);
    }
    expect(matchesSearch("color_hidden", "colour_hidden")).toBe(true);
  });

  it("Settings search finds the ring color setting by either spelling, with the same results", () => {
    const ids = (q: string) => searchSettings(q, { inMacApp: true, assistant: true }).matches.map((e) => e.id);
    expect(ids("ring colour")[0]).toBe("tour-ring-color");
    expect(ids("ring colour")).toEqual(ids("ring color"));
    expect(ids("favourite")).toEqual(ids("favorite"));
    expect(ids("favourite")).toContain("components-strip-shortcuts");
  });
});

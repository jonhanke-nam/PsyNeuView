/**
 * The Inspector's model view (#865): Learning and Controller start folded,
 * with "none" in their headers, when the model has neither; open when it has.
 * A section the user opens or folds stays that way for that model.
 */
import { describe, expect, it } from "vitest";

import { foldIsOpen, sectionKey } from "@/stores/sectionFoldsStore";
import { groupStartsOpen } from "./ComponentsSection";
import { controllerFold } from "./ControllerSection";
import { noLearning } from "./LearningSection";

const noController = { name: "comp", nodes: [], controller: null };
const withController = { name: "comp", nodes: [], controller: { name: "OCM" } };

describe("model view folds (#865)", () => {
  it("a model with no learning and no controller opens with both folded, saying none", () => {
    expect(noLearning({ isAutodiff: false, hasLearning: false }, 0)).toBe(true);
    expect(controllerFold(noController)).toEqual({ defaultOpen: false, note: "none" });
  });

  it("a model with both opens them", () => {
    expect(noLearning({ isAutodiff: false, hasLearning: true }, 0)).toBe(false);
    expect(noLearning({ isAutodiff: false, hasLearning: false }, 1)).toBe(false);
    expect(noLearning({ isAutodiff: true }, 0)).toBe(false);
    expect(controllerFold(withController)).toEqual({ defaultOpen: true });
  });

  it("keeps the user's fold for this model only", () => {
    const open = { [sectionKey("/m.py", "controller")]: true };
    expect(foldIsOpen(open, "/m.py", "controller", false)).toBe(true);
    expect(foldIsOpen(open, "/other.py", "controller", false)).toBe(false);
    expect(foldIsOpen(open, "/m.py", "learning", true)).toBe(true);
  });

  it("Components' groups start open with something in them, folded when empty", () => {
    expect(groupStartsOpen(3)).toBe(true);
    expect(groupStartsOpen(0)).toBe(false);
    // The user's own fold still wins over how the group starts.
    const open = { [sectionKey("/m.py", "components.projections")]: true };
    expect(foldIsOpen(open, "/m.py", "components.projections", groupStartsOpen(0))).toBe(true);
  });
});

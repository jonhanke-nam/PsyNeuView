/**
 * The descriptions kept for folding without a load (#467).
 *
 * A frame button redraws from what a load sent for the view it asks for.
 * What is kept must be exactly what a load for that view would send, so it
 * is kept only from a load of the file on disk, by file and build, and a
 * flattened or PyTorch load's nested description is kept for the nested view.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { forgetLoads, keptFingerprint, keptLoad, rememberLoad, viewKeyOf } from "@/utils/foldCache";

const NESTED = { flat: false, pytorch: false };
const FLAT = { flat: true, pytorch: false };
const PYTORCH = { flat: false, pytorch: true };

const nestedComps = [{ name: "outer", flattened: false, childCompositions: ["inner"], nodes: [{ kind: "composition", name: "inner" }] }];
const flatComps = [{ name: "outer", flattened: true, childCompositions: ["inner"], nodes: [{ kind: "mechanism", name: "a" }] }];

function flatLoad(fp = "fp1") {
  return {
    compositions: flatComps,
    diagnostics: { view: "flat" },
    lineMap: { a: 3 },
    buildFingerprint: fp,
    nestedView: { compositions: nestedComps, diagnostics: { view: "nested" } },
  };
}

beforeEach(() => forgetLoads());

describe("foldCache (#467)", () => {
  it("names the three views", () => {
    expect(viewKeyOf(NESTED)).toBe("nested");
    expect(viewKeyOf(FLAT)).toBe("flat");
    expect(viewKeyOf(PYTORCH)).toBe("pytorch");
    expect(viewKeyOf({ flat: true, pytorch: true })).toBe("pytorch");
  });

  it("keeps a flattened load for the flattened view, and its nested description for the nested view", () => {
    rememberLoad("/m.py", "src", flatLoad(), FLAT, true);
    const flat = keptLoad("/m.py", FLAT)!;
    expect(flat.fingerprint).toBe("fp1");
    expect(flat.source).toBe("src");
    expect((flat.modelData as any).compositions).toEqual(flatComps);
    expect((flat.modelData as any).nestedView).toBeUndefined();
    const nested = keptLoad("/m.py", NESTED)!;
    expect((nested.modelData as any).compositions).toEqual(nestedComps);
    expect((nested.modelData as any).diagnostics).toEqual({ view: "nested" });
    // What the views share comes along.
    expect((nested.modelData as any).lineMap).toEqual({ a: 3 });
    expect(keptLoad("/m.py", PYTORCH)).toBeNull();
  });

  it("hands out a copy, so the store's changes don't reach what is kept", () => {
    rememberLoad("/m.py", "src", flatLoad(), FLAT, true);
    (keptLoad("/m.py", NESTED)!.modelData as any).compositions[0].name = "changed";
    expect((keptLoad("/m.py", NESTED)!.modelData as any).compositions[0].name).toBe("outer");
  });

  it("keeps nothing from a preview of unsaved edits, a failed build, or a load without a fingerprint", () => {
    rememberLoad("/m.py", "src", flatLoad(), FLAT, false);
    expect(keptLoad("/m.py", FLAT)).toBeNull();
    rememberLoad("/m.py", "src", flatLoad(), FLAT, true);
    rememberLoad("/m.py", "src", { ...flatLoad(), error: "boom" }, FLAT, true);
    expect(keptLoad("/m.py", NESTED)).toBeNull();
    rememberLoad("/m.py", "src", { compositions: nestedComps }, NESTED, true);
    expect(keptLoad("/m.py", NESTED)).toBeNull();
    expect(keptFingerprint()).toBeNull();
  });

  it("a load of a different file, or the file changed, starts again", () => {
    rememberLoad("/m.py", "src", flatLoad(), FLAT, true);
    rememberLoad("/m.py", "src2", { compositions: nestedComps, buildFingerprint: "fp2" }, NESTED, true);
    expect(keptLoad("/m.py", FLAT)).toBeNull();
    expect(keptLoad("/m.py", NESTED)!.fingerprint).toBe("fp2");
    rememberLoad("/other.py", "x", { compositions: nestedComps, buildFingerprint: "fp3" }, NESTED, true);
    expect(keptLoad("/m.py", NESTED)).toBeNull();
    expect(keptLoad("/other.py", NESTED)).not.toBeNull();
  });

  it("the same build in another view adds to what is kept", () => {
    rememberLoad("/m.py", "src", { compositions: nestedComps, buildFingerprint: "fp1" }, NESTED, true);
    rememberLoad("/m.py", "src", { compositions: flatComps, buildFingerprint: "fp1" }, FLAT, true);
    expect(keptLoad("/m.py", NESTED)).not.toBeNull();
    expect(keptLoad("/m.py", FLAT)).not.toBeNull();
  });

  it("does not keep a description under a view it was not drawn in", () => {
    // A setting changed while the load was out: the nested answer arrives
    // while the page reads flattened.
    rememberLoad("/m.py", "src", { compositions: nestedComps, buildFingerprint: "fp1" }, FLAT, true);
    expect(keptLoad("/m.py", FLAT)).toBeNull();
    rememberLoad("/m.py", "src", { compositions: flatComps, buildFingerprint: "fp1" }, NESTED, true);
    expect(keptLoad("/m.py", NESTED)).toBeNull();
  });

  it("a model that nests nothing is the same in every view", () => {
    const plain = [{ name: "c", flattened: false, childCompositions: [], nodes: [] }];
    rememberLoad("/m.py", "src", { compositions: plain, buildFingerprint: "fp1" }, FLAT, true);
    expect(keptLoad("/m.py", FLAT)).not.toBeNull();
  });
});

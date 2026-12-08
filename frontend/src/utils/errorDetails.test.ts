/** The words around a model error's traceback (#633). */
import { describe, expect, it } from "vitest";
import { copyText, raisedInSentence, type ErrorDetails } from "./errorDetails";

const D: ErrorDetails = {
  type: "ProjectionError",
  message: "Width (2) … does not match … (3).",
  frames: [],
  raisedIn: "psyneulink",
  where: { file: "bad.py", line: 5 },
  model: "bad.py",
  text: "Traceback (most recent call last):\nProjectionError: Width",
};

describe("error details", () => {
  it("says whose code raised it, and which line of the model led there", () => {
    expect(raisedInSentence(D)).toBe("Raised inside PsyNeuLink. Your model's line 5 (bad.py) led to it.");
    expect(raisedInSentence({ raisedIn: "psyneuview", where: null })).toBe("Raised inside PsyNeuView.");
    expect(raisedInSentence({ raisedIn: "model", where: { file: "m.py", line: 3 } })).toBe("Raised by your model, line 3.");
  });

  it("copies the traceback with what ran it", () => {
    expect(copyText({ ...D, versions: { psyneuview: "0.6.23", psyneulink: "0.20.2.0" } })).toBe(
      "PsyNeuView 0.6.23 · PsyNeuLink 0.20.2.0 · Model: bad.py, line 5\n\n" + D.text,
    );
    expect(copyText({ ...D, model: null })).toBe(D.text);
  });
});

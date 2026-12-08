import { afterEach, describe, expect, it, vi } from "vitest";

import {
  MODEL_FILE_EXTENSIONS,
  NATIVE_PANEL_MESSAGE,
  hasSystemFilePicker,
  pickModelFileInBrowser,
  pickModelPathNatively,
  usesNativePanel,
} from "./openFromPath";

// Tests run without a DOM: the page's `window` is the global object here.
const w = ((globalThis as any).window ??= globalThis) as any;

afterEach(() => {
  delete w.webkit;
  delete w.showOpenFilePicker;
});

describe("Open from path… in the Mac app (#641)", () => {
  it("asks the native panel through the pnvFile bridge, filtered to model files", async () => {
    const sent: unknown[] = [];
    w.webkit = {
      messageHandlers: {
        pnvFile: { postMessage: async (body: unknown) => (sent.push(body), { path: "/Users/me/models/stroop.py" }) },
      },
    };
    expect(usesNativePanel()).toBe(true);
    expect(await pickModelPathNatively()).toBe("/Users/me/models/stroop.py");
    expect(sent).toEqual([{ op: "open", extensions: ["py", "pnlproject"], message: NATIVE_PANEL_MESSAGE }]);
    expect(MODEL_FILE_EXTENSIONS).toEqual(["py", "pnlproject"]);
    expect(NATIVE_PANEL_MESSAGE).toMatch(/type a path/);
  });

  it("answers null when the panel is cancelled", async () => {
    w.webkit = { messageHandlers: { pnvFile: { postMessage: async () => ({ path: null }) } } };
    expect(await pickModelPathNatively()).toBeNull();
  });

  it("is not used without the bridge, in a browser", () => {
    expect(usesNativePanel()).toBe(false);
  });
});

describe("Open from path… in a browser (#641)", () => {
  it("uses the File System Access picker where there is one, filtered to model files", async () => {
    const file = new File(["import psyneulink as pnl\n"], "stroop.py");
    const picker = vi.fn(async () => [{ getFile: async () => file }]);
    w.showOpenFilePicker = picker;
    expect(hasSystemFilePicker()).toBe(true);
    expect(await pickModelFileInBrowser()).toBe(file);
    const options = (picker.mock.calls[0] as unknown[])[0] as any;
    expect(options.multiple).toBe(false);
    expect(Object.values(options.types[0].accept).flat()).toEqual([".py", ".pnlproject"]);
  });

  it("answers null when the picker is cancelled", async () => {
    w.showOpenFilePicker = async () => {
      throw Object.assign(new Error("cancelled"), { name: "AbortError" });
    };
    expect(await pickModelFileInBrowser()).toBeNull();
  });

  it("says when the browser has no picker, so the dialog uses a file input", async () => {
    expect(hasSystemFilePicker()).toBe(false);
    await expect(pickModelFileInBrowser()).rejects.toThrow();
  });
});

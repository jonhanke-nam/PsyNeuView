import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { askInstallModes } from "./installModes";

const answer = (body: unknown) => ({ ok: true, json: async () => body }) as Response;
const modes = [{ id: "Python", label: "Python", available: true, learnable: false, reason: null }];

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("asks again until the model runner has said (#816)", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(answer({ known: false, modes: [], defaultRun: "Python" }))
    .mockResolvedValue(answer({ known: true, modes, defaultRun: "Python" }));
  vi.stubGlobal("fetch", fetch);
  const onKnown = vi.fn();
  askInstallModes(onKnown);
  await vi.advanceTimersByTimeAsync(100);
  expect(onKnown).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(onKnown).toHaveBeenCalledTimes(1);
  expect(onKnown.mock.calls[0][0].modes).toEqual(modes);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("stops asking when the panel is gone", async () => {
  const fetch = vi.fn().mockResolvedValue(answer({ known: false, modes: [] }));
  vi.stubGlobal("fetch", fetch);
  const stop = askInstallModes(vi.fn());
  await vi.advanceTimersByTimeAsync(100);
  stop();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(fetch).toHaveBeenCalledTimes(1);
});

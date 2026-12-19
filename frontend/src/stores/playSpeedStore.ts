/**
 * The Run Timestep bar's Play speed, remembered (#609 decision 9).
 *
 * It used to rest at 1× each time the bar appeared. Now the speed chosen on
 * the bar, or in Settings ▸ Appearance ▸ Run Timestep ▸ Play speed, is kept:
 * both change this one value. 1× is a timestep every 400 ms. Remembered per
 * browser; inside the Mac app the app keeps `psyneuview.` keys across
 * launches. Storage can be blocked, so every access is wrapped and the
 * default stands in.
 */

import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";

export const PLAY_SPEED_KEY = "psyneuview.trace.playSpeed";
export const DEFAULT_PLAY_SPEED = 1;
/** The speeds offered: a multiple of one timestep every 400 ms. */
export const PLAY_SPEEDS = [0.25, 0.5, 1, 2, 4] as const;
/** One timestep every this many ms at 1×. */
export const PLAY_BASE_MS = 400;

export function isPlaySpeed(v: unknown): v is number {
  return typeof v === "number" && (PLAY_SPEEDS as readonly number[]).includes(v);
}

/** "1× speed", as the bar and Settings say it. */
export function playSpeedLabel(speed: number): string {
  return `${speed}× speed`;
}

export function loadPlaySpeed(): number {
  try {
    const n = Number(localStorage.getItem(PLAY_SPEED_KEY));
    return isPlaySpeed(n) ? n : DEFAULT_PLAY_SPEED;
  } catch {
    return DEFAULT_PLAY_SPEED;
  }
}

interface PlaySpeedState {
  speed: number;
  setSpeed: (speed: number) => void;
}

export const usePlaySpeedStore = create<PlaySpeedState>((set) => ({
  speed: loadPlaySpeed(),
  setSpeed: (speed) => {
    if (!isPlaySpeed(speed)) return;
    try {
      localStorage.setItem(PLAY_SPEED_KEY, String(speed));
    } catch {
      // Storage blocked: the choice holds for this page.
    }
    recordSettingChanged("run-timestep-play-speed", speed);
    set({ speed });
  },
}));

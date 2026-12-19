/**
 * Settings ▸ Appearance ▸ Run Timestep (#609): how stepping through a run
 * looks on the graph.
 *
 * - Badge and value pill size: the on-screen size of the run badges ("1/5")
 *   and the value pill, which keep it at any zoom. 11 px by default.
 * - Play speed: how fast the Run Timestep bar's Play steps. The bar's own
 *   speed menu changes the same remembered value.
 */

import {
  CANVAS_MARK_SIZES,
  DEFAULT_CANVAS_MARK_SIZE,
  useCanvasMarkSizeStore,
} from "@/stores/canvasMarkSizeStore";
import { DEFAULT_PLAY_SPEED, PLAY_SPEEDS, playSpeedLabel, usePlaySpeedStore } from "@/stores/playSpeedStore";
import { SettingLabel, selectStyle } from "./shared";

export function CanvasMarkSizeRow() {
  const size = useCanvasMarkSizeStore((s) => s.size);
  const setSize = useCanvasMarkSizeStore((s) => s.setSize);
  return (
    <div style={{ fontSize: "var(--pnv-fs-13)" }}>
      <SettingLabel title="Badge and value pill size" htmlFor="setting-graph-mark-size">
        The size on screen of the run badges on nodes (&ldquo;1/5&rdquo;) and the value pill under
        the node running now. They stay this size whatever the zoom, so they can be read when the
        graph is zoomed out.
      </SettingLabel>
      <select
        id="setting-graph-mark-size"
        data-testid="setting-graph-mark-size"
        value={size}
        onChange={(e) => setSize(Number(e.target.value))}
        style={selectStyle}
      >
        {CANVAS_MARK_SIZES.map((px) => (
          <option key={px} value={px}>
            {px} px{px === DEFAULT_CANVAS_MARK_SIZE ? " (default)" : ""}
          </option>
        ))}
      </select>
    </div>
  );
}

export function PlaySpeedRow() {
  const speed = usePlaySpeedStore((s) => s.speed);
  const setSpeed = usePlaySpeedStore((s) => s.setSpeed);
  return (
    <div style={{ fontSize: "var(--pnv-fs-13)" }}>
      <SettingLabel title="Play speed" htmlFor="setting-run-timestep-play-speed">
        How fast Play on the Run Timestep bar steps through a run: 1× is a timestep every 400 ms.
        The speed menu on the bar changes this too.
      </SettingLabel>
      <select
        id="setting-run-timestep-play-speed"
        data-testid="setting-run-timestep-play-speed"
        value={speed}
        onChange={(e) => setSpeed(Number(e.target.value))}
        style={selectStyle}
      >
        {PLAY_SPEEDS.map((v) => (
          <option key={v} value={v}>
            {playSpeedLabel(v)}
            {v === DEFAULT_PLAY_SPEED ? " (default)" : ""}
          </option>
        ))}
      </select>
    </div>
  );
}

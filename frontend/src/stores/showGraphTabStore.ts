/**
 * Whether the bottom panel shows the show_graph tab, and the one-time notice
 * that it moved (#856). Kept by utils/showGraphTabSetting.ts, which also
 * decides, once, whether this is a new install or an existing user.
 */
import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";
import {
  decideShowGraphTabStart,
  loadShowGraphTab,
  saveShowGraphTab,
  writeNoticeState,
  type NoticeState,
} from "@/utils/showGraphTabSetting";

interface State {
  /** Settings ▸ Developer ▸ Show PsyNeuLink's show_graph tab. */
  shown: boolean;
  setShown: (on: boolean) => void;
  notice: NoticeState;
  /** The notice was answered (OK, Open the setting, ×, Escape): never again. */
  dismissNotice: () => void;
}

export const useShowGraphTabStore = create<State>((set, get) => ({
  shown: loadShowGraphTab(),
  setShown: (on) => {
    saveShowGraphTab(on);
    if (get().shown !== on) recordSettingChanged("show-graph-tab", on);
    set({ shown: on });
  },
  notice: decideShowGraphTabStart(),
  dismissNotice: () => {
    writeNoticeState("seen");
    set({ notice: "seen" });
  },
}));

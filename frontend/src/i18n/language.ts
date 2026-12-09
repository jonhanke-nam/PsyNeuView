/**
 * Settings ▸ General ▸ Language and region ▸ Interface language (#660).
 *
 * English (US), the default, or English (UK). It applies at once: every
 * component that reads `useT()` re-renders with the new spelling. It changes
 * only PsyNeuView's own interface text — never a PsyNeuLink name, the code
 * PsyNeuView writes, a file format or an exported key (see spelling.ts).
 *
 * Kept per browser under a `psyneuview.` key, so the Mac app keeps it across
 * launches (PagePreferences, #218), like the other General settings.
 */
import { useCallback } from "react";
import { create } from "zustand";
import { recordSettingChanged } from "@/utils/activityLog";
import {
  DEFAULT_INTERFACE_LANGUAGE,
  INTERFACE_LANGUAGES,
  respell,
  type InterfaceLanguage,
} from "./spelling";

export const INTERFACE_LANGUAGE_KEY = "psyneuview.interfaceLanguage";

export function loadInterfaceLanguage(): InterfaceLanguage {
  try {
    const stored = localStorage.getItem(INTERFACE_LANGUAGE_KEY);
    return INTERFACE_LANGUAGES.find((l) => l.id === stored)?.id ?? DEFAULT_INTERFACE_LANGUAGE;
  } catch {
    return DEFAULT_INTERFACE_LANGUAGE;
  }
}

function applyToDocument(language: InterfaceLanguage) {
  if (typeof document !== "undefined") document.documentElement.lang = language;
}

interface LanguageState {
  language: InterfaceLanguage;
  setLanguage: (language: InterfaceLanguage) => void;
}

export const useLanguageStore = create<LanguageState>((set, get) => {
  const initial = loadInterfaceLanguage();
  applyToDocument(initial);
  return {
    language: initial,
    setLanguage: (language) => {
      try {
        localStorage.setItem(INTERFACE_LANGUAGE_KEY, language);
      } catch {
        // Storage blocked: the choice lasts this session.
      }
      if (get().language !== language) recordSettingChanged("interface-language", language);
      applyToDocument(language);
      set({ language });
    },
  };
});

/**
 * Interface text in the chosen spelling, outside React (a notification, a
 * status line). Read at the moment it is shown.
 */
export function t(text: string): string {
  return respell(text, useLanguageStore.getState().language);
}

/** `t` for a component: it re-renders when the language changes. */
export function useT(): (text: string) => string {
  const language = useLanguageStore((s) => s.language);
  return useCallback((text: string) => respell(text, language), [language]);
}

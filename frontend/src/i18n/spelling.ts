/**
 * The interface's spelling layer (#660, phase 1).
 *
 * PsyNeuView's own text is written in US English, the default. English (UK)
 * respells it, word by word, from the map below. That is all a spelling
 * difference needs; a full message catalogue for other languages is the plan
 * in docs/design/localization.md, not this file.
 *
 * Two rules from the owner hold whatever the setting:
 *
 *  - PsyNeuLink is one language with one spelling. A PsyNeuLink name
 *    (`color_hidden`, `TransferMechanism`, a parameter, a keyword) and the
 *    code PsyNeuView writes are never respelled. `respell` only changes a
 *    whole word in prose: a word joined to `_`, `.`, a digit or a backtick
 *    is part of a name and is left alone, and only strings an author passes
 *    through `t()` are touched at all.
 *  - Search finds either spelling. `normalizeSpelling` folds the UK forms
 *    onto the US ones, and is applied to the query and to the text alike,
 *    so "colour" finds "color", "color" finds "colour", and a PsyNeuLink
 *    name is found by exactly the same query under every setting.
 *
 * Stored values (setting keys and values, status strings such as
 * "cancelled", CSS token names, test ids, file names) are not interface text
 * and are never passed through here.
 */

export type InterfaceLanguage = "en-US" | "en-GB";

export const DEFAULT_INTERFACE_LANGUAGE: InterfaceLanguage = "en-US";

export const INTERFACE_LANGUAGES: { id: InterfaceLanguage; label: string }[] = [
  { id: "en-US", label: "English (US)" },
  { id: "en-GB", label: "English (UK)" },
];

/**
 * US word → UK word, lower case, whole words only. Add a pair here when
 * interface text uses a word that is spelled differently; the guard test
 * (spellingGuard.test.ts) lists the UK forms it looks for.
 *
 * "license" is the noun only (UK "licence"); the verb is "license" in both,
 * and the interface uses only the noun.
 */
export const US_TO_UK: Readonly<Record<string, string>> = {
  color: "colour",
  colors: "colours",
  colored: "coloured",
  coloring: "colouring",
  favorite: "favourite",
  favorites: "favourites",
  behavior: "behaviour",
  behaviors: "behaviours",
  center: "centre",
  centers: "centres",
  centered: "centred",
  gray: "grey",
  grayed: "greyed",
  license: "licence",
  organize: "organise",
  organized: "organised",
  organizes: "organises",
  recognize: "recognise",
  recognized: "recognised",
  optimize: "optimise",
  optimizes: "optimises",
  minimize: "minimise",
  minimizes: "minimises",
  maximize: "maximise",
  normalize: "normalise",
  normalized: "normalised",
  customize: "customise",
  labeled: "labelled",
  canceled: "cancelled",
  modeled: "modelled",
  catalog: "catalogue",
};

/** The reverse map, for search. */
export const UK_TO_US: Readonly<Record<string, string>> = Object.fromEntries(
  Object.entries(US_TO_UK).map(([us, uk]) => [uk, us]),
);

/**
 * A word in prose: letters, not joined to a name-like neighbour. A hyphen is
 * allowed on either side ("color-naming"), since interface prose uses it.
 */
const PROSE_WORD = /(?<![\w.`$/\\])[A-Za-z]+(?![\w`(/\\])/g;

function matchCase(source: string, replacement: string): string {
  if (source === source.toUpperCase() && source.length > 1) return replacement.toUpperCase();
  if (source[0] === source[0].toUpperCase()) return replacement[0].toUpperCase() + replacement.slice(1);
  return replacement;
}

function respellWith(text: string, map: Readonly<Record<string, string>>): string {
  return text.replace(PROSE_WORD, (word) => {
    const to = map[word.toLowerCase()];
    return to ? matchCase(word, to) : word;
  });
}

/** Interface text (written in US English) in the chosen language's spelling. */
export function respell(text: string, language: InterfaceLanguage): string {
  return language === "en-GB" ? respellWith(text, US_TO_UK) : text;
}

/**
 * Lower case, with every UK spelling folded onto the US one, for search.
 * Applied to both sides of a comparison, so results never depend on which
 * spelling the user typed or on the setting.
 */
export function normalizeSpelling(text: string): string {
  return text.toLowerCase().replace(/[a-z]+/g, (word) => UK_TO_US[word] ?? word);
}

/** Does `text` contain `query`, in either spelling? Case-insensitive. */
export function matchesSearch(text: string, query: string): boolean {
  const q = normalizeSpelling(query.trim());
  return q === "" || normalizeSpelling(text).includes(q);
}

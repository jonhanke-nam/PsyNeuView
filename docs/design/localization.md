# Interface language and localization (design note, #660)

PsyNeuView's interface is written in **US English**, the default. Settings ▸
General ▸ Language and region ▸ **Interface language** offers English (US) and
English (UK). This note records what phase 1 built, the rules it keeps, and
the plan for other languages later.

## The rules

- **PsyNeuLink is one language with one spelling.** Class names, parameters,
  keywords, node names (`color_hidden`, `TransferMechanism`) and the code
  PsyNeuView writes are never localized or respelled. Neither are file
  formats, exported data keys, stored setting keys and values, CSS token names
  (`--pnv-…`) or test ids.
- **Search finds either spelling** and always finds PsyNeuLink names, so its
  results never depend on the setting.
- **Recorded narration is not respelled.** A walkthrough step's `say` matches
  its recorded audio (clips are keyed by a hash of the words); it changes only
  with a new recording.

## Phase 1 (what exists)

`frontend/src/i18n/`:

- `spelling.ts`: the US→UK word map, `respell(text, language)`, and
  `normalizeSpelling` / `matchesSearch` for search. `respell` changes whole
  words in prose only; a word joined to `_`, `.`, a digit, a backtick or a
  call is part of a name and is left alone.
- `language.ts`: the setting (`psyneuview.interfaceLanguage` in browser
  storage, kept by the Mac app), `useT()` for components (re-renders when the
  choice changes) and `t()` outside React. It also sets `<html lang>`.

Text is written in US English in the source and passed through `t()` where it
is shown. Strings not yet wrapped show US English under either choice; that is
the safe failure.

Tests: `i18n/spelling.test.ts` (the map, respelling, names untouched, search
either way), `i18n/spellingGuard.test.ts` (no UK spelling in an interface
string, a walkthrough's on-screen text or a setting's name, with an allowlist
for stored values), `e2e/interface-language.spec.ts` (switching, live labels,
search, persistence, a walkthrough instruction).

## Later languages: the plan

**Library.** [i18next](https://www.i18next.com/) with `react-i18next`. It is
the most used React option, needs no build step (catalogues are JSON loaded
lazily per language, so the default bundle doesn't grow), supports ICU-style
plurals and interpolation, and its `t()` has the same shape as ours, so the
wrapped call sites carry over. FormatJS (`react-intl`) is the alternative if
full ICU MessageFormat in every string is wanted; the choice can be revisited
when the first non-English language is real.

**Extraction.** Incremental, not one big change:

1. Keep US English as the source language and the key (natural-language
   keys, as today): no catalogue is needed for English, and a missing
   translation falls back to readable English.
2. Wrap strings area by area (Settings, menus and toolbar, notifications,
   panels, walkthrough `instruct` and titles) as each is touched; the guard
   test grows to flag unwrapped JSX text in a wrapped area.
3. Extract with `i18next-parser` into `frontend/src/i18n/locales/<lang>.json`;
   en-GB becomes a generated catalogue of only the strings the spelling map
   changes, so the word map stays the one source of UK spelling.

**Plurals.** Use the library's plural forms (`_one`, `_other`, and the extra
forms languages such as Polish or Arabic need), never `n === 1 ? … : …` in
code. Today's hand-written plurals are found by grepping for `=== 1 ?`.

**Numbers and dates.** Format through `Intl.NumberFormat` and
`Intl.DateTimeFormat` with the interface language as the locale, in one
helper, instead of the current mix of `toLocaleString()` (browser locale) and
fixed formats. Model values (parameters, inputs, results) and anything copied
into code stay in PsyNeuLink's own notation (a `.` decimal point) whatever the
language, because they are code.

**Walkthroughs.** `instruct` and `title` are translated like any other
string; `say` needs a recording per language (or the browser voice), so a
language without recordings falls back to the browser voice reading the
translated text.

**Search.** `normalizeSpelling` stays: it folds spelling variants. A
translated interface also searches the English names and keywords, so a
PsyNeuLink term found in English is found in every language.

## Narration lines that still read UK

These `say` lines match recorded audio and keep the UK spelling until they
are re-recorded; the on-screen `instruct` beside them is US:

| Walkthrough | Step | Words |
|---|---|---|
| `demo.yaml` | `select-color-hidden` | "colour hidden layer" |
| `orientation-saving.yaml` | `save` | "Greyed out" |
| `pnl-mini-stroop.yaml` | `start-a-new-model` | "Colours and words" |
| `pnl-mini-stroop.yaml` | `colors-two-units` | "Give the colours two units" |
| `stroop.yaml` | `the-colour-pathway` | "colour-naming pathway" |
| `stroop.yaml` | `strengthen-colour` | "colour naming's gain" |

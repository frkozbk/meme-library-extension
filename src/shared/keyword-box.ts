// How the keyword box behaves, as plain functions over its state. This is the
// same behaviour as the app's box (src/components/library/keyword-input.tsx):
// chips, comma for the next keyword, Backspace removes the last one, Tab takes
// the first suggestion, Enter saves, Esc clears the typing and then closes.
// The keyword rules themselves are the app's own (src/lib/keywords.ts).

import { normalizeKeywords, splitKeywordInput, type KeywordCount } from "../../../src/lib/keywords";

export type BoxState = {
  /** The chips. */
  value: string[];
  /** What is being typed. */
  text: string;
};

/** submit: Enter was pressed. escape: Esc with nothing typed. */
export type BoxEffect = "none" | "submit" | "escape";

export type KeyPress = { key: string; shiftKey?: boolean; isComposing?: boolean };

export type KeyResult = {
  state: BoxState;
  effect: BoxEffect;
  /** True when the key was used up and the browser should not also act on it. */
  handled: boolean;
};

export const MAX_SUGGESTIONS = 7;

export const emptyBox = (value: readonly string[] = []): BoxState => ({ value: normalizeKeywords(value), text: "" });

function commit(state: BoxState, raw: readonly string[]): BoxState {
  return { value: normalizeKeywords([...state.value, ...raw]), text: state.text };
}

/** Turns half-typed text into chips. */
export function flush(state: BoxState): BoxState {
  if (!state.text.trim()) return { value: state.value, text: "" };
  return { ...commit(state, splitKeywordInput(state.text)), text: "" };
}

/** The lower-cased text being typed, as it is matched against existing keywords. */
export function needleOf(state: BoxState): string {
  return state.text.trim().toLowerCase();
}

/**
 * Existing keywords to offer: the most used ones before typing starts, then
 * those that start with the typing, then those that contain it.
 */
export function suggestionsFor(state: BoxState, all: readonly KeywordCount[], max = MAX_SUGGESTIONS): KeywordCount[] {
  const chosen = new Set(state.value);
  const available = all.filter((entry) => !chosen.has(entry.name));
  const needle = needleOf(state);
  if (!needle) return available.slice(0, max);
  const starts = available.filter((entry) => entry.name.startsWith(needle));
  const contains = available.filter((entry) => !entry.name.startsWith(needle) && entry.name.includes(needle));
  return [...starts, ...contains].filter((entry) => entry.name !== needle).slice(0, max);
}

/** A key was pressed in the text field. */
export function pressKey(state: BoxState, press: KeyPress, all: readonly KeywordCount[]): KeyResult {
  const untouched: KeyResult = { state, effect: "none", handled: false };
  if (press.isComposing) return untouched;
  switch (press.key) {
    case "Enter":
      return { state: flush(state), effect: "submit", handled: true };
    case ",":
    case ";":
      return { state: flush(state), effect: "none", handled: true };
    case "Tab": {
      // Tab completes the first suggestion while typing; otherwise it moves focus as usual.
      const matches = needleOf(state) && !press.shiftKey ? suggestionsFor(state, all) : [];
      if (!matches.length) return untouched;
      return { state: { ...commit(state, [matches[0].name]), text: "" }, effect: "none", handled: true };
    }
    case "Backspace":
      if (state.text || !state.value.length) return untouched;
      return { state: { value: state.value.slice(0, -1), text: "" }, effect: "none", handled: true };
    case "Escape":
      if (state.text) return { state: { value: state.value, text: "" }, effect: "none", handled: true };
      return { state, effect: "escape", handled: true };
    default:
      return untouched;
  }
}

/** The text field changed (typing or pasting). Pasting "cat, monday" adds both at once. */
export function typeText(state: BoxState, next: string): BoxState {
  if (!/[,;\n]/.test(next)) return { value: state.value, text: next };
  const parts = next.split(/[,;\n]/);
  const rest = parts.pop() ?? "";
  return { ...commit(state, splitKeywordInput(parts.join(","))), text: rest.trimStart() };
}

/** A suggestion was clicked. */
export function pickSuggestion(state: BoxState, name: string): BoxState {
  return { ...commit(state, [name]), text: "" };
}

export function removeKeyword(state: BoxState, name: string): BoxState {
  return { value: state.value.filter((entry) => entry !== name), text: state.text };
}

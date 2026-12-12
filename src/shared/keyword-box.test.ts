import { describe, expect, it } from "vitest";
import {
  emptyBox,
  flush,
  pickSuggestion,
  pressKey,
  removeKeyword,
  suggestionsFor,
  typeText,
  type BoxState,
} from "./keyword-box";

const ALL = [
  { name: "monday", count: 5 },
  { name: "cat", count: 4 },
  { name: "reaction", count: 3 },
  { name: "this is fine", count: 2 },
  { name: "mood", count: 1 },
];

const box = (value: string[], text = ""): BoxState => ({ value, text });
const press = (state: BoxState, key: string, extra: { shiftKey?: boolean; isComposing?: boolean } = {}) => pressKey(state, { key, ...extra }, ALL);

describe("the keyword box", () => {
  it("turns typed text into a chip on comma and semicolon", () => {
    for (const key of [",", ";"]) {
      const result = press(box([], "Cat "), key);
      expect(result).toEqual({ state: box(["cat"]), effect: "none", handled: true });
    }
  });

  it("saves on Enter, including what was still being typed", () => {
    expect(press(box(["cat"], "Monday"), "Enter")).toEqual({ state: box(["cat", "monday"]), effect: "submit", handled: true });
    expect(press(box(["cat"]), "Enter")).toEqual({ state: box(["cat"]), effect: "submit", handled: true });
    expect(press(box([]), "Enter").effect).toBe("submit");
  });

  it("removes the last chip with Backspace only when nothing is typed", () => {
    expect(press(box(["cat", "monday"]), "Backspace")).toEqual({ state: box(["cat"]), effect: "none", handled: true });
    expect(press(box(["cat"], "mo"), "Backspace").handled).toBe(false);
    expect(press(box([]), "Backspace").handled).toBe(false);
  });

  it("completes the first suggestion with Tab while typing", () => {
    expect(press(box(["cat"], "mo"), "Tab")).toEqual({ state: box(["cat", "monday"]), effect: "none", handled: true });
    // Nothing typed, nothing matching, or Shift held: Tab moves the focus as usual.
    expect(press(box(["cat"]), "Tab").handled).toBe(false);
    expect(press(box([], "zzz"), "Tab").handled).toBe(false);
    expect(press(box([], "mo"), "Tab", { shiftKey: true }).handled).toBe(false);
  });

  it("clears the typing on the first Esc and closes on the second", () => {
    const first = press(box(["cat"], "mon"), "Escape");
    expect(first).toEqual({ state: box(["cat"]), effect: "none", handled: true });
    expect(press(first.state, "Escape")).toEqual({ state: box(["cat"]), effect: "escape", handled: true });
  });

  it("leaves other keys, and keys pressed while composing a character, to the browser", () => {
    expect(press(box([], "ca"), "t").handled).toBe(false);
    expect(press(box([], "ね"), "Enter", { isComposing: true })).toEqual({ state: box([], "ね"), effect: "none", handled: false });
  });

  it("adds several keywords at once when text with commas is pasted", () => {
    expect(typeText(box(["cat"]), "Monday, This Is Fine; work")).toEqual(box(["cat", "monday", "this is fine"], "work"));
    expect(typeText(box([]), "plain")).toEqual(box([], "plain"));
    expect(typeText(box([]), "one,")).toEqual(box(["one"]));
  });

  it("follows the app's keyword rules: lower case, no '#', no doubles", () => {
    expect(flush(box(["cat"], "  #CAT ")).value).toEqual(["cat"]);
    expect(flush(box([], "Two   Words")).value).toEqual(["two words"]);
    expect(emptyBox(["Cat", "cat", " dog "]).value).toEqual(["cat", "dog"]);
    expect(flush(box(["cat"], "   "))).toEqual(box(["cat"]));
  });

  it("offers the most used keywords first, then what matches the typing", () => {
    expect(suggestionsFor(box([]), ALL).map((entry) => entry.name)).toEqual(["monday", "cat", "reaction", "this is fine", "mood"]);
    // Chips already chosen are not offered again.
    expect(suggestionsFor(box(["monday"]), ALL).map((entry) => entry.name)).toEqual(["cat", "reaction", "this is fine", "mood"]);
    // Starts-with before contains.
    expect(suggestionsFor(box([], "mo"), ALL).map((entry) => entry.name)).toEqual(["monday", "mood"]);
    expect(suggestionsFor(box([], "i"), ALL).map((entry) => entry.name)).toEqual(["reaction", "this is fine"]);
    // An exact match needs no suggestion.
    expect(suggestionsFor(box([], "Cat"), ALL)).toEqual([]);
    expect(suggestionsFor(box([]), ALL, 2)).toHaveLength(2);
  });

  it("adds a clicked suggestion and removes a chip", () => {
    expect(pickSuggestion(box(["cat"], "mo"), "monday")).toEqual(box(["cat", "monday"]));
    expect(removeKeyword(box(["cat", "monday"], "x"), "cat")).toEqual(box(["monday"], "x"));
  });
});

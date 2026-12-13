import { describe, expect, it } from "vitest";
import type { SavedMeme } from "./messages";
import { ATTACH_WITHIN_MS, isAttached, isPageCaller, isPanelCaller, isSaveId, keywordChange, mayAttach, newSaveId, type PanelRecord } from "./panel-rules";

const ROOT = "chrome-extension://abcdefghijklmnopabcdefghijklmnop/";
const PANEL = `${ROOT}panel.html`;
const ID = "0123456789abcdef0123456789abcdef";

const record = (extra: Partial<PanelRecord> = {}): PanelRecord => ({
  id: ID,
  tabId: 7,
  startedAt: 1_000_000,
  frameId: null,
  outcome: null,
  later: null,
  closed: false,
  ...extra,
});

const frame = (tabId: number | undefined, frameId: number | undefined, url = `${PANEL}#${ID}`) => ({ tabId, frameId, url });

const meme = (extra: Partial<SavedMeme> = {}): SavedMeme => ({ id: "m1", userId: "u1", kind: "image", color: "#888888", keywords: [], duplicate: false, ...extra });

describe("the id of a save", () => {
  it("is 32 random hex characters", () => {
    let next = 0;
    const id = newSaveId((bytes) => bytes.forEach((_, index) => (bytes[index] = next++ * 17)));
    expect(id).toBe("00112233445566778899aabbccddeeff");
    expect(isSaveId(id)).toBe(true);
  });

  it("is told from anything else", () => {
    for (const bad of ["", "abc", `${ID}0`, ID.toUpperCase(), `${ID.slice(0, 31)}g`, "../popup.html", null, undefined, 12]) {
      expect(isSaveId(bad), String(bad)).toBe(false);
    }
  });
});

describe("who is talking", () => {
  it("knows the keyword box page inside a frame of a tab", () => {
    expect(isPanelCaller(frame(7, 3), PANEL)).toBe(true);
    expect(isPanelCaller(frame(7, 3, PANEL), PANEL)).toBe(true);
    // The same page opened as a tab of its own is not a keyword box.
    expect(isPanelCaller(frame(7, 0), PANEL)).toBe(false);
    // Not in a tab at all (the background, a popup window).
    expect(isPanelCaller(frame(undefined, undefined), PANEL)).toBe(false);
    // Other pages: a web page's script, the popup, a look-alike address.
    expect(isPanelCaller(frame(7, 3, "https://example.com/panel.html"), PANEL)).toBe(false);
    expect(isPanelCaller(frame(7, 3, `${ROOT}popup.html`), PANEL)).toBe(false);
    expect(isPanelCaller(frame(7, 3, `${PANEL}x#${ID}`), PANEL)).toBe(false);
    expect(isPanelCaller({ tabId: 7, frameId: 3, url: undefined }, PANEL)).toBe(false);
  });

  it("knows the script on a web page from the extension's own pages", () => {
    expect(isPageCaller(frame(7, 0, "https://example.com/gallery"), ROOT)).toBe(true);
    // A frame inside the page is not the page.
    expect(isPageCaller(frame(7, 2, "https://example.com/gallery"), ROOT)).toBe(false);
    expect(isPageCaller(frame(7, 0, `${ROOT}popup.html`), ROOT)).toBe(false);
    expect(isPageCaller(frame(undefined, 0, "https://example.com/"), ROOT)).toBe(false);
  });
});

describe("which frame may show the keyword box", () => {
  const now = 1_000_500;

  it("gives it to a frame in the tab the save was started in", () => {
    expect(mayAttach(record(), frame(7, 3), now)).toBe(true);
  });

  it("gives nothing to a frame without a save: no record, another tab, or the wrong id", () => {
    // A page that loads the keyword box page into a frame of its own has no save behind it.
    expect(mayAttach(null, frame(7, 3), now)).toBe(false);
    expect(mayAttach(undefined, frame(7, 3), now)).toBe(false);
    // The save belongs to tab 7; a frame in tab 8 naming the same id gets nothing.
    expect(mayAttach(record(), frame(8, 3), now)).toBe(false);
    expect(mayAttach(record(), frame(undefined, 3), now)).toBe(false);
    // The top frame of a tab is a page, not a keyword box.
    expect(mayAttach(record(), frame(7, 0), now)).toBe(false);
    expect(mayAttach(record(), frame(7, undefined), now)).toBe(false);
  });

  it("gives it to one frame only: the first that asks, and that one again later", () => {
    const taken = record({ frameId: 3 });
    expect(mayAttach(taken, frame(7, 3), now + 10 * 60_000)).toBe(true);
    // A second frame naming the same id, in the same tab, gets nothing.
    expect(mayAttach(taken, frame(7, 4), now)).toBe(false);
    expect(isAttached(taken, frame(7, 3))).toBe(true);
    expect(isAttached(taken, frame(7, 4))).toBe(false);
    expect(isAttached(taken, frame(8, 3))).toBe(false);
    expect(isAttached(record(), frame(7, 3))).toBe(false);
    expect(isAttached(null, frame(7, 3))).toBe(false);
  });

  it("gives nothing once the box was closed, or when nobody asked within a minute of the click", () => {
    expect(mayAttach(record({ closed: true }), frame(7, 3), now)).toBe(false);
    expect(mayAttach(record({ closed: true, frameId: 3 }), frame(7, 3), now)).toBe(false);
    expect(mayAttach(record(), frame(7, 3), 1_000_000 + ATTACH_WITHIN_MS + 1)).toBe(false);
  });
});

describe("what Enter stores", () => {
  it("replaces the keywords of one meme, and nothing when they did not change", () => {
    expect(keywordChange([meme()], ["cat", "monday"])).toEqual({ mode: "replace" });
    expect(keywordChange([meme()], [])).toBeNull();
    // Already in the library with keywords: removing one is a change, leaving them is not.
    const old = meme({ duplicate: true, keywords: ["cat", "monday"] });
    expect(keywordChange([old], ["cat", "monday"])).toBeNull();
    expect(keywordChange([old], ["cat"])).toEqual({ mode: "replace" });
    expect(keywordChange([old], ["cat", "monday", "again"])).toEqual({ mode: "replace" });
  });

  it("adds the keywords to every meme when one save made several", () => {
    const pair = [meme({ id: "a" }), meme({ id: "b", duplicate: true, keywords: ["old"] })];
    expect(keywordChange(pair, ["build", "first try"])).toEqual({ mode: "add" });
    expect(keywordChange(pair, [])).toBeNull();
    expect(keywordChange([], ["cat"])).toBeNull();
  });
});

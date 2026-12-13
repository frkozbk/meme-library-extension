// The rules that decide who may show the keyword box and what it stores.
// Pure functions, so they can be tested without a browser.
//
// The keyword box shows the person's keywords, so it is not drawn into the web
// page (a page can read text there, even inside a closed shadow root). It is one
// of the extension's own pages, loaded into a frame; the page it sits on cannot
// look inside. That page can still load the same address into a frame of its
// own at any time, so the box shows nothing until the background confirms that
// a save was started in this very tab under the id the frame names.

import type { Failure, SavedMeme } from "./messages";

/** What the background remembers about one save and its keyword box. */
export type PanelRecord = {
  /** A random id made by the page script when a save button was pressed. */
  id: string;
  /** The tab the save was started in. */
  tabId: number;
  startedAt: number;
  /** The frame the keyword box runs in, once it has asked for the save. No other frame gets it afterwards. */
  frameId: number | null;
  /** How the save went; null while the file is on its way. */
  outcome: { ok: true; memes: SavedMeme[] } | Failure | null;
  /** Keywords that were entered before the file had arrived; stored as soon as it has. */
  later: string[] | null;
  /** The box is gone; nothing may attach to this save any more. */
  closed: boolean;
};

/** Who sent a message, as the browser reports it (a page cannot make these up). */
export type Caller = { tabId: number | undefined; frameId: number | undefined; url: string | undefined };

/** A frame must ask for its save within this time after the click. */
export const ATTACH_WITHIN_MS = 60_000;

const SAVE_ID = /^[a-f0-9]{32}$/;

export function isSaveId(value: unknown): value is string {
  return typeof value === "string" && SAVE_ID.test(value);
}

/** A fresh id: 128 random bits. `random` fills the bytes (crypto.getRandomValues in the browser). */
export function newSaveId(random: (bytes: Uint8Array) => void): string {
  const bytes = new Uint8Array(16);
  random(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** True when `url` is the extension's own page `pageUrl` (the keyword box page, the popup), whatever follows its "#" or "?". */
export function isOwnPage(url: string | undefined, panelUrl: string): boolean {
  return typeof url === "string" && (url === panelUrl || url.startsWith(`${panelUrl}#`) || url.startsWith(`${panelUrl}?`));
}

/** True when the message comes from the keyword box page running inside a frame of a tab. */
export function isPanelCaller(caller: Caller, panelUrl: string): boolean {
  return caller.tabId !== undefined && caller.frameId !== undefined && caller.frameId > 0 && isOwnPage(caller.url, panelUrl);
}

/** True when the message comes from the script on a web page itself: the top frame of a tab, and not one of the extension's own pages. */
export function isPageCaller(caller: Caller, extensionRoot: string): boolean {
  return caller.tabId !== undefined && caller.frameId === 0 && typeof caller.url === "string" && !caller.url.startsWith(extensionRoot);
}

/**
 * May this frame show the keyword box of this save?
 * Only a frame in the tab the save was started in; the first one that asks gets it (within a minute
 * of the click), and from then on only that same frame.
 */
export function mayAttach(record: PanelRecord | null | undefined, caller: Caller, now: number): boolean {
  if (!record || record.closed) return false;
  if (caller.tabId !== record.tabId || caller.frameId === undefined || caller.frameId <= 0) return false;
  if (record.frameId === null) return now - record.startedAt <= ATTACH_WITHIN_MS;
  return record.frameId === caller.frameId;
}

/** True when this frame is the one that holds the keyword box of this save. */
export function isAttached(record: PanelRecord | null | undefined, caller: Caller): record is PanelRecord {
  return Boolean(record && record.frameId !== null && record.tabId === caller.tabId && record.frameId === caller.frameId);
}

/**
 * What pressing Enter stores. Null when there is nothing to store: one meme whose keywords are
 * unchanged, or several memes and no keywords.
 * One meme takes the box as it stands (keywords it already had can be removed there); several memes
 * may carry keywords of their own, so the new ones are added on top.
 */
export function keywordChange(memes: readonly SavedMeme[], keywords: readonly string[]): { mode: "replace" | "add" } | null {
  if (!memes.length) return null;
  const single = memes.length === 1 ? memes[0] : null;
  const unchanged = single ? single.keywords.join("\n") === keywords.join("\n") : keywords.length === 0;
  if (unchanged) return null;
  return { mode: single ? "replace" : "add" };
}

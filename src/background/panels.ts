// The background's record of the saves that have a keyword box.
//
// The keyword box is one of the extension's own pages, shown in a frame on the
// web page a save was started from (see shared/panel-rules.ts for why). This
// file is what makes that frame safe to hand keywords to: a save is written
// down here when a save button was pressed in a tab, and a frame is told
// something only when it sits in that tab and names that save.
//
// The records are kept in the browser's session storage for extensions (in
// memory, closed to web pages and to page scripts, gone when the browser
// closes), because the background itself is stopped whenever it is idle.

import { api } from "../shared/browser";
import { failure, type Done, type KeywordCountDto, type PageCommand, type PanelCommand, type PanelHello, type SaveOutcome } from "../shared/messages";
import { isAttached, mayAttach, type Caller, type PanelRecord } from "../shared/panel-rules";
import { read } from "../shared/store";
import { saveKeywords } from "./save";

const KEY = "panel:";
/** A record nobody closed (the tab crashed, the browser slept) is thrown away after this long. */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
/** A picture given as a data: link can be very long; beyond this the box simply waits for the saved thumbnail. */
const MAX_PREVIEW_LENGTH = 200_000;
/** How long the box of an earlier save gets to store what was typed before the next box takes over. */
const FINISH_WITHIN_MS = 2500;

const NOT_YOURS = failure("failed", "This keyword box is no longer open. The meme itself is saved.");

/** This run's copy of the records; the session storage is the copy that survives the background being stopped. */
const records = new Map<string, PanelRecord>();
const loading = new Map<string, Promise<PanelRecord | null>>();
/** The picture to show before the save has finished. Kept in memory only: it can be large, and it is not needed later. */
const previews = new Map<string, string>();
/** Keyword boxes waiting to hear how their save went. */
const waiting = new Map<string, Set<(outcome: SaveOutcome) => void>>();

function session(): chrome.storage.StorageArea | undefined {
  return api.storage.session;
}

async function find(id: string): Promise<PanelRecord | null> {
  const known = records.get(id);
  if (known) return known;
  let pending = loading.get(id);
  if (!pending) {
    pending = (async () => {
      try {
        const stored = (await session()?.get(KEY + id))?.[KEY + id] as PanelRecord | undefined;
        if (stored && !records.has(id)) records.set(id, stored);
      } catch {
        // Only this run's copy exists.
      } finally {
        loading.delete(id);
      }
      return records.get(id) ?? null;
    })();
    loading.set(id, pending);
  }
  // Several callers may be waiting for the same read, and the first of them may write the record down
  // (a save that is just starting), so this run's copy is looked at once more after the wait.
  return (await pending) ?? records.get(id) ?? null;
}

async function keep(record: PanelRecord): Promise<void> {
  records.set(record.id, record);
  try {
    await session()?.set({ [KEY + record.id]: record });
  } catch {
    // Without session storage the record lives as long as the background does.
  }
}

async function forget(id: string): Promise<void> {
  records.delete(id);
  previews.delete(id);
  waiting.delete(id);
  try {
    await session()?.remove(KEY + id);
  } catch {
    // Nothing to remove.
  }
}

function toPage(tabId: number, command: PageCommand): void {
  void api.tabs.sendMessage(tabId, command, { frameId: 0 }).catch(() => {});
}

async function suggestions(): Promise<KeywordCountDto[]> {
  const { me, token } = await read("me", "token");
  return token ? (me?.keywords ?? []) : [];
}

/** The outcome as the keyword box gets it: with the person's keywords to suggest. */
async function forBox(record: PanelRecord): Promise<SaveOutcome | null> {
  if (!record.outcome) return null;
  return record.outcome.ok ? { ok: true, memes: record.outcome.memes, keywords: await suggestions() } : record.outcome;
}

/* ---------- From the page script ---------- */

/**
 * A save button was pressed in this tab and the page script has put up the frame for the keyword
 * box. From now on a frame in the same tab may show the box of this save. Null when the id is
 * already in use by another tab (which cannot happen by accident).
 */
export async function beginPanel(tabId: number, id: string, preview?: string | null): Promise<PanelRecord | null> {
  let record = records.get(id);
  if (!record) {
    // The id was made up a moment ago, so there is nothing to look up. The record is written down
    // before anything is waited for: the save's outcome and the frame may ask for it right away.
    record = { id, tabId, startedAt: Date.now(), frameId: null, outcome: null, later: null, closed: false };
    records.set(id, record);
    if (typeof preview === "string" && preview.length <= MAX_PREVIEW_LENGTH) previews.set(id, preview);
    await keep(record);
  }
  return record.tabId === tabId ? record : null;
}

/**
 * The save has finished (or failed): the keyword box is told, and keywords that were entered early
 * are stored. Nothing happens when the box of this save is already gone, or belongs to another tab.
 */
export async function settlePanel(tabId: number, id: string, outcome: SaveOutcome): Promise<void> {
  const record = await find(id);
  if (!record || record.tabId !== tabId) return;
  record.outcome = outcome.ok ? { ok: true, memes: outcome.memes } : outcome;
  const later = record.later;
  record.later = null;
  await keep(record);

  const listeners = waiting.get(id);
  waiting.delete(id);
  for (const listener of listeners ?? []) listener(outcome);

  if (outcome.ok && later?.length) {
    await saveKeywords(outcome.memes.map((meme) => meme.id), later, "add");
  }
  if (record.closed) await forget(id);
}

/** "Try again" starts the same save anew; the box waits for its outcome again. */
async function reopen(record: PanelRecord): Promise<void> {
  record.outcome = null;
  record.later = null;
  await keep(record);
}

/** The box is gone. The record stays only while keywords still wait for the file to arrive. */
async function close(record: PanelRecord): Promise<void> {
  record.closed = true;
  if (record.outcome === null && record.later?.length) await keep(record);
  else await forget(record.id);
}

/** A new save starts in the tab: the box of the earlier one stores what was typed, then it is closed. */
export async function finishPanel(tabId: number, id: string): Promise<void> {
  const record = await find(id);
  if (!record || record.tabId !== tabId || record.closed) return;
  if (record.frameId !== null) {
    const command: PanelCommand = { type: "ml:panel-finish", saveId: id };
    const told = api.tabs.sendMessage(tabId, command, { frameId: record.frameId }).catch(() => null);
    await Promise.race([told, new Promise((resolve) => setTimeout(resolve, FINISH_WITHIN_MS))]);
  }
  await close(record);
}

/** The frame never showed up (a page can block or remove it); the page script gave up on it. */
export async function abandonPanel(tabId: number, id: string): Promise<void> {
  const record = await find(id);
  if (record && record.tabId === tabId) await close(record);
}

/* ---------- From the keyword box ---------- */

/**
 * A frame asks for the keyword box of a save. It gets it only when a save with that id was started
 * in the tab the frame sits in; any other frame learns nothing, not even whether the id exists.
 */
export async function attachPanel(caller: Caller, id: string): Promise<PanelHello> {
  const record = await find(id);
  if (!record || !mayAttach(record, caller, Date.now())) return { ok: false };
  if (record.frameId === null) {
    record.frameId = caller.frameId as number;
    await keep(record);
  }
  toPage(record.tabId, { type: "ml:panel-ready", saveId: id });
  return { ok: true, preview: previews.get(id) ?? null, keywords: await suggestions(), outcome: await forBox(record) };
}

/** Answers when the save has finished. Null when the frame does not hold this save. */
export async function panelOutcome(caller: Caller, id: string): Promise<SaveOutcome | null> {
  const record = await find(id);
  if (!isAttached(record, caller)) return null;
  const ready = await forBox(record);
  if (ready) return ready;
  return new Promise((resolve) => {
    const listeners = waiting.get(id) ?? new Set();
    listeners.add(resolve);
    waiting.set(id, listeners);
  });
}

function areKeywords(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 100 && value.every((keyword) => typeof keyword === "string" && keyword.length <= 200);
}

/** Stores the keywords typed into the box on the memes of its save. The memes are taken from the record, not from the frame. */
export async function panelKeywords(caller: Caller, id: string, keywords: unknown, mode: unknown, later: boolean): Promise<Done> {
  const record = await find(id);
  if (!isAttached(record, caller)) return NOT_YOURS;
  if (!areKeywords(keywords)) return failure("failed", "Those keywords could not be read. Please type them again.");
  if (record.outcome === null) {
    if (!later) return failure("failed", "The meme is still on its way. Try again in a moment.");
    record.later = keywords;
    await keep(record);
    return { ok: true };
  }
  if (!record.outcome.ok) return record.outcome;
  return saveKeywords(record.outcome.memes.map((meme) => meme.id), keywords, mode === "add" ? "add" : "replace");
}

/** The meme whose thumbnail the box shows: the first one of its save. */
export async function panelMeme(caller: Caller, id: string): Promise<{ userId: string; memeId: string } | null> {
  const record = await find(id);
  if (!isAttached(record, caller) || !record.outcome?.ok) return null;
  const first = record.outcome.memes[0];
  return first ? { userId: first.userId, memeId: first.id } : null;
}

/** "Try again": the page script runs the same save once more. */
export async function retryPanel(caller: Caller, id: string): Promise<Done> {
  const record = await find(id);
  if (!isAttached(record, caller)) return NOT_YOURS;
  await reopen(record);
  try {
    await api.tabs.sendMessage(record.tabId, { type: "ml:retry-save", saveId: id } satisfies PageCommand, { frameId: 0 });
    return { ok: true };
  } catch {
    const lost = failure("failed", "This page has changed since the save. Reload it and save again.");
    await settlePanel(record.tabId, id, lost);
    return lost;
  }
}

/**
 * The box was closed by the person, or went away by itself: the page script takes the frame away.
 * `later` are keywords entered (with Enter) before the file had arrived; they are stored when it has.
 */
export async function closePanel(caller: Caller, id: string, later?: unknown): Promise<void> {
  const record = await find(id);
  if (!isAttached(record, caller)) return;
  toPage(record.tabId, { type: "ml:panel-closed", saveId: id });
  if (areKeywords(later) && later.length) {
    if (record.outcome === null) record.later = later;
    else if (record.outcome.ok) await saveKeywords(record.outcome.memes.map((meme) => meme.id), later, "add");
  }
  await close(record);
}

/* ---------- Tidying up ---------- */

/** Forgets the saves of a tab that was closed, and records that were left behind long ago. */
export async function dropPanels(closedTab?: number): Promise<void> {
  const now = Date.now();
  const stale = (record: PanelRecord) => record.tabId === closedTab || now - record.startedAt > MAX_AGE_MS;
  try {
    const stored = ((await session()?.get(null)) ?? {}) as Record<string, PanelRecord>;
    for (const [key, record] of Object.entries(stored)) {
      if (key.startsWith(KEY) && record && stale(record)) await forget(record.id);
    }
  } catch {
    // Only this run's copy exists.
  }
  for (const record of [...records.values()]) {
    if (stale(record)) await forget(record.id);
  }
}

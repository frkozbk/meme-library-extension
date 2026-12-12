// What the extension remembers: the app's address, the access token, and a
// little about the account. Only the background and the popup use this file.
// In Chromium the storage area is closed to content scripts (see
// lockStorage), so the token is never within reach of a web page.

import type { KeywordCountDto, LibraryDto, MemeKind, UserDto } from "../../../src/lib/types";
import { api } from "./browser";
import { DEFAULT_APP_URL, RECENT_LIMIT } from "./config";

export type Me = {
  user: UserDto;
  libraries: LibraryDto[];
  keywords: KeywordCountDto[];
  fetchedAt: number;
};

export type RecentSave = {
  id: string;
  userId: string;
  kind: MemeKind;
  color: string;
  keywords: string[];
  sourceUrl: string | null;
  savedAt: number;
};

type Stored = {
  appUrl: string;
  token: string | null;
  /** The id of the token's record in the app, so a reconnect can remove the old one. */
  tokenId: string | null;
  me: Me | null;
  /** The library to save into; null means the first one. */
  libraryId: string | null;
  recent: RecentSave[];
  /** The tab the popup opened for connecting, so it can be brought back after a login. */
  pendingConnect: { tabId: number; at: number } | null;
};

const DEFAULTS: Stored = {
  appUrl: DEFAULT_APP_URL,
  token: null,
  tokenId: null,
  me: null,
  libraryId: null,
  recent: [],
  pendingConnect: null,
};

export type Connection = { appUrl: string; token: string | null; tokenId: string | null };

export async function read<Key extends keyof Stored>(...keys: Key[]): Promise<Pick<Stored, Key>> {
  const stored = (await api.storage.local.get(keys)) as Partial<Stored>;
  const out = {} as Pick<Stored, Key>;
  for (const key of keys) out[key] = (stored[key] ?? DEFAULTS[key]) as Stored[Key];
  return out;
}

export async function write(values: Partial<Stored>): Promise<void> {
  await api.storage.local.set(values);
}

export function getConnection(): Promise<Connection> {
  return read("appUrl", "token", "tokenId");
}

/** Forgets the account: token, profile, chosen library and the list of recent saves. The app address stays. */
export async function forgetAccount(): Promise<void> {
  await write({ token: null, tokenId: null, me: null, libraryId: null, recent: [], pendingConnect: null });
}

export async function rememberSaves(saves: RecentSave[]): Promise<void> {
  if (!saves.length) return;
  const { recent } = await read("recent");
  const ids = new Set(saves.map((save) => save.id));
  await write({ recent: [...saves, ...recent.filter((entry) => !ids.has(entry.id))].slice(0, RECENT_LIMIT) });
}

/** Updates the remembered keywords of recent saves and the keyword suggestions after keywords were set. */
export async function rememberKeywords(memes: { id: string; keywords: string[] }[]): Promise<void> {
  const { recent, me } = await read("recent", "me");
  const byId = new Map(memes.map((meme) => [meme.id, meme.keywords]));
  const nextRecent = recent.map((entry) => (byId.has(entry.id) ? { ...entry, keywords: byId.get(entry.id) ?? [] } : entry));
  let nextMe = me;
  if (me) {
    // New keywords become suggestions at once; exact counts come with the next profile load.
    const known = new Set(me.keywords.map((entry) => entry.name));
    const added = [...new Set(memes.flatMap((meme) => meme.keywords))].filter((name) => !known.has(name));
    if (added.length) nextMe = { ...me, keywords: [...me.keywords, ...added.map((name) => ({ name, count: 1 }))] };
  }
  await write({ recent: nextRecent, me: nextMe });
}

/**
 * Keeps this storage away from content scripts where the browser can do that
 * (Chromium). Firefox has no such switch; there the content script simply never reads it.
 */
export async function lockStorage(): Promise<void> {
  try {
    await api.storage.local.setAccessLevel?.({ accessLevel: "TRUSTED_CONTEXTS" });
  } catch {
    // Not supported: nothing to do.
  }
}

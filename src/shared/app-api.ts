// Talks to the Meme Library app. Every request carries the access token in the
// Authorization header and nothing else: the website's own login cookie is
// never sent (credentials: "omit"). Used by the background and the popup only.

import type { ImportResult, MeDto, MemeDto, SaveResult } from "../../../src/lib/types";
import { clampHint, clampText, MAX_LINK_LENGTH, MAX_TITLE_LENGTH } from "./clamp";
import type { FailureCode, ImportHint } from "./messages";
import { forgetAccount, write, type Connection, type Me } from "./store";

/** A problem with words that are already written for the person reading them. */
export class AppError extends Error {
  constructor(
    public readonly code: FailureCode,
    message: string,
    public readonly status = 0,
  ) {
    super(message);
    this.name = "AppError";
  }
}

const NOT_CONNECTED = "This browser is not connected to your library yet. Connect it, then save again.";
const CONNECTION_ENDED = "This browser is no longer connected to your library. Connect it again, then save again.";

function codeFor(status: number): FailureCode {
  if (status === 401) return "not-connected";
  if (status === 413) return "too-large";
  if (status >= 500 || status === 429) return "failed";
  return "refused";
}

function fallbackMessage(status: number): string {
  if (status === 413) return "That file is too large for your library.";
  if (status === 429) return "Your library is busy right now. Wait a moment and try again.";
  if (status >= 500) return "Something went wrong in your library. Please try again.";
  return "Your library did not accept that.";
}

type Options = { method?: string; body?: BodyInit; json?: unknown; timeoutMs?: number; headers?: Record<string, string> };

/** One request to the app. Throws AppError for everything that is not a success. */
export async function request(connection: Connection, path: string, options: Options = {}): Promise<Response> {
  if (!connection.token) throw new AppError("not-connected", NOT_CONNECTED, 401);
  const headers: Record<string, string> = { authorization: `Bearer ${connection.token}`, ...options.headers };
  let body = options.body;
  if (options.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(options.json);
  }
  let response: Response;
  try {
    response = await fetch(`${connection.appUrl}${path}`, {
      method: options.method ?? "GET",
      headers,
      body,
      credentials: "omit",
      // Media files never change; everything else must be fresh.
      cache: path.startsWith("/media/") ? "default" : "no-store",
      signal: AbortSignal.timeout(options.timeoutMs ?? 30_000),
    });
  } catch {
    throw new AppError(
      "unreachable",
      `Your library at ${connection.appUrl} did not answer. Check your internet connection, or the address in the extension's settings.`,
    );
  }
  if (response.status === 401) {
    // The connection was removed in the app, or the token is wrong: ask to connect again.
    await forgetAccount();
    throw new AppError("not-connected", CONNECTION_ENDED, 401);
  }
  if (!response.ok) {
    const detail = (await response.json().catch(() => null)) as { error?: unknown } | null;
    const message = typeof detail?.error === "string" && detail.error ? detail.error : fallbackMessage(response.status);
    throw new AppError(codeFor(response.status), message, response.status);
  }
  return response;
}

async function json<Result>(connection: Connection, path: string, options: Options = {}): Promise<Result> {
  return (await (await request(connection, path, options)).json()) as Result;
}

/** Who is connected, their libraries and their keywords. The answer is also remembered for the popup and for suggestions. */
export async function loadMe(connection: Connection): Promise<Me> {
  const dto = await json<MeDto>(connection, "/api/me");
  const me: Me = { ...dto, fetchedAt: Date.now() };
  await write({ me });
  return me;
}

export type UploadDetails = { libraryId: string | null; sourceUrl: string | null; title: string };

// Everything that goes to the app passes through the two functions below, and that is where long
// values are shortened (see clamp.ts): a very long post or page title must not make a save fail.

/** Sends a file the extension downloaded itself. */
export function uploadFile(connection: Connection, file: Blob, name: string, details: UploadDetails): Promise<SaveResult> {
  const form = new FormData();
  form.set("file", file, name);
  if (details.libraryId) form.set("libraryId", details.libraryId);
  if (details.sourceUrl) form.set("sourceUrl", details.sourceUrl);
  form.set("meta", JSON.stringify({ source: "web", title: clampText(details.title, MAX_TITLE_LENGTH) }));
  return json<SaveResult>(connection, "/api/memes", { method: "POST", body: form, timeoutMs: 120_000 });
}

/** Asks the app to fetch a link itself: a post, a video page, or a file the extension could not download. */
export async function importLink(
  connection: Connection,
  body: { url: string; libraryId: string | null; hint?: ImportHint; pageUrl?: string },
): Promise<SaveResult[]> {
  const sent = {
    url: body.url,
    libraryId: body.libraryId,
    hint: clampHint(body.hint),
    pageUrl: body.pageUrl && body.pageUrl.length <= MAX_LINK_LENGTH ? body.pageUrl : undefined,
  };
  const result = await json<ImportResult>(connection, "/api/memes/import", { method: "POST", json: sent, timeoutMs: 120_000 });
  return result.results;
}

/**
 * Removes this browser's own connection in the app, so the token stops working everywhere.
 * Returns false when the app could not be reached; the token is then only forgotten here.
 */
export async function removeOwnConnection(connection: Connection): Promise<boolean> {
  if (!connection.token) return false;
  try {
    const response = await fetch(`${connection.appUrl}/api/tokens/current`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${connection.token}` },
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    // 401 means the connection was already removed in the app.
    return response.ok || response.status === 401;
  } catch {
    return false;
  }
}

export async function setKeywords(
  connection: Connection,
  ids: string[],
  keywords: string[],
  mode: "replace" | "add",
): Promise<MemeDto[]> {
  const change = mode === "add" ? { ids, addKeywords: keywords } : { ids, keywords };
  return (await json<{ memes: MemeDto[] }>(connection, "/api/memes", { method: "PATCH", json: change })).memes;
}

/** A meme's small preview picture. Media is private, so it is fetched with the token. */
export async function loadThumbnail(connection: Connection, userId: string, memeId: string): Promise<Blob> {
  const response = await request(connection, `/media/${encodeURIComponent(userId)}/${encodeURIComponent(memeId)}/thumb.webp`);
  return response.blob();
}

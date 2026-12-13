// Does the saving. A file is downloaded here, in the extension's background,
// with the person's own browser (so it works on sites that would refuse the
// app's server), and then uploaded to the library. Posts and video pages are
// handed to the app as a link, with what was seen on the page as a hint.

import type { SaveResult } from "../../../src/lib/types";
import { AppError, importLink, loadMe, setKeywords, uploadFile } from "../shared/app-api";
import { MAX_IMAGE_BYTES, MAX_VIDEO_BYTES } from "../shared/config";
import { fileNameFor, isWebLink } from "../shared/links";
import { failure, type Done, type Failure, type SaveOutcome, type SaveRequest, type SavedMeme } from "../shared/messages";
import { getConnection, read, rememberKeywords, rememberSaves, write, type Connection } from "../shared/store";

const megabytes = (bytes: number) => Math.round(bytes / 1024 / 1024);

export function toFailure(error: unknown): Failure {
  if (error instanceof AppError) return failure(error.code, error.message);
  return failure("failed", "Something went wrong while saving. Please try again.");
}

/**
 * Downloads a file with the person's own browser access (their cookies for
 * that site included). Null when the site would not hand it over.
 */
async function download(url: string): Promise<Blob | null> {
  try {
    const response = await fetch(url, { credentials: "include", signal: AbortSignal.timeout(45_000) });
    if (!response.ok) return null;
    const blob = await response.blob();
    // A login or error page instead of the file.
    if (!blob.size || /^(text\/html|application\/xhtml)/i.test(blob.type)) return null;
    return blob;
  } catch {
    return null;
  }
}

function tooLarge(blob: Blob): Failure | null {
  const video = blob.type.startsWith("video/");
  const limit = video ? MAX_VIDEO_BYTES : blob.type.startsWith("image/") ? MAX_IMAGE_BYTES : MAX_VIDEO_BYTES;
  if (blob.size <= limit) return null;
  return failure(
    "too-large",
    `That ${video ? "video" : "file"} is ${megabytes(blob.size)} MB. Your library takes ${video ? "videos" : "files"} up to ${megabytes(limit)} MB.`,
  );
}

/** Runs `attempt` with the chosen library; when that library no longer exists, once more with the first one. */
async function withLibrary<Result>(attempt: (libraryId: string | null) => Promise<Result>): Promise<Result> {
  const { libraryId } = await read("libraryId");
  try {
    return await attempt(libraryId);
  } catch (error) {
    if (!(libraryId && error instanceof AppError && error.status === 404)) throw error;
    await write({ libraryId: null });
    return attempt(null);
  }
}

async function saveMedia(connection: Connection, request: Extract<SaveRequest, { type: "save-media" }>): Promise<SaveResult[]> {
  const upload = (file: Blob, link: string) => {
    const oversize = tooLarge(file);
    if (oversize) throw new AppError(oversize.code, oversize.message, 413);
    return withLibrary((libraryId) =>
      uploadFile(connection, file, fileNameFor(link, file.type), {
        libraryId,
        sourceUrl: isWebLink(request.pageUrl) ? request.pageUrl : null,
        title: request.pageTitle,
      }),
    );
  };

  // The page read the file itself (a blob: link), or the link carries the file (a data: link).
  const carried = request.inline ?? (request.media.url.startsWith("data:") ? request.media.url : null);
  if (carried) return [await upload(await (await fetch(carried)).blob(), request.media.url)];

  // The links to the file, best first. A thumbnail's link can lead to a page, a larger size may not
  // exist, or a file may be too large or of no use to the library; then the next link is tried. The
  // last one is the picture as the page shows it.
  const links = [...new Set([request.media.url, ...(request.fallbackUrls ?? [])].filter(isWebLink))];
  let problem: AppError | null = null;
  for (const link of links) {
    const file = await download(link);
    if (!file) continue;
    try {
      return [await upload(file, link)];
    } catch (error) {
      if (!(error instanceof AppError) || (error.code !== "refused" && error.code !== "too-large")) throw error;
      problem ??= error;
    }
  }
  if (problem) throw problem;

  // The browser could not get the file; the app tries from its side.
  const last = links[links.length - 1];
  if (!last) throw new AppError("refused", "This file could not be read from the page. Try opening it in its own tab and saving it there.");
  try {
    return await withLibrary((libraryId) =>
      importLink(connection, {
        url: last,
        libraryId,
        pageUrl: isWebLink(request.pageUrl) ? request.pageUrl : undefined,
        hint: request.pageTitle ? { title: request.pageTitle } : undefined,
      }),
    );
  } catch (error) {
    if (error instanceof AppError && error.code === "refused") {
      throw new AppError("refused", `The site would not hand over this file. ${error.message}`, error.status);
    }
    throw error;
  }
}

function toSaved(result: SaveResult, userId: string): SavedMeme {
  const { meme } = result;
  return { id: meme.id, userId, kind: meme.kind, color: meme.color, keywords: meme.keywords, duplicate: result.duplicate };
}

/** One save from start to finish. Never throws: problems come back as a Failure with plain words. */
export async function runSave(request: SaveRequest): Promise<SaveOutcome> {
  try {
    const connection = await getConnection();
    if (!connection.token) throw new AppError("not-connected", "This browser is not connected to your library yet. Connect it, then save again.", 401);

    // The profile brings fresh keyword suggestions. It loads while the save runs, so it costs no extra time;
    // an older copy will do when it cannot be loaded right now.
    const profile = loadMe(connection).catch(async () => (await read("me")).me);

    const results =
      request.type === "save-media"
        ? await saveMedia(connection, request)
        : await withLibrary((libraryId) => importLink(connection, { url: request.url, libraryId, hint: request.hint }));
    if (!results.length) throw new AppError("refused", "Nothing to save was found there.");

    const me = await profile;
    const userId = me?.user.id ?? "";
    const memes = results.map((result) => toSaved(result, userId));
    await rememberSaves(
      results.map(({ meme }) => ({
        id: meme.id,
        userId,
        kind: meme.kind,
        color: meme.color,
        keywords: meme.keywords,
        sourceUrl: meme.sourceUrl,
        savedAt: Date.now(),
      })),
    );
    return { ok: true, memes, keywords: me?.keywords ?? [] };
  } catch (error) {
    return toFailure(error);
  }
}

export async function saveKeywords(ids: string[], keywords: string[], mode: "replace" | "add"): Promise<Done> {
  try {
    const memes = await setKeywords(await getConnection(), ids, keywords, mode);
    await rememberKeywords(memes.map((meme) => ({ id: meme.id, keywords: meme.keywords })));
    return { ok: true };
  } catch (error) {
    return toFailure(error);
  }
}

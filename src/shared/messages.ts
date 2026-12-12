// Everything the parts of the extension say to each other.
//
// Pages never see these: they travel between the extension's own scripts
// (content script on a page, popup, background) through the browser's
// extension messaging.

import type { ImportHint } from "../../../src/lib/importers/types";
import type { KeywordCountDto, MemeKind } from "../../../src/lib/types";
import type { PostSite } from "./sites";

export type { ImportHint, KeywordCountDto };

export type MediaRef = { kind: "image" | "video"; url: string };

/** One click on a save button, as the background needs it. */
export type SaveRequest =
  | {
      type: "save-media";
      media: MediaRef;
      /** A second link to the same picture, tried when the first turns out not to be a file (a thumbnail's link may lead to a page). */
      fallbackUrl?: string;
      /** The page the file was on; stored as the meme's source link. */
      pageUrl: string;
      pageTitle: string;
      /** The file itself as a data: link, for the rare case that only the page can read it (blob: links). */
      inline?: string;
    }
  | {
      type: "save-post";
      site: PostSite;
      /** Link of the post or video. */
      url: string;
      /** What was visible on the page; the app uses it when its own lookup fails. */
      hint?: ImportHint;
    };

export type SavedMeme = {
  id: string;
  userId: string;
  kind: MemeKind;
  color: string;
  keywords: string[];
  /** True when it was already in the library. */
  duplicate: boolean;
};

/**
 * not-connected: no account, or the app said the token is no longer valid.
 * too-large: over the size limit. refused: the site or the app would not hand over or accept the file.
 * unreachable: the app did not answer.
 */
export type FailureCode = "not-connected" | "too-large" | "refused" | "unreachable" | "failed";

export type Failure = { ok: false; code: FailureCode; message: string };
export type SaveOutcome = { ok: true; memes: SavedMeme[]; keywords: KeywordCountDto[] } | Failure;
export type Done = { ok: true } | Failure;

/** Content script or popup → background. */
export type BackgroundRequest =
  | SaveRequest
  | { type: "suggestions" }
  | { type: "set-keywords"; ids: string[]; keywords: string[]; mode: "replace" | "add" }
  | { type: "thumbnail"; userId: string; memeId: string }
  | { type: "font" }
  | { type: "open-connect" }
  | { type: "save-tab"; tabId: number }
  | { type: "connect-hello" }
  | { type: "connect-return" }
  | { type: "connect-token"; token: string; tokenId: string };

export type SuggestionsAnswer = { connected: boolean; keywords: KeywordCountDto[] };
export type DataAnswer = { data: string | null };
export type ConnectHello =
  | { ok: false }
  | { ok: true; browser: string; version: string; connectedUserId: string | null; previousTokenId: string | null };
export type ConnectReturn = { go: boolean };

/** Background → the content script of one tab. */
export type PageCommand =
  /** Show the keyword box and run this save (right-click menu). */
  | { type: "ml:begin-save"; request: SaveRequest }
  /** Work out what this page is (a post, a video) and save it. */
  | { type: "ml:save-page" }
  | { type: "ml:ping" };

export function isPageCommand(value: unknown): value is PageCommand {
  return typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string" && (value as { type: string }).type.startsWith("ml:");
}

export function failure(code: FailureCode, message: string): Failure {
  return { ok: false, code, message };
}

// Everything the parts of the extension say to each other.
//
// Pages never see these: they travel between the extension's own scripts
// through the browser's extension messaging. There are four parts:
//
//  - the page script (content script): adds the save buttons, starts a save,
//    and holds the empty frame the keyword box is drawn in;
//  - the keyword box: one of the extension's own pages, shown inside that
//    frame, where a web page cannot look;
//  - the popup;
//  - the background, which does the saving and decides who is told what.
//
// What a page script is told never contains anything from the person's
// library. Keywords and saved memes go to the keyword box only.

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
      /**
       * More links to the same picture, tried in order when the first turns out not to be a file
       * (a thumbnail's link may lead to a page, a larger size may not exist). The last one is the
       * picture as the page shows it.
       */
      fallbackUrls?: string[];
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

/** A save as a page script sends it: with the id of the keyword box it opened for it. */
export type PageSaveRequest = SaveRequest & { saveId: string };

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

/** The headline shown for each kind of problem; the message under it says what to do. */
export const FAILURE_HEADLINES: Record<FailureCode, string> = {
  "not-connected": "Not connected",
  "too-large": "Too large to save",
  refused: "This could not be saved",
  unreachable: "Your library did not answer",
  failed: "Something went wrong",
};
/** How a save went, with what the keyword box needs. Only the background and the keyword box see this. */
export type SaveOutcome = { ok: true; memes: SavedMeme[]; keywords: KeywordCountDto[] } | Failure;
/** How a save went, as a page script is told: whether it worked, or why not. Nothing from the library. */
export type SaveReply = { ok: true } | Failure;
export type Done = { ok: true } | Failure;

/** What the keyword box is told when it opens. `ok: false` means: this frame has no business showing anything. */
export type PanelHello =
  | { ok: false }
  | {
      ok: true;
      /** A picture to show at once: the one on the page. */
      preview: string | null;
      /** The person's keywords, to suggest. */
      keywords: KeywordCountDto[];
      /** How the save went, when it has already finished. */
      outcome: SaveOutcome | null;
    };

export type DataAnswer = { data: string | null };
export type ConnectHello =
  | { ok: false }
  | { ok: true; browser: string; version: string; connectedUserId: string | null; previousTokenId: string | null };
export type ConnectReturn = { go: boolean };

/** To the background. Each kind is only accepted from the part that may send it (see background/index.ts). */
export type BackgroundRequest =
  /* From a page script (the top frame of a tab). */
  | PageSaveRequest
  /** A keyword box was opened for a save that is starting now. */
  | { type: "panel-open"; saveId: string; preview: string | null }
  /** The save could not even be sent (the page could not read the file). */
  | { type: "panel-failed"; saveId: string; failure: Failure }
  /** A new save starts in this tab: the box of the earlier one stores what was typed and goes. */
  | { type: "panel-finish"; saveId: string }
  /** The frame never showed up; the page script gave up on it. */
  | { type: "panel-abandon"; saveId: string }
  | { type: "font" }
  /* From the keyword box (the extension's own page inside the frame). */
  | { type: "panel-hello"; saveId: string }
  /** Answered when the save has finished. */
  | { type: "panel-outcome"; saveId: string }
  /** Stores keywords on the memes of this save. `later`: the file is still on its way; store them when it has arrived. */
  | { type: "panel-keywords"; saveId: string; keywords: string[]; mode: "replace" | "add"; later?: boolean }
  | { type: "panel-thumbnail"; saveId: string }
  | { type: "panel-retry"; saveId: string }
  /** The box is done. `later`: keywords entered before the file had arrived; the background stores them when it has. */
  | { type: "panel-close"; saveId: string; later?: string[] }
  /* From the popup or the keyword box. */
  | { type: "open-connect" }
  /* From the popup. */
  | { type: "save-tab"; tabId: number }
  /* From the connect page's script. */
  | { type: "connect-hello" }
  | { type: "connect-return" }
  | { type: "connect-token"; token: string; tokenId: string };

/** Background → the page script of one tab. */
export type PageCommand =
  /** Show the keyword box and run this save (right-click menu). */
  | { type: "ml:begin-save"; request: SaveRequest }
  /** Work out what this page is (a post, a video) and save it. */
  | { type: "ml:save-page" }
  | { type: "ml:ping" }
  /** The keyword box has loaded inside the frame. */
  | { type: "ml:panel-ready"; saveId: string }
  /** The keyword box is done; take the frame away. */
  | { type: "ml:panel-closed"; saveId: string }
  /** "Try again" was pressed in the keyword box. */
  | { type: "ml:retry-save"; saveId: string };

/** Background → the keyword box in one frame: a new save starts, store what was typed. */
export type PanelCommand = { type: "ml:panel-finish"; saveId: string };

export function isPageCommand(value: unknown): value is PageCommand {
  return typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string" && (value as { type: string }).type.startsWith("ml:");
}

export function failure(code: FailureCode, message: string): Failure {
  return { ok: false, code, message };
}

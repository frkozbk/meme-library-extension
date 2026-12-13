// The messages the connect page and the browser extension exchange. Both sides
// import this file, so the two can never disagree about the shape.
//
// Messages travel with window.postMessage inside ONE window: the connect page
// talks to the extension's content script, which the extension injects only
// into this page of the app address it is set up for. Both sides post with the
// page's own origin as the target and ignore anything that did not come from
// this same window and origin.

export const CONNECT_CHANNEL = "meme-library-connect";
export const CONNECT_PATH = "/extension/connect";

/** What access tokens look like (see src/lib/tokens.ts). */
export const TOKEN_SHAPE = /^ml_[A-Za-z0-9]{40}$/;

type Base<From extends string> = { channel: typeof CONNECT_CHANNEL; from: From };

export type ExtensionMessage = Base<"extension"> &
  (
    | {
        type: "ready";
        /** "Chrome", "Edge", "Firefox"… used to name the connection. */
        browser: string;
        version: string;
        /** The account this browser is already connected to, if any. */
        connectedUserId: string | null;
        /** The connection it would replace; the page removes it after a new one works. */
        previousTokenId: string | null;
      }
    | { type: "connected" }
    | { type: "failed"; message: string }
  );

export type PageMessage = Base<"page"> &
  (
    | { type: "hello" }
    /** The freshly made access token. Sent once, right after the person clicks Connect. */
    | { type: "token"; token: string; tokenId: string }
  );

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function isExtensionMessage(value: unknown): value is ExtensionMessage {
  return isRecord(value) && value.channel === CONNECT_CHANNEL && value.from === "extension" && typeof value.type === "string";
}

export function isPageMessage(value: unknown): value is PageMessage {
  if (!isRecord(value) || value.channel !== CONNECT_CHANNEL || value.from !== "page") return false;
  if (value.type === "hello") return true;
  return value.type === "token" && typeof value.token === "string" && typeof value.tokenId === "string";
}

/** The message without its envelope, for each kind of message. */
type Body<Message> = Message extends unknown ? Omit<Message, "channel" | "from"> : never;
export type ExtensionBody = Body<ExtensionMessage>;
export type PageBody = Body<PageMessage>;

export function extensionMessage(message: ExtensionBody): ExtensionMessage {
  return { channel: CONNECT_CHANNEL, from: "extension", ...message };
}

export function pageMessage(message: PageBody): PageMessage {
  return { channel: CONNECT_CHANNEL, from: "page", ...message };
}

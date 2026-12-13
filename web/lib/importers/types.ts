import type { MemeMeta } from "@/lib/types";

/**
 * auto: the natural thing for the link (the media of a tweet, or a card image for a text tweet).
 * media: only the media. card: always a rendered card image.
 */
export type ImportMode = "auto" | "media" | "card";

export type MediaHint = { kind: "image" | "video"; url: string };

/**
 * What the browser extension saw on the page. The server prefers its own lookup
 * and falls back to this when a site blocks it.
 */
export type ImportHint = {
  /** Direct links to the media, best first. */
  media?: MediaHint[];
  text?: string;
  author?: string;
  handle?: string;
  avatarUrl?: string;
  title?: string;
};

export type ImportRequest = { url: string; mode: ImportMode; hint?: ImportHint };

/** One meme to save. */
export type ImportedItem = {
  /** Image, GIF or video bytes. For YouTube: the thumbnail image. */
  data: Buffer;
  /** Text that came with it (tweet text, video title); becomes searchable. */
  text?: string | null;
  meta?: MemeMeta | null;
  /** Set for a YouTube video; duplicates are then decided by the video id. */
  youtube?: { videoId: string };
  /** Canonical link to store instead of the link that was pasted. */
  sourceUrl?: string;
};

/** Knows how to turn links of one site into memes. */
export interface Importer {
  name: string;
  match(url: URL): boolean;
  /** Returns the memes found. Throw an ApiError with a clear message when the site refuses. */
  resolve(request: ImportRequest, url: URL): Promise<ImportedItem[]>;
}

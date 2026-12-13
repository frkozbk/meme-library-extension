// Shapes sent from the API to the browser.

/**
 * image: a still. animated: GIF or animated WebP. video: MP4 or WebM file.
 * youtube: a saved YouTube video, kept as thumbnail plus link.
 */
export type MemeKind = "image" | "animated" | "video" | "youtube";

export type MemeSource = "upload" | "web" | "tweet" | "instagram" | "youtube" | "share";

/** Where a meme came from. Everything is optional. */
export type MemeMeta = {
  source?: MemeSource;
  /** Display name and handle of the original poster. */
  author?: string;
  handle?: string;
  /** Title of the page or video. */
  title?: string;
  /** YouTube video id and the second to start at. */
  videoId?: string;
  start?: number;
  /** True for silent looping clips, which X calls GIFs. */
  loop?: boolean;
};

export type MemeDto = {
  id: string;
  libraryId: string;
  kind: MemeKind;
  mime: string;
  ext: string;
  width: number;
  height: number;
  bytes: number;
  color: string;
  keywords: string[];
  sourceUrl: string | null;
  /** Text that came with the meme (tweet text, video title); searchable. */
  text: string | null;
  meta: MemeMeta | null;
  /** Seconds, for videos. */
  duration: number | null;
  usedCount: number;
  lastUsedAt: string | null;
  createdAt: string;
};

export type LibraryDto = {
  id: string;
  name: string;
  isPublic: boolean;
  createdAt: string;
};

export type UserDto = { id: string; email: string; name: string };

export type LibraryIndex = {
  user: UserDto;
  libraries: LibraryDto[];
  memes: MemeDto[];
};

export type SaveResult = { meme: MemeDto; duplicate: boolean };

/** A link can hold several memes (a tweet with four photos). */
export type ImportResult = { results: SaveResult[] };

export type KeywordCountDto = { name: string; count: number };

/** What the browser extension needs: who is signed in, their libraries and keywords. */
export type MeDto = { user: UserDto; libraries: LibraryDto[]; keywords: KeywordCountDto[] };

export type TokenDto = {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
};

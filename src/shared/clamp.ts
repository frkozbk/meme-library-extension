// Keeps what is sent to the app within the lengths the app stores. A very long
// post or page title must still be saveable, so long values are shortened here,
// in one place, right before they are sent (see app-api.ts). The app shortens
// them too; this saves sending what would be cut anyway.

import type { ImportHint } from "./messages";

/** The same lengths as the app (src/app/api/memes/import/route.ts). */
export const MAX_TEXT_LENGTH = 5000;
export const MAX_TITLE_LENGTH = 500;
export const MAX_NAME_LENGTH = 200;
/** Links cannot be shortened; one that is longer than this is left out. */
export const MAX_LINK_LENGTH = 4000;
/** The app takes at most this many files from one post. */
export const MAX_MEDIA_LINKS = 10;

/** `value` cut to `max` characters, never in the middle of an emoji. Undefined when nothing is left. */
export function clampText(value: string | null | undefined, max: number): string | undefined {
  if (typeof value !== "string" || !value) return undefined;
  if (value.length <= max) return value;
  let cut = value.slice(0, max);
  // An emoji is two units long; half of one is not a character.
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return cut || undefined;
}

const fits = (link: string | undefined): link is string => typeof link === "string" && link.length > 0 && link.length <= MAX_LINK_LENGTH;

/** What was seen on a page, with every part within the app's lengths. Undefined when nothing is left. */
export function clampHint(hint: ImportHint | null | undefined): ImportHint | undefined {
  if (!hint) return undefined;
  const out: ImportHint = {};
  const media = hint.media?.filter((entry) => fits(entry.url)).slice(0, MAX_MEDIA_LINKS);
  if (media?.length) out.media = media;
  const text = clampText(hint.text, MAX_TEXT_LENGTH);
  if (text) out.text = text;
  const author = clampText(hint.author, MAX_NAME_LENGTH);
  if (author) out.author = author;
  const handle = clampText(hint.handle, MAX_NAME_LENGTH);
  if (handle) out.handle = handle;
  if (fits(hint.avatarUrl)) out.avatarUrl = hint.avatarUrl;
  const title = clampText(hint.title, MAX_TITLE_LENGTH);
  if (title) out.title = title;
  return Object.keys(out).length ? out : undefined;
}

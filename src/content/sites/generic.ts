// Any other page that is a post or a clip: what the page itself says its
// picture or video is (the same tags that make link previews in chats).

import { absoluteLink, isVideoFileLink, isWebLink } from "../../shared/links";
import type { MediaRef } from "../../shared/messages";

function meta(page: ParentNode, ...names: string[]): string | null {
  for (const name of names) {
    const value = page.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute("content");
    if (value?.trim()) return value.trim();
  }
  return null;
}

/** Site and path of an address, without "www.", a closing slash, the question-mark part or the hash. */
function pageKey(href: string | null | undefined, base?: string): string | null {
  if (!href) return null;
  try {
    const url = new URL(href, base);
    return `${url.hostname.toLowerCase().replace(/^www\./, "")}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
}

/**
 * True when the page's preview tags describe the page at `pageUrl`.
 *
 * Many sites swap one page for another without loading anything new, and leave the tags of the page
 * that was opened first; reading them then would save the earlier page's picture. The tags are
 * trusted when this document was loaded from this very address (`loadedUrl`), or when the page names
 * this address as its own (og:url, or the canonical link).
 */
export function previewIsCurrent(page: ParentNode, pageUrl: string, loadedUrl: string | null | undefined): boolean {
  const here = pageKey(pageUrl);
  if (!here) return false;
  if (pageKey(loadedUrl) === here) return true;
  const named = [meta(page, "og:url"), page.querySelector('link[rel="canonical"]')?.getAttribute("href")];
  return named.some((address) => pageKey(address, pageUrl) === here);
}

/**
 * The picture or clip a page offers as its preview, best first: a video file
 * when the page names one directly, otherwise the preview image.
 */
export function readPagePreview(page: ParentNode, pageUrl: string): MediaRef | null {
  const video = absoluteLink(meta(page, "og:video:secure_url", "og:video:url", "og:video"), pageUrl);
  const videoType = meta(page, "og:video:type") ?? "";
  // Many sites put an embedded player here (text/html); only real files can be saved.
  if (isWebLink(video) && (/^video\/(mp4|webm)/i.test(videoType) || isVideoFileLink(video))) return { kind: "video", url: video };

  const image = absoluteLink(meta(page, "og:image:secure_url", "og:image:url", "og:image", "twitter:image", "twitter:image:src"), pageUrl);
  if (isWebLink(image)) return { kind: "image", url: image };
  return null;
}

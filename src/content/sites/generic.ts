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

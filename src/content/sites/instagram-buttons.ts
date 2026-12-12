// The save button on Instagram: it appears on a post's picture or video while
// the pointer is over it (Instagram covers its pictures with invisible layers,
// so the browser's own right-click menu cannot reach them). What Instagram's
// pages look like is described in ./instagram.ts.

import { parseInstagramPostLink } from "../../shared/links";
import type { HoverTarget, Resolver } from "../hover";
import { runSave } from "../save";
import { INSTAGRAM_SELECTORS, instagramMediaOf, readInstagramPost, type InstagramPost } from "./instagram";

/** Pictures smaller than this on screen are profile pictures, story rings and icons. */
const MIN_SIDE = 160;

function onScreen(element: Element): boolean {
  const rect = element.getBoundingClientRect();
  const middle = rect.left + rect.width / 2;
  // Slides of a carousel sit side by side; the one in view has its middle inside its scroller.
  const frame = element.closest(INSTAGRAM_SELECTORS.carousel)?.parentElement?.getBoundingClientRect();
  const left = frame ? frame.left : 0;
  const right = frame ? frame.right : window.innerWidth;
  return rect.width > 0 && middle > left && middle < right && rect.bottom > 0 && rect.top < window.innerHeight;
}

function read(media: Element): InstagramPost | null {
  return readInstagramPost(media, { pageUrl: location.href, page: document, onScreen });
}

function isPostMedia(element: Element): boolean {
  if (!(element instanceof HTMLImageElement || element instanceof HTMLVideoElement)) return false;
  const rect = element.getBoundingClientRect();
  if (Math.min(rect.width, rect.height) < MIN_SIDE) return false;
  return element instanceof HTMLVideoElement || instagramMediaOf(element, location.href) !== null;
}

function save(post: InstagramPost, done?: (saved: boolean) => void): void {
  runSave({ type: "save-post", site: "instagram", url: post.link.url, hint: post.hint }, post.preview, done);
}

export const resolveInstagram: Resolver = (stack) => {
  const media = stack.find(isPostMedia);
  if (!media || !read(media)) return null;
  const target: HoverTarget = {
    element: media,
    start: (done) => {
      const post = read(media);
      if (post) save(post, done);
      else done(false);
    },
  };
  return target;
};

/** "Save this page" on Instagram: the post the address names, with the largest picture or video on screen. */
export function saveInstagramPage(): boolean {
  const page = parseInstagramPostLink(location.href);
  if (!page) return false;
  const candidates = Array.from(document.querySelectorAll(INSTAGRAM_SELECTORS.media))
    .filter((element) => isPostMedia(element) && onScreen(element))
    .map((element) => ({ element, post: read(element), area: element.getBoundingClientRect().width * element.getBoundingClientRect().height }))
    .filter((entry) => entry.post?.link.shortcode === page.shortcode)
    .sort((a, b) => b.area - a.area);
  const best = candidates[0]?.post;
  if (best) save(best);
  else runSave({ type: "save-post", site: "instagram", url: page.url }, null);
  return true;
}

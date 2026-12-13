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

/**
 * True when the element is really shown. Slides of a post with several pictures sit side by side and
 * all but one are clipped away by the frame around them; how Instagram builds that frame changes, so
 * the browser is simply asked what is at the middle of the element: a slide that is clipped is not there.
 */
function onScreen(element: Element): boolean {
  const rect = element.getBoundingClientRect();
  const top = Math.max(rect.top, 0);
  const bottom = Math.min(rect.bottom, window.innerHeight);
  const x = rect.left + rect.width / 2;
  if (rect.width <= 0 || bottom <= top || x <= 0 || x >= window.innerWidth) return false;
  return document.elementsFromPoint(x, (top + bottom) / 2).includes(element);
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
    // The hover button asks again what lies under it at the moment of the click (see hover.ts), so a
    // post that has slid on to its next picture is saved with the picture that is in view.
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

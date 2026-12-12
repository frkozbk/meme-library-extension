// The hover button on ordinary websites: which element under the pointer is a
// picture worth saving, and what exactly to save for it.

import { absoluteLink, bestFromSrcset, isImageFileLink } from "../shared/links";
import { deservesHoverButton } from "./hover-rules";
import type { HoverTarget, Resolver } from "./hover";
import { runSave } from "./save";

/** True when the element (or the box that clips it) is drawn as a circle. */
function isRound(image: Element, width: number, height: number): boolean {
  for (const element of [image, image.parentElement]) {
    if (!element) continue;
    const radius = getComputedStyle(element).borderTopLeftRadius;
    const value = Number.parseFloat(radius);
    if (!value) continue;
    if (radius.endsWith("%") ? value >= 40 : value >= Math.min(width, height) * 0.4) return true;
  }
  return false;
}

/**
 * The links to try for a picture, best first: the full-size file a thumbnail
 * links to (when the link looks like a picture file), then the largest size
 * the page offers for the picture itself.
 */
export function imageLinks(image: HTMLImageElement): { url: string; fallbackUrl?: string } {
  const shown = image.currentSrc || image.src;
  const own = absoluteLink(bestFromSrcset(image.getAttribute("srcset"), shown), location.href) ?? shown;
  const link = image.closest("a[href]")?.getAttribute("href");
  const linked = link && isImageFileLink(link, location.href) ? absoluteLink(link, location.href) : null;
  // Such a link can still lead to a page about the picture (Wikipedia does this), so the picture's own link stays as the second choice.
  return linked && linked !== own ? { url: linked, fallbackUrl: own } : { url: own };
}

export const resolveImage: Resolver = (stack) => {
  // The topmost picture under the pointer decides; things lying over it (links, hover shades) are looked through.
  const image = stack.find((element): element is HTMLImageElement => element instanceof HTMLImageElement);
  if (!image) return null;
  const rect = image.getBoundingClientRect();
  const shown = image.currentSrc || image.src;
  const worthy = deservesHoverButton({
    src: shown,
    width: rect.width,
    height: rect.height,
    naturalWidth: image.naturalWidth,
    naturalHeight: image.naturalHeight,
    round: isRound(image, rect.width, rect.height),
  });
  if (!worthy) return null;
  const target: HoverTarget = {
    element: image,
    start: (done) => {
      const links = imageLinks(image);
      runSave(
        { type: "save-media", media: { kind: "image", url: links.url }, fallbackUrl: links.fallbackUrl, pageUrl: location.href, pageTitle: document.title },
        shown,
        done,
      );
    },
  };
  return target;
};

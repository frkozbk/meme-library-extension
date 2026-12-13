// The hover button on ordinary websites: which element under the pointer is a
// picture worth saving, and what exactly to save for it.

import { pictureLinks } from "../shared/links";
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
 * The links to try for a picture, best first (see pictureLinks). The last one is always the picture
 * the page is showing right now, so a larger size that turns out not to exist never loses the save.
 */
export function imageLinks(image: HTMLImageElement): { url: string; fallbackUrls: string[] } {
  const shown = image.currentSrc || image.src;
  const [url, ...fallbackUrls] = pictureLinks({
    shown,
    srcset: image.getAttribute("srcset"),
    linkHref: image.closest("a[href]")?.getAttribute("href"),
    pageUrl: location.href,
  });
  return { url: url ?? shown, fallbackUrls };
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
      // Read at the moment of the click: a page may have swapped the picture since the button appeared.
      const links = imageLinks(image);
      runSave(
        { type: "save-media", media: { kind: "image", url: links.url }, fallbackUrls: links.fallbackUrls, pageUrl: location.href, pageTitle: document.title },
        image.currentSrc || image.src || shown,
        done,
      );
    },
  };
  return target;
};

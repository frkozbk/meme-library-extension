// X (x.com, twitter.com): everything the extension knows about X's pages lives
// in this file. When X changes its markup and the button disappears, fix it here.
//
// Two layouts are understood:
//  - "2026": the layout X served in December 2026 (no test ids; ids ending in
//    "-text", "-time", "-counts"; a quoted post is an <article> inside the post);
//  - "classic": the older layout with data-testid attributes (a quoted post is
//    a div[role="link"]).
// The rules below are written against what both share, so most of them need no
// knowledge of which layout is on screen.

import {
  absoluteLink,
  bestXImageUrl,
  biggerXAvatar,
  isWebLink,
  isXPhotoUrl,
  isXPostPermalink,
  parseXPostLink,
  sameXImage,
  type XPostLink,
} from "../../shared/links";
import type { ImportHint, MediaRef } from "../../shared/messages";

export const X_SELECTORS = {
  /** One post. Quoted posts are also articles in the 2026 layout; see quoteOf. */
  post: "article",
  /** The post's words. */
  text: '[data-testid="tweetText"], [lang][dir="auto"]',
  /** The row with reply, repost, like… */
  actionRow: '[role="group"]',
  /** Things that mark a group as part of a video player rather than the action row. */
  playerParts: 'video, [role="slider"]',
  profileImage: 'img[src*="/profile_images/"], [data-testid="Tweet-User-Avatar"] img, .x-avatar img',
  /** The link that opens one photo of a post. */
  photoLink: 'a[href*="/photo/"]',
};

export type XPost = {
  link: XPostLink;
  hint: ImportHint;
  /** A picture to show next to the keyword box: as loaded on the page, so it appears at once. */
  preview: string | null;
};

/** The quoted post that `element` sits in, or null when it belongs to the post itself. */
function quoteOf(element: Element, post: Element): Element | null {
  for (let node = element.parentElement; node && node !== post; node = node.parentElement) {
    if (node.tagName === "ARTICLE") return node;
    if (node.tagName === "DIV" && node.getAttribute("role") === "link") return node;
  }
  return null;
}

/** True for a post that is not quoted inside another one. */
export function isTopLevelXPost(article: Element): boolean {
  for (let node = article.parentElement; node; node = node.parentElement) {
    if (node.tagName === "ARTICLE") return false;
  }
  return true;
}

/** Text as a person reads it: emoji that are pictures count as their character. */
function readText(node: Element): string {
  let out = "";
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) out += child.textContent ?? "";
    else if (child.nodeType === 1) {
      const element = child as Element;
      if (element.tagName === "IMG") out += element.getAttribute("alt") ?? "";
      else if (element.tagName === "BR") out += "\n";
      else out += readText(element);
    }
  }
  return out;
}

/**
 * True for a picture that opens the post's photo viewer when clicked. In the
 * classic layout the picture is inside the link (/status/1/photo/1); in the
 * 2026 layout the link lies over the picture, in the same small box.
 */
function opensPhotoViewer(image: Element, post: Element): boolean {
  if (image.closest(X_SELECTORS.photoLink)) return true;
  for (let box = image.parentElement; box && box !== post; box = box.parentElement) {
    // A box with more pictures in it is no longer this picture's own.
    if (box.querySelectorAll("img").length > 1) return false;
    if (box.querySelector(X_SELECTORS.photoLink)) return true;
  }
  return false;
}

function findPermalink(anchors: Element[], textBlock: Element | null, pageUrl: string): XPostLink | null {
  const outsideText = anchors.filter((anchor) => !textBlock?.contains(anchor));
  const exact: XPostLink[] = [];
  for (const anchor of outsideText) {
    const href = anchor.getAttribute("href") ?? "";
    if (!isXPostPermalink(href, pageUrl)) continue;
    const link = parseXPostLink(href, pageUrl);
    if (!link) continue;
    // The date is the post's link to itself.
    if (anchor.querySelector("time") || /-time$/.test(anchor.getAttribute("id") ?? "")) return link;
    exact.push(link);
  }
  if (exact.length) {
    // On a post's own page, the post that the address names wins over anything else it links to.
    const page = parseXPostLink(pageUrl);
    return exact.find((link) => link.id === page?.id) ?? exact[0];
  }
  // Links to its photos (/status/1/photo/1) still say which post this is.
  for (const anchor of outsideText) {
    const link = parseXPostLink(anchor.getAttribute("href") ?? "", pageUrl);
    if (link) return link;
  }
  return null;
}

/**
 * Reads a post out of the page: its link, words, author and the photos shown.
 * Null when the element is not a post with a link (an ad, a placeholder).
 * Video files cannot be read from the page; the app looks those up from the link.
 */
export function readXPost(article: Element, pageUrl = "https://x.com/"): XPost | null {
  const own = (selector: string) =>
    Array.from(article.querySelectorAll(selector)).filter((element) => !quoteOf(element, article));

  const textBlock = own(X_SELECTORS.text)[0] ?? null;
  const anchors = own("a[href]");
  const link = findPermalink(anchors, textBlock, pageUrl);
  if (!link) return null;

  const hint: ImportHint = { handle: link.handle === "i" ? undefined : link.handle };

  const text = textBlock ? readText(textBlock).trim() : "";
  if (text) hint.text = text;

  // The name is the first link to the author's profile that has words in it (the first one is the picture).
  const profile = `/${link.handle}`.toLowerCase();
  for (const anchor of anchors) {
    const target = absoluteLink(anchor.getAttribute("href"), pageUrl);
    if (!target || new URL(target).pathname.toLowerCase() !== profile) continue;
    const name = readText(anchor.querySelector("[dir]") ?? anchor).trim();
    if (name && !name.startsWith("@")) {
      hint.author = name;
      break;
    }
  }

  const avatar = absoluteLink(own(X_SELECTORS.profileImage)[0]?.getAttribute("src"), pageUrl);
  if (isWebLink(avatar)) hint.avatarUrl = biggerXAvatar(avatar);

  // Photos: pictures from X's media server, or pictures that open the post's photo viewer;
  // minus the still frames of videos.
  const posters = Array.from(article.querySelectorAll("video"))
    .map((video) => video.getAttribute("poster") ?? "")
    .filter(Boolean);
  const photoLinks = (elements: Element[]) => {
    const found: string[] = [];
    for (const image of elements) {
      const src = absoluteLink(image.getAttribute("src"), pageUrl) ?? "";
      if (!isWebLink(src) || posters.some((poster) => sameXImage(poster, src))) continue;
      if (!isXPhotoUrl(src) && !opensPhotoViewer(image, article)) continue;
      if (!found.some((entry) => sameXImage(entry, src))) found.push(src);
    }
    return found;
  };
  const ownVideos = own("video");
  let shown = photoLinks(own("img[src]"));
  // A post without media of its own shows the photos of the post it quotes.
  if (!shown.length && !ownVideos.length) {
    shown = photoLinks(Array.from(article.querySelectorAll("img[src]")).filter((image) => quoteOf(image, article)));
  }

  const media: MediaRef[] = shown.map((src) => ({ kind: "image", url: bestXImageUrl(src) }));
  // Looping clips ("GIFs") are plain files with a normal link; real videos are streamed and have none.
  for (const video of ownVideos) {
    const src = video.getAttribute("src");
    if (isWebLink(src) && !media.some((entry) => entry.url === src)) media.push({ kind: "video", url: src });
  }
  if (media.length) hint.media = media;

  const poster = ownVideos[0]?.getAttribute("poster");
  const preview = shown[0] ?? (isWebLink(poster) ? poster : null) ?? (isWebLink(avatar) ? avatar : null);
  return { link, hint, preview };
}

/** The row of reply, repost and like buttons of a post, or null when there is none. */
export function findXActionRow(article: Element): Element | null {
  const groups = Array.from(article.querySelectorAll(X_SELECTORS.actionRow)).filter((group) => !quoteOf(group, article));
  // The action row closes the post; groups inside a video player are skipped.
  for (let index = groups.length - 1; index >= 0; index -= 1) {
    const group = groups[index];
    if (group.querySelector(X_SELECTORS.playerParts)) continue;
    if (group.querySelectorAll("button").length >= 3) return group;
  }
  return null;
}

/**
 * Where the save button goes in the action row: after the last button (Share).
 * The 2026 layout keeps bookmark and share together in one cell, and the button joins them;
 * the classic layout gives each button its own cell, and the button gets a new last cell.
 */
export function xButtonSlot(row: Element): Element {
  const buttons = row.querySelectorAll("button");
  const last = buttons[buttons.length - 1];
  if (!last) return row;
  let cell: Element = last;
  while (cell.parentElement && cell.parentElement !== row) cell = cell.parentElement;
  return cell !== last && cell.querySelectorAll("button").length >= 2 ? cell : row;
}

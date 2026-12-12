// Instagram: everything the extension knows about Instagram's pages lives in
// this file. Instagram's class names are scrambled and change often, and even
// its page structure differs between the feed, a post page and a profile, so
// nothing here depends on class names. The rules start from a picture or video
// element and look around it:
//  - which post it belongs to: the link around it (a profile grid), the
//    <article> around it (a feed), or the page address (a post's own page);
//  - what to save: the largest version the element offers.

import {
  absoluteLink,
  bestFromSrcset,
  isInstagramMediaUrl,
  isWebLink,
  parseInstagramPostLink,
  type InstagramPostLink,
} from "../../shared/links";
import type { ImportHint, MediaRef } from "../../shared/messages";

export const INSTAGRAM_SELECTORS = {
  /** A post in a feed. Post pages have none (December 2026). */
  post: "article",
  /** The slides of a post with several pictures. */
  carousel: "ul",
  media: "img, video",
  previewImage: 'meta[property="og:image"]',
  previewTitle: 'meta[property="og:title"]',
  previewUrl: 'meta[property="og:url"]',
};

export type InstagramPost = {
  link: InstagramPostLink;
  hint: ImportHint;
  preview: string | null;
};

/** The file behind a picture or video element, or null when it has none the app could fetch. */
export function instagramMediaOf(element: Element, pageUrl: string): MediaRef | null {
  if (element.tagName === "VIDEO") {
    const src = element.getAttribute("src") || element.querySelector("source[src]")?.getAttribute("src");
    const url = absoluteLink(src, pageUrl);
    // Streamed videos have a blob: address that only this page can read.
    return isWebLink(url) ? { kind: "video", url } : null;
  }
  if (element.tagName === "IMG") {
    const url = absoluteLink(bestFromSrcset(element.getAttribute("srcset"), element.getAttribute("src") ?? ""), pageUrl);
    return isWebLink(url) && isInstagramMediaUrl(url) ? { kind: "image", url } : null;
  }
  return null;
}

/** The post a picture or video belongs to, or null when it cannot be told. */
export function findInstagramPost(media: Element, pageUrl: string): InstagramPostLink | null {
  // A thumbnail in a grid is wrapped in the link to its post.
  const around = media.closest("a[href]");
  if (around) {
    const link = parseInstagramPostLink(around.getAttribute("href") ?? "", pageUrl);
    if (link) return link;
  }
  // A post in a feed links to itself (its date, "view all comments").
  const article = media.closest(INSTAGRAM_SELECTORS.post);
  if (article) {
    const links = Array.from(article.querySelectorAll("a[href]"))
      .map((anchor) => ({ anchor, link: parseInstagramPostLink(anchor.getAttribute("href") ?? "", pageUrl) }))
      .filter((entry): entry is { anchor: Element; link: InstagramPostLink } => entry.link !== null);
    const dated = links.find((entry) => entry.anchor.querySelector("time"));
    if (dated ?? links[0]) return (dated ?? links[0]).link;
  }
  // A post on its own page, or opened over a profile (which also changes the address).
  return parseInstagramPostLink(pageUrl);
}

/** "NASA on Instagram: "The first images are here"" → who posted it and what they wrote. */
export function parseInstagramTitle(title: string): { author?: string; text?: string } {
  const match = /^([\s\S]{1,120}?):\s*["“]([\s\S]*)["”]\s*$/.exec(title.trim());
  if (!match) return {};
  // "NASA on Instagram", "NASA en Instagram", "NASA auf Instagram"…
  const author = match[1].replace(/\s+\S+\s+Instagram$/i, "").trim();
  return { author: author || undefined, text: match[2].trim() || undefined };
}

/** The account name written next to a post in a feed: the first link to a profile whose words are that profile's name. */
function findHandle(article: Element, pageUrl: string): string | undefined {
  for (const anchor of Array.from(article.querySelectorAll("a[href]"))) {
    const target = absoluteLink(anchor.getAttribute("href"), pageUrl);
    const name = target ? /^\/([A-Za-z0-9._]{1,30})\/?$/.exec(new URL(target).pathname)?.[1] : undefined;
    if (name && (anchor.textContent ?? "").trim() === name) return name;
  }
  return undefined;
}

type ReadOptions = {
  pageUrl: string;
  /** The page, for its description tags. */
  page: ParentNode;
  /** Tells which elements are in view; other slides of a carousel wait off screen. */
  onScreen?: (element: Element) => boolean;
};

/**
 * What to send for the post that `media` (a picture or video element) belongs to:
 * the post link and the best picture links on screen, plus the video link when
 * the video has a normal address. Null when the element is not part of a post.
 */
export function readInstagramPost(media: Element, { pageUrl, page, onScreen = () => true }: ReadOptions): InstagramPost | null {
  const link = findInstagramPost(media, pageUrl);
  if (!link) return null;

  const items: MediaRef[] = [];
  const add = (element: Element) => {
    const ref = instagramMediaOf(element, pageUrl);
    if (ref && !items.some((entry) => entry.url === ref.url)) items.push(ref);
  };
  add(media);
  const carousel = media.closest(INSTAGRAM_SELECTORS.carousel);
  if (carousel) {
    for (const element of Array.from(carousel.querySelectorAll(INSTAGRAM_SELECTORS.media))) {
      if (element !== media && onScreen(element)) add(element);
    }
  }

  const hint: ImportHint = {};
  const article = media.closest(INSTAGRAM_SELECTORS.post);
  const handle = link.handle ?? (article ? findHandle(article, pageUrl) : undefined);
  if (handle) hint.handle = handle;

  // The page describes the post it was opened for. After moving around inside
  // Instagram the description is stale, so it is only used when it names this post.
  const describes = parseInstagramPostLink(page.querySelector(INSTAGRAM_SELECTORS.previewUrl)?.getAttribute("content") ?? "", pageUrl);
  let cover: string | null = null;
  if (describes?.shortcode === link.shortcode) {
    const details = parseInstagramTitle(page.querySelector(INSTAGRAM_SELECTORS.previewTitle)?.getAttribute("content") ?? "");
    if (details.author) hint.author = details.author;
    if (details.text) hint.text = details.text;
    const image = absoluteLink(page.querySelector(INSTAGRAM_SELECTORS.previewImage)?.getAttribute("content"), pageUrl);
    if (isWebLink(image)) cover = image;
  }
  // A streamed video has no file to point at; its cover picture is the fallback.
  if (!items.length && cover) items.push({ kind: "image", url: cover });
  if (items.length) hint.media = items;

  const poster = media.tagName === "VIDEO" ? absoluteLink(media.getAttribute("poster"), pageUrl) : null;
  const firstImage = items.find((entry) => entry.kind === "image")?.url ?? null;
  const shown = media.tagName === "IMG" ? absoluteLink(media.getAttribute("src"), pageUrl) : null;
  return { link, hint, preview: shown ?? poster ?? firstImage ?? cover };
}

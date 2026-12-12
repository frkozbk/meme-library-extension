// Which pages count as "a post or a video", so "Save this page" is offered there.
// One table: the right-click menu and the popup both read it.

import { parseInstagramPostLink, parseXPostLink, parseYoutubeLink } from "./links";

/**
 * x, instagram, youtube: the app has an importer for the link.
 * page: any other post or clip page; the extension saves the picture or clip the page shows.
 */
export type PostSite = "x" | "instagram" | "youtube" | "page";

type SiteRule = {
  name: string;
  /** Match patterns for the right-click menu (the browser's own pattern syntax). */
  menuPatterns: string[];
  /** The same pages as a test on host and path. */
  test(host: string, path: string): boolean;
  /** True when the app has an importer of its own for this site, so the link is sent instead of a file. */
  byLink?: boolean;
};

const hostIs = (host: string, ...names: string[]) => names.some((name) => host === name || host.endsWith(`.${name}`));

/** Post and clip pages on other sites. Add a site by adding a row. */
const OTHER_SITES: SiteRule[] = [
  {
    name: "TikTok",
    menuPatterns: ["*://*.tiktok.com/*/video/*"],
    test: (host, path) => hostIs(host, "tiktok.com") && /^\/@[^/]+\/video\/\d+/.test(path),
  },
  {
    name: "Reddit",
    menuPatterns: ["*://*.reddit.com/r/*/comments/*"],
    test: (host, path) => hostIs(host, "reddit.com") && /^\/r\/[^/]+\/comments\/[^/]+/.test(path),
  },
  {
    name: "Bluesky",
    menuPatterns: ["*://bsky.app/profile/*/post/*"],
    test: (host, path) => host === "bsky.app" && /^\/profile\/[^/]+\/post\/[^/]+/.test(path),
  },
  {
    name: "Threads",
    menuPatterns: ["*://*.threads.net/*/post/*", "*://*.threads.com/*/post/*"],
    test: (host, path) => hostIs(host, "threads.net", "threads.com") && /^\/@[^/]+\/post\/[^/]+/.test(path),
  },
  {
    name: "Imgur",
    menuPatterns: ["*://imgur.com/gallery/*", "*://imgur.com/a/*"],
    test: (host, path) => host === "imgur.com" && /^\/(gallery|a)\/[^/]+/.test(path),
  },
  {
    name: "Tenor",
    menuPatterns: ["*://tenor.com/view/*", "*://tenor.com/*/view/*"],
    test: (host, path) => host === "tenor.com" && /^\/([a-z-]{2,7}\/)?view\/[^/]+/i.test(path),
    byLink: true,
  },
  {
    name: "Giphy",
    menuPatterns: ["*://giphy.com/gifs/*", "*://giphy.com/clips/*"],
    test: (host, path) => host === "giphy.com" && /^\/(gifs|clips)\/[^/]+/.test(path),
    byLink: true,
  },
  {
    name: "9GAG",
    menuPatterns: ["*://9gag.com/gag/*"],
    test: (host, path) => host === "9gag.com" && /^\/gag\/[^/]+/.test(path),
  },
  {
    name: "Pinterest",
    menuPatterns: ["*://*.pinterest.com/pin/*"],
    test: (host, path) => hostIs(host, "pinterest.com") && /^\/pin\/[^/]+/.test(path),
  },
];

function otherSiteOf(href: string | null | undefined): SiteRule | null {
  if (!href) return null;
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  return OTHER_SITES.find((site) => site.test(host, url.pathname)) ?? null;
}

/** What kind of post page a link is, or null when it is an ordinary page. */
export function postSiteOf(href: string | null | undefined): PostSite | null {
  if (!href || !/^https?:\/\//i.test(href)) return null;
  if (parseXPostLink(href)) return "x";
  if (parseInstagramPostLink(href)) return "instagram";
  if (parseYoutubeLink(href)) return "youtube";
  return otherSiteOf(href) ? "page" : null;
}

/** True for pages of sites the app can read by itself (GIF sites): their link is sent, the app picks the best file. */
export function savedByLink(href: string): boolean {
  return otherSiteOf(href)?.byLink === true;
}

/** Match patterns of every post page, for the "Save this page" menu entry. */
export const POST_PAGE_PATTERNS: string[] = [
  "*://x.com/*/status/*",
  "*://*.x.com/*/status/*",
  "*://twitter.com/*/status/*",
  "*://*.twitter.com/*/status/*",
  "*://*.instagram.com/p/*",
  "*://*.instagram.com/reel/*",
  "*://*.instagram.com/reels/*",
  "*://*.instagram.com/tv/*",
  "*://*.instagram.com/*/p/*",
  "*://*.instagram.com/*/reel/*",
  "*://*.youtube.com/watch*",
  "*://*.youtube.com/shorts/*",
  "*://*.youtube.com/live/*",
  "*://youtu.be/*",
  ...OTHER_SITES.flatMap((site) => site.menuPatterns),
];

/** Sites that get their own save buttons, so the general hover button stays out of the way there. */
export function integratedSite(hostname: string): "x" | "instagram" | "youtube" | null {
  const host = hostname.toLowerCase().replace(/^(www|m|mobile)\./, "");
  if (host === "x.com" || host === "twitter.com") return "x";
  if (host === "instagram.com") return "instagram";
  if (host === "youtube.com" || host === "music.youtube.com") return "youtube";
  return null;
}

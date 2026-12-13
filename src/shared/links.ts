// Link handling. Pure functions, no browser APIs, so they are easy to test.

function toUrl(href: string, base?: string): URL | null {
  try {
    return new URL(href, base);
  } catch {
    return null;
  }
}

function bareHost(url: URL): string {
  return url.hostname.toLowerCase().replace(/^(www|m|mobile|old|new)\./, "");
}

/* ---------- The app's address ---------- */

const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|\[[0-9a-f:]+\]|[^./]+\.local)(:\d+)?(\/|$)/i;

/**
 * What a person typed as the app address, as an origin ("https://example.com").
 * A missing scheme is filled in: http for addresses on this computer or network, https otherwise.
 * Null when it is not a web address.
 */
export function normalizeAppUrl(raw: string): string | null {
  let text = raw.trim();
  if (!text) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `${LOCAL_HOST.test(text) ? "http" : "https"}://${text}`;
  const url = toUrl(text);
  if (!url || (url.protocol !== "http:" && url.protocol !== "https:")) return null;
  if (url.username || url.password) return null;
  // Browsers differ in what they accept as a host (Chromium lets spaces through), so the name is checked here.
  if (!/^(\[[0-9a-f:.]+\]|[a-z0-9]([a-z0-9.-]*[a-z0-9])?)$/i.test(url.hostname)) return null;
  return url.origin;
}

/**
 * Match patterns for the pages of the app the connect script may run on.
 * They carry no port: Firefox refuses ports in patterns, and without one both
 * browsers match every port, so the script itself checks the exact address.
 */
export function connectMatchPatterns(appUrl: string): string[] {
  const url = toUrl(appUrl);
  if (!url) return [];
  const root = `${url.protocol}//${url.hostname}`;
  return [`${root}/extension/connect*`, `${root}/app`];
}

/** True when `href` is exactly `path` on the app (same scheme, host and port). */
export function isAppPage(href: string, appUrl: string, path: string): boolean {
  const url = toUrl(href);
  const app = toUrl(appUrl);
  if (!url || !app || url.origin !== app.origin) return false;
  return url.pathname.replace(/\/+$/, "") === path;
}

/* ---------- X ---------- */

const X_HOSTS = new Set(["x.com", "twitter.com"]);

export type XPostLink = { handle: string; id: string; url: string };

/**
 * The post behind a link such as /NASA/status/123 or https://twitter.com/NASA/status/123/photo/1.
 * Null for anything that is not a post.
 */
export function parseXPostLink(href: string, base = "https://x.com/"): XPostLink | null {
  const url = toUrl(href, base);
  if (!url || !X_HOSTS.has(bareHost(url))) return null;
  const match = /^\/([A-Za-z0-9_]{1,20}|i\/web)\/status(?:es)?\/(\d{1,25})(?:\/|$)/.exec(url.pathname);
  if (!match) return null;
  const handle = match[1] === "i/web" ? "i" : match[1];
  return { handle, id: match[2], url: `https://x.com/${handle}/status/${match[2]}` };
}

/** True for a link to the post itself, not to one of its photos or its statistics. */
export function isXPostPermalink(href: string, base = "https://x.com/"): boolean {
  const url = toUrl(href, base);
  return Boolean(url && X_HOSTS.has(bareHost(url)) && /^\/[A-Za-z0-9_]{1,20}\/status\/\d+\/?$/.test(url.pathname));
}

/** True for a photo that belongs to a post (not an avatar, emoji, link preview or video still). */
export function isXPhotoUrl(src: string): boolean {
  const url = toUrl(src);
  return Boolean(url && url.hostname === "pbs.twimg.com" && url.pathname.startsWith("/media/"));
}

/** The same photo in its original size. */
export function bestXImageUrl(src: string): string {
  const url = toUrl(src);
  if (!url || url.hostname !== "pbs.twimg.com" || !url.pathname.startsWith("/media/")) return src;
  // Older links look like /media/ABC.jpg:small, newer ones like /media/ABC?format=jpg&name=small.
  const old = /^(\/media\/[^.:/]+)\.(jpg|jpeg|png|webp)(?::\w+)?$/.exec(url.pathname);
  if (old) {
    url.pathname = old[1];
    url.searchParams.set("format", old[2] === "jpeg" ? "jpg" : old[2]);
  }
  url.searchParams.set("name", "orig");
  return url.toString();
}

/** Two links to the same X picture, whatever size each asks for. */
export function sameXImage(a: string, b: string): boolean {
  const left = toUrl(a);
  const right = toUrl(b);
  if (!left || !right) return a === b;
  const key = (url: URL) => `${url.hostname}${url.pathname.replace(/\.(jpg|jpeg|png|webp)(?::\w+)?$/, "")}`;
  return key(left) === key(right);
}

/** A profile picture large enough to draw on a card (the page shows a 48 px one). */
export function biggerXAvatar(src: string): string {
  return src.replace(/_(normal|bigger|mini|x96|200x200)(\.\w+)(\?.*)?$/, "_400x400$2$3");
}

/* ---------- Instagram ---------- */

export type InstagramPostLink = { shortcode: string; kind: "p" | "reel" | "tv"; handle?: string; url: string };

const INSTAGRAM_RESERVED = new Set(["p", "reel", "reels", "tv", "explore", "accounts", "stories", "direct", "about", "legal", "developer"]);

/**
 * The post behind an Instagram link: /p/CODE/, /reel/CODE/, /reels/CODE/, /tv/CODE/,
 * also with the account in front (/nasa/p/CODE/) or a comment behind (/p/CODE/c/123/).
 */
export function parseInstagramPostLink(href: string, base = "https://www.instagram.com/"): InstagramPostLink | null {
  const url = toUrl(href, base);
  if (!url || bareHost(url) !== "instagram.com") return null;
  const parts = url.pathname.split("/").filter(Boolean);
  let handle: string | undefined;
  if (parts.length >= 3 && !INSTAGRAM_RESERVED.has(parts[0]) && INSTAGRAM_RESERVED.has(parts[1])) handle = parts.shift();
  const [section, shortcode] = parts;
  if (!shortcode || !/^[A-Za-z0-9_-]{5,}$/.test(shortcode)) return null;
  let kind: InstagramPostLink["kind"];
  if (section === "p") kind = "p";
  else if (section === "reel" || section === "reels") kind = "reel";
  else if (section === "tv") kind = "tv";
  else return null;
  // /reels/audio/123/ is a sound page, not a reel.
  if (section === "reels" && shortcode === "audio") return null;
  return { shortcode, kind, handle, url: `https://www.instagram.com/${kind}/${shortcode}/` };
}

/**
 * True for a picture on Instagram that can be a post's photo. Profile pictures
 * (served from a folder ending in "-19") and the site's own artwork are not.
 */
export function isInstagramMediaUrl(src: string): boolean {
  const url = toUrl(src);
  if (!url || (url.protocol !== "https:" && url.protocol !== "http:")) return false;
  if (/\/t\d+\.\d+-19\//.test(url.pathname)) return false;
  return !/\/rsrc\.php\//.test(url.pathname) && !/\.svg$/i.test(url.pathname);
}

/* ---------- YouTube ---------- */

const YOUTUBE_HOSTS = new Set(["youtube.com", "music.youtube.com", "youtube-nocookie.com"]);
const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

export type YoutubeVideo = { videoId: string; shorts: boolean };

export function parseYoutubeLink(href: string, base = "https://www.youtube.com/"): YoutubeVideo | null {
  const url = toUrl(href, base);
  if (!url) return null;
  const host = bareHost(url);
  const parts = url.pathname.split("/").filter(Boolean);
  let videoId: string | null = null;
  let shorts = false;
  if (host === "youtu.be") videoId = parts[0] ?? null;
  else if (!YOUTUBE_HOSTS.has(host)) return null;
  else if (parts[0] === "watch") videoId = url.searchParams.get("v");
  else if (parts[0] === "shorts" || parts[0] === "live" || parts[0] === "embed") {
    videoId = parts[1] ?? null;
    shorts = parts[0] === "shorts";
  }
  return videoId && YOUTUBE_ID.test(videoId) ? { videoId, shorts } : null;
}

/** Below this many seconds a video counts as "at the beginning". */
export const YOUTUBE_MIN_START = 3;

/** The link to save: with a start time when the video is not at the beginning. Shorts never get one. */
export function youtubeSaveLink(video: YoutubeVideo, seconds = 0): string {
  if (video.shorts) return `https://www.youtube.com/shorts/${video.videoId}`;
  const start = Number.isFinite(seconds) ? Math.floor(seconds) : 0;
  return `https://www.youtube.com/watch?v=${video.videoId}${start >= YOUTUBE_MIN_START ? `&t=${start}s` : ""}`;
}

export function youtubeThumbnail(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

/* ---------- Images in general ---------- */

export type SrcsetEntry = { url: string; width?: number; density?: number };

const isSpace = (char: string | undefined) => char === " " || char === "\t" || char === "\n" || char === "\f" || char === "\r";

/** One candidate's size words ("640w", "2x"), or null when browsers would throw the candidate away. */
function readDescriptors(descriptors: string[]): { width?: number; density?: number } | null {
  let width: number | undefined;
  let density: number | undefined;
  let height: number | undefined;
  for (const descriptor of descriptors) {
    const number = descriptor.slice(0, -1);
    const unit = descriptor.slice(-1);
    if (unit === "w" && /^\d+$/.test(number)) {
      if (width !== undefined || density !== undefined || Number(number) === 0) return null;
      width = Number(number);
    } else if (unit === "x" && /^-?(\d+(\.\d+)?|\.\d+)(e[+-]?\d+)?$/i.test(number)) {
      if (width !== undefined || density !== undefined || height !== undefined || Number(number) < 0) return null;
      density = Number(number);
    } else if (unit === "h" && /^\d+$/.test(number)) {
      // Heights are allowed next to a width and mean nothing yet.
      if (height !== undefined || density !== undefined || Number(number) === 0) return null;
      height = Number(number);
    } else return null;
  }
  if (height !== undefined && width === undefined) return null;
  return { width, density };
}

/**
 * Reads a srcset attribute the way browsers do (the steps are the HTML standard's "parse a srcset
 * attribute"). An address runs to the next white space and may contain commas; a candidate ends at a
 * comma that closes the address or follows its size ("a.jpg 640w,b.jpg 1280w" has two candidates).
 */
export function parseSrcset(srcset: string): SrcsetEntry[] {
  const entries: SrcsetEntry[] = [];
  let position = 0;
  for (;;) {
    while (position < srcset.length && (isSpace(srcset[position]) || srcset[position] === ",")) position += 1;
    if (position >= srcset.length) return entries;

    const start = position;
    while (position < srcset.length && !isSpace(srcset[position])) position += 1;
    let url = srcset.slice(start, position);

    const descriptors: string[] = [];
    if (url.endsWith(",")) {
      // The comma closed the candidate; it has no size.
      url = url.replace(/,+$/, "");
    } else {
      while (position < srcset.length && isSpace(srcset[position])) position += 1;
      let current = "";
      let state: "descriptor" | "parens" | "after" = "descriptor";
      for (;;) {
        const char = srcset[position];
        if (state === "descriptor") {
          if (char === undefined || char === ",") {
            if (char === ",") position += 1;
            if (current) descriptors.push(current);
            break;
          }
          if (isSpace(char)) {
            if (current) descriptors.push(current);
            current = "";
            state = "after";
          } else {
            current += char;
            if (char === "(") state = "parens";
          }
        } else if (state === "parens") {
          if (char === undefined) {
            descriptors.push(current);
            break;
          }
          current += char;
          if (char === ")") state = "descriptor";
        } else {
          if (char === undefined) break;
          if (!isSpace(char)) {
            state = "descriptor";
            continue;
          }
        }
        position += 1;
      }
    }

    const size = readDescriptors(descriptors);
    if (url && size) {
      const entry: SrcsetEntry = { url };
      if (size.width !== undefined) entry.width = size.width;
      if (size.density !== undefined) entry.density = size.density;
      entries.push(entry);
    }
  }
}

/** The largest picture a srcset offers, or `fallback` when it offers none. */
export function bestFromSrcset(srcset: string | null | undefined, fallback: string): string {
  if (!srcset) return fallback;
  let best: SrcsetEntry | null = null;
  for (const entry of parseSrcset(srcset)) {
    const size = entry.width ?? (entry.density ?? 1) * 1000;
    const bestSize = best ? (best.width ?? (best.density ?? 1) * 1000) : -1;
    if (size > bestSize) best = entry;
  }
  return best?.url ?? fallback;
}

/**
 * The links to try for a picture on a page, best first and without doubles:
 * the full-size file a thumbnail links to (when that link looks like a picture file; it can still lead
 * to a page about the picture, as on Wikipedia), then the largest size its srcset offers, and last the
 * picture exactly as the page is showing it, which is certain to exist.
 */
export function pictureLinks(picture: { shown: string; srcset?: string | null; linkHref?: string | null; pageUrl: string }): string[] {
  const { shown, pageUrl } = picture;
  const linked = picture.linkHref && isImageFileLink(picture.linkHref, pageUrl) ? absoluteLink(picture.linkHref, pageUrl) : null;
  const largest = absoluteLink(bestFromSrcset(picture.srcset, ""), pageUrl);
  const links: string[] = [];
  for (const link of [linked, largest, shown]) {
    if (link && !links.includes(link)) links.push(link);
  }
  return links;
}

const IMAGE_FILE = /\.(jpe?g|png|gif|webp|avif)$/i;
const VIDEO_FILE = /\.(mp4|webm)$/i;

/** True when a link points straight at an image file (thumbnails often link to the full picture). */
export function isImageFileLink(href: string, base?: string): boolean {
  const url = toUrl(href, base);
  return Boolean(url && /^https?:$/.test(url.protocol) && IMAGE_FILE.test(url.pathname));
}

export function isVideoFileLink(href: string, base?: string): boolean {
  const url = toUrl(href, base);
  return Boolean(url && /^https?:$/.test(url.protocol) && VIDEO_FILE.test(url.pathname));
}

/** True for links the app can be asked to fetch. */
export function isWebLink(href: string | null | undefined): href is string {
  return typeof href === "string" && /^https?:\/\//i.test(href);
}

/** An absolute link, or null when `href` is empty or not a link. */
export function absoluteLink(href: string | null | undefined, base: string): string | null {
  if (!href) return null;
  const url = toUrl(href, base);
  return url ? url.toString() : null;
}

/** A file name for an upload, taken from the link when it has one. */
export function fileNameFor(link: string, mime: string): string {
  const url = toUrl(link);
  // Only plain names are kept; anything with odd characters gets a neutral name.
  const last = url && /^https?:$/.test(url.protocol) ? (url.pathname.split("/").pop() ?? "") : "";
  if (/^[\w.-]{1,80}\.[A-Za-z0-9]{2,5}$/.test(last)) return last;
  const ext = /^(image|video)\/([a-z0-9]+)/i.exec(mime)?.[2]?.replace("jpeg", "jpg") ?? "bin";
  return `meme.${ext}`;
}

import { describe, expect, it } from "vitest";
import { integratedSite, POST_PAGE_PATTERNS, postSiteOf, savedByLink } from "./sites";

/** Turns one of the browser's match patterns into a test, the way the browser reads it. */
function matcher(pattern: string): (link: string) => boolean {
  const match = /^(\*|https?):\/\/(\*\.)?([^/*]+)(\/.*)$/.exec(pattern);
  if (!match) throw new Error(`not a match pattern: ${pattern}`);
  const [, scheme, wild, host, pathPattern] = match;
  const pathTest = new RegExp(`^${pathPattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);
  return (link) => {
    const url = new URL(link);
    if (scheme !== "*" && url.protocol !== `${scheme}:`) return false;
    if (!/^https?:$/.test(url.protocol)) return false;
    const hostOk = url.hostname === host || (Boolean(wild) && url.hostname.endsWith(`.${host}`));
    return hostOk && pathTest.test(url.pathname + url.search);
  };
}

const menuShows = (link: string) => POST_PAGE_PATTERNS.some((pattern) => matcher(pattern)(link));

const POSTS: [string, ReturnType<typeof postSiteOf>][] = [
  ["https://x.com/NASA/status/2130037478379663637", "x"],
  ["https://twitter.com/NASA/status/2130037478379663637/photo/1", "x"],
  ["https://www.instagram.com/p/DgqSvVqn29N/", "instagram"],
  ["https://www.instagram.com/nasa/reel/Dg0iHhQK_Q9/", "instagram"],
  ["https://www.instagram.com/reels/Dg0iHhQK_Q9/", "instagram"],
  ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "youtube"],
  ["https://www.youtube.com/shorts/iSc429t8yNo", "youtube"],
  ["https://youtu.be/dQw4w9WgXcQ", "youtube"],
  ["https://www.tiktok.com/@someone/video/7300000000000000000", "page"],
  ["https://www.reddit.com/r/memes/comments/1abcde/a_title/", "page"],
  ["https://old.reddit.com/r/memes/comments/1abcde/a_title/", "page"],
  ["https://bsky.app/profile/someone.bsky.social/post/3kabcdefgh2x", "page"],
  ["https://www.threads.net/@someone/post/Cxyz123", "page"],
  ["https://imgur.com/gallery/abc1234", "page"],
  ["https://tenor.com/view/cat-typing-gif-12345", "page"],
  ["https://giphy.com/gifs/cat-typing-abc123", "page"],
  ["https://9gag.com/gag/aBcD123", "page"],
  ["https://www.pinterest.com/pin/123456789/", "page"],
];

const ORDINARY = [
  "https://x.com/NASA",
  "https://x.com/home",
  "https://www.instagram.com/nasa/",
  "https://www.youtube.com/",
  "https://www.youtube.com/@jawed",
  "https://www.reddit.com/r/memes/",
  "https://bsky.app/profile/someone.bsky.social",
  "https://example.com/blog/post",
  "http://localhost:3000/app",
];

describe("pages that are a post or a video", () => {
  it.each(POSTS)("%s is one", (link, site) => {
    expect(postSiteOf(link)).toBe(site);
  });

  it.each(ORDINARY)("%s is not", (link) => {
    expect(postSiteOf(link)).toBeNull();
  });

  it("handles things that are not web pages", () => {
    for (const link of [undefined, null, "", "chrome://extensions", "about:blank", "file:///C:/meme.png", "not a link"]) {
      expect(postSiteOf(link)).toBeNull();
    }
  });

  it("offers the right-click entry on exactly those pages", () => {
    for (const [link] of POSTS) expect(menuShows(link), link).toBe(true);
    for (const link of ORDINARY) expect(menuShows(link), link).toBe(false);
  });
});

describe("sites the app reads by itself", () => {
  it("sends the link for GIF sites and the file for the rest", () => {
    expect(savedByLink("https://tenor.com/view/cat-typing-gif-12345")).toBe(true);
    expect(savedByLink("https://giphy.com/gifs/cat-typing-abc123")).toBe(true);
    expect(savedByLink("https://www.reddit.com/r/memes/comments/1abcde/a_title/")).toBe(false);
    expect(savedByLink("https://example.com/")).toBe(false);
    expect(savedByLink("not a link")).toBe(false);
  });
});

describe("sites with their own save buttons", () => {
  it("knows X, Instagram and YouTube under their different names", () => {
    expect(integratedSite("x.com")).toBe("x");
    expect(integratedSite("twitter.com")).toBe("x");
    expect(integratedSite("mobile.twitter.com")).toBe("x");
    expect(integratedSite("www.instagram.com")).toBe("instagram");
    expect(integratedSite("www.youtube.com")).toBe("youtube");
    expect(integratedSite("m.youtube.com")).toBe("youtube");
  });

  it("leaves every other site to the hover button", () => {
    for (const host of ["example.com", "notx.com", "x.com.evil.example", "youtube.example.com", "localhost"]) {
      expect(integratedSite(host), host).toBeNull();
    }
  });
});

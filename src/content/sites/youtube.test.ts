import { describe, expect, it } from "vitest";
import { loadFixture } from "../../../test/fixtures";
import { page } from "../../../test/mini-dom";
import { readPagePreview } from "./generic";
import { cleanYoutubeTitle, youtubeSaveFor, YOUTUBE_SELECTORS } from "./youtube";

describe("saving a YouTube video", () => {
  const doc = page(loadFixture("youtube-watch.html", { CLIP: "https://example.test/clip.mp4" }));
  const title = doc.querySelector(YOUTUBE_SELECTORS.titleText)?.textContent;
  const channel = doc.querySelector(YOUTUBE_SELECTORS.channel)?.textContent;

  it("finds the title block, the channel and the player in the page", () => {
    expect(doc.querySelectorAll(YOUTUBE_SELECTORS.watchTitle)).toHaveLength(1);
    expect(title).toBe("A test video title");
    expect(channel).toBe("Test Channel");
    expect(doc.querySelector(YOUTUBE_SELECTORS.video)?.getAttribute("class")).toContain("html5-main-video");
  });

  it("saves the plain link at the beginning, with title, channel and thumbnail", () => {
    expect(youtubeSaveFor({ href: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1", seconds: 1.4, title, channel })).toEqual({
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      hint: { title: "A test video title", author: "Test Channel" },
      preview: "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    });
  });

  it("adds the current time when the video is not at the beginning", () => {
    expect(youtubeSaveFor({ href: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", seconds: 83.9 })?.url).toBe(
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=83s",
    );
  });

  it("saves a Short as a Short, and nothing on pages without a video", () => {
    expect(youtubeSaveFor({ href: "https://www.youtube.com/shorts/iSc429t8yNo", seconds: 9 })?.url).toBe("https://www.youtube.com/shorts/iSc429t8yNo");
    expect(youtubeSaveFor({ href: "https://www.youtube.com/feed/subscriptions", seconds: 0 })).toBeNull();
  });

  it("tidies the title of the browser tab", () => {
    expect(cleanYoutubeTitle("(2) A test video title - YouTube")).toBe("A test video title");
    expect(cleanYoutubeTitle("(99+) Dash - in - title - YouTube")).toBe("Dash - in - title");
    expect(cleanYoutubeTitle("YouTube")).toBe("YouTube");
  });
});

describe("the preview a page offers", () => {
  const here = "https://clips.example/view/funny-cat-123";

  it("prefers a real video file over the picture", () => {
    const doc = page(`
      <head>
        <meta property="og:image" content="https://clips.example/funny-cat.png">
        <meta property="og:video" content="https://clips.example/funny-cat.mp4">
        <meta property="og:video:type" content="video/mp4">
      </head>`);
    expect(readPagePreview(doc, here)).toEqual({ kind: "video", url: "https://clips.example/funny-cat.mp4" });
  });

  it("takes the picture when the video is only an embedded player", () => {
    const doc = page(`
      <head>
        <meta property="og:video:url" content="https://player.example/embed/123">
        <meta property="og:video:type" content="text/html">
        <meta property="og:image" content="/static/funny-cat.jpg">
      </head>`);
    expect(readPagePreview(doc, here)).toEqual({ kind: "image", url: "https://clips.example/static/funny-cat.jpg" });
  });

  it("understands the tags X's link previews use, and gives up when there are none", () => {
    expect(readPagePreview(page(`<head><meta name="twitter:image" content="https://clips.example/t.jpg"></head>`), here)).toEqual({
      kind: "image",
      url: "https://clips.example/t.jpg",
    });
    expect(readPagePreview(page(`<head><title>Nothing here</title></head>`), here)).toBeNull();
    expect(readPagePreview(page(`<head><meta property="og:image" content="data:image/png;base64,AAAA"></head>`), here)).toBeNull();
  });
});

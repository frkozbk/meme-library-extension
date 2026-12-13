import { describe, expect, it } from "vitest";
import { loadFixture } from "../../../test/fixtures";
import { page } from "../../../test/mini-dom";
import { previewIsCurrent, readPagePreview } from "./generic";
import { cleanYoutubeTitle, findYoutubeVideo, youtubeSaveFor, YOUTUBE_SELECTORS } from "./youtube";

describe("saving a YouTube video", () => {
  const doc = page(loadFixture("youtube-watch.html", { CLIP: "https://example.test/clip.mp4" }));
  const title = doc.querySelector(YOUTUBE_SELECTORS.titleText)?.textContent;
  const channel = doc.querySelector(YOUTUBE_SELECTORS.channel)?.textContent;

  it("finds the title block and the channel in the page", () => {
    expect(doc.querySelectorAll(YOUTUBE_SELECTORS.watchTitle)).toHaveLength(1);
    expect(title).toBe("A test video title");
    expect(channel).toBe("Test Channel");
  });

  it("reads the time from the player being watched, not from the first video in the page", () => {
    const videos = Array.from(doc.querySelectorAll("video"));
    expect(videos).toHaveLength(2);
    const [preview, main] = videos;
    expect(preview.closest("#inline-preview-player")).not.toBeNull();
    expect(main.closest("#movie_player")).not.toBeNull();
    // The preview player is hidden, the main one fills the page.
    const hiddenPreview = (video: Element) => (video === main ? 880 * 495 : 0);
    expect(findYoutubeVideo(doc, false, hiddenPreview)).toBe(main);
    // Even while the preview player shows something larger, the page's own player is the one that counts.
    expect(findYoutubeVideo(doc, false, (video) => (video === main ? 100 : 5000))).toBe(main);
    // An advertisement in another player says nothing about this one.
    expect(main.closest(YOUTUBE_SELECTORS.adPlaying)).toBeNull();
    expect(preview.closest(YOUTUBE_SELECTORS.adPlaying)).not.toBeNull();
  });

  it("falls back to the largest video on screen when the page's own player is not there", () => {
    const [preview, main] = Array.from(doc.querySelectorAll("video"));
    // A Short has its own player; this page has none, so the largest visible video is taken.
    expect(findYoutubeVideo(doc, true, (video) => (video === main ? 880 * 495 : 0))).toBe(main);
    expect(findYoutubeVideo(doc, true, (video) => (video === preview ? 10 : 0))).toBe(preview);
    expect(findYoutubeVideo(doc, false, () => 0)).toBeNull();
    const shorts = page(`<div id="shorts-player"><video class="short"></video></div><div id="movie_player"><video class="old"></video></div>`);
    expect(findYoutubeVideo(shorts, true, () => 100)?.getAttribute("class")).toBe("short");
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

describe("a preview left over from an earlier page", () => {
  const first = "https://clips.example/view/funny-cat-123";
  const second = "https://clips.example/view/grumpy-dog-456";
  const bare = page(`<head><meta property="og:image" content="https://clips.example/funny-cat.png"></head>`);

  it("is trusted on the page the browser loaded", () => {
    expect(previewIsCurrent(bare, first, first)).toBe(true);
    // The same page with another ending: a slash, a question-mark part, a hash, "www.".
    expect(previewIsCurrent(bare, `${first}/?utm_source=share#comments`, first)).toBe(true);
    expect(previewIsCurrent(bare, "https://www.clips.example/view/funny-cat-123", first)).toBe(true);
  });

  it("is not used after the site swapped in another page without loading it", () => {
    // The address moved on, the tags still describe the page that was loaded.
    expect(previewIsCurrent(bare, second, first)).toBe(false);
    const stale = page(`
      <head>
        <meta property="og:url" content="https://clips.example/view/funny-cat-123">
        <meta property="og:image" content="https://clips.example/funny-cat.png">
      </head>`);
    expect(previewIsCurrent(stale, second, first)).toBe(false);
  });

  it("is used again when the page says the tags are about the address it now shows", () => {
    const updated = page(`
      <head>
        <meta property="og:url" content="https://clips.example/view/grumpy-dog-456/">
        <meta property="og:image" content="https://clips.example/grumpy-dog.png">
      </head>`);
    expect(previewIsCurrent(updated, second, first)).toBe(true);
    const canonical = page(`<head><link rel="canonical" href="/view/grumpy-dog-456"><meta property="og:image" content="/grumpy-dog.png"></head>`);
    expect(previewIsCurrent(canonical, second, first)).toBe(true);
    // When it is not known where the page was loaded from, only the page's own word counts.
    expect(previewIsCurrent(canonical, second, null)).toBe(true);
    expect(previewIsCurrent(bare, second, null)).toBe(false);
  });
});

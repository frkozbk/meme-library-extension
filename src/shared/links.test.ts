import { describe, expect, it } from "vitest";
import {
  bestFromSrcset,
  bestXImageUrl,
  biggerXAvatar,
  connectMatchPatterns,
  fileNameFor,
  isAppPage,
  isImageFileLink,
  isInstagramMediaUrl,
  isXPhotoUrl,
  isXPostPermalink,
  normalizeAppUrl,
  parseInstagramPostLink,
  parseSrcset,
  parseXPostLink,
  parseYoutubeLink,
  pictureLinks,
  sameXImage,
  youtubeSaveLink,
} from "./links";

describe("the app address", () => {
  it("accepts what people type and keeps only the origin", () => {
    expect(normalizeAppUrl("http://localhost:3000")).toBe("http://localhost:3000");
    expect(normalizeAppUrl("  https://memes.example.com/app/  ")).toBe("https://memes.example.com");
    expect(normalizeAppUrl("memes.example.com")).toBe("https://memes.example.com");
    expect(normalizeAppUrl("localhost:3400")).toBe("http://localhost:3400");
    expect(normalizeAppUrl("192.168.1.20:3000/app")).toBe("http://192.168.1.20:3000");
  });

  it("refuses things that are not web addresses", () => {
    for (const bad of ["", "   ", "ftp://example.com", "javascript:alert(1)", "https://user:pass@example.com", "http://", "not an address!", "https://exa%20mple.com", "https://-.com"]) {
      expect(normalizeAppUrl(bad), bad).toBeNull();
    }
  });

  it("names the connect page and the library page, without a port", () => {
    expect(connectMatchPatterns("http://localhost:3400")).toEqual(["http://localhost/extension/connect*", "http://localhost/app"]);
    expect(connectMatchPatterns("https://memes.example.com")).toEqual([
      "https://memes.example.com/extension/connect*",
      "https://memes.example.com/app",
    ]);
  });

  it("checks the exact address of an app page, port included", () => {
    const app = "http://localhost:3400";
    expect(isAppPage("http://localhost:3400/extension/connect", app, "/extension/connect")).toBe(true);
    expect(isAppPage("http://localhost:3400/extension/connect/?x=1#y", app, "/extension/connect")).toBe(true);
    // Same host, another port: a different program on the same computer.
    expect(isAppPage("http://localhost:9999/extension/connect", app, "/extension/connect")).toBe(false);
    expect(isAppPage("https://localhost:3400/extension/connect", app, "/extension/connect")).toBe(false);
    expect(isAppPage("http://localhost:3400/extension/connect/evil", app, "/extension/connect")).toBe(false);
    expect(isAppPage("http://localhost:3400.evil.example/extension/connect", app, "/extension/connect")).toBe(false);
    expect(isAppPage("not a link", app, "/extension/connect")).toBe(false);
  });
});

describe("X links", () => {
  it("reads a post link in all its shapes", () => {
    const expected = { handle: "NASA", id: "2130037478379663637", url: "https://x.com/NASA/status/2130037478379663637" };
    expect(parseXPostLink("/NASA/status/2130037478379663637")).toEqual(expected);
    expect(parseXPostLink("https://x.com/NASA/status/2130037478379663637/photo/2")).toEqual(expected);
    expect(parseXPostLink("https://twitter.com/NASA/status/2130037478379663637?s=20")).toEqual(expected);
    expect(parseXPostLink("https://mobile.twitter.com/NASA/status/2130037478379663637/analytics")).toEqual(expected);
    expect(parseXPostLink("https://x.com/i/web/status/20")).toEqual({ handle: "i", id: "20", url: "https://x.com/i/status/20" });
  });

  it("ignores links that are not posts", () => {
    for (const link of ["/NASA", "/NASA/followers", "/i/broadcasts/2brajgZlOKRMka", "/hashtag/monday", "https://example.com/NASA/status/1", "/NASA/status/abc"]) {
      expect(parseXPostLink(link), link).toBeNull();
    }
  });

  it("tells the post's own link from links to its photos and numbers", () => {
    expect(isXPostPermalink("/NASA/status/123")).toBe(true);
    expect(isXPostPermalink("https://x.com/NASA/status/123/")).toBe(true);
    expect(isXPostPermalink("/NASA/status/123/photo/1")).toBe(false);
    expect(isXPostPermalink("/NASA/status/123/analytics")).toBe(false);
    expect(isXPostPermalink("/NASA/status/123/media_tags")).toBe(false);
  });

  it("knows photos from other pictures", () => {
    expect(isXPhotoUrl("https://pbs.twimg.com/media/HY9oPZjW8AA6ZJJ?format=jpg&name=small")).toBe(true);
    expect(isXPhotoUrl("https://pbs.twimg.com/profile_images/1321163587679784960/0ZxKlEKB_normal.jpg")).toBe(false);
    expect(isXPhotoUrl("https://pbs.twimg.com/amplify_video_thumb/2131794209266892800/img/MD8ZDUS4P9rnMNMU?format=jpg")).toBe(false);
    expect(isXPhotoUrl("https://pbs.twimg.com/tweet_video_thumb/HZSSEogXkAAPfP3?format=jpg&name=large")).toBe(false);
    expect(isXPhotoUrl("https://pbs.twimg.com/card_img/123/abc?format=jpg&name=small")).toBe(false);
    expect(isXPhotoUrl("https://abs-0.twimg.com/emoji/v2/svg/1f602.svg")).toBe(false);
  });

  it("asks for the original size of a photo", () => {
    expect(bestXImageUrl("https://pbs.twimg.com/media/HY9oPZjW8AA6ZJJ?format=jpg&name=small")).toBe(
      "https://pbs.twimg.com/media/HY9oPZjW8AA6ZJJ?format=jpg&name=orig",
    );
    expect(bestXImageUrl("https://pbs.twimg.com/media/HY9oPZjW8AA6ZJJ?format=png&name=900x900")).toBe(
      "https://pbs.twimg.com/media/HY9oPZjW8AA6ZJJ?format=png&name=orig",
    );
    // The older link shape.
    expect(bestXImageUrl("https://pbs.twimg.com/media/ABC123.jpg:small")).toBe("https://pbs.twimg.com/media/ABC123?format=jpg&name=orig");
    expect(bestXImageUrl("https://pbs.twimg.com/media/ABC123.png")).toBe("https://pbs.twimg.com/media/ABC123?format=png&name=orig");
    // Anything else is left alone.
    expect(bestXImageUrl("https://example.com/cat.jpg")).toBe("https://example.com/cat.jpg");
    expect(bestXImageUrl("https://pbs.twimg.com/profile_images/1/a_normal.jpg")).toBe("https://pbs.twimg.com/profile_images/1/a_normal.jpg");
  });

  it("sees the same picture behind different sizes", () => {
    expect(
      sameXImage("https://pbs.twimg.com/media/HZSIOCQX0AAJHBs?format=jpg&name=medium", "https://pbs.twimg.com/media/HZSIOCQX0AAJHBs?format=jpg&name=orig"),
    ).toBe(true);
    expect(sameXImage("https://pbs.twimg.com/media/HXBS_RyWMAAE_VR.jpg", "https://pbs.twimg.com/media/HXBS_RyWMAAE_VR?format=jpg&name=small")).toBe(true);
    expect(sameXImage("https://pbs.twimg.com/media/AAA?format=jpg", "https://pbs.twimg.com/media/BBB?format=jpg")).toBe(false);
  });

  it("asks for a larger profile picture", () => {
    expect(biggerXAvatar("https://pbs.twimg.com/profile_images/1/abc_normal.jpg")).toBe("https://pbs.twimg.com/profile_images/1/abc_400x400.jpg");
    expect(biggerXAvatar("https://pbs.twimg.com/profile_images/1/abc_bigger.png")).toBe("https://pbs.twimg.com/profile_images/1/abc_400x400.png");
    expect(biggerXAvatar("https://pbs.twimg.com/profile_images/1/abc_400x400.jpg")).toBe("https://pbs.twimg.com/profile_images/1/abc_400x400.jpg");
    expect(biggerXAvatar("https://example.com/normal.jpg")).toBe("https://example.com/normal.jpg");
  });
});

describe("Instagram links", () => {
  it("reads post and reel links, with or without the account in front", () => {
    expect(parseInstagramPostLink("/p/DgqSvVqn29N/")).toEqual({ shortcode: "DgqSvVqn29N", kind: "p", handle: undefined, url: "https://www.instagram.com/p/DgqSvVqn29N/" });
    expect(parseInstagramPostLink("https://www.instagram.com/nasa/p/DgqSvVqn29N/?img_index=2")).toEqual({
      shortcode: "DgqSvVqn29N",
      kind: "p",
      handle: "nasa",
      url: "https://www.instagram.com/p/DgqSvVqn29N/",
    });
    expect(parseInstagramPostLink("/nasa/reel/Dg0iHhQK_Q9/")?.url).toBe("https://www.instagram.com/reel/Dg0iHhQK_Q9/");
    expect(parseInstagramPostLink("https://instagram.com/reels/Dg0iHhQK_Q9/")?.kind).toBe("reel");
    expect(parseInstagramPostLink("/tv/B8xyzABCDE/")?.url).toBe("https://www.instagram.com/tv/B8xyzABCDE/");
    // A comment's link still names its post.
    expect(parseInstagramPostLink("/p/DgqSvVqn29N/c/17910340056600270/")?.shortcode).toBe("DgqSvVqn29N");
  });

  it("ignores everything else on Instagram", () => {
    for (const link of ["/nasa/", "/", "/explore/tags/monday/", "/reels/", "/reels/audio/29081660021536145/", "/stories/highlights/18418674406093901/", "/accounts/login/", "https://example.com/p/DgqSvVqn29N/"]) {
      expect(parseInstagramPostLink(link), link).toBeNull();
    }
  });

  it("tells post pictures from profile pictures and the site's own artwork", () => {
    expect(isInstagramMediaUrl("https://instagram.fist4-1.fna.fbcdn.net/v/t51.82787-15/946301959_18676285936049152_n.jpg?stp=dst-jpg_e35")).toBe(true);
    expect(isInstagramMediaUrl("https://scontent.cdninstagram.com/v/t51.2885-15/feed1.jpg")).toBe(true);
    expect(isInstagramMediaUrl("https://scontent.cdninstagram.com/v/t51.2885-19/29090066_159271188110124_n.jpg?stp=dst-jpg_s150x150")).toBe(false);
    expect(isInstagramMediaUrl("https://scontent.cdninstagram.com/v/t51.82787-19/716190380_n.jpg")).toBe(false);
    expect(isInstagramMediaUrl("https://static.cdninstagram.com/rsrc.php/v4/yB/r/sprite.png")).toBe(false);
    expect(isInstagramMediaUrl("data:image/png;base64,AAAA")).toBe(false);
  });
});

describe("YouTube links", () => {
  it("finds the video in every kind of YouTube link", () => {
    expect(parseYoutubeLink("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL123")).toEqual({ videoId: "dQw4w9WgXcQ", shorts: false });
    expect(parseYoutubeLink("https://m.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({ videoId: "dQw4w9WgXcQ", shorts: false });
    expect(parseYoutubeLink("https://youtu.be/dQw4w9WgXcQ?t=43")).toEqual({ videoId: "dQw4w9WgXcQ", shorts: false });
    expect(parseYoutubeLink("https://www.youtube.com/shorts/iSc429t8yNo")).toEqual({ videoId: "iSc429t8yNo", shorts: true });
    expect(parseYoutubeLink("https://www.youtube.com/live/dQw4w9WgXcQ")).toEqual({ videoId: "dQw4w9WgXcQ", shorts: false });
    expect(parseYoutubeLink("https://music.youtube.com/watch?v=dQw4w9WgXcQ")?.videoId).toBe("dQw4w9WgXcQ");
  });

  it("ignores YouTube pages that are not a video", () => {
    for (const link of ["https://www.youtube.com/", "https://www.youtube.com/@jawed", "https://www.youtube.com/watch", "https://www.youtube.com/watch?v=short", "https://www.youtube.com/results?search_query=cats", "https://example.com/watch?v=dQw4w9WgXcQ"]) {
      expect(parseYoutubeLink(link), link).toBeNull();
    }
  });

  it("adds the current time only when the video is not at the beginning", () => {
    const video = { videoId: "dQw4w9WgXcQ", shorts: false };
    expect(youtubeSaveLink(video, 0)).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(youtubeSaveLink(video, 2.9)).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(youtubeSaveLink(video, 43.7)).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=43s");
    expect(youtubeSaveLink(video, Number.NaN)).toBe("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    // Shorts loop, so a start time means nothing there.
    expect(youtubeSaveLink({ videoId: "iSc429t8yNo", shorts: true }, 12)).toBe("https://www.youtube.com/shorts/iSc429t8yNo");
  });
});

describe("pictures in general", () => {
  it("reads a srcset, including links that contain commas", () => {
    expect(parseSrcset("a.jpg 640w, b.jpg 1080w")).toEqual([
      { url: "a.jpg", width: 640 },
      { url: "b.jpg", width: 1080 },
    ]);
    expect(parseSrcset("small.png, large.png 2x")).toEqual([{ url: "small.png" }, { url: "large.png", density: 2 }]);
    expect(parseSrcset("https://cdn.example/x.jpg?crop=1,2,3&w=640 640w, https://cdn.example/x.jpg?crop=1,2,3&w=1280 1280w")).toEqual([
      { url: "https://cdn.example/x.jpg?crop=1,2,3&w=640", width: 640 },
      { url: "https://cdn.example/x.jpg?crop=1,2,3&w=1280", width: 1280 },
    ]);
    expect(parseSrcset("")).toEqual([]);
    expect(parseSrcset("  ,  ")).toEqual([]);
  });

  it("reads a srcset with no space after the commas, as many sites write it", () => {
    expect(parseSrcset("a.jpg 640w,b.jpg 1280w")).toEqual([
      { url: "a.jpg", width: 640 },
      { url: "b.jpg", width: 1280 },
    ]);
    // Instagram and many image services write their lists like this.
    const instagram =
      "https://scontent.cdninstagram.com/v/t51.2885-15/1.jpg?stp=dst-jpg_e35_p640x640&_nc_cat=1 640w,https://scontent.cdninstagram.com/v/t51.2885-15/1.jpg?stp=dst-jpg_e35_p750x750&_nc_cat=1 750w,https://scontent.cdninstagram.com/v/t51.2885-15/1.jpg?stp=dst-jpg_e35_p1080x1080&_nc_cat=1 1080w";
    expect(parseSrcset(instagram).map((entry) => entry.width)).toEqual([640, 750, 1080]);
    expect(bestFromSrcset(instagram, "shown.jpg")).toBe("https://scontent.cdninstagram.com/v/t51.2885-15/1.jpg?stp=dst-jpg_e35_p1080x1080&_nc_cat=1");
    expect(parseSrcset("one.png 1x,two.png 2x,three.png 3x")).toEqual([
      { url: "one.png", density: 1 },
      { url: "two.png", density: 2 },
      { url: "three.png", density: 3 },
    ]);
    // Addresses with commas inside them, and no space after the comma that separates the candidates.
    expect(parseSrcset("https://img.example/c_fill,w_400,h_300/cat.jpg 400w,https://img.example/c_fill,w_800,h_600/cat.jpg 800w")).toEqual([
      { url: "https://img.example/c_fill,w_400,h_300/cat.jpg", width: 400 },
      { url: "https://img.example/c_fill,w_800,h_600/cat.jpg", width: 800 },
    ]);
  });

  it("reads the odd forms the standard allows", () => {
    // A trailing comma, line breaks and tabs between candidates.
    expect(parseSrcset("a.jpg 1x, b.jpg 2x,")).toEqual([
      { url: "a.jpg", density: 1 },
      { url: "b.jpg", density: 2 },
    ]);
    expect(parseSrcset("\n  a.jpg 320w,\n\tb.jpg 640w\n")).toEqual([
      { url: "a.jpg", width: 320 },
      { url: "b.jpg", width: 640 },
    ]);
    // A comma right after an address closes the candidate; without white space the commas belong to the address.
    expect(parseSrcset("a.jpg, b.jpg 1.5x")).toEqual([{ url: "a.jpg" }, { url: "b.jpg", density: 1.5 }]);
    expect(parseSrcset("a.jpg,b.jpg 2x")).toEqual([{ url: "a.jpg,b.jpg", density: 2 }]);
    // Data links carry a comma of their own.
    expect(parseSrcset("data:image/png;base64,AAAA 1x, big.png 2x")).toEqual([
      { url: "data:image/png;base64,AAAA", density: 1 },
      { url: "big.png", density: 2 },
    ]);
    // A height may stand next to a width.
    expect(parseSrcset("a.jpg 640w 480h, b.jpg 1280w 960h")).toEqual([
      { url: "a.jpg", width: 640 },
      { url: "b.jpg", width: 1280 },
    ]);
    // Candidates browsers throw away: a size that is no size, two sizes at once, a width of nothing.
    expect(parseSrcset("a.jpg big, b.jpg 2x, c.jpg 100w 2x, d.jpg 0w")).toEqual([{ url: "b.jpg", density: 2 }]);
  });

  it("picks the largest picture a srcset offers", () => {
    expect(bestFromSrcset("a.jpg 640w, c.jpg 1080w, b.jpg 750w", "fallback.jpg")).toBe("c.jpg");
    expect(bestFromSrcset("a.jpg 640w,c.jpg 1080w,b.jpg 750w", "fallback.jpg")).toBe("c.jpg");
    expect(bestFromSrcset("one.png 1x, three.png 3x, two.png 2x", "fallback.png")).toBe("three.png");
    expect(bestFromSrcset("", "fallback.jpg")).toBe("fallback.jpg");
    expect(bestFromSrcset(null, "fallback.jpg")).toBe("fallback.jpg");
    expect(bestFromSrcset("nonsense wide", "fallback.jpg")).toBe("fallback.jpg");
  });

  it("lists the links to try for a picture, ending with the picture as the page shows it", () => {
    const pageUrl = "https://example.com/gallery/";
    // The largest size first, then what is on screen.
    expect(pictureLinks({ shown: "https://example.com/img/cat-640.jpg", srcset: "/img/cat-640.jpg 640w,/img/cat-1280.jpg 1280w", pageUrl })).toEqual([
      "https://example.com/img/cat-1280.jpg",
      "https://example.com/img/cat-640.jpg",
    ]);
    // A thumbnail that links to a picture file: that file, then the largest size, then what is on screen.
    expect(
      pictureLinks({ shown: "https://example.com/img/cat-640.jpg", srcset: "/img/cat-640.jpg 1x, /img/cat-1280.jpg 2x", linkHref: "/full/cat.png", pageUrl }),
    ).toEqual(["https://example.com/full/cat.png", "https://example.com/img/cat-1280.jpg", "https://example.com/img/cat-640.jpg"]);
    // Nothing is listed twice, and a link to a page is not taken for a picture.
    expect(pictureLinks({ shown: "https://example.com/img/cat.jpg", srcset: "/img/cat.jpg 1x", linkHref: "/post/123", pageUrl })).toEqual([
      "https://example.com/img/cat.jpg",
    ]);
    expect(pictureLinks({ shown: "https://example.com/img/cat.jpg", pageUrl })).toEqual(["https://example.com/img/cat.jpg"]);
  });

  it("recognises links that point straight at a picture", () => {
    expect(isImageFileLink("https://example.com/full/cat.JPG?download=1")).toBe(true);
    expect(isImageFileLink("/files/meme.webp", "https://example.com/page")).toBe(true);
    expect(isImageFileLink("https://example.com/post/123")).toBe(false);
    expect(isImageFileLink("javascript:void(0)")).toBe(false);
  });

  it("gives an upload a sensible file name", () => {
    expect(fileNameFor("https://example.com/a/funny-cat.png?x=1", "image/png")).toBe("funny-cat.png");
    expect(fileNameFor("https://example.com/media/ABC?format=jpg", "image/jpeg")).toBe("meme.jpg");
    expect(fileNameFor("blob:https://example.com/1234", "video/mp4")).toBe("meme.mp4");
    expect(fileNameFor("https://example.com/%E2%82%AC.png", "image/png")).toBe("meme.png");
    expect(fileNameFor("data:image/gif;base64,AAAA", "")).toBe("meme.bin");
  });
});

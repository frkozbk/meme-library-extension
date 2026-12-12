import { describe, expect, it } from "vitest";
import { loadFixture } from "../../../test/fixtures";
import { page } from "../../../test/mini-dom";
import { findInstagramPost, instagramMediaOf, parseInstagramTitle, readInstagramPost } from "./instagram";

// The fixtures mirror Instagram's markup (see the notes at the top of each file).
// Real pages can differ; extension/scripts/check-live-sites.mjs looks at the real site.

const CDN = "https://instagram.fist4-1.fna.fbcdn.net/v/t51.82787-15";
const POST_VALUES = {
  COVER: `${CDN}/946301959_cover_n.jpg?stp=dst-jpg_e35`,
  PHOTO_1: `${CDN}/946301959_one_n.jpg?stp=dst-jpg_e35_tt6`,
  PHOTO_2: `${CDN}/948791045_two_n.jpg?stp=dst-jpg_e35_tt6`,
  PHOTO_3: `${CDN}/900000001_three_n.jpg?stp=c0.180.1440.1440a_dst-jpg_e35_s640x640`,
  PHOTO_4: `${CDN}/900000002_four_n.jpg?stp=c0.180.1440.1440a_dst-jpg_e35_s640x640`,
};
const POST_URL = "https://www.instagram.com/memetester/p/MLfake00001/";

describe("a post on its own page", () => {
  const doc = page(loadFixture("instagram-post.html", POST_VALUES));
  const slides = Array.from(doc.querySelectorAll("li img"));
  const read = (media: Element, onScreen?: (element: Element) => boolean) => readInstagramPost(media, { pageUrl: POST_URL, page: doc, onScreen });

  it("takes the post from the address, since the page has no element that marks it", () => {
    expect(findInstagramPost(slides[0], POST_URL)).toEqual({
      shortcode: "MLfake00001",
      kind: "p",
      handle: "memetester",
      url: "https://www.instagram.com/p/MLfake00001/",
    });
  });

  it("sends the picture under the pointer first, then the other slides in view", () => {
    const post = read(slides[0]);
    expect(post?.link.url).toBe("https://www.instagram.com/p/MLfake00001/");
    expect(post?.hint).toEqual({
      handle: "memetester",
      author: "Meme Tester",
      text: "Monday again. Scroll for the second one.",
      media: [
        { kind: "image", url: POST_VALUES.PHOTO_1 },
        { kind: "image", url: POST_VALUES.PHOTO_2 },
      ],
    });
    expect(post?.preview).toBe(POST_VALUES.PHOTO_1);
  });

  it("leaves out slides that wait off screen", () => {
    const post = read(slides[1], (element) => element === slides[1]);
    expect(post?.hint.media).toEqual([{ kind: "image", url: POST_VALUES.PHOTO_2 }]);
  });

  it("takes a thumbnail in the grid below as the post it links to, without this page's description", () => {
    const [first, second] = Array.from(doc.querySelectorAll(".grid img"));
    const post = read(first);
    expect(post?.link).toEqual({ shortcode: "MLfake00002", kind: "p", handle: "memetester", url: "https://www.instagram.com/p/MLfake00002/" });
    expect(post?.hint).toEqual({ handle: "memetester", media: [{ kind: "image", url: POST_VALUES.PHOTO_3 }] });
    expect(read(second)?.link.url).toBe("https://www.instagram.com/reel/MLfake00003/");
  });

  it("does not take profile pictures for post media", () => {
    for (const avatar of Array.from(doc.querySelectorAll(".side img"))) {
      expect(instagramMediaOf(avatar, POST_URL)).toBeNull();
    }
  });

  it("ignores the description once the address has moved on to another post", () => {
    const elsewhere = "https://www.instagram.com/memetester/p/ZZZother99/";
    const post = readInstagramPost(slides[0], { pageUrl: elsewhere, page: doc });
    expect(post?.link.shortcode).toBe("ZZZother99");
    expect(post?.hint.text).toBeUndefined();
    expect(post?.hint.author).toBeUndefined();
  });
});

describe("the feed and a reel page", () => {
  const doc = page(loadFixture("instagram-feed.html"));
  const [photoPost, videoPost] = Array.from(doc.querySelectorAll("article"));
  const feed = "https://www.instagram.com/";

  it("finds a feed post by the link on its date and picks the largest picture", () => {
    const post = readInstagramPost(photoPost.querySelector("img.photo")!, { pageUrl: feed, page: doc });
    expect(post?.link).toEqual({ shortcode: "MLfake00004", kind: "p", handle: undefined, url: "https://www.instagram.com/p/MLfake00004/" });
    expect(post?.hint).toEqual({
      handle: "memetester",
      media: [{ kind: "image", url: "https://scontent.cdninstagram.com/v/t51.2885-15/feed1.jpg?stp=dst-jpg_e35_p1080x1080&_nc_cat=1" }],
    });
    // The box shows what is already on screen.
    expect(post?.preview).toBe("https://scontent.cdninstagram.com/v/t51.2885-15/feed1.jpg?stp=dst-jpg_e35_p640x640&_nc_cat=1");
  });

  it("sends the video link when the video has a normal address", () => {
    const post = readInstagramPost(videoPost.querySelector("video")!, { pageUrl: feed, page: doc });
    expect(post?.link.url).toBe("https://www.instagram.com/reel/MLfake00005/");
    expect(post?.hint).toEqual({
      handle: "otheraccount",
      media: [{ kind: "video", url: "https://scontent.cdninstagram.com/o1/v/t16/f2/m86/reel2.mp4?_nc_cat=100" }],
    });
    expect(post?.preview).toBe("https://scontent.cdninstagram.com/v/t51.71878-15/reel2_cover.jpg");
  });

  it("sends the cover picture for a streamed reel, which has no file to point at", () => {
    const reel = doc.querySelector("#reel-page video")!;
    const post = readInstagramPost(reel, { pageUrl: "https://www.instagram.com/memetester/reel/MLfake00003/", page: doc });
    expect(instagramMediaOf(reel, feed)).toBeNull();
    expect(post?.link.url).toBe("https://www.instagram.com/reel/MLfake00003/");
    expect(post?.hint).toEqual({
      handle: "memetester",
      author: "Meme Tester",
      text: "Every single Monday #mood",
      media: [{ kind: "image", url: "https://scontent.cdninstagram.com/v/t51.71878-15/951932484_cover_n.jpg?stp=dst-jpg_e35" }],
    });
  });

  it("offers nothing for a picture that belongs to no post", () => {
    const stray = page(`<main><img src="https://scontent.cdninstagram.com/v/t51.2885-15/ad.jpg"></main>`);
    expect(readInstagramPost(stray.querySelector("img")!, { pageUrl: "https://www.instagram.com/explore/", page: stray })).toBeNull();
  });
});

describe("the title Instagram gives a post", () => {
  it("is split into who posted and what they wrote", () => {
    expect(parseInstagramTitle('NASA on Instagram: "The first images are here! Scroll through."')).toEqual({
      author: "NASA",
      text: "The first images are here! Scroll through.",
    });
    expect(parseInstagramTitle('Meme Tester en Instagram: "Lunes otra vez"')).toEqual({ author: "Meme Tester", text: "Lunes otra vez" });
    expect(parseInstagramTitle("Some One on Instagram: “She said \"no\" twice”")).toEqual({ author: "Some One", text: 'She said "no" twice' });
  });

  it("gives nothing for titles of another shape", () => {
    expect(parseInstagramTitle("Instagram")).toEqual({});
    expect(parseInstagramTitle("")).toEqual({});
  });
});

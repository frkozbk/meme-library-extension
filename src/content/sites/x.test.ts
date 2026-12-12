import { describe, expect, it } from "vitest";
import { loadFixture } from "../../../test/fixtures";
import { page } from "../../../test/mini-dom";
import { findXActionRow, isTopLevelXPost, readXPost, xButtonSlot, X_SELECTORS } from "./x";

// The fixtures mirror X's markup (see the notes at the top of each file). Real
// pages can differ from them; `npm run build:extension` plus the script in
// extension/scripts/check-live-sites.mjs is how the real sites are checked.

const X_VALUES = {
  AVATAR: "https://pbs.twimg.com/profile_images/1321163587679784960/0ZxKlEKB_normal.jpg",
  PHOTO_1: "https://pbs.twimg.com/media/HY9oPZjW8AA6ZJJ?format=jpg&amp;name=small",
  PHOTO_2: "https://pbs.twimg.com/media/HY9m9ZOXMAAfqak?format=jpg&amp;name=small",
  QUOTED_PHOTO: "https://pbs.twimg.com/media/QUOTED111?format=png&amp;name=small",
  CLIP: "https://video.twimg.com/tweet_video/HZSSEogXkAAPfP3.mp4",
};

/** Post ids in the fixtures are numbers no real post has, so a test can never fetch a real one by accident. */
const id = (short: number) => `990000000000000${short}`;

function posts(fixture: string, values: Record<string, string> = X_VALUES) {
  const doc = page(loadFixture(fixture, values));
  return Array.from(doc.querySelectorAll(X_SELECTORS.post)).filter(isTopLevelXPost);
}

describe("reading a post out of X's 2026 layout", () => {
  const [photos, video, clip, quoting, words, advert] = posts("x-2026.html");
  const home = "https://x.com/memetester";

  it("finds six posts and leaves the quoted one inside its parent", () => {
    expect(posts("x-2026.html")).toHaveLength(6);
  });

  it("reads link, words, author and photos of a photo post", () => {
    const post = readXPost(photos, home);
    expect(post?.link).toEqual({ handle: "memetester", id: id(1001), url: `https://x.com/memetester/status/${id(1001)}` });
    expect(post?.hint).toEqual({
      handle: "memetester",
      author: "Meme Tester",
      text: "When the build passes on the first try. Thanks @buildbot, see example.com/why",
      avatarUrl: "https://pbs.twimg.com/profile_images/1321163587679784960/0ZxKlEKB_400x400.jpg",
      media: [
        { kind: "image", url: "https://pbs.twimg.com/media/HY9oPZjW8AA6ZJJ?format=jpg&name=orig" },
        { kind: "image", url: "https://pbs.twimg.com/media/HY9m9ZOXMAAfqak?format=jpg&name=orig" },
      ],
    });
    // The keyword box shows the picture exactly as the page loaded it, so it appears at once.
    expect(post?.preview).toBe("https://pbs.twimg.com/media/HY9oPZjW8AA6ZJJ?format=jpg&name=small");
  });

  it("sends no media for a streamed video: its still frame is not a photo", () => {
    const post = readXPost(video, home);
    expect(post?.link.id).toBe(id(1002));
    expect(post?.hint.media).toBeUndefined();
    expect(post?.hint.text).toBe("Watch until the end");
    expect(post?.preview).toBe("https://pbs.twimg.com/media/VIDSTILL1?format=jpg&name=medium");
  });

  it("sends the file of a looping clip, which has a normal address", () => {
    const post = readXPost(clip, home);
    expect(post?.hint.media).toEqual([{ kind: "video", url: "https://video.twimg.com/tweet_video/HZSSEogXkAAPfP3.mp4" }]);
  });

  it("keeps a quoted post apart: own link, own words, own author; the quoted photo is the only media shown", () => {
    const post = readXPost(quoting, home);
    expect(post?.link.url).toBe(`https://x.com/memetester/status/${id(1004)}`);
    expect(post?.hint.text).toBe("Funny 😂");
    expect(post?.hint.author).toBe("Meme Tester");
    expect(post?.hint.handle).toBe("memetester");
    expect(post?.hint.media).toEqual([{ kind: "image", url: "https://pbs.twimg.com/media/QUOTED111?format=png&name=orig" }]);
  });

  it("reads a post that is only words, line break included", () => {
    const post = readXPost(words, home);
    expect(post?.hint.text).toBe("It works on my machine.\nShip the machine.");
    expect(post?.hint.media).toBeUndefined();
    expect(post?.preview).toBe(X_VALUES.AVATAR);
  });

  it("skips an advertisement, which has no link of its own", () => {
    expect(readXPost(advert, home)).toBeNull();
  });

  it("finds the action row, not the video player's controls, and joins bookmark and share", () => {
    for (const post of [photos, video, clip, quoting, words]) {
      const row = findXActionRow(post);
      expect(row?.getAttribute("id")).toMatch(/-counts$/);
      const slot = xButtonSlot(row!);
      expect(slot.getAttribute("class")).toBe("tail");
      expect(slot.querySelector('[aria-label="Share"]')).not.toBeNull();
    }
  });

  it("still recognises photos when X serves them from somewhere new, by the photo link over them", () => {
    const moved = posts("x-2026.html", {
      ...X_VALUES,
      PHOTO_1: "https://media.example.net/one.jpg",
      PHOTO_2: "https://media.example.net/two.jpg",
      AVATAR: "https://media.example.net/face.jpg",
    });
    const post = readXPost(moved[0], home);
    expect(post?.hint.media).toEqual([
      { kind: "image", url: "https://media.example.net/one.jpg" },
      { kind: "image", url: "https://media.example.net/two.jpg" },
    ]);
    expect(post?.hint.avatarUrl).toBe("https://media.example.net/face.jpg");
    // The small picture next to the author's name in the fourth post is not a photo.
    expect(readXPost(moved[3], home)?.hint.media).toEqual([{ kind: "image", url: "https://pbs.twimg.com/media/QUOTED111?format=png&name=orig" }]);
  });
});

describe("reading a post out of X's classic layout", () => {
  const [photos, video] = posts("x-classic.html");
  const here = `https://twitter.com/memetester/status/${id(1001)}`;

  it("reads link, words with emoji, author and photos", () => {
    const post = readXPost(photos, here);
    expect(post?.link).toEqual({ handle: "memetester", id: id(1001), url: `https://x.com/memetester/status/${id(1001)}` });
    expect(post?.hint).toEqual({
      handle: "memetester",
      author: "Meme Tester🚀",
      text: "When the build passes on the first try 😂 #monday",
      avatarUrl: "https://pbs.twimg.com/profile_images/1321163587679784960/0ZxKlEKB_400x400.jpg",
      media: [
        { kind: "image", url: "https://pbs.twimg.com/media/HY9oPZjW8AA6ZJJ?format=jpg&name=orig" },
        { kind: "image", url: "https://pbs.twimg.com/media/HY9m9ZOXMAAfqak?format=jpg&name=orig" },
      ],
    });
  });

  it("does not mix a quoted post into a video post", () => {
    const post = readXPost(video, here);
    expect(post?.link.id).toBe(id(1002));
    expect(post?.hint.text).toBe("Watch until the end");
    expect(post?.hint.author).toBe("Meme Tester");
    // The post has a video of its own, so the quoted post's photo is not offered instead.
    expect(post?.hint.media).toBeUndefined();
    expect(post?.preview).toBe("https://pbs.twimg.com/ext_tw_video_thumb/9001/pu/img/still.jpg");
  });

  it("finds the action row and gives the button a cell of its own after Share", () => {
    const row = findXActionRow(photos)!;
    expect(row.getAttribute("role")).toBe("group");
    expect(row.querySelector('[data-testid="reply"]')).not.toBeNull();
    expect(xButtonSlot(row)).toBe(row);
  });
});

describe("posts on a post's own page", () => {
  it("prefers the post the address names when the date is not marked as such", () => {
    // The main post of a post page in the 2026 layout: the date link has no "-time" id, and the words link to another post first.
    const doc = page(`
      <article>
        <a href="/memetester"><div dir="auto">Meme Tester</div></a>
        <div dir="auto" lang="en"><span>Replying to <a href="/otherperson/status/555">this post</a></span></div>
        <a href="/otherperson/status/777">Quoted elsewhere</a>
        <a href="/memetester/status/1001" id="x1">11:31 PM · Dec 7, 2026</a>
        <a href="/memetester/status/1001" id="x2"><div>9.1M</div><div>Views</div></a>
        <div role="group" aria-label="1 reply"><button>Reply</button><button>Repost</button><button>Like</button><button>Share</button></div>
      </article>`);
    const article = doc.querySelector("article")!;
    expect(readXPost(article, "https://x.com/memetester/status/1001")?.link.id).toBe("1001");
    // Without that knowledge the first link outside the words is taken.
    expect(readXPost(article, "https://x.com/home")?.link.id).toBe("777");
  });

  it("falls back to a photo link when the post has no plain link to itself", () => {
    const doc = page(`
      <article>
        <a href="/memetester/status/1001/photo/1"><img src="https://pbs.twimg.com/media/AAA?format=jpg&amp;name=small" alt="Image"></a>
        <div role="group"><button>Reply</button><button>Repost</button><button>Like</button></div>
      </article>`);
    const post = readXPost(doc.querySelector("article")!, "https://x.com/home");
    expect(post?.link.url).toBe("https://x.com/memetester/status/1001");
    expect(post?.hint.media).toEqual([{ kind: "image", url: "https://pbs.twimg.com/media/AAA?format=jpg&name=orig" }]);
  });

  it("finds no action row where there is none", () => {
    const doc = page(`<article><a href="/a/status/1">now</a><div role="group"><button>Only one</button></div></article>`);
    expect(findXActionRow(doc.querySelector("article")!)).toBeNull();
  });
});

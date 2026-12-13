import { describe, expect, it } from "vitest";
import { clampHint, clampText, MAX_MEDIA_LINKS } from "./clamp";

describe("shortening what is sent to the app", () => {
  it("leaves short values alone and cuts long ones", () => {
    expect(clampText("Funny cat", 500)).toBe("Funny cat");
    expect(clampText("a".repeat(700), 500)).toBe("a".repeat(500));
    expect(clampText("", 500)).toBeUndefined();
    expect(clampText(null, 500)).toBeUndefined();
    expect(clampText(undefined, 500)).toBeUndefined();
  });

  it("never cuts an emoji in half", () => {
    // "😂" takes two units; cutting after the first would leave half a character.
    const cut = clampText(`${"a".repeat(499)}😂 and more`, 500);
    expect(cut).toBe("a".repeat(499));
    expect(clampText(`${"a".repeat(498)}😂 and more`, 500)).toBe(`${"a".repeat(498)}😂`);
  });

  it("shortens a very long post, title, author and handle to what the app stores", () => {
    const hint = clampHint({
      text: "x".repeat(12_000),
      title: "t".repeat(2_000),
      author: "n".repeat(900),
      handle: "h".repeat(900),
      avatarUrl: "https://pbs.twimg.com/profile_images/1/a_400x400.jpg",
      media: [{ kind: "image", url: "https://pbs.twimg.com/media/A?format=jpg&name=orig" }],
    });
    expect(hint?.text).toHaveLength(5000);
    expect(hint?.title).toHaveLength(500);
    expect(hint?.author).toHaveLength(200);
    expect(hint?.handle).toHaveLength(200);
    expect(hint?.avatarUrl).toBe("https://pbs.twimg.com/profile_images/1/a_400x400.jpg");
    expect(hint?.media).toEqual([{ kind: "image", url: "https://pbs.twimg.com/media/A?format=jpg&name=orig" }]);
  });

  it("leaves out links the app would refuse, instead of losing the whole save", () => {
    const endless = `https://example.com/${"a".repeat(5000)}.jpg`;
    const many = Array.from({ length: 14 }, (_, index) => ({ kind: "image" as const, url: `https://example.com/${index}.jpg` }));
    const hint = clampHint({ avatarUrl: endless, media: [{ kind: "image", url: endless }, ...many] });
    expect(hint?.avatarUrl).toBeUndefined();
    expect(hint?.media).toHaveLength(MAX_MEDIA_LINKS);
    expect(hint?.media?.[0].url).toBe("https://example.com/0.jpg");
  });

  it("sends nothing when nothing was seen", () => {
    expect(clampHint(undefined)).toBeUndefined();
    expect(clampHint({})).toBeUndefined();
    expect(clampHint({ title: "", text: "" })).toBeUndefined();
    expect(clampHint({ title: "Just a title" })).toEqual({ title: "Just a title" });
  });
});

import { describe, expect, it } from "vitest";
import { deservesHoverButton, placeHoverButton, type ImageFacts } from "./hover-rules";

const image = (facts: Partial<ImageFacts> = {}): ImageFacts => ({
  src: "https://example.com/meme.jpg",
  width: 480,
  height: 360,
  naturalWidth: 960,
  naturalHeight: 720,
  round: false,
  ...facts,
});

describe("which pictures get the hover button", () => {
  it("a normal picture does", () => {
    expect(deservesHoverButton(image())).toBe(true);
    expect(deservesHoverButton(image({ width: 220, height: 160, naturalWidth: 440, naturalHeight: 320 }))).toBe(true);
    expect(deservesHoverButton(image({ src: "blob:https://example.com/1234" }))).toBe(true);
    expect(deservesHoverButton(image({ src: "data:image/png;base64,AAAA" }))).toBe(true);
  });

  it("small pictures do not: icons, emoji, thumbnails", () => {
    expect(deservesHoverButton(image({ width: 32, height: 32, naturalWidth: 64, naturalHeight: 64 }))).toBe(false);
    expect(deservesHoverButton(image({ width: 96, height: 96 }))).toBe(false);
    expect(deservesHoverButton(image({ width: 168, height: 94 }))).toBe(false);
    expect(deservesHoverButton(image({ width: 150, height: 150 }))).toBe(false);
  });

  it("banners and dividers do not", () => {
    expect(deservesHoverButton(image({ width: 1200, height: 120 }))).toBe(false);
    expect(deservesHoverButton(image({ width: 728, height: 180 }))).toBe(false);
    expect(deservesHoverButton(image({ width: 120, height: 600 }))).toBe(false);
  });

  it("profile pictures do not, but a large round picture does", () => {
    expect(deservesHoverButton(image({ width: 200, height: 200, round: true }))).toBe(false);
    expect(deservesHoverButton(image({ width: 400, height: 400, round: true }))).toBe(true);
  });

  it("drawings (SVG) do not: they are logos, and the library does not take them", () => {
    expect(deservesHoverButton(image({ src: "https://example.com/logo.svg" }))).toBe(false);
    expect(deservesHoverButton(image({ src: "https://example.com/logo.svg?v=2" }))).toBe(false);
    expect(deservesHoverButton(image({ src: "data:image/svg+xml;base64,AAAA" }))).toBe(false);
  });

  it("pictures that have not loaded, or tiny files stretched large, do not", () => {
    expect(deservesHoverButton(image({ naturalWidth: 0, naturalHeight: 0 }))).toBe(false);
    expect(deservesHoverButton(image({ naturalWidth: 1, naturalHeight: 1 }))).toBe(false);
    expect(deservesHoverButton(image({ naturalWidth: 120, naturalHeight: 90 }))).toBe(false);
  });

  it("pictures without a usable address do not", () => {
    expect(deservesHoverButton(image({ src: "" }))).toBe(false);
    expect(deservesHoverButton(image({ src: "about:blank" }))).toBe(false);
    expect(deservesHoverButton(image({ src: "chrome-extension://abc/picture.png" }))).toBe(false);
  });
});

describe("where the hover button sits", () => {
  const viewport = { width: 1280, height: 800 };

  it("goes to the top-left corner of the picture, a little inside", () => {
    expect(placeHoverButton({ left: 100, top: 200, width: 480, height: 360 }, viewport)).toEqual({ left: 108, top: 208, compact: false });
  });

  it("is only an icon on narrow pictures", () => {
    expect(placeHoverButton({ left: 100, top: 200, width: 200, height: 300 }, viewport)?.compact).toBe(true);
  });

  it("follows the visible part of a picture that is partly scrolled out", () => {
    expect(placeHoverButton({ left: -50, top: -120, width: 600, height: 400 }, viewport)).toEqual({ left: 8, top: 8, compact: false });
  });

  it("stays away when too little of the picture is on screen", () => {
    expect(placeHoverButton({ left: 100, top: -380, width: 480, height: 400 }, viewport)).toBeNull();
    expect(placeHoverButton({ left: 1240, top: 100, width: 480, height: 400 }, viewport)).toBeNull();
    expect(placeHoverButton({ left: 100, top: 790, width: 480, height: 400 }, viewport)).toBeNull();
  });
});

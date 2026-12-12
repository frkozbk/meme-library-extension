import { describe, expect, it } from "vitest";
import { parseHtml } from "./mini-dom";

// The mini DOM stands in for the browser in the other tests, so it is checked on its own first.

const doc = parseHtml(`
  <!doctype html>
  <main id="top" class="page wide">
    <!-- a comment -->
    <article data-kind="post" lang="en">
      <a href="/someone/status/12/photo/1" class="cover"><img src="https://pbs.twimg.com/media/A?format=jpg&amp;name=small" alt="Tom &amp; Jerry"></a>
      <p dir="auto" lang="en">Hello <b>big</b> world<br>again</p>
      <div role="group"><button type="button">One</button><button type="button">Two</button></div>
      <article><p class="quoted">inner</p></article>
    </article>
    <input type="text" value="a > b" />
  </main>
`);

describe("mini DOM", () => {
  it("finds elements by tag, class, id and attribute", () => {
    expect(doc.querySelectorAll("article")).toHaveLength(2);
    expect(doc.querySelector("#top")?.tagName).toBe("MAIN");
    expect(doc.querySelector("main.page.wide")?.getAttribute("id")).toBe("top");
    expect(doc.querySelector(".narrow")).toBeNull();
    expect(doc.querySelector('[data-kind="post"]')?.tagName).toBe("ARTICLE");
    expect(doc.querySelectorAll("[lang]")).toHaveLength(2);
    expect(doc.querySelectorAll('[lang][dir="auto"]')).toHaveLength(1);
  });

  it("understands the attribute operators", () => {
    expect(doc.querySelector('a[href*="/photo/"]')).not.toBeNull();
    expect(doc.querySelector('a[href^="/someone"]')).not.toBeNull();
    expect(doc.querySelector('a[href$="/1"]')).not.toBeNull();
    expect(doc.querySelector('a[href$="/2"]')).toBeNull();
    expect(doc.querySelector('img[src*="pbs.twimg.com/media/"]')).not.toBeNull();
  });

  it("understands descendants, children and lists", () => {
    expect(doc.querySelectorAll("article p")).toHaveLength(2);
    expect(doc.querySelectorAll("main > article > p")).toHaveLength(1);
    expect(doc.querySelectorAll("article article p")).toHaveLength(1);
    expect(doc.querySelectorAll("b, button, .quoted").map((element) => element.tagName)).toEqual(["B", "BUTTON", "BUTTON", "P"]);
  });

  it("walks up with closest and knows what contains what", () => {
    const inner = doc.querySelector(".quoted")!;
    expect(inner.closest("article")?.querySelector("p")).toBe(inner);
    expect(inner.closest('[data-kind="post"]')?.getAttribute("lang")).toBe("en");
    expect(inner.closest("section")).toBeNull();
    expect(doc.querySelector("main")!.contains(inner)).toBe(true);
    expect(inner.contains(doc.querySelector("main"))).toBe(false);
    expect(inner.matches("article > .quoted")).toBe(true);
  });

  it("reads text, entities and void elements", () => {
    const paragraph = doc.querySelector("p")!;
    expect(paragraph.textContent).toBe("Hello big worldagain");
    expect(paragraph.childNodes.map((node) => node.nodeType)).toEqual([3, 1, 3, 1, 3]);
    expect(doc.querySelector("img")?.getAttribute("alt")).toBe("Tom & Jerry");
    expect(doc.querySelector("img")?.getAttribute("src")).toBe("https://pbs.twimg.com/media/A?format=jpg&name=small");
    expect(doc.querySelector("input")?.getAttribute("value")).toBe("a > b");
    expect(doc.querySelector("img")?.children).toHaveLength(0);
  });

  it("refuses markup it cannot parse instead of guessing", () => {
    expect(() => parseHtml("<div><p>open</div>")).toThrow(/closes/);
    expect(() => parseHtml("<div>")).toThrow(/never closed/);
    expect(() => doc.querySelector("p:first-child")).toThrow(/cannot read/);
  });
});

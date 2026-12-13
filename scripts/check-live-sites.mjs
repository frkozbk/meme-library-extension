// Looks at the REAL sites with the built extension, signed out, and reports
// what the extension finds there. It needs the internet, so it is not part of
// `npm test` or `npm run e2e`; run it by hand when a site may have changed:
//
//   npm run build:extension
//   node extension/scripts/check-live-sites.mjs            (prints a report)
//   node extension/scripts/check-live-sites.mjs --shots=some/folder
//
// Nothing is logged into and nothing is saved anywhere: the extension is
// pointed at a stand-in "library" inside this script that only writes down
// what it is sent and throws the files away.

import http from "node:http";
import os from "node:os";
import path from "node:path";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const extension = path.join(root, "extension/dist/chrome");
const shots = process.argv.find((arg) => arg.startsWith("--shots="))?.slice("--shots=".length);
const only = process.argv.find((arg) => arg.startsWith("--only="))?.slice("--only=".length).split(",");
const PORT = 4688;

/* ---------- A stand-in library that records what it is sent ---------- */

const received = [];
const fakeMeme = (extra = {}) => ({
  id: `m${received.length}`,
  libraryId: "l1",
  kind: "image",
  mime: "image/png",
  ext: "png",
  width: 10,
  height: 10,
  bytes: 1,
  color: "#888888",
  keywords: [],
  sourceUrl: null,
  text: null,
  meta: null,
  duration: null,
  usedCount: 0,
  lastUsedAt: null,
  createdAt: new Date().toISOString(),
  ...extra,
});

const server = http.createServer(async (request, response) => {
  const chunks = [];
  for await (const chunk of request) chunks.push(chunk);
  const body = Buffer.concat(chunks);
  const url = new URL(request.url, "http://x");
  const json = (status, value) => {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(value));
  };
  if (url.pathname === "/api/me") {
    return json(200, {
      user: { id: "u1", email: "check@example.com", name: "check" },
      libraries: [{ id: "l1", name: "My memes", isPublic: false, createdAt: new Date().toISOString() }],
      keywords: [{ name: "cat", count: 2 }],
    });
  }
  if (url.pathname === "/api/memes/import" && request.method === "POST") {
    const payload = JSON.parse(body.toString("utf8"));
    received.push({ kind: "link", ...payload });
    return json(201, { results: [{ meme: fakeMeme({ sourceUrl: payload.url }), duplicate: false }] });
  }
  if (url.pathname === "/api/memes" && request.method === "POST") {
    // A multipart upload: note its size and the plain fields, drop the file.
    const text = body.toString("latin1");
    const field = (name) => new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`).exec(text)?.[1];
    received.push({ kind: "file", bytes: body.length, sourceUrl: field("sourceUrl"), meta: field("meta"), type: /Content-Type: ([^\r]+)/i.exec(text)?.[1] });
    return json(201, { meme: fakeMeme(), duplicate: false });
  }
  if (url.pathname === "/api/memes" && request.method === "PATCH") return json(200, { memes: [] });
  response.writeHead(404);
  response.end();
});
await new Promise((resolve) => server.listen(PORT, "127.0.0.1", resolve));

/* ---------- The browser with the extension ---------- */

const profile = await fs.mkdtemp(path.join(os.tmpdir(), "meme-library-live-"));
const context = await chromium.launchPersistentContext(profile, {
  channel: "chromium",
  headless: true,
  viewport: { width: 1280, height: 900 },
  locale: "en-US",
  // Sites serve a bare page to browsers that say they are headless.
  userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
});
context.setDefaultTimeout(30_000);
const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
const extensionId = new URL(worker.url()).host;
await worker.evaluate(
  (appUrl) => chrome.storage.local.set({ appUrl, token: `ml_${"x".repeat(40)}`, tokenId: "t1" }),
  `http://127.0.0.1:${PORT}`,
);
const helper = await context.newPage();
await helper.goto(`chrome-extension://${extensionId}/popup.html`);

/**
 * Reads the extension's hover button and keyword box on a page. The button is inside a closed shadow
 * root; the keyword box is the extension's own page inside a frame there. `panel.inFrame` is false
 * when the site did not let that frame load and the extension showed its short notice in the page instead.
 */
async function look(page) {
  const url = page.url();
  const layer = await helper.evaluate(async (pageUrl) => {
    const tab = (await chrome.tabs.query({})).find((entry) => entry.url === pageUrl);
    if (!tab) return { frame: null, notice: null, hover: null };
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => {
        const host = document.querySelector("meme-library-ui");
        const shadow = host ? chrome.dom.openOrClosedShadowRoot(host) : null;
        const frame = shadow?.querySelector("iframe.frame:not([data-leaving])");
        const notice = shadow?.querySelector(".panel");
        const hover = shadow?.querySelector(".hover");
        const box = hover?.getBoundingClientRect();
        return {
          frame: frame ? frame.src : null,
          notice: notice ? { title: notice.querySelector(".title")?.textContent, message: notice.querySelector(".message")?.textContent ?? null, inFrame: false } : null,
          hover: hover && !hover.hidden ? { x: box.x, y: box.y, width: box.width, height: box.height } : null,
        };
      },
    });
    return injection.result;
  }, url);

  let panel = layer.notice;
  if (layer.frame) {
    for (const frame of page.frames().filter((entry) => entry.url() === layer.frame)) {
      const inside = await frame
        .evaluate(() => {
          const box = document.querySelector(".panel");
          return box ? { title: box.querySelector(".title")?.textContent, message: box.querySelector(".message")?.textContent ?? null, inFrame: true } : null;
        })
        .catch(() => null);
      if (inside) {
        panel = inside;
        break;
      }
    }
  }
  return { panel, hover: layer.hover };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(read, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read().catch(() => null);
    if (value) return value;
    if (Date.now() > deadline) return null;
    await sleep(250);
  }
}

/** Waits for the keyword box after a click and returns what the stand-in library was sent. */
async function afterSave(page, before) {
  const panel = await until(async () => {
    const { panel: now } = await look(page);
    return now && !/^Saving/.test(now.title ?? "") ? now : null;
  }, 40_000);
  await page.keyboard.press("Escape").catch(() => {});
  return { panel, sent: received.slice(before) };
}

/** Says where the keyword box showed up: in the extension's own frame (as it should), or only as a notice in the page. */
const place = (panel) => (!panel ? "did not appear" : panel.inFrame ? "in the extension's frame" : "the site blocked the frame; a notice was shown in the page");

const describe = (sent) =>
  sent.map((entry) =>
    entry.kind === "link"
      ? {
          link: entry.url,
          author: entry.hint?.author,
          handle: entry.hint?.handle,
          title: entry.hint?.title,
          text: entry.hint?.text ? `${entry.hint.text.slice(0, 70)}${entry.hint.text.length > 70 ? "…" : ""}` : undefined,
          avatar: entry.hint?.avatarUrl ? new URL(entry.hint.avatarUrl).pathname.split("/").pop() : undefined,
          media: (entry.hint?.media ?? []).map((item) => `${item.kind} ${new URL(item.url).hostname}${new URL(item.url).pathname.slice(0, 40)}${new URL(item.url).search.slice(0, 30)}`),
        }
      : { file: `${entry.bytes} bytes, ${entry.type}`, sourceUrl: entry.sourceUrl, meta: entry.meta },
  );

const report = {};
const snap = async (page, name) => {
  if (!shots) return;
  await fs.mkdir(shots, { recursive: true });
  await sleep(400);
  await page.screenshot({ path: path.join(shots, `${name}.png`) });
};

async function check(name, run) {
  if (only && !only.includes(name)) return;
  const page = await context.newPage();
  try {
    report[name] = await run(page);
  } catch (error) {
    report[name] = { failed: String(error).split("\n")[0] };
  } finally {
    await page.close().catch(() => {});
  }
}

/* ---------- The checks ---------- */

let xPostLink = null;

await check("x-timeline", async (page) => {
  await page.goto("https://x.com/NASA", { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.waitForSelector("article", { timeout: 30_000 });
  const started = Date.now();
  await page.waitForSelector("meme-library-save", { timeout: 20_000 }).catch(() => {});
  const buttonsAfterMs = Date.now() - started;
  await sleep(1500);
  const counts = await page.evaluate(() => {
    const articles = Array.from(document.querySelectorAll("article"));
    const top = articles.filter((article) => !article.parentElement?.closest("article"));
    return {
      posts: top.length,
      quoted: articles.length - top.length,
      buttons: document.querySelectorAll("meme-library-save").length,
      rows: top.map((article) => {
        const button = article.querySelector("meme-library-save");
        const row = button?.closest('[role="group"]');
        return button ? { inRow: Boolean(row), lastInItsCell: button.parentElement?.lastElementChild === button, rowHeight: row?.getBoundingClientRect().height } : null;
      }),
      firstLink: top.map((article) => Array.from(article.querySelectorAll('a[href*="/status/"]')).map((a) => a.getAttribute("href")).find((href) => /^\/[^/]+\/status\/\d+$/.test(href ?? ""))).find(Boolean),
    };
  });
  xPostLink = counts.firstLink ? `https://x.com${counts.firstLink}` : null;
  await snap(page, "live-x-timeline");
  const before = received.length;
  await page.locator("meme-library-save").first().click();
  const saved = await afterSave(page, before);
  await snap(page, "live-x-timeline-saved");
  return { ...counts, firstLink: undefined, buttonsAfterMs, afterClick: saved.panel?.title, keywordBox: place(saved.panel), sent: describe(saved.sent) };
});

await check("x-post-page", async (page) => {
  if (!xPostLink) return { skipped: "no post link was found on the timeline" };
  await page.goto(xPostLink, { waitUntil: "domcontentloaded", timeout: 45_000 });
  await page.waitForSelector("article", { timeout: 30_000 });
  await sleep(2500);
  const buttons = await page.locator("meme-library-save").count();
  const before = received.length;
  await page.locator("meme-library-save").first().click();
  const saved = await afterSave(page, before);
  await snap(page, "live-x-post");
  return { page: xPostLink, buttons, afterClick: saved.panel?.title, keywordBox: place(saved.panel), sent: describe(saved.sent) };
});

await check("instagram-post", async (page) => {
  await page.goto("https://www.instagram.com/nasa/", { waitUntil: "domcontentloaded", timeout: 45_000 });
  const link = await until(() => page.evaluate(() => Array.from(document.querySelectorAll('a[href*="/p/"]')).map((a) => a.getAttribute("href"))[0]), 20_000);
  if (!link) return { skipped: "Instagram showed no posts to a signed-out visitor" };
  await page.goto(new URL(link, "https://www.instagram.com").toString(), { waitUntil: "domcontentloaded", timeout: 45_000 });
  await sleep(4000);
  // Instagram asks signed-out visitors to sign up; the dialog is closed like a person would.
  await page.locator('[role="dialog"] [aria-label="Close"]').first().click({ timeout: 4000 }).catch(() => {});
  await sleep(500);
  const target = await page.evaluate(() => {
    const images = Array.from(document.querySelectorAll("img, video")).filter((element) => {
      const box = element.getBoundingClientRect();
      return box.width >= 300 && box.height >= 300 && box.top < innerHeight && box.left < innerWidth;
    });
    const box = images[0]?.getBoundingClientRect();
    return box ? { x: box.x + box.width / 2, y: box.y + Math.min(box.height / 2, 250), tag: images[0].tagName } : null;
  });
  if (!target) return { page: page.url(), skipped: "no large picture or video on the page" };
  await page.mouse.move(target.x - 20, target.y - 10);
  await page.mouse.move(target.x, target.y);
  const hover = await until(async () => (await look(page)).hover, 8000);
  await snap(page, "live-instagram-button");
  if (!hover) return { page: page.url(), media: target.tag, button: "did not appear" };
  const before = received.length;
  await page.mouse.click(hover.x + hover.width / 2, hover.y + hover.height / 2);
  const saved = await afterSave(page, before);
  await snap(page, "live-instagram-saved");
  return { page: page.url(), media: target.tag, button: "appeared", afterClick: saved.panel?.title, keywordBox: place(saved.panel), sent: describe(saved.sent) };
});

await check("youtube-watch", async (page) => {
  await page.goto("https://www.youtube.com/watch?v=jNQXAC9IVRw", { waitUntil: "domcontentloaded", timeout: 45_000 });
  const button = page.locator("ytd-watch-metadata #title meme-library-save");
  const mounted = await button.waitFor({ timeout: 25_000 }).then(() => true, () => false);
  if (!mounted) return { button: "did not appear" };
  const layout = await page.evaluate(() => {
    const title = document.querySelector("ytd-watch-metadata #title h1")?.getBoundingClientRect();
    const ours = document.querySelector("ytd-watch-metadata #title meme-library-save")?.getBoundingClientRect();
    const time = document.querySelector("video")?.currentTime;
    return { titleHeight: title?.height, buttonRightOfTitle: Boolean(ours && title && ours.left >= title.left + 50), buttonHeight: ours?.height, playedSeconds: time };
  });
  await snap(page, "live-youtube-watch");
  const before = received.length;
  await button.click();
  const saved = await afterSave(page, before);
  await snap(page, "live-youtube-saved");
  return { button: "appeared", ...layout, afterClick: saved.panel?.title, keywordBox: place(saved.panel), sent: describe(saved.sent) };
});

await check("youtube-shorts", async (page) => {
  await page.goto("https://www.youtube.com/shorts/", { waitUntil: "domcontentloaded", timeout: 45_000 });
  const button = page.locator("meme-library-save").first();
  const mounted = await button.waitFor({ timeout: 25_000 }).then(() => true, () => false);
  if (!mounted) return { page: page.url(), button: "did not appear" };
  const where = await page.evaluate(() => {
    const ours = document.querySelector("meme-library-save");
    return { bar: ours?.parentElement?.tagName.toLowerCase(), first: ours?.parentElement?.firstElementChild === ours, width: ours?.getBoundingClientRect().width };
  });
  await snap(page, "live-youtube-shorts");
  const before = received.length;
  await button.click();
  const saved = await afterSave(page, before);
  return { page: page.url(), button: "appeared", ...where, afterClick: saved.panel?.title, keywordBox: place(saved.panel), sent: describe(saved.sent) };
});

await check("ordinary-site", async (page) => {
  await page.goto("https://en.wikipedia.org/wiki/Cat", { waitUntil: "domcontentloaded", timeout: 45_000 });
  await sleep(1500);
  const target = await page.evaluate(() => {
    const image = Array.from(document.querySelectorAll("img")).find((element) => {
      const box = element.getBoundingClientRect();
      return box.width >= 200 && box.height >= 150;
    });
    image?.scrollIntoView({ block: "center" });
    const box = image?.getBoundingClientRect();
    const small = Array.from(document.querySelectorAll("img")).find((element) => element.getBoundingClientRect().width < 60 && element.getBoundingClientRect().width > 10 && element.getBoundingClientRect().top >= 0);
    const smallBox = small?.getBoundingClientRect();
    return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2, small: smallBox ? { x: smallBox.x + smallBox.width / 2, y: smallBox.y + smallBox.height / 2 } : null } : null;
  });
  if (!target) return { skipped: "no large picture in view" };
  let onSmall = null;
  if (target.small) {
    await page.mouse.move(target.small.x - 3, target.small.y - 3);
    await page.mouse.move(target.small.x, target.small.y);
    await sleep(600);
    onSmall = (await look(page)).hover ? "a button appeared (it should not)" : "no button";
  }
  await page.mouse.move(target.x - 20, target.y - 10);
  await page.mouse.move(target.x, target.y);
  const hover = await until(async () => (await look(page)).hover, 8000);
  await snap(page, "live-ordinary-site");
  if (!hover) return { smallPicture: onSmall, button: "did not appear" };
  const before = received.length;
  await page.mouse.click(hover.x + hover.width / 2, hover.y + hover.height / 2);
  const saved = await afterSave(page, before);
  return { smallPicture: onSmall, button: "appeared", afterClick: saved.panel?.title, keywordBox: place(saved.panel), problem: saved.panel?.message ?? undefined, sent: describe(saved.sent) };
});

console.log(JSON.stringify(report, null, 2));
await context.close();
server.close();
await fs.rm(profile, { recursive: true, force: true }).catch(() => {});

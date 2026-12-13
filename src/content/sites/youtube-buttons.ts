// Adds the save button to YouTube: next to the title on a video's page, and in
// the column of buttons beside a Short. What YouTube's pages look like is
// described in ./youtube.ts.

import { parseYoutubeLink } from "../../shared/links";
import { runSave } from "../save";
import { createSiteButton, pageIsDark, toneButton, watchPage, type SiteButton } from "../site-button";
import { findYoutubeVideo, youtubeSaveFor, YOUTUBE_SELECTORS, type YoutubeSave } from "./youtube";

/** Which video each button was last shown for; a button goes back to "Save" when the video changes. */
const shownFor = new WeakMap<SiteButton, string>();
let titleButton: SiteButton | null = null;
const shortsButtons = new WeakMap<Element, SiteButton>();

/** How much room a video takes on screen; 0 when it is hidden. */
function sizeOnScreen(video: Element): number {
  const rect = video.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0 || getComputedStyle(video).visibility === "hidden") return 0;
  return rect.width * rect.height;
}

function current(): YoutubeSave | null {
  // The title block belongs to the watch page. On a Short it may still hold the last watched video, so the tab's title is used there.
  const watching = !parseYoutubeLink(location.href)?.shorts;
  // The player that shows this page's video, not the first <video> in the page (see findYoutubeVideo).
  const player = findYoutubeVideo(document, !watching, sizeOnScreen) as HTMLVideoElement | null;
  const advertisement = player?.closest(YOUTUBE_SELECTORS.adPlaying) != null;
  const heading = watching ? (document.querySelector(YOUTUBE_SELECTORS.titleText)?.textContent ?? "").trim() : "";
  return youtubeSaveFor({
    href: location.href,
    seconds: player && !advertisement && Number.isFinite(player.currentTime) ? player.currentTime : 0,
    title: heading || document.title,
    channel: watching ? document.querySelector(YOUTUBE_SELECTORS.channel)?.textContent : null,
  });
}

function save(button?: SiteButton): boolean {
  const video = current();
  if (!video) return false;
  button?.setState("saving");
  runSave({ type: "save-post", site: "youtube", url: video.url, hint: video.hint }, video.preview, (saved) =>
    button?.setState(saved ? "saved" : "idle"),
  );
  return true;
}

function tone(button: SiteButton): void {
  const dark = document.documentElement.hasAttribute("dark") || pageIsDark();
  toneButton(button, { color: dark ? "#f1f1f1" : "#0f0f0f", dark });
}

/** A button shows "Saved" only for the video it saved. */
function refresh(button: SiteButton): void {
  const id = parseYoutubeLink(location.href)?.videoId ?? "";
  if (shownFor.get(button) !== id) {
    shownFor.set(button, id);
    button.setState("idle");
  }
  tone(button);
}

function scan(): void {
  const video = parseYoutubeLink(location.href);
  if (!video) return;

  if (video.shorts) {
    for (const bar of Array.from(document.querySelectorAll(YOUTUBE_SELECTORS.shortsBar))) {
      let button = shortsButtons.get(bar);
      if (!button) {
        button = createSiteButton({ variant: "shorts", title: "Save to Meme Library", label: "Meme", savedLabel: "Saved", onClick: (self) => save(self) });
        button.host.style.setProperty("margin-bottom", "12px");
        shortsButtons.set(bar, button);
      }
      if (!button.host.isConnected) bar.insertBefore(button.host, bar.firstChild);
      refresh(button);
    }
    return;
  }

  const title = Array.from(document.querySelectorAll<HTMLElement>(YOUTUBE_SELECTORS.watchTitle)).find(
    (block) => block.querySelector("h1") && block.offsetParent !== null,
  );
  if (!title) return;
  if (!titleButton) {
    titleButton = createSiteButton({ variant: "yt", title: "Save to Meme Library", label: "Save meme", savedLabel: "Saved", onClick: (self) => save(self) });
    // Floats at the right end of the title line; the title wraps beside it, nothing else moves.
    titleButton.host.style.setProperty("float", "right");
    titleButton.host.style.setProperty("margin", "-4px 0 4px 12px");
  }
  if (titleButton.host.parentElement !== title) title.insertBefore(titleButton.host, title.firstChild);
  refresh(titleButton);
}

export function startYoutube(): void {
  watchPage(scan, 400);
  // YouTube announces when it has swapped in another video without loading a new page.
  document.addEventListener("yt-navigate-finish", () => window.setTimeout(scan, 0));
}

/** "Save this page" on YouTube. */
export function saveYoutubePage(): boolean {
  return save(titleButton?.host.isConnected ? titleButton : undefined);
}

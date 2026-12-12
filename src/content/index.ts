// The script the extension runs on web pages (top frame only). It adds the
// save buttons and shows the keyword box. It never sends anything on its own:
// everything starts with a click on a save button or on the extension's menu.

import { api } from "../shared/browser";
import { isPageCommand, type PageCommand, type SaveRequest } from "../shared/messages";
import { integratedSite, savedByLink } from "../shared/sites";
import { getPageSettings, watchPageSettings, type PageSettings } from "../shared/settings";
import { startHover } from "./hover";
import { resolveImage } from "./image-hover";
import { runSave } from "./save";
import { installShield } from "./shield";
import { readPagePreview } from "./sites/generic";
import { resolveInstagram, saveInstagramPage } from "./sites/instagram-buttons";
import { saveXPage, startX } from "./sites/x-buttons";
import { saveYoutubePage, startYoutube } from "./sites/youtube-buttons";

const scope = globalThis as unknown as { __memeLibraryContent?: boolean };

/** A picture to show in the keyword box for a save that came from the right-click menu. */
function previewFor(request: SaveRequest): string | null {
  if (request.type !== "save-media") return null;
  if (request.media.kind === "image") return request.media.url;
  for (const video of Array.from(document.querySelectorAll("video"))) {
    if (video.currentSrc === request.media.url || video.src === request.media.url) return video.poster || null;
  }
  return null;
}

/** "Save this page": each kind of site knows what its page is; other pages offer their preview picture or clip. */
function savePage(): void {
  const site = integratedSite(location.hostname);
  if (site === "x" && saveXPage()) return;
  if (site === "instagram" && saveInstagramPage()) return;
  if (site === "youtube" && saveYoutubePage()) return;
  const media = readPagePreview(document, location.href);
  const preview = media?.kind === "image" ? media.url : null;
  if (media && !savedByLink(location.href)) {
    runSave({ type: "save-media", media, pageUrl: location.href, pageTitle: document.title }, preview);
  } else {
    // A site the app reads by itself (GIF sites), or nothing found on the page: the app looks at the link.
    runSave({ type: "save-post", site: "page", url: location.href, hint: { title: document.title } }, preview);
  }
}

function onCommand(command: PageCommand): void {
  if (command.type === "ml:begin-save") runSave(command.request, previewFor(command.request));
  else if (command.type === "ml:save-page") savePage();
}

function start(): void {
  const site = integratedSite(location.hostname);
  try {
    if (site === "x") startX();
    else if (site === "youtube") startYoutube();
  } catch {
    // A site integration must never break the page; without it the right-click menu still works.
  }

  if (site === "instagram") {
    // Instagram's button is part of how saving works there, so it does not follow the hover setting.
    startHover(resolveInstagram);
  } else if (!site) {
    const hover = startHover(resolveImage);
    // Off until the settings are read; and always off inside the library itself, whose pictures are saved already.
    const apply = (settings: PageSettings) => hover.setEnabled(settings.hover && settings.appOrigin !== location.origin);
    hover.setEnabled(false);
    void getPageSettings().then(apply);
    watchPageSettings(apply);
  }
}

// Only the page itself, not frames inside it, and only once (the background may inject this file again into old tabs).
if (window.top === window && !scope.__memeLibraryContent) {
  scope.__memeLibraryContent = true;
  installShield();
  api.runtime.onMessage.addListener((message: unknown, _sender, respond) => {
    if (!isPageCommand(message)) return;
    if (message.type !== "ml:ping") onCommand(message);
    respond({ ok: true });
  });
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
}

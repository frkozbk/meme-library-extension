// The extension's background: the right-click menu, the saving itself, and the
// connection to the account. In Chromium this is a service worker, in Firefox
// an event page; both are started when something happens and stop again, so
// nothing is kept in variables between events.

import { CONNECT_PATH, TOKEN_SHAPE } from "../../../src/components/extension/connect-protocol";
import { AppError, loadMe, loadThumbnail } from "../shared/app-api";
import { api, browserName } from "../shared/browser";
import { connectMatchPatterns, isAppPage } from "../shared/links";
import {
  failure,
  type BackgroundRequest,
  type ConnectHello,
  type ConnectReturn,
  type DataAnswer,
  type Done,
  type FailureCode,
  type PageCommand,
  type PanelHello,
  type SaveReply,
  type SaveRequest,
} from "../shared/messages";
import { isPageCaller, isPanelCaller, isOwnPage, isSaveId, type Caller } from "../shared/panel-rules";
import { setAppOrigin } from "../shared/settings";
import { POST_PAGE_PATTERNS, postSiteOf } from "../shared/sites";
import { forgetAccount, getConnection, lockStorage, read, write } from "../shared/store";
import {
  abandonPanel,
  attachPanel,
  beginPanel,
  closePanel,
  dropPanels,
  finishPanel,
  panelKeywords,
  panelMeme,
  panelOutcome,
  retryPanel,
  settlePanel,
} from "./panels";
import { runSave, toFailure } from "./save";

type Tab = chrome.tabs.Tab;
type Sender = chrome.runtime.MessageSender;

const MENU_IMAGE = "save-image";
const MENU_VIDEO = "save-video";
const MENU_PAGE = "save-page";
const CONNECT_SCRIPT = "connect";
const PENDING_CONNECT_MS = 20 * 60 * 1000;

/* ---------- Setup ---------- */

async function createMenus(): Promise<void> {
  await api.contextMenus.removeAll();
  api.contextMenus.create({ id: MENU_IMAGE, title: "Save image to Meme Library", contexts: ["image"] });
  api.contextMenus.create({ id: MENU_VIDEO, title: "Save video to Meme Library", contexts: ["video"] });
  // Only offered on pages that are a post or a video.
  api.contextMenus.create({
    id: MENU_PAGE,
    title: "Save this page to Meme Library",
    contexts: ["page"],
    documentUrlPatterns: POST_PAGE_PATTERNS,
  });
}

/**
 * The connect script runs on two pages of the app and nowhere else: the
 * connect page, and the library page (only to bring the connect tab back after
 * a login). It is registered for the address in the settings and moved when
 * that address changes.
 */
async function registerConnectScript(): Promise<void> {
  const { appUrl } = await read("appUrl");
  // The page scripts learn where the app lives too, so they leave the library's own pictures alone.
  await setAppOrigin(appUrl);
  const matches = connectMatchPatterns(appUrl);
  try {
    const existing = await api.scripting.getRegisteredContentScripts({ ids: [CONNECT_SCRIPT] });
    if (existing.length && existing[0].matches?.join() === matches.join()) return;
    if (existing.length) await api.scripting.unregisterContentScripts({ ids: [CONNECT_SCRIPT] });
    await api.scripting.registerContentScripts([
      { id: CONNECT_SCRIPT, js: ["connect.js"], matches, runAt: "document_idle", allFrames: false, persistAcrossSessions: true },
    ]);
  } catch (error) {
    console.warn("Meme Library: the connect page could not be set up.", error);
  }
}

function setup(): void {
  void lockStorage();
  void createMenus();
  void registerConnectScript();
  void dropPanels();
}

api.runtime.onInstalled.addListener(setup);
api.runtime.onStartup.addListener(() => {
  void lockStorage();
  void registerConnectScript();
  void dropPanels();
});

/* ---------- Talking to a tab ---------- */

/** Sends a command to the page's content script. False when the page has none and cannot get one. */
async function tell(tabId: number, command: PageCommand): Promise<boolean> {
  const send = async () => {
    await api.tabs.sendMessage(tabId, command, { frameId: 0 });
    return true;
  };
  try {
    return await send();
  } catch {
    // The tab was open before the extension was installed or updated: add the script now.
    try {
      await api.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
      return await send();
    } catch {
      return false;
    }
  }
}

/** A short sign on the toolbar icon, for pages where the keyword box cannot be shown. */
async function flashBadge(tabId: number, ok: boolean): Promise<void> {
  try {
    await api.action.setBadgeBackgroundColor({ tabId, color: ok ? "#4f6b00" : "#dc2648" });
    await api.action.setBadgeText({ tabId, text: ok ? "✓" : "!" });
    setTimeout(() => void api.action.setBadgeText({ tabId, text: "" }).catch(() => {}), 4000);
  } catch {
    // The tab is gone.
  }
}

/** Starts a save in a tab: with the keyword box when the page can show it, silently otherwise. */
async function startSave(tab: Tab, request: SaveRequest): Promise<void> {
  if (tab.id === undefined) return;
  if (await tell(tab.id, { type: "ml:begin-save", request })) return;
  const outcome = await runSave(request);
  await flashBadge(tab.id, outcome.ok);
}

async function startPageSave(tab: Tab): Promise<void> {
  if (tab.id === undefined || !tab.url) return;
  if (await tell(tab.id, { type: "ml:save-page" })) return;
  const outcome = await runSave({ type: "save-post", site: postSiteOf(tab.url) ?? "page", url: tab.url, hint: { title: tab.title } });
  await flashBadge(tab.id, outcome.ok);
}

/* ---------- Right-click menu ---------- */

async function onMenuClick(info: chrome.contextMenus.OnClickData, tab?: Tab): Promise<void> {
  if (!tab) return;
  const pageUrl = tab.url ?? info.pageUrl ?? "";
  if (info.menuItemId === MENU_PAGE) {
    await startPageSave(tab);
    return;
  }
  if ((info.menuItemId !== MENU_IMAGE && info.menuItemId !== MENU_VIDEO) || !info.srcUrl) return;
  const kind = info.menuItemId === MENU_VIDEO ? "video" : "image";
  // A streamed video has no file; on a post or video page its link is saved instead.
  if (kind === "video" && info.srcUrl.startsWith("blob:") && postSiteOf(pageUrl)) {
    await startPageSave(tab);
    return;
  }
  await startSave(tab, { type: "save-media", media: { kind, url: info.srcUrl }, pageUrl, pageTitle: tab.title ?? "" });
}

api.contextMenus.onClicked.addListener((info, tab) => void onMenuClick(info, tab));

/* ---------- Connecting ---------- */

async function openConnect(): Promise<void> {
  await registerConnectScript();
  const { appUrl } = await read("appUrl");
  const tab = await api.tabs.create({ url: `${appUrl}${CONNECT_PATH}` });
  if (tab.id !== undefined) await write({ pendingConnect: { tabId: tab.id, at: Date.now() } });
}

/** True when the message comes from the top frame of `path` on the configured app, and from nowhere else. */
async function fromAppPage(sender: Sender, path: string): Promise<boolean> {
  if (sender.id !== api.runtime.id || !sender.tab || sender.frameId !== 0 || !sender.url) return false;
  const { appUrl } = await read("appUrl");
  return isAppPage(sender.url, appUrl, path);
}

async function connectHello(sender: Sender): Promise<ConnectHello> {
  if (!(await fromAppPage(sender, CONNECT_PATH))) return { ok: false };
  const { me, token, tokenId } = await read("me", "token", "tokenId");
  return {
    ok: true,
    browser: browserName(),
    version: api.runtime.getManifest().version,
    connectedUserId: token ? (me?.user.id ?? null) : null,
    previousTokenId: token ? tokenId : null,
  };
}

/** After a login the app lands on the library; the tab that was opened for connecting goes back to the connect page. */
async function connectReturn(sender: Sender): Promise<ConnectReturn> {
  if (!(await fromAppPage(sender, "/app"))) return { go: false };
  const { pendingConnect, token } = await read("pendingConnect", "token");
  if (!pendingConnect || pendingConnect.tabId !== sender.tab?.id) return { go: false };
  // Once only: afterwards the library opens in this tab like in any other.
  await write({ pendingConnect: null });
  return { go: !token && Date.now() - pendingConnect.at < PENDING_CONNECT_MS };
}

/** The connect page hands over a fresh token. It is checked against the app before it is kept. */
async function connectToken(sender: Sender, token: string, tokenId: string): Promise<Done> {
  if (!(await fromAppPage(sender, CONNECT_PATH))) return failure("refused", "This page is not allowed to connect the extension.");
  if (!TOKEN_SHAPE.test(token)) return failure("refused", "The connection the page sent was not valid. Reload the page and try again.");
  const { appUrl, me: before } = await read("appUrl", "me");
  try {
    const me = await loadMe({ appUrl, token, tokenId });
    // Another account: what was remembered about the old one goes.
    if (before && before.user.id !== me.user.id) await forgetAccount();
    await write({ token, tokenId, me, pendingConnect: null });
    return { ok: true };
  } catch (error) {
    if (error instanceof AppError && error.code === "not-connected") {
      return failure("refused", "The app did not accept the new connection. Reload the page and try again.");
    }
    return toFailure(error);
  }
}

/* ---------- Messages ---------- */

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

async function thumbnail(userId: string, memeId: string): Promise<DataAnswer> {
  try {
    const blob = await loadThumbnail(await getConnection(), userId, memeId);
    return { data: `data:${blob.type || "image/webp"};base64,${toBase64(await blob.arrayBuffer())}` };
  } catch {
    return { data: null };
  }
}

async function font(): Promise<DataAnswer> {
  try {
    const response = await fetch(api.runtime.getURL("fonts/geist-latin.woff2"));
    return { data: toBase64(await response.arrayBuffer()) };
  } catch {
    return { data: null };
  }
}

const NOT_ALLOWED = failure("failed", "Something went wrong in the extension. Reload this page and try again.");

/**
 * What the script on a web page is told when a save failed. It shows these words only in the rare case
 * that the keyword box cannot be shown; they say what kind of problem it was and nothing the library said.
 */
const FOR_THE_PAGE: Record<FailureCode, string> = {
  "not-connected": "This browser is not connected to your library. Click the Meme Library icon in the toolbar and connect it, then save again.",
  "too-large": "That file is too large for your library.",
  refused: "This could not be saved from this page. Try opening the picture or video in its own tab and saving it there.",
  unreachable: "Your library did not answer. Check your internet connection, or the address in the extension's settings.",
  failed: "Something went wrong while saving. Please try again.",
};

/**
 * Every message is answered according to who sent it, as the browser reports the sender (a web page
 * cannot make that up, and cannot send messages here at all):
 *  - the script on a web page may start saves and is told only whether they worked;
 *  - the keyword box, the extension's own page inside a frame, is told the person's keywords and
 *    saved memes, and only for a save that was started in the tab it sits in (see panels.ts);
 *  - the popup may save the tab it points at.
 */
async function handle(message: BackgroundRequest, sender: Sender): Promise<unknown> {
  const root = api.runtime.getURL("");
  const caller: Caller = { tabId: sender.tab?.id, frameId: sender.frameId, url: sender.url };
  const fromPage = isPageCaller(caller, root);
  const fromBox = isPanelCaller(caller, api.runtime.getURL("panel.html"));
  const fromPopup = isOwnPage(sender.url, api.runtime.getURL("popup.html"));
  const tabId = caller.tabId as number;
  const saveId = "saveId" in message ? message.saveId : null;
  if (saveId !== null && !isSaveId(saveId)) return NOT_ALLOWED;

  switch (message.type) {
    /* The script on a web page. */
    case "panel-open":
      // Sent the moment a save button is pressed, before the save itself: it writes the save down.
      if (!fromPage || !(await beginPanel(tabId, message.saveId, message.preview))) return NOT_ALLOWED;
      return { ok: true };
    case "save-media":
    case "save-post": {
      if (!fromPage) return NOT_ALLOWED;
      const outcome = await runSave(message);
      // The keyword box of this save hears how it went, with the person's keywords.
      await settlePanel(tabId, message.saveId, outcome);
      // The page script hears whether it worked, and for a failure which kind, in words of the extension's
      // own. What the library answered in detail is for the keyword box only.
      const reply: SaveReply = outcome.ok ? { ok: true } : failure(outcome.code, FOR_THE_PAGE[outcome.code] ?? FOR_THE_PAGE.failed);
      return reply;
    }
    case "panel-failed": {
      if (!fromPage) return NOT_ALLOWED;
      const problem = message.failure;
      const known = problem && problem.ok === false && typeof problem.message === "string" && typeof problem.code === "string";
      await settlePanel(tabId, message.saveId, known ? failure(problem.code, problem.message.slice(0, 600)) : NOT_ALLOWED);
      return { ok: true };
    }
    case "panel-finish":
      if (fromPage) await finishPanel(tabId, message.saveId);
      return { ok: true };
    case "panel-abandon":
      if (fromPage) await abandonPanel(tabId, message.saveId);
      return { ok: true };
    case "font":
      return font();

    /* The keyword box. */
    case "panel-hello":
      return fromBox ? attachPanel(caller, message.saveId) : ({ ok: false } satisfies PanelHello);
    case "panel-outcome":
      return fromBox ? panelOutcome(caller, message.saveId) : null;
    case "panel-keywords":
      return fromBox ? panelKeywords(caller, message.saveId, message.keywords, message.mode, message.later === true) : NOT_ALLOWED;
    case "panel-thumbnail": {
      const meme = fromBox ? await panelMeme(caller, message.saveId) : null;
      return meme ? thumbnail(meme.userId, meme.memeId) : ({ data: null } satisfies DataAnswer);
    }
    case "panel-retry":
      return fromBox ? retryPanel(caller, message.saveId) : NOT_ALLOWED;
    case "panel-close":
      if (fromBox) await closePanel(caller, message.saveId, message.later);
      return { ok: true };

    /* The popup, and the "Connect" button in the keyword box. */
    case "open-connect":
      if (!fromPopup && !fromBox) return { ok: false };
      await openConnect();
      return { ok: true };
    case "save-tab": {
      // Only the popup may point at a tab; a web page's script may not.
      if (!fromPopup) return { ok: false };
      await startPageSave(await api.tabs.get(message.tabId));
      return { ok: true };
    }

    /* The script on the app's connect page. */
    case "connect-hello":
      return connectHello(sender);
    case "connect-return":
      return connectReturn(sender);
    case "connect-token":
      return connectToken(sender, message.token, message.tokenId);
    default:
      return undefined;
  }
}

api.runtime.onMessage.addListener((message: BackgroundRequest, sender, respond) => {
  // Only this extension's own pages and content scripts are heard.
  if (sender.id !== api.runtime.id || typeof message?.type !== "string") return;
  handle(message, sender).then(respond, () => respond(failure("failed", "Something went wrong in the extension. Please try again.")));
  return true;
});

// A closed tab takes the records of its saves with it.
api.tabs.onRemoved.addListener((tabId) => void dropPanels(tabId));

// When the app address is changed in the popup, the connect script moves with it.
api.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && "appUrl" in changes) void registerConnectScript();
});

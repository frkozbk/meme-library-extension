// The popup: who is connected, where saves go, "Save this page", the last few
// saves, and a small settings area. It is one of the extension's own pages, so
// it may read the stored connection and talk to the app directly.

import { AppError, loadMe, loadThumbnail, removeOwnConnection } from "../shared/app-api";
import { api, ask } from "../shared/browser";
import { PRODUCT_NAME } from "../shared/config";
import { normalizeAppUrl } from "../shared/links";
import { getHoverSetting, setHoverSetting } from "../shared/settings";
import { postSiteOf, type PostSite } from "../shared/sites";
import { forgetAccount, read, write, type Me, type RecentSave } from "../shared/store";
import { append, clear, h, icon } from "../ui/dom";

type Notice = { tone: "info" | "warn" | "bad"; text: string };

type State = {
  view: "main" | "settings";
  ready: boolean;
  appUrl: string;
  token: string | null;
  me: Me | null;
  libraryId: string | null;
  recent: RecentSave[];
  hover: boolean;
  tab: { id: number; site: PostSite | null } | null;
  notice: Notice | null;
  addressError: string | null;
  saving: boolean;
  disconnecting: boolean;
};

const state: State = {
  view: "main",
  ready: false,
  appUrl: "",
  token: null,
  me: null,
  libraryId: null,
  recent: [],
  hover: true,
  tab: null,
  notice: null,
  addressError: null,
  saving: false,
  disconnecting: false,
};

const RECENT_SHOWN = 8;
const app = document.getElementById("app") as HTMLElement;
/** Thumbnails already fetched, as local blob links. */
const pictures = new Map<string, string>();
/** popup.html?tab=<id> shows the popup for that tab instead of the active one (the end-to-end tests use it). */
const pinnedTab = new URLSearchParams(location.search).get("tab");
/** True when this page is open as an ordinary tab rather than as the toolbar popup. */
let inTab = false;

/** The toolbar popup gets out of the way after an action that continues on a page; an ordinary tab stays. */
function closePopup(): void {
  if (!inTab) window.close();
}

/* ---------- Data ---------- */

async function readStored(): Promise<void> {
  const stored = await read("appUrl", "token", "me", "libraryId", "recent");
  Object.assign(state, stored);
}

async function findTab(): Promise<void> {
  try {
    const tab = pinnedTab
      ? await api.tabs.get(Number(pinnedTab))
      : (await api.tabs.query({ active: true, currentWindow: true }))[0];
    state.tab = tab?.id !== undefined ? { id: tab.id, site: postSiteOf(tab.url) } : null;
  } catch {
    state.tab = null;
  }
}

/** Checks the connection and brings the libraries up to date. */
async function refresh(): Promise<void> {
  if (!state.token) return;
  try {
    state.me = await loadMe({ appUrl: state.appUrl, token: state.token, tokenId: null });
    if (state.notice?.tone === "warn") state.notice = null;
  } catch (error) {
    if (error instanceof AppError && error.code === "not-connected") {
      await readStored();
      state.notice = { tone: "warn", text: `This browser's connection was removed in ${PRODUCT_NAME}. Connect again to keep saving.` };
    } else if (error instanceof AppError) {
      state.notice = { tone: "warn", text: error.message };
    }
  }
  render();
}

/* ---------- Actions ---------- */

async function connect(): Promise<void> {
  await ask({ type: "open-connect" });
  closePopup();
}

async function saveThisPage(): Promise<void> {
  if (!state.tab || state.saving) return;
  state.saving = true;
  render();
  await ask({ type: "save-tab", tabId: state.tab.id });
  // The keyword box opens on the page itself.
  closePopup();
  state.saving = false;
  render();
}

async function chooseLibrary(id: string): Promise<void> {
  const first = state.me?.libraries[0]?.id;
  state.libraryId = id === first ? null : id;
  await write({ libraryId: state.libraryId });
}

async function saveAddress(raw: string): Promise<void> {
  const next = normalizeAppUrl(raw);
  if (!next) {
    state.addressError = "That does not look like a web address. It should look like https://example.com";
    render();
    return;
  }
  state.addressError = null;
  if (next !== state.appUrl) {
    // A token belongs to one app; it must never be sent to another address.
    const wasConnected = Boolean(state.token);
    await forgetAccount();
    await write({ appUrl: next });
    await readStored();
    state.notice = {
      tone: "info",
      text: wasConnected ? "Address changed. Connect again to use the library at the new address." : "Address saved. Now connect.",
    };
    state.view = "main";
  } else {
    state.notice = null;
    state.view = "main";
  }
  render();
}

async function disconnect(): Promise<void> {
  if (state.disconnecting) return;
  state.disconnecting = true;
  render();
  // The app removes this browser's connection too, so the access token stops working everywhere.
  // If the app cannot be reached, the token is only forgotten here, and the notice says so.
  const removed = await removeOwnConnection({ appUrl: state.appUrl, token: state.token, tokenId: null });
  await forgetAccount();
  await readStored();
  state.disconnecting = false;
  state.view = "main";
  state.notice = {
    tone: removed ? "info" : "warn",
    text: removed
      ? `Disconnected. This browser can no longer save to your library.`
      : `Disconnected here. ${PRODUCT_NAME} could not be reached, so the connection is still listed there under Settings; remove it there too.`,
  };
  render();
}

function open(path: string): void {
  void api.tabs.create({ url: `${state.appUrl}${path}` });
  closePopup();
}

/* ---------- Views ---------- */

function noticeBox(): HTMLElement | null {
  if (!state.notice) return null;
  return h("p", { class: `notice ${state.notice.tone === "info" ? "" : state.notice.tone}`, attrs: { role: "status" }, text: state.notice.text });
}

function welcomeView(): HTMLElement {
  return h(
    "section",
    { class: "view welcome" },
    noticeBox(),
    icon("mark", "mark"),
    h("h1", { text: "Save memes from any website" }),
    h("p", {
      class: "lead",
      text: "Right-click a picture or video, or press Save on pictures, X, Instagram and YouTube. It lands in your library, ready for your keywords.",
    }),
    h("button", { class: "btn primary large wide", attrs: { type: "button", id: "connect" }, on: { click: () => void connect() } }, "Connect"),
    h("p", { class: "fine", text: `Opens ${PRODUCT_NAME} in a new tab, where you confirm with one click.` }),
  );
}

const SAVE_LABELS: Record<PostSite, string> = {
  x: "Save this post",
  instagram: "Save this post",
  youtube: "Save this video",
  page: "Save this page",
};

function recentTile(save: RecentSave): HTMLElement {
  const badge = save.kind === "video" ? "VIDEO" : save.kind === "youtube" ? "YT" : save.kind === "animated" ? "GIF" : null;
  const words = save.keywords.length ? save.keywords.join(", ") : "No keywords yet";
  const tile = h(
    "button",
    {
      class: "tile",
      attrs: {
        type: "button",
        title: `${words}. Open your library.`,
        "aria-label": `Saved meme: ${words}. Open your library.`,
        style: `background-color: ${/^#[0-9a-f]{3,8}$/i.test(save.color) ? save.color : "transparent"}`,
        "data-bare": save.keywords.length ? null : true,
      },
      on: { click: () => open("/app") },
    },
    badge ? h("span", { class: "kind", text: badge }) : null,
  );
  void showPicture(tile, save);
  return tile;
}

/** Thumbnails are private, so each one is fetched with the access token and shown from memory. */
async function showPicture(tile: HTMLElement, save: RecentSave): Promise<void> {
  let link = pictures.get(save.id);
  if (!link && state.token) {
    try {
      const blob = await loadThumbnail({ appUrl: state.appUrl, token: state.token, tokenId: null }, save.userId, save.id);
      link = URL.createObjectURL(blob);
      pictures.set(save.id, link);
    } catch (error) {
      // Deleted in the library since: it leaves the list.
      if (error instanceof AppError && error.status === 404) {
        const { recent } = await read("recent");
        await write({ recent: recent.filter((entry) => entry.id !== save.id) });
      }
      return;
    }
  }
  if (link) tile.prepend(h("img", { attrs: { src: link, alt: "" } }));
}

function mainView(me: Me): HTMLElement {
  const shown = state.recent.slice(0, RECENT_SHOWN);
  const bare = shown.some((save) => !save.keywords.length);
  const library = state.libraryId && me.libraries.some((entry) => entry.id === state.libraryId) ? state.libraryId : me.libraries[0]?.id;

  return h(
    "section",
    { class: "view" },
    noticeBox(),
    h(
      "div",
      { class: "account" },
      h("span", { class: "avatar", attrs: { "aria-hidden": "true" }, text: (me.user.name || me.user.email).slice(0, 1) }),
      h(
        "div",
        { class: "who" },
        h("p", { class: "name", attrs: { id: "account-name" }, text: me.user.name || me.user.email }),
        me.user.name && me.user.name !== me.user.email ? h("p", { class: "email", text: me.user.email }) : null,
      ),
      h("span", { class: "status", text: "Connected" }),
    ),
    h(
      "div",
      { class: "field" },
      h("label", { class: "label", attrs: { for: "library" }, text: "Save into" }),
      h(
        "select",
        {
          class: "select",
          attrs: { id: "library" },
          on: { change: (event) => void chooseLibrary((event.target as HTMLSelectElement).value) },
        },
        ...me.libraries.map((entry) => h("option", { attrs: { value: entry.id, selected: entry.id === library }, text: entry.name })),
      ),
    ),
    state.tab?.site
      ? h(
          "button",
          { class: "btn primary large wide", attrs: { type: "button", id: "save-page", disabled: state.saving }, on: { click: () => void saveThisPage() } },
          state.saving ? "Saving…" : SAVE_LABELS[state.tab.site],
        )
      : h(
          "p",
          { class: "hint" },
          icon("mark"),
          h("span", {}, h("b", { text: "Right-click" }), " a picture or video, or hover a picture and press ", h("b", { text: "Save" }), "."),
        ),
    h("p", { class: "heading", text: "Last saved" }),
    shown.length
      ? h("div", { class: "recent", attrs: { id: "recent" } }, ...shown.map(recentTile))
      : h("p", { class: "empty", text: "Nothing saved from this browser yet. Your saves will show up here." }),
    bare ? h("p", { class: "legend", text: "Still needs keywords" }) : null,
    h(
      "button",
      { class: "btn wide", attrs: { type: "button", id: "open-library" }, on: { click: () => open("/app") } },
      "Open library",
      icon("external"),
    ),
  );
}

function settingsView(): HTMLElement {
  const address = h("input", {
    class: "text",
    attrs: { id: "app-url", type: "url", value: state.appUrl, spellcheck: "false", autocomplete: "off", placeholder: "https://…" },
  });
  const submit = () => void saveAddress(address.value);
  address.addEventListener("keydown", (event) => {
    if (event.key === "Enter") submit();
  });

  return h(
    "section",
    { class: "view" },
    h(
      "div",
      { class: "field" },
      h("label", { class: "label", attrs: { for: "app-url" }, text: `${PRODUCT_NAME} address` }),
      h("div", { class: "inline" }, address, h("button", { class: "btn", attrs: { type: "button", id: "save-url" }, on: { click: submit } }, "Save")),
      state.addressError ? h("p", { class: "error", attrs: { role: "alert" }, text: state.addressError }) : null,
      h("p", {
        class: "fine",
        text: state.token ? "Where your library lives. Changing it disconnects this browser." : "Where your library lives.",
      }),
    ),
    h("hr", { class: "rule" }),
    h(
      "div",
      { class: "row" },
      h(
        "div",
        { class: "about" },
        h("p", { class: "title", attrs: { id: "hover-title" }, text: "Save button on pictures" }),
        h("p", { class: "fine", text: "Shows a small Save button while the pointer is over a large picture." }),
      ),
      h("button", {
        class: "switch",
        attrs: { type: "button", role: "switch", id: "hover-switch", "aria-checked": String(state.hover), "aria-labelledby": "hover-title" },
        on: {
          click: () => {
            state.hover = !state.hover;
            void setHoverSetting(state.hover);
            render();
          },
        },
      }),
    ),
    state.token ? h("hr", { class: "rule" }) : null,
    state.token
      ? h(
          "div",
          { class: "field" },
          h(
            "button",
            { class: "btn danger wide", attrs: { type: "button", id: "disconnect", disabled: state.disconnecting }, on: { click: () => void disconnect() } },
            state.disconnecting ? "Disconnecting…" : "Disconnect this browser",
          ),
          h(
            "p",
            { class: "fine" },
            `Removes this browser's connection, here and in ${PRODUCT_NAME}. Your connections are listed in `,
            h("a", { attrs: { href: `${state.appUrl}/settings`, target: "_blank", rel: "noreferrer" }, text: `${PRODUCT_NAME} settings` }),
            ".",
          ),
        )
      : null,
    h("p", { class: "fine", text: `Version ${api.runtime.getManifest().version}` }),
  );
}

function render(): void {
  const settings = state.view === "settings";
  const header = h(
    "header",
    { class: "top" },
    h("span", { class: "brand" }, icon("mark"), PRODUCT_NAME),
    h(
      "button",
      {
        class: "icon-btn",
        attrs: {
          type: "button",
          id: "settings",
          "aria-label": settings ? "Back" : "Settings",
          title: settings ? "Back" : "Settings",
          "aria-pressed": String(settings),
        },
        on: {
          click: () => {
            state.view = settings ? "main" : "settings";
            state.addressError = null;
            render();
          },
        },
      },
      icon(settings ? "back" : "gear"),
    ),
  );

  let body: HTMLElement;
  if (!state.ready) body = h("section", { class: "view" }, h("div", { class: "skeleton", attrs: { style: "height: 40px" } }), h("div", { class: "skeleton", attrs: { style: "height: 44px" } }));
  else if (settings) body = settingsView();
  else if (state.token && state.me) body = mainView(state.me);
  else if (state.token) body = h("section", { class: "view" }, noticeBox(), h("div", { class: "skeleton", attrs: { style: "height: 40px" } }), h("div", { class: "skeleton", attrs: { style: "height: 44px" } }));
  else body = welcomeView();

  clear(app);
  append(app, [header, body]);
}

/* ---------- Start ---------- */

async function start(): Promise<void> {
  render();
  await Promise.all([
    readStored(),
    findTab(),
    getHoverSetting().then((on) => (state.hover = on)),
    api.tabs.getCurrent().then(
      (tab) => (inTab = Boolean(tab)),
      () => {},
    ),
  ]);
  state.ready = true;
  render();
  await refresh();

  // The connection can change while the popup is open (connecting happens in another tab).
  api.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (!("token" in changes || "me" in changes || "recent" in changes || "appUrl" in changes)) return;
    void readStored().then(() => {
      if (state.token && state.notice?.tone !== "bad") state.notice = null;
      render();
    });
  });
}

void start();

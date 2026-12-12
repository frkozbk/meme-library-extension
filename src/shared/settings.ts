// The two things the script on web pages needs to know: whether the hover
// button is on, and which site is the Meme Library app itself (your own library
// needs no Save buttons). They are kept in the browser's synced extension
// storage, apart from the access token, which stays in local storage that only
// the extension's own pages and background can read.

import { api } from "./browser";
import { DEFAULT_APP_URL } from "./config";

const HOVER = "hoverButton";
const APP = "appOrigin";

export type PageSettings = { hover: boolean; appOrigin: string };

export async function getPageSettings(): Promise<PageSettings> {
  try {
    const stored = await api.storage.sync.get([HOVER, APP]);
    return { hover: stored[HOVER] !== false, appOrigin: typeof stored[APP] === "string" ? stored[APP] : DEFAULT_APP_URL };
  } catch {
    return { hover: true, appOrigin: DEFAULT_APP_URL };
  }
}

export async function getHoverSetting(): Promise<boolean> {
  return (await getPageSettings()).hover;
}

export async function setHoverSetting(on: boolean): Promise<void> {
  await api.storage.sync.set({ [HOVER]: on });
}

/** Tells the page scripts where the app lives. The address itself is no secret; the token never goes here. */
export async function setAppOrigin(origin: string): Promise<void> {
  try {
    const stored = await api.storage.sync.get(APP);
    if (stored[APP] !== origin) await api.storage.sync.set({ [APP]: origin });
  } catch {
    // Without it the hover button merely also shows inside the library.
  }
}

/** Calls `listener` with the new settings whenever one of them changes. */
export function watchPageSettings(listener: (settings: PageSettings) => void): void {
  api.storage.onChanged.addListener((changes, area) => {
    if (area === "sync" && (HOVER in changes || APP in changes)) void getPageSettings().then(listener);
  });
}

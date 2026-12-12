// Adds the save button to posts on X and saves a post when it is pressed.
// What X's pages look like is described in ./x.ts; this file only uses it.

import { parseXPostLink } from "../../shared/links";
import { X_PROBE, X_PROBE_HERE, X_TAKEN_OVER } from "../../shared/x-events";
import { runSave } from "../save";
import { createSiteButton, pageIsDark, toneButton, watchPage, type SiteButton } from "../site-button";
import { findXActionRow, isTopLevelXPost, readXPost, xButtonSlot, X_SELECTORS, type XPost } from "./x";

const buttons = new WeakMap<Element, SiteButton>();

/**
 * X sends finished HTML and lets its scripts take it over afterwards. A button
 * added to a post before that makes X rebuild the post, so each post gets its
 * button only once X manages it. The helper in the page's own world
 * (content/x-probe.ts) tells; without an answer the button is added after a wait.
 */
const firstSeen = new WeakMap<Element, number>();
const readySince = new WeakMap<Element, number>();
const WAIT_WITH_HELPER_MS = 15_000;
const WAIT_WITHOUT_HELPER_MS = 4_000;
/** A short pause after X has taken a post over, so X is certainly done with it. */
const SETTLE_MS = 250;
const RECHECK_MS = 300;
let recheck = 0;

function takenOver(article: Element): boolean {
  let here = false;
  let ready = false;
  const onHere = () => (here = true);
  const onReady = () => (ready = true);
  // The helper answers while the question is still being asked (events are delivered at once).
  article.addEventListener(X_PROBE_HERE, onHere);
  article.addEventListener(X_TAKEN_OVER, onReady);
  article.dispatchEvent(new CustomEvent(X_PROBE, { bubbles: true }));
  article.removeEventListener(X_PROBE_HERE, onHere);
  article.removeEventListener(X_TAKEN_OVER, onReady);

  const now = Date.now();
  if (ready) {
    const since = readySince.get(article) ?? now;
    readySince.set(article, since);
    return now - since >= SETTLE_MS;
  }
  const since = firstSeen.get(article) ?? now;
  firstSeen.set(article, since);
  return now - since > (here ? WAIT_WITH_HELPER_MS : WAIT_WITHOUT_HELPER_MS);
}

function save(post: XPost, button?: SiteButton): void {
  button?.setState("saving");
  runSave({ type: "save-post", site: "x", url: post.link.url, hint: post.hint }, post.preview, (saved) =>
    button?.setState(saved ? "saved" : "idle"),
  );
}

/** Adds the button to a post. Returns false when the post has to be looked at again later. */
function addButton(article: Element): boolean {
  const existing = buttons.get(article);
  if (existing?.host.isConnected) return true;
  const row = findXActionRow(article);
  // Ads and placeholders have no link of their own; they get no button.
  if (!row || !readXPost(article, location.href)) return true;
  if (!takenOver(article)) return false;

  const button =
    existing ??
    createSiteButton({
      variant: "x",
      title: "Save to Meme Library",
      onClick: (self) => {
        // Read again at the moment of the click: pictures may have loaded since the button was added.
        const post = readXPost(article, location.href);
        if (post) save(post, self);
      },
    });
  // The colour of X's own icons in this row, so the button matches every X theme.
  const sample = row.querySelector("svg") ?? row.querySelector("button") ?? row;
  toneButton(button, { color: getComputedStyle(sample).color, dark: pageIsDark() });
  xButtonSlot(row).appendChild(button.host);
  buttons.set(article, button);
  return true;
}

function scan(): void {
  let waiting = false;
  for (const article of Array.from(document.querySelectorAll(X_SELECTORS.post))) {
    if (isTopLevelXPost(article) && !addButton(article)) waiting = true;
  }
  // X taking a post over changes nothing in the page that could be watched, so posts that wait are looked at again.
  if (waiting && !recheck) {
    recheck = window.setTimeout(() => {
      recheck = 0;
      scan();
    }, RECHECK_MS);
  }
}

export function startX(): void {
  watchPage(scan);
}

/** "Save this page" on X: the post the address names, read from the page when it is there. */
export function saveXPage(): boolean {
  const page = parseXPostLink(location.href);
  if (!page) return false;
  for (const article of Array.from(document.querySelectorAll(X_SELECTORS.post))) {
    if (!isTopLevelXPost(article)) continue;
    const post = readXPost(article, location.href);
    if (post?.link.id === page.id) {
      save(post, buttons.get(article));
      return true;
    }
  }
  runSave({ type: "save-post", site: "x", url: page.url }, null);
  return true;
}

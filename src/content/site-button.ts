// A save button that is placed among a site's own buttons. The element put
// into the page is an unknown tag with a closed shadow root: the site's styles
// do not reach inside, and ours do not leak out.

import siteButtonCss from "../ui/site-button.css";
import { adoptStyles, clear, h, icon } from "../ui/dom";

export type ButtonState = "idle" | "saving" | "saved";

export type SiteButton = {
  /** The element to insert into the page. */
  host: HTMLElement;
  setState(state: ButtonState): void;
  state(): ButtonState;
};

type Options = {
  /** x: round icon button. yt: pill with a label. shorts: round button with a label under it. */
  variant: "x" | "yt" | "shorts";
  /** Tooltip and name for screen readers. */
  title: string;
  /** Visible words (YouTube only). */
  label?: string;
  savedLabel?: string;
  onClick(button: SiteButton): void;
};

/** Events that must not reach the site: on X a click anywhere in a post opens it, and keys are shortcuts. */
const KEPT_EVENTS = ["click", "dblclick", "mousedown", "mouseup", "pointerdown", "pointerup", "touchstart", "touchend", "keydown", "keyup", "keypress"];

/** True when the page itself is dark, whatever the browser prefers. */
export function pageIsDark(): boolean {
  for (const element of [document.body, document.documentElement]) {
    if (!element) continue;
    const match = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(getComputedStyle(element).backgroundColor);
    if (!match || (match[4] !== undefined && Number(match[4]) < 0.5)) continue;
    return 0.2126 * Number(match[1]) + 0.7152 * Number(match[2]) + 0.0722 * Number(match[3]) < 128;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/** Fits the button's colours to the page: the site's own icon colour, and our accent in the shade that reads on it. */
export function toneButton(button: SiteButton, tone: { color: string; dark: boolean }): void {
  const set = (name: string, value: string) => button.host.style.setProperty(name, value);
  set("--ml-color", tone.color);
  set("--ml-accent", tone.dark ? "#d4f24a" : "#4f6b00");
  set("--ml-tint", tone.dark ? "rgb(212 242 74 / 0.14)" : "rgb(126 163 0 / 0.16)");
  set("--ml-on-solid", tone.dark ? "#151a05" : "#ffffff");
  set("--ml-fill", tone.dark ? "rgb(255 255 255 / 0.1)" : "rgb(0 0 0 / 0.05)");
  set("--ml-fill-hover", tone.dark ? "rgb(255 255 255 / 0.2)" : "rgb(0 0 0 / 0.1)");
}

export function createSiteButton(options: Options): SiteButton {
  const host = document.createElement("meme-library-save");
  host.style.cssText = "all: initial; display: inline-flex; align-items: center; vertical-align: middle;";
  const root = host.attachShadow({ mode: "closed" });
  adoptStyles(root, siteButtonCss);

  let current: ButtonState = "idle";
  const picture = h("span", { attrs: { style: "display: contents" } });
  const words = options.label ? h("span", { text: options.label }) : null;
  const element = h("button", { class: options.variant, attrs: { type: "button", title: options.title, "aria-label": options.title } });
  if (options.variant === "shorts") element.append(h("span", { class: "disc" }, picture), ...(words ? [words] : []));
  else element.append(picture, ...(words ? [words] : []));
  root.appendChild(element);

  const api: SiteButton = {
    host,
    state: () => current,
    setState(next) {
      current = next;
      clear(picture);
      picture.appendChild(next === "saving" ? h("span", { class: "spinner" }) : icon(next === "saved" ? "markSolid" : "markLine"));
      if (next === "idle") element.removeAttribute("data-state");
      else element.setAttribute("data-state", next);
      if (words) words.textContent = next === "saved" ? (options.savedLabel ?? options.label ?? "") : (options.label ?? "");
      const title = next === "saved" ? "Saved to Meme Library. Press to add keywords again." : options.title;
      element.title = title;
      element.setAttribute("aria-label", title);
    },
  };
  api.setState("idle");

  for (const type of KEPT_EVENTS) host.addEventListener(type, (event) => event.stopPropagation());
  // A mouse click must not pull the focus away from where the person was on the page.
  element.addEventListener("mousedown", (event) => event.preventDefault());
  element.addEventListener("click", (event) => {
    event.preventDefault();
    // Only a person's own click or key press saves; a click made up by a page's script does nothing.
    if (!event.isTrusted) return;
    if (current !== "saving") options.onClick(api);
  });
  return api;
}

/**
 * Runs `scan` now and again whenever the page changes, at most a few times a
 * second. Sites like X and YouTube build their pages bit by bit and swap
 * content without loading a new page, so buttons are added as posts appear.
 */
export function watchPage(scan: () => void, everyMs = 300): void {
  let timer = 0;
  const run = () => {
    timer = 0;
    try {
      scan();
    } catch {
      // The site changed its markup; the button is simply not added.
    }
  };
  const schedule = () => {
    if (!timer) timer = window.setTimeout(run, everyMs);
  };
  new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true });
  run();
}

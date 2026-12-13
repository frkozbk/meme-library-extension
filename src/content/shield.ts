// Keeps what happens on the extension's own layer from looking like something
// that happened on the page.
//
// The layer is a closed shadow root, but keyboard and focus events that start
// inside it still travel on to the page, where they look like key presses on a
// plain element. Sites listen for those: on YouTube "f" toggles full screen,
// on X "l" likes a post. So every keyboard, typing, clipboard and focus event
// that comes out of the extension's layer is stopped at the window, before any
// page script sees it.
//
// The keyword box needs no such help for what is typed into it: it lives in a
// frame of the extension's own, and key presses there never reach the page at
// all. What this file still catches is the focus moving into that frame, and
// keys pressed while the hover button has the focus.

const TYPES = [
  "keydown",
  "keyup",
  "keypress",
  "beforeinput",
  "input",
  "compositionstart",
  "compositionupdate",
  "compositionend",
  "paste",
  "copy",
  "cut",
  "focusin",
  "focusout",
] as const;

/** The element in the page that holds the extension's shadow root. */
let host: Element | null = null;
let installed = false;

function onEvent(event: Event) {
  // Events from inside a closed shadow root arrive with the host as their target.
  if (!host || event.target !== host) return;
  event.stopImmediatePropagation();
}

/**
 * Call as early as possible (the content script runs before the page's own
 * scripts), so these listeners come first in line.
 */
export function installShield(): void {
  if (installed) return;
  installed = true;
  for (const type of TYPES) window.addEventListener(type, onEvent, true);
}

/** Says which element is the extension's layer; from then on its keyboard and focus events stay private. */
export function shieldHost(element: Element): void {
  host = element;
}

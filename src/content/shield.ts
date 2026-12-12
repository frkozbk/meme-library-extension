// Keeps typing in the keyword box private and harmless.
//
// The box lives in a closed shadow root, but keyboard events still travel on
// to the page, where they look like key presses on a plain element. Sites
// listen for those: on YouTube "f" toggles full screen, on X "l" likes a post.
// So every keyboard, typing, clipboard and focus event that comes out of the
// extension's layer is stopped at the window, before any page script sees it,
// and handed to the box directly. The page never learns what was typed.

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
/** Receives the events that were kept from the page (the open keyword box). */
let handler: ((event: Event) => void) | null = null;
let installed = false;

function onEvent(event: Event) {
  // Events from inside a closed shadow root arrive with the host as their target.
  if (!host || event.target !== host) return;
  event.stopImmediatePropagation();
  handler?.(event);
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

/** Says who gets the events that were kept from the page. */
export function shieldHandler(next: ((event: Event) => void) | null): void {
  handler = next;
}

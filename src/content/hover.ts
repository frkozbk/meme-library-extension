// The small Save button that appears over a picture while the pointer is on it.
//
// It is not put into the page: it floats in the extension's own layer on top,
// placed over the picture's corner, so it cannot change a page's layout. It
// goes to a corner that is free: where a site has its own control (or a bar
// covers the picture) it moves down, or stays away.

import { clear, h, icon } from "../ui/dom";
import { getUi, isOurs } from "./host";
import { placeHoverButton } from "./hover-rules";

/** Something under the pointer that can be saved. */
export type HoverTarget = {
  /** The picture or video; the button sits on its corner. */
  element: Element;
  /** Starts the save. Call `done` when it has finished. */
  start(done: (saved: boolean) => void): void;
};

/** Looks at the elements under the pointer, topmost first, and says what could be saved there. */
export type Resolver = (stack: Element[]) => HoverTarget | null;

const STACK_DEPTH = 8;
const CHECK_EVERY_MS = 70;
const HIDE_AFTER_MS = 140;
/** Height of the button, and the distance it keeps from edges and from things in its way. */
const BUTTON_SIZE = 30;
const GAP = 8;
const CONTROLS = 'button, [role="button"], input, select, textarea, summary, [contenteditable=""], [contenteditable="true"]';

/**
 * True when `entry`, which lies over the picture at the spot the button would take,
 * is something the button must not cover: one of the site's own controls, or a
 * bar that floats over the page (a sticky header).
 */
function inTheWay(entry: Element, picture: Element): boolean {
  const control = entry.closest(CONTROLS);
  if (control && !control.contains(picture)) return true;
  for (let node: Element | null = entry; node && !node.contains(picture); node = node.parentElement) {
    const position = getComputedStyle(node).position;
    if (position === "fixed" || position === "sticky") return true;
  }
  return false;
}

export function startHover(resolve: Resolver): { setEnabled(on: boolean): void } {
  let enabled = true;
  let button: HTMLButtonElement | null = null;
  let label: HTMLElement | null = null;
  let target: HoverTarget | null = null;
  let pointer: { x: number; y: number } | null = null;
  let lastCheck = 0;
  let pending = 0;
  let hideTimer: number | undefined;
  const saved = new WeakSet<Element>();
  const busy = new WeakSet<Element>();
  /** Holds the button's icon: our mark, or a tick once the picture is saved. */
  const picture = h("span", { attrs: { style: "display: contents" } });

  const ensureButton = (): HTMLButtonElement => {
    if (button) return button;
    label = h("span", { class: "label", text: "Save" });
    button = h(
      "button",
      {
        class: "hover",
        attrs: { type: "button", hidden: true, title: "Save to Meme Library", "aria-label": "Save to Meme Library" },
        on: {
          // A mouse click must not pull the focus away from where the person was on the page.
          mousedown: (event) => event.preventDefault(),
          click: (event) => {
            event.preventDefault();
            // Only a person's own click or key press saves; a click made up by a page's script does nothing.
            if (!event.isTrusted) return;
            // What lies under the button at this moment. A slideshow may have moved on to its next picture
            // since the pointer last moved, and then the picture the button was shown for is no longer there.
            const now = underButton();
            if (now && now.element !== target?.element) target = now;
            const current = target;
            if (!current || busy.has(current.element)) return;
            busy.add(current.element);
            current.start((ok) => {
              busy.delete(current.element);
              if (ok) saved.add(current.element);
              if (target === current) paint();
            });
          },
        },
      },
      picture,
      label,
    );
    getUi().layer.appendChild(button);
    return button;
  };

  /** What could be saved at the spot where the button sits, looking through the button itself. */
  const underButton = (): HoverTarget | null => {
    if (!button || button.hidden) return null;
    const rect = button.getBoundingClientRect();
    const stack = document.elementsFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2).filter((entry) => !isOurs(entry));
    return resolve(stack.slice(0, STACK_DEPTH));
  };

  const paint = () => {
    if (!button || !label || !target) return;
    const done = saved.has(target.element);
    label.textContent = done ? "Saved" : "Save";
    clear(picture);
    picture.appendChild(icon(done ? "check" : "mark"));
    button.toggleAttribute("data-state", false);
    if (done) button.setAttribute("data-state", "saved");
    const title = done ? "Saved to Meme Library. Press to add keywords." : "Save to Meme Library";
    button.title = title;
    button.setAttribute("aria-label", title);
  };

  const hide = () => {
    window.clearTimeout(hideTimer);
    hideTimer = undefined;
    target = null;
    if (button) button.hidden = true;
  };

  const hideSoon = () => {
    if (hideTimer === undefined) hideTimer = window.setTimeout(hide, HIDE_AFTER_MS);
  };

  /**
   * What is in the way of the button at one point over the picture: null when the
   * point is free, otherwise how far down the obstacle reaches (the picture itself
   * not being there counts as an obstacle that ends at this point).
   */
  const obstacleAt = (element: Element, x: number, y: number): number | null => {
    const above: Element[] = [];
    for (const entry of document.elementsFromPoint(x, y)) {
      if (isOurs(entry)) continue;
      if (entry === element) {
        const blocker = above.length > STACK_DEPTH ? above[0] : above.find((candidate) => inTheWay(candidate, element));
        return blocker ? Math.max(y, blocker.getBoundingClientRect().bottom) : null;
      }
      above.push(entry);
    }
    return y;
  };

  /** A spot on the picture's left edge where nothing of the site's sits on top of it. */
  const freeSpot = (element: Element): { left: number; top: number; compact: boolean } | null => {
    const rect = element.getBoundingClientRect();
    const spot = placeHoverButton(rect, { width: window.innerWidth, height: window.innerHeight });
    if (!spot) return null;
    const lowest = Math.min(rect.bottom, window.innerHeight) - BUTTON_SIZE - GAP;
    let top = spot.top;
    for (let tries = 0; tries < 6 && top <= lowest && top < spot.top + 260; tries += 1) {
      // The button's top and bottom edge must both be clear.
      const reach = [top + 3, top + BUTTON_SIZE - 3].map((y) => obstacleAt(element, spot.left + 14, y));
      const blockedUntil = Math.max(...reach.map((value) => value ?? -1));
      if (blockedUntil < 0) return { ...spot, top };
      // Move below whatever is in the way, with the same distance the button keeps from the picture's edge.
      top = Math.max(top + 12, Math.ceil(blockedUntil) + GAP);
    }
    return null;
  };

  const show = () => {
    if (!target) return;
    const spot = freeSpot(target.element);
    if (!spot) {
      hide();
      return;
    }
    const element = ensureButton();
    element.style.left = `${Math.round(spot.left)}px`;
    element.style.top = `${Math.round(spot.top)}px`;
    element.toggleAttribute("data-compact", spot.compact);
    paint();
    element.hidden = false;
  };

  const check = () => {
    pending = 0;
    lastCheck = performance.now();
    if (!enabled || !pointer) {
      hide();
      return;
    }
    const stack = document.elementsFromPoint(pointer.x, pointer.y);
    // The pointer is on our own button or keyword box: keep things as they are.
    if (stack[0] && isOurs(stack[0])) {
      window.clearTimeout(hideTimer);
      hideTimer = undefined;
      return;
    }
    const next = resolve(stack.slice(0, STACK_DEPTH));
    if (!next) {
      if (target) hideSoon();
      return;
    }
    window.clearTimeout(hideTimer);
    hideTimer = undefined;
    if (next.element !== target?.element) target = next;
    show();
  };

  const schedule = () => {
    if (pending) return;
    const wait = Math.max(0, CHECK_EVERY_MS - (performance.now() - lastCheck));
    pending = window.setTimeout(check, wait);
  };

  document.addEventListener(
    "mousemove",
    (event) => {
      pointer = { x: event.clientX, y: event.clientY };
      if (enabled) schedule();
    },
    { passive: true, capture: true },
  );
  // Scrolling moves pictures under a resting pointer.
  window.addEventListener("scroll", () => enabled && target && schedule(), { passive: true, capture: true });
  window.addEventListener("resize", () => enabled && target && schedule(), { passive: true });
  document.documentElement.addEventListener("mouseleave", () => {
    pointer = null;
    hideSoon();
  });

  return {
    setEnabled(on) {
      enabled = on;
      if (!on) hide();
    },
  };
}

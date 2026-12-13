// The one element the extension adds to a page for its own interface (the hover
// button and the frame that holds the keyword box). It sits outside the page's
// layout: fixed, zero-sized, on top, and everything inside is in a closed
// shadow root. A closed shadow root keeps styles apart; it does not keep text
// secret from the page, which is why nothing from the person's library is ever
// drawn in here (the keyword box is a page of the extension's own, in a frame).

import pageCss from "../ui/page.css";
import tokensCss from "../ui/tokens.css";
import { adoptStyles, forceStyles, h } from "../ui/dom";
import { shieldHost } from "./shield";

type Ui = { host: HTMLElement; root: ShadowRoot; layer: HTMLElement };

let ui: Ui | null = null;

/** Pointer events that should end at our interface instead of reaching the page's own click handlers. */
const POINTER_EVENTS = ["click", "dblclick", "auxclick", "mousedown", "mouseup", "pointerdown", "pointerup", "touchstart", "touchend", "contextmenu", "dragstart"];

export function getUi(): Ui {
  if (!ui) {
    const host = document.createElement("meme-library-ui");
    // `all: initial` first, so nothing the page says about elements applies; then the few things we need.
    forceStyles(host, {
      all: "initial",
      position: "fixed",
      top: "0",
      left: "0",
      width: "0",
      height: "0",
      "z-index": "2147483647",
      display: "block",
      "pointer-events": "none",
    });
    const root = host.attachShadow({ mode: "closed" });
    adoptStyles(root, tokensCss, pageCss);
    const layer = h("div", { class: "layer" });
    for (const type of POINTER_EVENTS) layer.addEventListener(type, (event) => event.stopPropagation());
    root.appendChild(layer);
    shieldHost(host);
    ui = { host, root, layer };
  }
  // Some sites replace their whole body; the element lives next to it and is put back if it was removed.
  if (!ui.host.isConnected) document.documentElement.appendChild(ui.host);
  return ui;
}

/** True when the pointer event happened on the extension's own interface. */
export function isOurs(target: EventTarget | null): boolean {
  return ui !== null && target === ui.host;
}

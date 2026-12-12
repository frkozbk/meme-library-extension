// The one script of the extension that runs inside a page's own world, and only on X.
//
// X sends its pages as finished HTML and then lets its scripts "take over"
// that HTML piece by piece. Adding a button to a post before its piece has been
// taken over makes X throw the piece away and build it again. Whether that has
// happened can only be seen from inside the page's own world, so this script
// answers one question for the rest of the extension: "has X taken over this
// element yet?" It reads nothing else and changes nothing.

import { X_PROBE, X_PROBE_HERE, X_TAKEN_OVER } from "../shared/x-events";

/** React, which X is built with, marks the elements it manages with properties named like this. */
const MANAGED = /^__react(Fiber|Props|InternalInstance)\$/;

const managed = (node: Element | null) => node !== null && Object.keys(node).some((key) => MANAGED.test(key));

document.addEventListener(
  X_PROBE,
  (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    // Says "the probe is here" for every question, so the asker can tell silence from "not yet".
    target.dispatchEvent(new CustomEvent(X_PROBE_HERE, { bubbles: true }));
    // X works through a post from top to bottom; its last button (in the row the save button joins) comes last.
    const buttons = target.querySelectorAll("button");
    const last = buttons.length ? buttons[buttons.length - 1] : target;
    if (managed(target) && managed(last)) target.dispatchEvent(new CustomEvent(X_TAKEN_OVER, { bubbles: true }));
  },
  true,
);

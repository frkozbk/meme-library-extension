// Holds the keyword box on a web page.
//
// The box itself is not drawn here. A web page can read text that is drawn
// into it, even inside a closed shadow root, and the box shows the person's
// keywords. So this script only puts an empty frame in the corner of the page
// and points it at the extension's own keyword box page (src/panel). All it
// passes along is the id of the save that was just started. What the box
// shows and what is typed into it stay inside the frame, where neither the web
// page nor this script can look.
//
// What is left to do here: create the frame, give it the keyboard focus, take
// it away when the box says it is done, and give the focus back.

import { api, ask } from "../shared/browser";
import { PANEL_IDLE_MS } from "../shared/config";
import { FAILURE_HEADLINES, failure, type PageCommand, type SaveReply } from "../shared/messages";
import { newSaveId } from "../shared/panel-rules";
import { h, icon } from "../ui/dom";
import { loadFont } from "./fonts";
import { getUi } from "./host";

type Options = {
  /** A picture to show at once, usually the one on the page. */
  preview: string | null;
  /** Does the save under the given id and says whether it worked. Called again for "Try again". */
  run(saveId: string): Promise<SaveReply>;
  /** Told when the save has finished, so the button that started it can show it. */
  onSaved?(saved: boolean): void;
};

/** A frame that has not shown its box after this long never will (a page can block or remove it). */
const ATTACH_WITHIN_MS = 6000;
/** The box fades out before its frame is taken away. */
const LEAVE_MS = 160;
/** A picture carried in a data: link can be huge; beyond this the box waits for the saved thumbnail instead. */
const MAX_PREVIEW_LENGTH = 200_000;

const EXTENSION_GONE = failure("failed", "The extension was updated or switched off. Reload this page and try again.");

let current: Holder | null = null;

/** Opens the keyword box for a save that is starting now. An open box is finished first. */
export function openPanel(options: Options): void {
  hideNotice();
  const focusBefore = current?.replace() ?? null;
  current = new Holder(options, focusBefore);
}

/** What the background says about the keyword box of this page. */
export function onPanelCommand(command: PageCommand): void {
  current?.hear(command);
}

/** False once the extension was updated, reloaded or switched off while this page stayed open. */
function extensionAlive(): boolean {
  try {
    return Boolean(api.runtime?.id);
  } catch {
    return false;
  }
}

class Holder {
  /** Names this save to the background and to the keyword box. It is random and says nothing about the person. */
  private readonly id = newSaveId((bytes) => crypto.getRandomValues(bytes));
  private frame: HTMLIFrameElement | null = null;
  private readonly restoreFocus: Element | null;
  /** The keyword box has loaded inside the frame. */
  private attached = false;
  /** The frame was taken away. */
  private gone = false;
  private watchdog: number | undefined;
  private reply: SaveReply | null = null;
  /** The frame could not be shown; a short notice says how the save went as soon as that is known. */
  private noticeOwed = false;
  private readonly scheme = window.matchMedia("(prefers-color-scheme: dark)");
  private readonly onScheme = () => this.frame?.style.setProperty("color-scheme", this.scheme.matches ? "dark" : "light");

  constructor(
    private readonly options: Options,
    /** Where the focus was before an earlier box took it. */
    focusBefore: Element | null = null,
  ) {
    const { host, layer } = getUi();
    // Where the focus goes back to when the box closes. Our own layer does not count.
    this.restoreFocus = document.activeElement === host ? focusBefore : document.activeElement;
    loadFont();

    if (!extensionAlive()) {
      // Nothing of the extension can be reached any more, not even its own page for the frame.
      this.gone = true;
      options.onSaved?.(false);
      showNotice(EXTENSION_GONE);
      return;
    }

    const preview = options.preview && options.preview.length <= MAX_PREVIEW_LENGTH ? options.preview : null;
    void ask({ type: "panel-open", saveId: this.id, preview });

    const frame = h("iframe", {
      class: "frame",
      attrs: { src: api.runtime.getURL(`panel.html#${this.id}`), title: "Meme Library: keywords for the meme you just saved" },
    });
    this.frame = frame;
    // The box follows the browser's light or dark setting; a frame only stays see-through around the
    // box when the frame element and the page inside it agree on which of the two it is.
    this.onScheme();
    this.scheme.addEventListener("change", this.onScheme);
    layer.appendChild(frame);
    // The keyboard goes to the frame at once, so keywords can be typed right after the click.
    frame.focus({ preventScroll: true });
    this.watchdog = window.setTimeout(() => this.giveUp(), ATTACH_WITHIN_MS);
    this.save();
  }

  private save(): void {
    void this.options.run(this.id).then((reply) => {
      this.reply = reply;
      this.options.onSaved?.(reply.ok);
      if (this.noticeOwed) {
        this.noticeOwed = false;
        showNotice(reply);
      }
    });
  }

  hear(command: PageCommand): void {
    if (this.gone || !("saveId" in command) || command.saveId !== this.id) return;
    if (command.type === "ml:panel-ready") {
      this.attached = true;
      window.clearTimeout(this.watchdog);
      // The frame keeps the keyboard unless the person has gone somewhere else in the meantime.
      const active = document.activeElement;
      const { host, root } = getUi();
      const elsewhere = active !== null && active !== host && active !== document.body && active !== this.restoreFocus;
      if (!elsewhere && root.activeElement !== this.frame) this.frame?.focus({ preventScroll: true });
    } else if (command.type === "ml:panel-closed") {
      const hadFocus = getUi().root.activeElement === this.frame;
      this.takeAway(hadFocus, LEAVE_MS);
    } else if (command.type === "ml:retry-save") {
      this.save();
    }
  }

  /**
   * A new save is starting: the box of this one stores what was typed and goes.
   * Returns where the focus was before this box took it, for the next box to give back.
   */
  replace(): Element | null {
    if (this.gone) return this.restoreFocus;
    const frame = this.frame;
    this.detach();
    if (frame) {
      // Out of sight at once; taken away when its keywords are on their way to the library.
      frame.style.setProperty("visibility", "hidden");
      const remove = () => frame.remove();
      const timer = window.setTimeout(remove, 3000);
      void ask({ type: "panel-finish", saveId: this.id }).then(() => {
        window.clearTimeout(timer);
        remove();
      });
    }
    return this.restoreFocus;
  }

  /** The frame never showed its box: it is taken away, and a short notice says how the save went. */
  private giveUp(): void {
    if (this.attached || this.gone) return;
    const hadFocus = getUi().root.activeElement === this.frame;
    this.takeAway(hadFocus);
    void ask({ type: "panel-abandon", saveId: this.id });
    if (this.reply) showNotice(this.reply);
    else this.noticeOwed = true;
  }

  /** Stops looking after the frame; it no longer takes clicks. */
  private detach(): void {
    this.gone = true;
    window.clearTimeout(this.watchdog);
    this.scheme.removeEventListener("change", this.onScheme);
    this.frame?.setAttribute("data-leaving", "");
    this.frame = null;
    if (current === this) current = null;
  }

  private takeAway(giveFocusBack: boolean, afterMs = 0): void {
    const frame = this.frame;
    this.detach();
    if (!frame) return;
    if (giveFocusBack) {
      // The focus leaves the box at once, so nothing typed after closing lands in it, and goes back to where it was.
      frame.blur();
      if (this.restoreFocus instanceof HTMLElement && this.restoreFocus.isConnected) this.restoreFocus.focus({ preventScroll: true });
    }
    if (afterMs) window.setTimeout(() => frame.remove(), afterMs);
    else frame.remove();
  }
}

/* ---------- A notice for when the keyword box cannot be shown ---------- */

let notice: { element: HTMLElement; timer: number } | null = null;

function hideNotice(): void {
  if (!notice) return;
  window.clearTimeout(notice.timer);
  notice.element.remove();
  notice = null;
}

/**
 * Says in the page itself how a save went. Used when the keyword box cannot be shown: the extension
 * was updated while the page stayed open, or the page does not let the frame load. It holds nothing
 * from the library, only whether the save worked.
 */
function showNotice(reply: SaveReply): void {
  hideNotice();
  const { layer } = getUi();
  const words = reply.ok
    ? { title: "Saved to your library", message: "The keyword box could not be shown on this page. You can add keywords in your library." }
    : { title: FAILURE_HEADLINES[reply.code] ?? FAILURE_HEADLINES.failed, message: reply.message };

  const element = h(
    "section",
    { class: "panel", attrs: { role: "status", "aria-label": "Meme Library" } },
    h(
      "div",
      { class: "row" },
      h("div", { class: "thumb" }, icon("mark")),
      h(
        "div",
        { class: "main" },
        h(
          "div",
          { class: "head" },
          h("h2", { class: "title" }, icon(reply.ok ? "check" : "alert", reply.ok ? "ok" : "bad"), words.title),
          h(
            "button",
            {
              class: "close",
              attrs: { type: "button", "aria-label": "Close", title: "Close" },
              on: {
                // The page must not lose the focus to a notice.
                mousedown: (event) => event.preventDefault(),
                click: (event) => {
                  if (event.isTrusted) hideNotice();
                },
              },
            },
            icon("close"),
          ),
        ),
        h("p", { class: "message", text: words.message }),
      ),
    ),
  );
  const leaveSoon = () => window.setTimeout(hideNotice, PANEL_IDLE_MS);
  const entry = { element, timer: leaveSoon() };
  element.addEventListener("pointerenter", () => window.clearTimeout(entry.timer));
  element.addEventListener("pointerleave", () => {
    window.clearTimeout(entry.timer);
    entry.timer = leaveSoon();
  });
  notice = entry;
  layer.appendChild(element);
}

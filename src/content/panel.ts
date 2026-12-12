// The keyword box that appears in the corner of the page right after a save.
//
// It opens the moment the save button is pressed, already focused, so keywords
// can be typed while the file is still on its way to the library. Enter saves
// them, Esc skips (the meme then waits under "Needs keywords" in the app).

import { ask } from "../shared/browser";
import { PANEL_IDLE_MS } from "../shared/config";
import {
  emptyBox,
  flush,
  needleOf,
  pickSuggestion,
  pressKey,
  removeKeyword,
  suggestionsFor,
  typeText,
  type BoxState,
} from "../shared/keyword-box";
import {
  failure,
  type DataAnswer,
  type Done,
  type Failure,
  type KeywordCountDto,
  type SaveOutcome,
  type SavedMeme,
  type SuggestionsAnswer,
} from "../shared/messages";
import { clear, h, icon } from "../ui/dom";
import { loadFont } from "./fonts";
import { getUi } from "./host";
import { shieldHandler } from "./shield";

/**
 * saving: the file is on its way. ready: saved, waiting for keywords.
 * sending: keywords are being stored. done: finished, about to close.
 */
type Phase = "saving" | "ready" | "sending" | "done" | "error";

type Options = {
  /** A picture to show at once, usually the one on the page. */
  preview: string | null;
  /** Does the save. Called again for "Try again". */
  run(): Promise<SaveOutcome>;
  /** Told when the save has finished, so the button that started it can show it. */
  onSaved?(saved: boolean): void;
};

const HEADLINES: Record<Failure["code"], string> = {
  "not-connected": "Not connected",
  "too-large": "Too large to save",
  refused: "This could not be saved",
  unreachable: "Your library did not answer",
  failed: "Something went wrong",
};

const NO_ANSWER = failure("failed", "The extension did not answer. Reload this page and try again.");

let current: Panel | null = null;

/** Opens the keyword box for a save that is starting now. An open box is finished first. */
export function openPanel(options: Options): void {
  const focusBefore = current?.replace() ?? null;
  current = new Panel(options, focusBefore);
}

class Panel {
  private phase: Phase = "saving";
  private box: BoxState = emptyBox();
  private all: KeywordCountDto[] = [];
  private memes: SavedMeme[] = [];
  private error: Failure | null = null;
  /** Enter was pressed before the save had finished. */
  private submitWhenSaved = false;
  /** The person typed or clicked in the box; it then never closes on its own. */
  private touched = false;
  private hovered = false;
  private closed = false;
  private idleTimer: number | undefined;
  private readonly restoreFocus: Element | null;

  private readonly section: HTMLElement;
  private readonly thumb: HTMLElement;
  private readonly title: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly body: HTMLElement;
  private readonly foot: HTMLElement;
  private readonly chips: HTMLElement;
  private readonly suggest: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly boxElement: HTMLElement;
  private timerBar: HTMLElement | null = null;

  constructor(
    private readonly options: Options,
    /** Where the focus was before an earlier box took it. */
    focusBefore: Element | null = null,
  ) {
    const { host, root, layer } = getUi();
    // Where the focus goes back to when the box closes. Our own layer does not count.
    this.restoreFocus = document.activeElement === host ? focusBefore : document.activeElement;
    loadFont();

    this.thumb = h("div", { class: "thumb" });
    this.title = h("h2", { class: "title", attrs: { "aria-live": "polite" } });
    this.sub = h("p", { class: "sub", attrs: { hidden: true } });
    this.input = h("input", {
      class: "input",
      attrs: {
        type: "text",
        "aria-label": "Keywords",
        placeholder: "cat, monday, confused",
        autocomplete: "off",
        autocapitalize: "none",
        autocorrect: "off",
        spellcheck: "false",
        enterkeyhint: "done",
      },
    });
    this.chips = h("span", { attrs: { style: "display: contents" } });
    this.boxElement = h("div", { class: "box", on: { click: () => this.input.focus() } }, this.chips, this.input);
    this.suggest = h("div", { class: "suggest", attrs: { "aria-label": "Suggested keywords", hidden: true } });
    this.body = h("div", {}, this.boxElement, this.suggest);
    this.foot = h(
      "p",
      { class: "foot" },
      h("span", {}, h("kbd", { text: "Enter" }), "save"),
      h("span", {}, h("kbd", { text: "," }), "next keyword"),
      h("span", {}, h("kbd", { text: "Esc" }), "skip"),
    );

    this.section = h(
      "section",
      {
        class: "panel",
        attrs: { role: "dialog", "aria-label": "Add keywords to the meme you just saved" },
        on: {
          pointerdown: () => this.touch(),
          pointerenter: () => {
            this.hovered = true;
            this.stopIdle();
          },
          pointerleave: () => {
            this.hovered = false;
            this.startIdle();
          },
        },
      },
      h(
        "div",
        { class: "row" },
        this.thumb,
        h(
          "div",
          { class: "main" },
          h(
            "div",
            { class: "head" },
            h("div", { attrs: { style: "min-width: 0" } }, this.title, this.sub),
            h(
              "button",
              {
                class: "close",
                attrs: { type: "button", "aria-label": "Close and add keywords later", title: "Add keywords later" },
                on: { click: () => this.close() },
              },
              icon("close"),
            ),
          ),
          this.body,
        ),
      ),
      this.foot,
    );

    this.showPreview(options.preview);
    layer.appendChild(this.section);
    shieldHandler((event) => this.onShielded(event, root));
    this.render();
    this.input.focus({ preventScroll: true });

    this.save();
    // The person's keywords, to suggest while the file is still on its way. The background only hands them
    // to a page a save was started from, so this is asked after the save has gone out (hence the timer).
    window.setTimeout(() => {
      void ask<SuggestionsAnswer>({ type: "suggestions" }).then((answer) => {
        if (this.closed || !answer?.keywords.length || this.all.length) return;
        this.all = answer.keywords;
        this.renderBox();
      });
    }, 0);
  }

  /* ---------- The save ---------- */

  private save(): void {
    this.phase = "saving";
    this.error = null;
    this.render();
    void this.options.run().then(
      (outcome) => this.onOutcome(outcome),
      () => this.onOutcome(NO_ANSWER),
    );
  }

  private onOutcome(outcome: SaveOutcome): void {
    this.options.onSaved?.(outcome.ok);
    if (this.closed) {
      // Closed after Enter but before the file had arrived: the keywords are still stored.
      if (outcome.ok && this.submitWhenSaved) this.sendQuietly(outcome.memes, this.box.value);
      return;
    }
    if (!outcome.ok) {
      this.error = outcome;
      this.phase = "error";
      this.render();
      return;
    }
    this.memes = outcome.memes;
    this.all = outcome.keywords;
    // One meme that was already saved shows the keywords it has; they can be added to.
    if (this.memes.length === 1 && this.memes[0].duplicate) {
      this.box = { value: emptyBox([...this.memes[0].keywords, ...this.box.value]).value, text: this.box.text };
    }
    this.phase = "ready";
    if (!this.thumb.querySelector("img")) this.loadSavedThumbnail();
    if (this.submitWhenSaved) {
      this.submit();
      return;
    }
    this.render();
    this.startIdle();
  }

  /* ---------- Keywords ---------- */

  private submit(): void {
    this.box = flush(this.box);
    if (this.phase === "saving") {
      // The file is still on its way; the keywords follow as soon as it has arrived.
      this.submitWhenSaved = true;
      this.render();
      return;
    }
    if (this.phase !== "ready") return;
    const keywords = this.box.value;
    const single = this.memes.length === 1 ? this.memes[0] : null;
    const unchanged = single ? single.keywords.join("\n") === keywords.join("\n") : keywords.length === 0;
    if (unchanged) {
      this.close();
      return;
    }
    this.stopIdle();
    this.phase = "sending";
    this.render();
    // Several memes at once may already carry keywords of their own, so the new ones are added on top.
    const mode = single ? "replace" : "add";
    void ask<Done>({ type: "set-keywords", ids: this.memes.map((meme) => meme.id), keywords, mode }).then((answer) => {
      if (this.closed) return;
      const result = answer ?? NO_ANSWER;
      if (!result.ok) {
        this.error = { ...result, message: `${result.message} The meme itself is saved; it waits under "Needs keywords" in your library.` };
        this.phase = "error";
        this.render();
        return;
      }
      this.phase = "done";
      this.render();
      window.setTimeout(() => this.close(), 700);
    });
  }

  private sendQuietly(memes: SavedMeme[], keywords: string[]): void {
    if (!memes.length || !keywords.length) return;
    const mode = memes.length === 1 && !memes[0].duplicate ? "replace" : "add";
    void ask<Done>({ type: "set-keywords", ids: memes.map((meme) => meme.id), keywords, mode });
  }

  /* ---------- Events ---------- */

  /** Keyboard, typing and focus events from inside the box; the page never sees them (see shield.ts). */
  private onShielded(event: Event, root: ShadowRoot): void {
    if (this.closed) return;
    const inInput = root.activeElement === this.input;
    if (event.type === "keydown") {
      const key = event as KeyboardEvent;
      if (!["Shift", "Control", "Alt", "Meta"].includes(key.key)) this.touch();
      if (!inInput) {
        if (key.key === "Escape") {
          key.preventDefault();
          this.close();
        }
        return;
      }
      if (key.key === "Escape" && (this.submitWhenSaved || this.phase === "sending")) {
        key.preventDefault();
        this.close();
        return;
      }
      // While keywords are on their way the field is read-only; it keeps the focus so keys still end here.
      if (this.submitWhenSaved || (this.phase !== "saving" && this.phase !== "ready")) return;
      const result = pressKey(this.box, { key: key.key, shiftKey: key.shiftKey, isComposing: key.isComposing }, this.all);
      if (!result.handled) return;
      key.preventDefault();
      this.setBox(result.state);
      if (result.effect === "submit") this.submit();
      else if (result.effect === "escape") this.close();
    } else if (event.type === "input" && inInput) {
      this.touch();
      this.setBox(typeText(this.box, this.input.value));
    } else if (event.type === "paste" || event.type === "cut") {
      this.touch();
    }
  }

  private touch(): void {
    this.touched = true;
    this.stopIdle();
  }

  private setBox(next: BoxState): void {
    this.box = next;
    if (this.input.value !== next.text) this.input.value = next.text;
    this.renderBox();
  }

  /* ---------- Closing ---------- */

  private startIdle(): void {
    this.stopIdle();
    if (this.touched || this.hovered || this.closed || this.phase !== "ready") return;
    this.timerBar = h("div", { class: "timer", attrs: { style: `--idle: ${PANEL_IDLE_MS}ms` } });
    this.section.appendChild(this.timerBar);
    this.idleTimer = window.setTimeout(() => this.close(), PANEL_IDLE_MS);
  }

  private stopIdle(): void {
    window.clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
    this.timerBar?.remove();
    this.timerBar = null;
  }

  /**
   * A new save is starting: what was typed here is kept for this meme, then the box makes room.
   * Returns where the focus was before this box took it, for the next box to give back.
   */
  replace(): Element | null {
    if (this.closed) return this.restoreFocus;
    this.box = flush(this.box);
    if (this.touched && this.phase === "ready") this.sendQuietly(this.memes, this.box.value);
    // Still saving: the keywords follow when the file has arrived (see onOutcome).
    if (this.touched && this.phase === "saving" && this.box.value.length) this.submitWhenSaved = true;
    this.remove(false);
    return this.restoreFocus;
  }

  private close(): void {
    if (this.closed) return;
    this.section.setAttribute("data-leaving", "");
    const hadFocus = getUi().root.activeElement !== null;
    this.remove(hadFocus);
  }

  private remove(giveFocusBack: boolean): void {
    this.closed = true;
    this.stopIdle();
    if (current === this) {
      current = null;
      shieldHandler(null);
    }
    if (giveFocusBack) {
      // The focus leaves the box at once, so nothing typed after closing lands in it, and goes back to where it was.
      const focused = getUi().root.activeElement;
      if (focused instanceof HTMLElement) focused.blur();
      if (this.restoreFocus instanceof HTMLElement && this.restoreFocus.isConnected) this.restoreFocus.focus({ preventScroll: true });
    }
    const section = this.section;
    if (section.hasAttribute("data-leaving")) window.setTimeout(() => section.remove(), 150);
    else section.remove();
  }

  /* ---------- Drawing ---------- */

  private showPreview(src: string | null): void {
    clear(this.thumb);
    if (!src) {
      this.thumb.appendChild(icon("mark"));
      return;
    }
    const image = h("img", { attrs: { alt: "", src, decoding: "async" } });
    // A page may forbid the picture here; the mark stands in until the saved one arrives.
    image.addEventListener("error", () => {
      if (image.isConnected) this.showPreview(null);
      if (this.memes.length) this.loadSavedThumbnail();
    });
    this.thumb.appendChild(image);
  }

  /** Shows the thumbnail the library made, fetched by the background with the access token. */
  private loadSavedThumbnail(): void {
    const first = this.memes[0];
    if (!first) return;
    void ask<DataAnswer>({ type: "thumbnail", userId: first.userId, memeId: first.id }).then((answer) => {
      if (this.closed || !answer?.data || this.thumb.querySelector("img")) return;
      clear(this.thumb);
      this.thumb.appendChild(h("img", { attrs: { alt: "", src: answer.data } }));
      this.renderCount();
    });
  }

  private renderCount(): void {
    this.thumb.querySelector(".many")?.remove();
    if (this.memes.length > 1) this.thumb.appendChild(h("span", { class: "many", text: String(this.memes.length) }));
  }

  private headline(): { text: string; sub?: string; mark?: "spinner" | "ok" | "bad" } {
    const count = this.memes.length;
    const already = this.memes.filter((meme) => meme.duplicate).length;
    switch (this.phase) {
      case "saving":
        return this.submitWhenSaved
          ? { text: "Saving…", sub: "Your keywords are added as soon as it has arrived.", mark: "spinner" }
          : { text: "Saving… What should find it?", mark: "spinner" };
      case "sending":
        return { text: "Saving keywords…", mark: "spinner" };
      case "done":
        return { text: "Keywords saved", mark: "ok" };
      case "error":
        return { text: HEADLINES[this.error?.code ?? "failed"], mark: "bad" };
      case "ready":
        if (count === 1) {
          if (!already) return { text: "Saved. What should find it?" };
          return {
            text: "Already in your library",
            sub: this.memes[0].keywords.length ? "These are its keywords. Add more, or press Esc." : "It has no keywords yet. Add some?",
          };
        }
        if (!already) return { text: `Saved ${count} memes. What should find them?`, sub: `Keywords go on all ${count}.` };
        if (already === count) return { text: `All ${count} are already in your library`, sub: "Keywords you add go on all of them." };
        return { text: `Saved ${count - already}, ${already} already in your library`, sub: `Keywords go on all ${count}.` };
    }
  }

  private render(): void {
    const head = this.headline();
    clear(this.title);
    if (head.mark === "spinner") this.title.appendChild(h("span", { class: "spinner", attrs: { "aria-hidden": "true" } }));
    if (head.mark === "ok") this.title.appendChild(icon("check", "ok"));
    if (head.mark === "bad") this.title.appendChild(icon("alert", "bad"));
    this.title.appendChild(document.createTextNode(head.text));
    this.sub.textContent = head.sub ?? "";
    this.sub.hidden = !head.sub;
    this.renderCount();

    if (this.phase === "error" && this.error) {
      this.renderError(this.error);
      return;
    }
    const busy = this.phase === "sending" || this.phase === "done" || this.submitWhenSaved;
    this.input.readOnly = busy;
    this.boxElement.toggleAttribute("data-busy", busy);
    this.foot.hidden = busy;
    this.renderBox();
  }

  private renderError(error: Failure): void {
    clear(this.body);
    this.foot.hidden = true;
    const close = h("button", { class: "btn", attrs: { type: "button" }, on: { click: () => this.close() } }, "Close");
    const actions = h("div", { class: "actions" });
    if (error.code === "not-connected") {
      actions.appendChild(
        h(
          "button",
          {
            class: "btn primary",
            attrs: { type: "button" },
            on: {
              click: () => {
                void ask({ type: "open-connect" });
                this.close();
              },
            },
          },
          "Connect",
        ),
      );
    } else if (error.code === "unreachable" || error.code === "failed") {
      actions.appendChild(
        h(
          "button",
          {
            class: "btn primary",
            attrs: { type: "button" },
            on: {
              click: () => {
                clear(this.body);
                this.body.append(this.boxElement, this.suggest);
                this.save();
                this.input.focus({ preventScroll: true });
              },
            },
          },
          "Try again",
        ),
      );
    }
    actions.appendChild(close);
    this.body.append(h("p", { class: "message", attrs: { role: "alert" }, text: error.message }), actions);
    (actions.firstElementChild as HTMLElement | null)?.focus({ preventScroll: true });
  }

  private renderBox(): void {
    clear(this.chips);
    const locked = this.input.readOnly;
    for (const keyword of this.box.value) {
      this.chips.appendChild(
        h(
          "span",
          { class: "chip" },
          h("span", { text: keyword }),
          !locked &&
            h(
              "button",
              {
                attrs: { type: "button", "aria-label": `Remove ${keyword}`, tabindex: -1 },
                on: {
                  click: (event) => {
                    event.stopPropagation();
                    this.setBox(removeKeyword(this.box, keyword));
                    this.input.focus();
                  },
                },
              },
              icon("close"),
            ),
        ),
      );
    }
    this.input.placeholder = this.box.value.length ? "Add another…" : "cat, monday, confused";

    clear(this.suggest);
    const matches = locked ? [] : suggestionsFor(this.box, this.all);
    this.suggest.hidden = matches.length === 0;
    if (!matches.length) return;
    const needle = needleOf(this.box);
    this.suggest.appendChild(h("span", { class: "label", text: needle ? "Matches" : "Your keywords" }));
    matches.forEach((entry, index) => {
      this.suggest.appendChild(
        h(
          "button",
          {
            class: "pill",
            attrs: { type: "button", tabindex: -1 },
            on: {
              click: () => {
                this.setBox(pickSuggestion(this.box, entry.name));
                this.input.focus();
              },
            },
          },
          entry.name,
          needle && index === 0 ? h("kbd", { text: "Tab" }) : null,
        ),
      );
    });
  }
}

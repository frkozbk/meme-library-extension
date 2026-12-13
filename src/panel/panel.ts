// The keyword box that appears in the corner of a web page right after a save.
//
// This is one of the extension's own pages. The script on the web page puts an
// empty frame there and points it at this page; what is drawn here (the
// person's keywords as suggestions, what they type, the meme's thumbnail) is
// out of the web page's reach: a page cannot look into a frame that belongs to
// someone else, cannot send it key presses, and this page listens to no
// messages from it.
//
// Any page can load this address into a frame of its own, so nothing is shown
// until the background has confirmed that a save was started in this tab under
// the id in the address (see shared/panel-rules.ts). The box then talks to the
// background directly: it is told how the save went, and it sends the keywords.
//
// The box opens the moment the save button is pressed, already focused, so
// keywords can be typed while the file is still on its way to the library.
// Enter saves them, Esc skips (the meme then waits under "Needs keywords").

import { api, ask } from "../shared/browser";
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
  FAILURE_HEADLINES,
  failure,
  type DataAnswer,
  type Done,
  type Failure,
  type KeywordCountDto,
  type PanelCommand,
  type PanelHello,
  type SaveOutcome,
  type SavedMeme,
} from "../shared/messages";
import { isSaveId, keywordChange } from "../shared/panel-rules";
import { clear, h, icon } from "../ui/dom";

/**
 * saving: the file is on its way. ready: saved, waiting for keywords.
 * sending: keywords are being stored. done: finished, about to close.
 */
type Phase = "saving" | "ready" | "sending" | "done" | "error";

const NO_ANSWER = failure("failed", "The extension did not answer. Reload this page and try again.");

/** The id of the save this box is for; the page script puts it behind the "#" of the frame's address. */
const saveId = location.hash.slice(1);

const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

/** Wraps a listener so that it only hears what a person did, never an event a script made up. */
function real<Type extends Event>(listener: (event: Type) => void): (event: Type) => void {
  return (event) => {
    if (event.isTrusted) listener(event);
  };
}

class Box {
  private phase: Phase = "saving";
  private box: BoxState = emptyBox();
  private all: KeywordCountDto[];
  private memes: SavedMeme[] = [];
  private error: Failure | null = null;
  /** Enter was pressed before the save had finished. */
  private submitWhenSaved = false;
  /** The person typed or clicked in the box; it then never closes on its own. */
  private touched = false;
  private hovered = false;
  private closed = false;
  private idleTimer: number | undefined;
  /** Counts the saves this box has waited for ("Try again" starts another), so a late answer to an earlier one is ignored. */
  private round = 0;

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

  constructor(hello: Extract<PanelHello, { ok: true }>) {
    this.all = hello.keywords;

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
    this.boxElement = h("div", { class: "box", on: { click: real(() => this.input.focus()) } }, this.chips, this.input);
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
          pointerdown: real(() => this.touch()),
          pointerenter: real(() => {
            this.hovered = true;
            this.stopIdle();
          }),
          pointerleave: real(() => {
            this.hovered = false;
            this.startIdle();
          }),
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
                on: { click: real(() => this.close()) },
              },
              icon("close"),
            ),
          ),
          this.body,
        ),
      ),
      this.foot,
    );

    this.showPreview(hello.preview);
    document.body.appendChild(this.section);
    this.render();
    this.input.focus({ preventScroll: true });

    document.addEventListener("keydown", real((event: KeyboardEvent) => this.onKey(event)), true);
    this.input.addEventListener(
      "input",
      real(() => {
        if (this.closed) return;
        this.touch();
        this.setBox(typeText(this.box, this.input.value));
      }),
    );
    for (const type of ["paste", "cut"] as const) this.input.addEventListener(type, real(() => this.touch()));

    if (hello.outcome) this.onOutcome(hello.outcome);
    else void this.awaitOutcome();
  }

  /* ---------- The save ---------- */

  /** Asks the background how the save went; the answer comes when the file has arrived. */
  private async awaitOutcome(): Promise<void> {
    const round = (this.round += 1);
    // No answer at all means the background was stopped while waiting; it is asked again a few times.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const outcome = await ask<SaveOutcome>({ type: "panel-outcome", saveId });
      if (round !== this.round) return;
      if (outcome) {
        this.onOutcome(outcome);
        return;
      }
      await wait(500);
    }
    if (round === this.round) this.onOutcome(NO_ANSWER);
  }

  private onOutcome(outcome: SaveOutcome): void {
    if (this.closed) return;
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
      this.submitWhenSaved = false;
      this.submit();
      return;
    }
    this.render();
    this.startIdle();
  }

  /** "Try again": the page script runs the same save once more. */
  private retry(): void {
    this.phase = "saving";
    this.error = null;
    this.render();
    void ask<Done>({ type: "panel-retry", saveId }).then(() => this.awaitOutcome());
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
    const change = keywordChange(this.memes, keywords);
    if (!change) {
      this.close();
      return;
    }
    this.stopIdle();
    this.phase = "sending";
    this.render();
    void ask<Done>({ type: "panel-keywords", saveId, keywords, mode: change.mode }).then((answer) => {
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

  /* ---------- Events ---------- */

  private onKey(key: KeyboardEvent): void {
    if (this.closed) return;
    const inInput = document.activeElement === this.input;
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
   * A new save is starting on the page: what was typed here is kept for this meme, then the box
   * makes room. Resolves when the keywords are on their way.
   */
  async finish(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    this.stopIdle();
    this.box = flush(this.box);
    const keywords = this.box.value;
    if (!keywords.length || !(this.touched || this.submitWhenSaved)) return;
    if (this.phase === "ready" && this.memes.length) {
      const mode = this.memes.length === 1 && !this.memes[0].duplicate ? "replace" : "add";
      await ask<Done>({ type: "panel-keywords", saveId, keywords, mode });
    } else if (this.phase === "saving") {
      // Still saving: the background stores them when the file has arrived.
      await ask<Done>({ type: "panel-keywords", saveId, keywords, mode: "add", later: true });
    }
  }

  private close(): void {
    if (this.closed) return;
    this.closed = true;
    this.stopIdle();
    this.section.setAttribute("data-leaving", "");
    // Closed after Enter but before the file had arrived: the keywords are still stored, by the background.
    const later = this.submitWhenSaved && this.phase === "saving" && this.box.value.length ? this.box.value : undefined;
    // The page script takes the frame away and gives the focus back to where it was.
    void ask({ type: "panel-close", saveId, later });
  }

  /* ---------- Drawing ---------- */

  private showPreview(src: string | null): void {
    clear(this.thumb);
    // Only pictures from the web or carried in the link itself; anything else waits for the saved thumbnail.
    if (!src || !/^(https?:|data:image\/)/i.test(src)) {
      this.thumb.appendChild(icon("mark"));
      return;
    }
    const image = h("img", { attrs: { alt: "", src, decoding: "async", referrerpolicy: "no-referrer" } });
    // A site may not hand the picture out to anyone but its own pages; the mark stands in until the saved one arrives.
    image.addEventListener("error", () => {
      if (image.isConnected) this.showPreview(null);
      if (this.memes.length) this.loadSavedThumbnail();
    });
    this.thumb.appendChild(image);
  }

  /** Shows the thumbnail the library made, fetched by the background with the access token. */
  private loadSavedThumbnail(): void {
    if (!this.memes.length) return;
    void ask<DataAnswer>({ type: "panel-thumbnail", saveId }).then((answer) => {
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
        return { text: FAILURE_HEADLINES[this.error?.code ?? "failed"] ?? FAILURE_HEADLINES.failed, mark: "bad" };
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
    const close = h("button", { class: "btn", attrs: { type: "button" }, on: { click: real(() => this.close()) } }, "Close");
    const actions = h("div", { class: "actions" });
    if (error.code === "not-connected") {
      actions.appendChild(
        h(
          "button",
          {
            class: "btn primary",
            attrs: { type: "button" },
            on: {
              click: real(() => {
                void ask({ type: "open-connect" });
                this.close();
              }),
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
              click: real(() => {
                clear(this.body);
                this.body.append(this.boxElement, this.suggest);
                this.retry();
                this.input.focus({ preventScroll: true });
              }),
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
                  click: real((event) => {
                    event.stopPropagation();
                    this.setBox(removeKeyword(this.box, keyword));
                    this.input.focus();
                  }),
                },
              },
              icon("close"),
            ),
        ),
      );
    }
    this.input.placeholder = this.box.value.length ? "Add another…" : "cat, monday, confused";
    // With more rows of keywords than fit, the field being typed in stays in view.
    this.boxElement.scrollTop = this.boxElement.scrollHeight;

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
              click: real(() => {
                this.setBox(pickSuggestion(this.box, entry.name));
                this.input.focus();
              }),
            },
          },
          entry.name,
          needle && index === 0 ? h("kbd", { text: "Tab" }) : null,
        ),
      );
    });
  }
}

/* ---------- Start ---------- */

/**
 * Asks the background for the save named in the address. The page script writes the save down a
 * moment before this frame loads, but when the background is only just waking up the two can arrive
 * the other way round, so a "no" is asked about again a few times before it is believed.
 */
async function hello(): Promise<Extract<PanelHello, { ok: true }> | null> {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const answer = await ask<PanelHello>({ type: "panel-hello", saveId });
    if (answer?.ok) return answer;
    await wait(150);
  }
  return null;
}

async function start(): Promise<void> {
  const answer = await hello();
  // No save was started in this tab under this id: the frame stays empty.
  if (!answer) return;
  const box = new Box(answer);

  api.runtime.onMessage.addListener((message: unknown, sender, respond) => {
    // Only the background speaks to the box; it is the one part of the extension that sits in no tab.
    if (sender.id !== api.runtime.id || sender.tab) return;
    const command = message as Partial<PanelCommand> | null;
    if (command?.type !== "ml:panel-finish" || command.saveId !== saveId) return;
    void box.finish().then(() => respond({ ok: true }));
    return true;
  });
}

// Only ever inside a frame, and only with a save id in the address. Messages from the page around the
// frame are not listened to at all.
if (window.top !== window && isSaveId(saveId)) void start();

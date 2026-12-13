// Starts a save from a page: opens the keyword box and asks the background to do the work.

import { ask } from "../shared/browser";
import { MAX_INLINE_BYTES } from "../shared/config";
import { failure, type Failure, type SaveReply, type SaveRequest } from "../shared/messages";
import { openPanel } from "./panel";

function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * A blob: link only means something inside this page, so the page's side reads
 * the file and sends it along. Everything else is fetched by the background.
 */
async function prepare(request: SaveRequest): Promise<SaveRequest | Failure> {
  if (request.type !== "save-media" || !request.media.url.startsWith("blob:")) return request;
  try {
    const blob = await (await fetch(request.media.url)).blob();
    if (!blob.size) throw new Error("empty");
    if (blob.size > MAX_INLINE_BYTES) {
      return failure("too-large", "This file is too large to save from this page. Download it and add it in your library instead.");
    }
    return { ...request, inline: await toDataUrl(blob) };
  } catch {
    return failure(
      "refused",
      request.media.kind === "video"
        ? "This video is streamed in small pieces, so there is no single file to save. If the page is a post or a video page, use “Save this page to Meme Library” instead."
        : "This picture could not be read from the page. Try opening it in its own tab and saving it there.",
    );
  }
}

/**
 * Saves what `request` describes and opens the keyword box for it.
 * `preview` is a picture to show at once; `onSaved` tells the button that started it how it went.
 *
 * This script is told only whether the save worked. How it went in detail (the saved memes, the
 * person's keywords) goes from the background straight to the keyword box, under the save's id.
 */
export function runSave(request: SaveRequest, preview: string | null, onSaved?: (saved: boolean) => void): void {
  openPanel({
    preview,
    onSaved,
    run: async (saveId) => {
      // A problem found here is passed on, so the keyword box can show it.
      const report = (problem: Failure): Failure => {
        void ask({ type: "panel-failed", saveId, failure: problem });
        return problem;
      };
      const ready = await prepare(request);
      if ("ok" in ready) return report(ready);
      const reply = await ask<SaveReply>({ ...ready, saveId });
      return reply ?? report(failure("failed", "The extension was updated or switched off. Reload this page and try again."));
    },
  });
}

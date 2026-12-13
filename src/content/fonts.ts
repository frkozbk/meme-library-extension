// The app's typeface for what the extension draws into a page: the Save button
// and the short notice. (The keyword box is a page of the extension's own and
// loads the typeface by itself.) The file ships inside the extension, nothing
// is fetched from the internet; the background hands it over once and it is
// registered under a private name that pages do not use.

import { ask } from "../shared/browser";
import type { DataAnswer } from "../shared/messages";

let started = false;

function toBytes(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}

/** Loads the font the first time it is called. Until it arrives (a few milliseconds) the system font shows. */
export function loadFont(): void {
  if (started) return;
  started = true;
  void (async () => {
    try {
      const answer = await ask<DataAnswer>({ type: "font" });
      if (!answer?.data) return;
      const face = new FontFace("Meme Library Sans", toBytes(answer.data), { weight: "100 900", style: "normal" });
      await face.load();
      document.fonts.add(face);
    } catch {
      // The system font is a fine fallback.
    }
  })();
}

// Runs only on two pages of the Meme Library app (the browser injects it
// nowhere else, see registerConnectScript in the background):
//
//  - /extension/connect: carries the new access token from the page to the
//    extension. The page posts it to its own window with its own origin as the
//    target; this script, living in that window, picks it up and passes it to
//    the background, which checks where it came from before keeping it.
//  - /app: after a login the app lands here; if this is the tab that was
//    opened for connecting, it goes back to the connect page.

import {
  CONNECT_PATH,
  extensionMessage,
  isPageMessage,
  type ExtensionBody,
} from "../../../src/components/extension/connect-protocol";
import { ask } from "../shared/browser";
import type { ConnectHello, ConnectReturn, Done } from "../shared/messages";

const scope = globalThis as unknown as { __memeLibraryConnect?: boolean };

async function start(): Promise<void> {
  const origin = window.location.origin;
  const path = window.location.pathname.replace(/\/+$/, "");

  if (path === "/app") {
    const answer = await ask<ConnectReturn>({ type: "connect-return" });
    if (answer?.go) window.location.replace(CONNECT_PATH);
    return;
  }
  if (path !== CONNECT_PATH) return;

  // The background answers only when this page really is the connect page of the configured app.
  const hello = async () => ask<ConnectHello>({ type: "connect-hello" });
  if (!(await hello())?.ok) return;

  const post = (message: ExtensionBody) => window.postMessage(extensionMessage(message), origin);
  const announce = async () => {
    const state = await hello();
    if (!state?.ok) return;
    post({
      type: "ready",
      browser: state.browser,
      version: state.version,
      connectedUserId: state.connectedUserId,
      previousTokenId: state.previousTokenId,
    });
  };

  window.addEventListener("message", (event) => {
    // Only this window, showing this origin, may speak; frames and other pages are ignored.
    if (event.source !== window || event.origin !== origin || !isPageMessage(event.data)) return;
    const message = event.data;
    if (message.type === "hello") {
      void announce();
      return;
    }
    void ask<Done>({ type: "connect-token", token: message.token, tokenId: message.tokenId }).then((answer) => {
      if (answer?.ok) post({ type: "connected" });
      else post({ type: "failed", message: answer?.message ?? "The extension did not answer. Reload this page and try again." });
    });
  });
  void announce();
}

if (window.top === window && !scope.__memeLibraryConnect) {
  scope.__memeLibraryConnect = true;
  void start();
}

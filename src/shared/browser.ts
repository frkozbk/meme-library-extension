// One handle for the extension APIs. Firefox calls it `browser`, Chromium calls
// it `chrome`; with Manifest V3 both return promises, so the same code runs in both.

import { BUILD_TARGET } from "./config";

type Api = typeof chrome;

const scope = globalThis as unknown as { browser?: Api; chrome?: Api };

/** Undefined only outside an extension (unit tests). */
export const api = (scope.browser ?? scope.chrome) as Api;

/** "Chrome", "Edge", "Firefox"… for naming the connection in the app. */
export function browserName(userAgent: string = typeof navigator === "undefined" ? "" : navigator.userAgent): string {
  if (BUILD_TARGET === "firefox" || /\bFirefox\//.test(userAgent)) return "Firefox";
  if (/\bEdg\//.test(userAgent)) return "Edge";
  if (/\bOPR\//.test(userAgent)) return "Opera";
  if (/\bVivaldi\//.test(userAgent)) return "Vivaldi";
  return "Chrome";
}

/** Sends a message to the background and resolves with its answer, or null when nobody answered. */
export async function ask<Answer>(message: unknown): Promise<Answer | null> {
  try {
    return ((await api.runtime.sendMessage(message)) ?? null) as Answer | null;
  } catch {
    // The extension was reloaded or removed while this page stayed open.
    return null;
  }
}

// Settings that are fixed when the extension is built.

declare const __APP_URL__: string | undefined;
declare const __TARGET__: "chrome" | "firefox" | undefined;

/**
 * Where the Meme Library app lives: the production site on Railway. Change this when the
 * app gets its own domain (or pass --app=https://… to the build script; --app=http://localhost:3000
 * for a local app). People can also change it in the popup's settings.
 */
export const DEFAULT_APP_URL: string = typeof __APP_URL__ === "string" && __APP_URL__ ? __APP_URL__ : "https://web-production-d0cbd1c7.up.railway.app";

/** Which build this is. The Chrome build also runs in Edge and other Chromium browsers. */
export const BUILD_TARGET: "chrome" | "firefox" = typeof __TARGET__ === "string" ? __TARGET__ : "chrome";

export const PRODUCT_NAME = "Meme Library";

// The same limits as the app (src/lib/limits.ts); checked here first to save an upload that would be refused.
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
/** One message between a page and the extension cannot carry more than this (Chrome caps messages at 64 MB). */
export const MAX_INLINE_BYTES = 32 * 1024 * 1024;

export const RECENT_LIMIT = 12;

/** How long the keyword box stays when nobody touches it. */
export const PANEL_IDLE_MS = 12_000;

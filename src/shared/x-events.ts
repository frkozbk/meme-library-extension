// Names of the three events the script on X uses to ask its helper in the
// page's own world whether X's scripts have taken over a post yet (see
// content/x-probe.ts). They are plain DOM events on the post's element.

/** Asked by the content script, on the post. */
export const X_PROBE = "meme-library:probe";
/** Answered to every question: the helper exists. */
export const X_PROBE_HERE = "meme-library:probe-here";
/** Answered when the post is managed by X's scripts, so adding a button to it is safe. */
export const X_TAKEN_OVER = "meme-library:taken-over";

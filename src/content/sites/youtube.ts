// YouTube: everything the extension knows about YouTube's pages lives in this
// file. A YouTube video is saved as its link (the app stores the thumbnail and
// plays it with YouTube's own player), so nothing is read from the video itself
// except how far it has played.

import { parseYoutubeLink, youtubeSaveLink, youtubeThumbnail } from "../../shared/links";
import type { ImportHint } from "../../shared/messages";

export const YOUTUBE_SELECTORS = {
  /** The block with the video's title on a watch page. Several match; the one with a heading is it. */
  watchTitle: "ytd-watch-metadata #title",
  titleText: "ytd-watch-metadata #title h1",
  channel: "ytd-watch-metadata ytd-channel-name a",
  /** The column of buttons (like, comments, share) beside a Short. */
  shortsBar: "reel-action-bar-view-model, ytd-reel-video-renderer[is-active] #actions",
  /** The player of a video page, and the player of Shorts. */
  watchVideo: "#movie_player video",
  shortsVideo: "#shorts-player video",
  anyVideo: "video",
  /** The player's own box; it carries this class while an advertisement plays. */
  adPlaying: ".html5-video-player.ad-showing",
};

/**
 * The <video> that plays the page's own video.
 *
 * YouTube keeps several players in one page: the main one, the one for Shorts, a small one that
 * previews whatever is under the pointer, a miniplayer. The first <video> in the page is therefore
 * often not the one being watched. The page's own player is taken when it is on screen; otherwise the
 * largest video that is. `sizeOf` says how much room an element takes on screen (0 when hidden).
 */
export function findYoutubeVideo(page: ParentNode, shorts: boolean, sizeOf: (video: Element) => number): Element | null {
  const largest = (selector: string): Element | null => {
    let best: Element | null = null;
    let bestSize = 0;
    for (const video of Array.from(page.querySelectorAll(selector))) {
      const size = sizeOf(video);
      if (size > bestSize) {
        best = video;
        bestSize = size;
      }
    }
    return best;
  };
  return largest(shorts ? YOUTUBE_SELECTORS.shortsVideo : YOUTUBE_SELECTORS.watchVideo) ?? largest(YOUTUBE_SELECTORS.anyVideo);
}

/** "(3) Funny cat - YouTube" → "Funny cat". */
export function cleanYoutubeTitle(title: string): string {
  return title
    .replace(/^\(\d+\+?\)\s*/, "")
    .replace(/\s+-\s+YouTube$/, "")
    .trim();
}

export type YoutubeSave = { url: string; hint: ImportHint; preview: string };

type PageState = {
  href: string;
  /** Seconds played, or 0 when unknown or an advertisement is on. */
  seconds: number;
  title?: string | null;
  channel?: string | null;
};

/**
 * What to send for the video on this page: its link, with the current time as
 * the start when it is not at the beginning. Null when the page is not a video.
 */
export function youtubeSaveFor(page: PageState): YoutubeSave | null {
  const video = parseYoutubeLink(page.href);
  if (!video) return null;
  const hint: ImportHint = {};
  const title = cleanYoutubeTitle(page.title ?? "");
  if (title) hint.title = title;
  const channel = page.channel?.trim();
  if (channel) hint.author = channel;
  return { url: youtubeSaveLink(video, page.seconds), hint, preview: youtubeThumbnail(video.videoId) };
}

// Which pictures get the hover button, and where it sits. Pure functions over
// measurements, so the rules can be tested without a page.

export type ImageFacts = {
  /** The link the picture was loaded from. */
  src: string;
  /** Size on screen, in CSS pixels. */
  width: number;
  height: number;
  /** Size of the file itself. Zero while it has not loaded. */
  naturalWidth: number;
  naturalHeight: number;
  /** Drawn as a circle (profile pictures usually are). */
  round: boolean;
};

const MIN_SHORT_SIDE = 110;
const MIN_LONG_SIDE = 180;
const MIN_AREA = 28_000;
const MIN_NATURAL_SIDE = 150;
const MAX_ASPECT = 3.5;
const AVATAR_MAX_SIDE = 260;

function looksLikeVector(src: string): boolean {
  return /^data:image\/svg/i.test(src) || /\.svg(\?|#|$)/i.test(src);
}

/**
 * True for pictures worth saving: big enough on screen and in the file, not a
 * banner or divider, not an icon, logo drawing or profile picture.
 */
export function deservesHoverButton(facts: ImageFacts): boolean {
  if (!/^(https?:|blob:|data:image\/)/i.test(facts.src)) return false;
  // The app does not accept drawings (SVG), and they are nearly always logos.
  if (looksLikeVector(facts.src)) return false;

  const short = Math.min(facts.width, facts.height);
  const long = Math.max(facts.width, facts.height);
  if (short < MIN_SHORT_SIDE || long < MIN_LONG_SIDE || facts.width * facts.height < MIN_AREA) return false;
  if (long / short > MAX_ASPECT) return false;

  // Not loaded yet, or a small file stretched large (sprites, placeholders).
  if (Math.min(facts.naturalWidth, facts.naturalHeight) < MIN_NATURAL_SIDE) return false;

  if (facts.round && long < AVATAR_MAX_SIDE) return false;
  return true;
}

export type Box = { left: number; top: number; width: number; height: number };

export type Placement = {
  left: number;
  top: number;
  /** Icon only, for pictures too narrow for a label. */
  compact: boolean;
};

const INSET = 8;
const BUTTON_HEIGHT = 30;
const COMPACT_BELOW = 240;

/**
 * Top-left corner of the picture, a few pixels in: the corner sites use least
 * for their own controls. Follows the visible part when the picture is partly
 * scrolled out; null when too little of it is on screen.
 */
export function placeHoverButton(image: Box, viewport: { width: number; height: number }): Placement | null {
  const left = Math.max(image.left, 0);
  const top = Math.max(image.top, 0);
  const right = Math.min(image.left + image.width, viewport.width);
  const bottom = Math.min(image.top + image.height, viewport.height);
  if (right - left < 80 || bottom - top < BUTTON_HEIGHT + INSET * 2) return null;
  return { left: left + INSET, top: top + INSET, compact: image.width < COMPACT_BELOW };
}

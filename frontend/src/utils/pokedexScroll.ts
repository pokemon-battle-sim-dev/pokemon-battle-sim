/**
 * Scroll-position helpers for the Pokédex detail view.
 *
 * The detail pane has its own scroll container on wide screens, while the
 * single-column detail view scrolls inside the app shell on narrow screens.
 * The back-to-top button should only appear once the reader has scrolled
 * meaningfully into the detail and the learnable-moves section is approaching
 * the reading position.
 */
export const POKEDEX_BACK_TO_TOP_MIN_SCROLL = 96;
export const POKEDEX_BACK_TO_TOP_REVEAL_RATIO = 0.5;

export interface PokedexBackToTopMetrics {
  /** Current scrollTop of the detail scroll container. */
  scrollTop: number;
  /** Viewport-space top edge of the detail scroll container. */
  viewportTop: number;
  /** Visible height of the detail scroll container. */
  viewportHeight: number;
  /** Viewport-space top edge of the learnable-moves section. */
  movesTop: number;
}

export function shouldShowPokedexBackToTop({
  scrollTop,
  viewportTop,
  viewportHeight,
  movesTop,
}: PokedexBackToTopMetrics): boolean {
  if (![scrollTop, viewportTop, viewportHeight, movesTop].every(Number.isFinite)) {
    return false;
  }
  if (scrollTop < POKEDEX_BACK_TO_TOP_MIN_SCROLL || viewportHeight <= 0) {
    return false;
  }
  return movesTop <= viewportTop + viewportHeight * POKEDEX_BACK_TO_TOP_REVEAL_RATIO;
}

export function pokedexScrollBehavior(prefersReducedMotion: boolean): ScrollBehavior {
  return prefersReducedMotion ? "auto" : "smooth";
}

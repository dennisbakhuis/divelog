/**
 * Finished cards, so that repeated requests cost one rendering. They are kept by the drawing
 * itself: a changed dive gets a new card, and a dive that is no longer public gets none, since
 * the record is fetched before the card is looked up.
 */
import { renderPng } from './render.js';

export const MAX_CARDS = 32;
export const MAX_RENDERS = 4;

const cards = new Map<string, Promise<Uint8Array>>();
let rendering = 0;

/** The PNG of a card drawing, or null when too many others are being rendered. */
export function pngFor(svg: string): Promise<Uint8Array> | null {
  let card = cards.get(svg);
  if (card) {
    cards.delete(svg);
  } else {
    if (rendering >= MAX_RENDERS) return null;
    rendering += 1;
    card = renderPng(svg)
      .catch((err: unknown) => {
        cards.delete(svg);
        throw err;
      })
      .finally(() => (rendering -= 1));
    if (cards.size >= MAX_CARDS) cards.delete(cards.keys().next().value!);
  }
  cards.set(svg, card);
  return card;
}

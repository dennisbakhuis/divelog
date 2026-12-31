/** What Find shows for what was typed. */

import type { FindItem } from '#lib/components/map/frame/types.js';
import { normalizeText } from './combobox.js';

/** The most results for a typed text. */
export const FIND_LIMIT = 8;

/**
 * The items a text finds, those whose name starts with it first.
 *
 * Parameters
 * ----------
 * items
 *     Everything on the drawing, in reading order.
 * query
 *     What was typed; every word of it has to be in the name, the kind or the other words.
 *
 * Returns
 * -------
 * FindItem[]
 *     At most `FIND_LIMIT`. Without a text every item in the order given, but for those without a
 *     name of their own when others have one.
 */
export function findItems(items: readonly FindItem[], query: string): FindItem[] {
  const wanted = normalizeText(query);
  if (!wanted) {
    const named = items.filter((item) => !item.nameless);
    return named.length ? named : [...items];
  }
  const words = wanted.split(/\s+/);
  const late = (item: FindItem) => Number(!normalizeText(item.name).startsWith(wanted));
  return items
    .filter((item) => {
      const text = normalizeText([item.name, item.about, ...(item.words ?? [])].join(' '));
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => late(a) - late(b))
    .slice(0, FIND_LIMIT);
}

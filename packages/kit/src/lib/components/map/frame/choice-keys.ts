/** Arrow keys inside a row of choices that is one tab stop. */

/**
 * The choice an arrow, Home or End moves to, or null for another key.
 *
 * Parameters
 * ----------
 * key
 *     The key pressed.
 * at
 *     The index in focus.
 * count
 *     How many choices there are.
 */
export function nextChoice(key: string, at: number, count: number): number | null {
  if (!count) return null;
  if (key === 'ArrowRight' || key === 'ArrowDown') return (at + 1) % count;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (at - 1 + count) % count;
  if (key === 'Home') return 0;
  return key === 'End' ? count - 1 : null;
}

/** Move the focus among the buttons of a row; the index moved to, or null. */
export function moveChoice(e: KeyboardEvent): number | null {
  if (e.altKey || e.metaKey || e.ctrlKey) return null;
  const row = e.currentTarget as HTMLElement;
  const buttons = [...row.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
  const at = buttons.indexOf(e.target as HTMLButtonElement);
  const next = at < 0 ? null : nextChoice(e.key, at, buttons.length);
  if (next === null) return null;
  e.preventDefault();
  buttons[next].focus();
  return next;
}

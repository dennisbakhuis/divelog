/** The keys both drawing editors understand, as commands; each editor does what it can. */

export type EditorCommand =
  | {
      type:
        | 'undo'
        | 'redo'
        | 'delete'
        | 'escape'
        | 'enter'
        | 'save'
        | 'duplicate'
        | 'zoom-in'
        | 'zoom-out'
        | 'zoom-reset'
        | 'help';
    }
  | { type: 'nudge'; dx: number; dy: number; large: boolean }
  | { type: 'digit'; digit: string };

/** What of a `keydown` event decides the command. */
export interface EditorKey {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  defaultPrevented?: boolean;
  target?: unknown;
}

type Target = {
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
  getAttribute?: (name: string) => string | null;
};

const UNTYPED_INPUTS = new Set(['button', 'checkbox', 'file', 'image', 'radio', 'reset', 'submit']);

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Whether the keys belong to a field that is typed or chosen in. */
export function inField(target: unknown): boolean {
  const el = target as Target | null | undefined;
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === 'INPUT') return !UNTYPED_INPUTS.has(el.type ?? 'text');
  return el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
}

function onControl(target: unknown): boolean {
  const el = target as Target | null | undefined;
  if (!el) return false;
  if (['BUTTON', 'A', 'SUMMARY', 'INPUT'].includes(el.tagName ?? '')) return true;
  return ['button', 'menuitem', 'radio'].includes(el.getAttribute?.('role') ?? '');
}

/**
 * The command a key press stands for, or null when it is none or belongs to the focused control.
 *
 * Parameters
 * ----------
 * event
 *     The `keydown` event.
 * context
 *     `station`: a station is selected, so digits are its depth.
 *
 * Returns
 * -------
 * EditorCommand or null
 *     Ctrl counts as Cmd. A field keeps its keys, except for saving.
 */
export function editorCommand(
  event: EditorKey,
  context: { station?: boolean } = {},
): EditorCommand | null {
  const { key, altKey, shiftKey = false, target } = event;
  if (event.isComposing || event.keyCode === 229 || altKey) return null;
  const command = !!(event.metaKey || event.ctrlKey);
  const letter = key.toLowerCase();
  if (command && letter === 's' && !shiftKey) return { type: 'save' };
  if (event.defaultPrevented || inField(target)) return null;
  if (command) {
    if (letter === 'z') return { type: shiftKey ? 'redo' : 'undo' };
    if (letter === 'y' && !shiftKey) return { type: 'redo' };
    if (letter === 'd' && !shiftKey) return { type: 'duplicate' };
    return null;
  }
  if (key === 'Delete' || key === 'Backspace') return { type: 'delete' };
  if (key === 'Escape') return { type: 'escape' };
  if (key === 'Enter') return onControl(target) ? null : { type: 'enter' };
  if (ARROWS[key]) {
    const [dx, dy] = ARROWS[key];
    return { type: 'nudge', dx, dy, large: shiftKey };
  }
  if (context.station && /^[0-9]$/.test(key)) return { type: 'digit', digit: key };
  if (key === '+' || key === '=') return { type: 'zoom-in' };
  if (key === '-') return { type: 'zoom-out' };
  if (key === '0') return { type: 'zoom-reset' };
  if (key === '?') return { type: 'help' };
  return null;
}

/** Whether a dialog other than a drawing frame is open: the keys are its own then. */
export function behindDialog(root: ParentNode): boolean {
  return !!root.querySelector('dialog[open]:not(.map-frame)');
}

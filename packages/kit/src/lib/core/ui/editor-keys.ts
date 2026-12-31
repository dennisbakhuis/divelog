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
        | 'help'
        | 'find'
        | 'select-all'
        | 'finish'
        | 'space';
    }
  | { type: 'nudge'; dx: number; dy: number; large: boolean }
  | { type: 'go'; dx: number; dy: number }
  | { type: 'turn'; dir: -1 | 1 }
  | { type: 'letter'; letter: EditorLetter }
  | { type: 'digit'; digit: string };

/** The keys that work without Cmd in the full set; they can be switched off. */
export const EDITOR_LETTERS = ['v', 'a', 'l', 'r', 'o', 'n', 'c', 's', 'f', 'p', 't', 'm'] as const;
export type EditorLetter = (typeof EDITOR_LETTERS)[number];

/** What of the editor's state decides what a key means. */
export interface EditorKeyContext {
  /** A station is selected, so digits are its depth. */
  station?: boolean;
  /** Every key of the drawing frame; without it only those of the older editors. */
  full?: boolean;
  /** Letters without Cmd count; only in the full set, on unless switched off. */
  letters?: boolean;
  /** Nothing was typed in the focused field, so undo and redo are the drawing's. */
  clean?: boolean;
}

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

/**
 * Whether undo in a field is the drawing's: in a number, which changes the drawing with every key,
 * and in a text that is as it was. The browser knows nothing of a digit the editor put in, and
 * with nothing left to undo here it would undo what was typed elsewhere.
 */
function live(target: unknown): boolean {
  const field = target as Target;
  return field.getAttribute?.('data-live') != null && !field.getAttribute('aria-invalid');
}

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
 *     `full` adds Find, select all, finishing with Enter, turning with `[` and `]`, going with
 *     Option and an arrow, letters, the space bar, and digits with comma and point at any time.
 *
 * Returns
 * -------
 * EditorCommand or null
 *     Ctrl counts as Cmd. A field keeps its keys, except for saving, and in the full set for
 *     Escape, Find, and undo when nothing was typed in it or `live` says so.
 */
export function editorCommand(
  event: EditorKey,
  context: EditorKeyContext = {},
): EditorCommand | null {
  const { key, altKey = false, shiftKey = false, target } = event;
  const { full = false } = context;
  if (event.isComposing || event.keyCode === 229) return null;
  const command = !!(event.metaKey || event.ctrlKey);
  const letter = key.toLowerCase();
  if (command && !altKey && letter === 's' && !shiftKey) return { type: 'save' };
  if (event.defaultPrevented) return null;
  if (full && !command && !altKey && key === 'Escape') return { type: 'escape' };
  if (full && command && !altKey && letter === 'f' && !shiftKey) return { type: 'find' };
  if (inField(target)) {
    if (!full || !(context.clean || live(target)) || !command || altKey) return null;
    if (letter === 'z') return { type: shiftKey ? 'redo' : 'undo' };
    return letter === 'y' && !shiftKey ? { type: 'redo' } : null;
  }
  // A Dutch keyboard needs Option for the brackets.
  if (full && !command && (key === '[' || key === ']'))
    return { type: 'turn', dir: key === '[' ? -1 : 1 };
  if (altKey) {
    if (!full || command || !ARROWS[key]) return null;
    const [dx, dy] = ARROWS[key];
    return { type: 'go', dx, dy };
  }
  if (command) {
    if (letter === 'z') return { type: shiftKey ? 'redo' : 'undo' };
    if (letter === 'y' && !shiftKey) return { type: 'redo' };
    if (letter === 'd' && !shiftKey) return { type: 'duplicate' };
    if (full && letter === 'a' && !shiftKey) return { type: 'select-all' };
    return null;
  }
  if (key === 'Delete' || key === 'Backspace') return { type: 'delete' };
  if (key === 'Escape') return { type: 'escape' };
  if (key === 'Enter') return onControl(target) ? null : { type: full ? 'finish' : 'enter' };
  if (ARROWS[key]) {
    const [dx, dy] = ARROWS[key];
    return { type: 'nudge', dx, dy, large: shiftKey };
  }
  // A first 0 is no start of a number: it shows the whole map, whatever is selected.
  if ((full && /^[1-9.,]$/.test(key)) || (!full && context.station && /^[0-9]$/.test(key)))
    return { type: 'digit', digit: key };
  if (key === '+' || key === '=') return { type: 'zoom-in' };
  if (key === '-') return { type: 'zoom-out' };
  if (key === '0') return { type: 'zoom-reset' };
  if (key === '?') return { type: 'help' };
  if (!full) return null;
  if (key === ' ') return onControl(target) ? null : { type: 'space' };
  if (context.letters !== false && (EDITOR_LETTERS as readonly string[]).includes(letter))
    return { type: 'letter', letter: letter as EditorLetter };
  return null;
}

/** Whether a dialog other than a drawing frame is open: the keys are its own then. */
export function behindDialog(root: ParentNode): boolean {
  return !!root.querySelector('dialog[open]:not(.map-frame)');
}

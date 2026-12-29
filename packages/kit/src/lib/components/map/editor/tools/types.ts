import type { Act, EmptyDrag } from '#lib/core/map/act.js';
import type { EditorCommand } from '#lib/core/ui/editor-keys.js';
import type { Hint } from '../hints.js';
import type { EditorState } from '../state.svelte.js';

/** One button beside the hint. */
export interface Action {
  id:
    | 'several'
    | 'connect'
    | 'station-here'
    | 'use-length'
    | 'go-on'
    | 'put-back'
    | 'branch'
    | 'close-loop'
    | 'end-line'
    | 'offer'
    | 'finish'
    | 'undo-last'
    | 'move-picture'
    | 'done'
    | 'duplicate'
    | 'delete'
    | 'details';
  label: string;
  /** The one word button of the state. */
  main?: boolean;
  off?: boolean;
  run: () => void;
}

/** What one tool of the map editor does. */
export interface Tool {
  act: (act: Act, state: EditorState) => boolean | void;
  /** True when the tool took the key. */
  command: (command: EditorCommand, state: EditorState) => boolean;
  hint: (state: EditorState) => Hint;
  actions: (state: EditorState) => Action[];
  /** The cursor on nothing; the drawing shows it, from `empty` and `join`. */
  cursor: 'grab' | 'crosshair';
  empty: (state: EditorState) => EmptyDrag;
  join: (state: EditorState) => boolean;
}

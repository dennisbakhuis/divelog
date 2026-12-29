import type { Act, EmptyDrag } from '#lib/core/map/act.js';
import type { EditorCommand } from '#lib/core/ui/editor-keys.js';
import type { HintState } from '../hints.js';
import type { OverlayState } from '../state.svelte.js';

export type ToolAction = {
  id: string;
  label: string;
  icon?: 'delete' | 'details';
  main?: boolean;
  off?: boolean;
  run: () => void;
};

/** One tool of the overlay editor. */
export interface Tool {
  /** `false` on a drag start lets it pan; on a press keeps it a tap. */
  act(act: Act, state: OverlayState): boolean | void;
  /** True when the key was taken. */
  command(command: EditorCommand, state: OverlayState): boolean;
  hint(state: OverlayState): HintState;
  actions(state: OverlayState): ToolAction[];
  /** What a drag on nothing does. */
  empty(state: OverlayState): EmptyDrag;
  /** A placing tool: only stations and lines close by take a tap. */
  join: boolean;
}

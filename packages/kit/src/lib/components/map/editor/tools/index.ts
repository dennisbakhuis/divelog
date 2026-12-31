import type { EditorState, ToolName } from '../state.svelte.js';
import { objectTool } from './object.js';
import { pictureTool, rulerTool } from './picture.js';
import { selectTool } from './select.js';
import { shapeTool } from './shape.js';
import { stationTool } from './station.js';
import type { Tool } from './types.js';

export type { Action, Tool } from './types.js';

const TOOLS: Record<ToolName, Tool> = {
  select: selectTool,
  station: stationTool,
  line: shapeTool,
  area: shapeTool,
  object: objectTool,
};

/** What the pointer and the keys go to now. */
export function toolOf(state: EditorState): Tool {
  if (state.picture) return pictureTool;
  return state.ruler ? rulerTool : TOOLS[state.tool];
}

/** The words beside the drawing: what is selected and the next step. */

import { formatDepth } from '#lib/core/dive/format.js';

export type Hint = { strong?: string; text: string };

export type HintState =
  | { at: 'choose-map' }
  | { at: 'locator' }
  | { at: 'route-none'; cave: boolean }
  | { at: 'route-lifted' }
  | { at: 'route-back' }
  | { at: 'route-first'; metres: number; deepest: number | null; turned: boolean }
  | { at: 'route-on'; cave: boolean; metres: number; turned: boolean; round: boolean }
  | { at: 'route-missed' }
  | { at: 'route-free' }
  | { at: 'route-followed'; what: string }
  | { at: 'route-closed'; metres: number }
  | { at: 'going-on' }
  | { at: 'select-none' }
  | { at: 'stretch'; metres: number; kind: string | null; off: boolean; station?: boolean }
  | { at: 'point'; station: string; depth: number | null; middle: boolean }
  | { at: 'turn' }
  | { at: 'mark'; number: number; name: string }
  | { at: 'mark-none'; name: string }
  | { at: 'mark-placed'; name: string; typing: boolean }
  | { at: 'dragging'; metres: number }
  | { at: 'line-part'; small?: boolean };

const BY: Record<string, string> = { scooter: 'by scooter', surface: 'at the surface' };
const metresOf = (m: number) => `${Math.round(m)} m`;

/**
 * Word what is on screen.
 *
 * Parameters
 * ----------
 * state
 *     What the editor is doing.
 * touch
 *     Whether the pointer is a finger: the words say tap, else click.
 *
 * Returns
 * -------
 * Hint
 *     The part in bold, when there is one, and the rest.
 */
export function hintFor(state: HintState, touch: boolean): Hint {
  const Tap = touch ? 'Tap' : 'Click';
  const tap = touch ? 'tap' : 'click';
  switch (state.at) {
    case 'choose-map':
      return { text: 'Which map did you dive?' };
    case 'locator':
      return { text: 'No map of this site yet. Draw on the chart.' };
    case 'route-none':
      return state.cave
        ? { text: `${Tap} how far you went. The way there is drawn for you.` }
        : { text: `${Tap} along the way you swam, or hold and draw.` };
    case 'route-back':
      return { text: `You swam back to there. ${Tap} on, or did the dive end there?` };
    case 'route-lifted':
      return { text: `${Tap} where the new part starts.` };
    case 'route-first': {
      const deep = state.deepest === null ? '' : `, deepest ${formatDepth(state.deepest)}`;
      return state.turned
        ? { text: `${metresOf(state.metres)} in${deep}, and back. ${Tap} on if you swam on.` }
        : { text: `${metresOf(state.metres)} in${deep}. ${Tap} on. Swam back? Press Turned here.` };
    }
    case 'route-on':
      return state.cave
        ? {
            text: `${metresOf(state.metres)}. ${Tap} on.${state.turned ? '' : ' Swam back? Press Turned here.'}`,
          }
        : {
            text: `${metresOf(state.metres)}. ${Tap} on${state.round ? `. ${Tap} the start to close the round` : ''}.`,
          };
    case 'route-missed':
      return { text: `That is beside the line. ${Tap} on the line, or press Free line.` };
    case 'route-free':
      return { text: `${Tap} along the way. ${Tap} a station to go on along the line.` };
    case 'route-followed':
      return { text: `It follows the ${state.what}.` };
    case 'route-closed':
      return {
        text: `Back at the start: ${metresOf(state.metres)}. ${Tap} on for another round, or press Mark.`,
      };
    case 'going-on':
      return { text: 'Going on from the end. Undo takes it back.' };
    case 'select-none':
      return {
        text: `${Tap} the route or a mark to change it. To shorten the route, ${tap} its new end.`,
      };
    case 'stretch':
      if (state.off)
        return {
          strong: `Off the line, ${metresOf(state.metres)}.`,
          text: 'Drag a point to correct it.',
        };
      return {
        strong: `${metresOf(state.metres)}${state.kind && BY[state.kind] ? ` ${BY[state.kind]}` : ''}.`,
        // Only a stretch by scooter or at the surface has ends of its own.
        text: state.station
          ? `End here ends the route where you ${touch ? 'tapped' : 'clicked'}.`
          : state.kind
            ? 'Drag an end, or a small dot to bend it.'
            : 'Drag a small dot to bend it, or say how you went.',
      };
    case 'point': {
      const depth = state.depth === null ? '' : `, ${formatDepth(state.depth)}`;
      const how = state.middle ? 'Drag it, or end the route here.' : 'Drag it.';
      return { text: state.station ? `At ${state.station}${depth}. ${how}` : how };
    }
    case 'turn':
      return { text: 'You turned here. Drag it along the route.' };
    case 'mark':
      return { strong: `${state.number}. ${state.name}.`, text: 'Drag it.' };
    case 'mark-none':
      return state.name
        ? { strong: `${state.name}.`, text: `${Tap} where it was.` }
        : { text: `Pick a sign, then ${tap} where it was.` };
    case 'mark-placed':
      return state.typing
        ? state.name === 'Note'
          ? { text: `Type the note, or ${tap} for the next one.` }
          : {
              strong: `${state.name}.`,
              text: `Add a text if you like, or ${tap} for the next one.`,
            }
        : { strong: `${state.name}.`, text: `${Tap} for the next one.` };
    case 'dragging':
      return { text: `Let go where you swam. The route is now ${metresOf(state.metres)}.` };
    case 'line-part':
      return {
        text: state.small
          ? 'This follows the line. Zoom in, then drag the dot to take another way.'
          : 'This follows the line. Drag the dot to take another way.',
      };
  }
}

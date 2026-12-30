import { beforeEach, describe, expect, it } from 'vitest';
import type { SiteMapOut } from '#lib/core/dive/sitemap.js';
import { CAVE, LAKE, drag, drawn, node, stroke, tap, tapNode } from './__fixtures__/overlay.js';
import { hintFor } from './hints.js';
import { OverlayState } from './state.svelte.js';
import { mark } from './tools/mark.js';
import {
  clearRoute,
  endThere,
  route,
  startHere,
  straightInstead,
  turnedHere,
} from './tools/route.js';
import { extrasFor, removeChosen, select, setStretchKind, turnHereChosen } from './tools/select.js';

let desk: OverlayState;

function on(map: SiteMapOut) {
  desk = new OverlayState();
  desk.load(map, null);
  return desk;
}

const path = (part = 0) => desk.parts[part].points.map((p) => p.node ?? [p.x, p.y]);
const words = () => hintFor(route.hint(desk), true).text;
const said = () => {
  const hint = hintFor(select.hint(desk), true);
  return `${hint.strong ?? ''} ${hint.text}`.trim();
};

describe('Route on a cave map', () => {
  beforeEach(() => void on(CAVE));

  it('stops saying that a tap was beside the line after a tap on it', () => {
    route.act(tap(50, 60), desk);
    route.act(tapNode(CAVE, 'c'), desk);
    expect(words()).toMatch(/^200 m in/);
  });

  it('draws the way from the entrance on the first tap', () => {
    expect(words()).toBe('Tap how far you went. The way there is drawn for you.');
    route.act(tapNode(CAVE, 'c'), desk);
    expect(path()).toEqual(['a', 'b', 'c']);
    expect(words()).toBe('200 m in, deepest 10 m. Tap on. Swam back? Press Turned here.');
    turnedHere(desk);
    expect(desk.overlay.turned).toEqual({ part: desk.parts[0].id, point: 2 });
    expect(words()).toBe('200 m in, deepest 10 m, and back. Tap on if you swam on.');
  });

  it('starts where was tapped after Start here', () => {
    route.act(tapNode(CAVE, 'c'), desk);
    startHere(desk);
    expect(path()).toEqual(['c']);
  });

  it('goes on to the next tap and takes the last point back with Delete', () => {
    route.act(tapNode(CAVE, 'c'), desk);
    route.act(tapNode(CAVE, 'e'), desk);
    expect(path()).toEqual(['a', 'b', 'c', 'b', 'e']);
    expect(route.command({ type: 'delete' }, desk)).toBe(true);
    expect(path()).toEqual(['a', 'b', 'c', 'b']);
  });

  it('swims back to a point it passed, and offers to end there instead', () => {
    route.act(tapNode(CAVE, 'e'), desk);
    const there = path();
    route.act(tapNode(CAVE, 'b'), desk);
    expect(path()).toEqual([...there, 'b']);
    expect(words()).toBe('You swam back to there. Tap on, or did the dive end there?');
    endThere(desk);
    expect(path()).toEqual(['a', 'b']);
    expect(desk.flags.wentBack).toBeNull();
    desk.undo();
    expect(path()).toEqual([...there, 'b']);
  });

  it('does not ask whether a dive that swam home ended there: it did', () => {
    route.act(tapNode(CAVE, 'e'), desk);
    route.act(tapNode(CAVE, 'a'), desk);
    expect(path().at(-1)).toBe('a');
    expect(desk.flags.wentBack).toBeNull();
    expect(words()).not.toContain('swam back');
  });

  it('takes no tap beside the line, and loose points on a free line until a station', () => {
    route.act(tap(50, 60), desk);
    expect(desk.parts).toEqual([]);
    expect(words()).toBe('That is beside the line. Tap on the line, or press Free line.');
    route.command({ type: 'letter', letter: 'f' }, desk);
    route.act(tap(50, 60), desk);
    route.act(tap(70, 60), desk);
    expect(path()).toEqual([
      [50, 60],
      [70, 60],
    ]);
    route.act(tapNode(CAVE, 'c'), desk);
    expect(desk.flags.free).toBe(false);
    expect(path().at(-1)).toBe('c');
  });

  it('lets a drag pan', () => {
    expect(route.act(drag('start', node('a'), 0, 0), desk)).toBe(false);
    expect(route.empty(desk)).toBe('pan');
  });

  it('lifts the pen with New part and clears with one undo step back', () => {
    route.act(tapNode(CAVE, 'b'), desk);
    route.command({ type: 'letter', letter: 'p' }, desk);
    route.act(tapNode(CAVE, 'd'), desk);
    expect(desk.parts).toHaveLength(2);
    clearRoute(desk);
    expect(desk.parts).toEqual([]);
    desk.undo();
    expect(desk.parts).toHaveLength(2);
  });
});

describe('Route on open water', () => {
  beforeEach(() => void on(LAKE));

  it('goes on with the route when a new part starts at its end', () => {
    route.act(tap(0, 0), desk);
    route.act(tap(60, 0), desk);
    desk.set({ lifted: true });
    route.act(tap(61, 0), desk);
    route.act(tap(60, 60), desk);
    expect(desk.parts).toHaveLength(1);
    expect(desk.parts[0].points).toHaveLength(3);
  });

  it('starts a new part anywhere else', () => {
    route.act(tap(0, 0), desk);
    route.act(tap(60, 0), desk);
    desk.set({ lifted: true });
    route.act(tap(60, 80), desk);
    expect(desk.parts).toHaveLength(2);
  });

  it('goes on with the route when a new part is drawn by hand from its end', () => {
    route.act(tap(0, 0), desk);
    route.act(tap(60, 0), desk);
    desk.set({ lifted: true });
    route.act(stroke(Array.from({ length: 11 }, (_, i) => ({ x: 60, y: i * 10 }))), desk);
    expect(desk.parts).toHaveLength(1);
  });

  it('puts loose points down and closes the round at the start', () => {
    for (const [x, y] of [
      [0, 0],
      [60, 0],
      [60, 60],
      [1, 2],
    ])
      route.act(tap(x, y), desk);
    expect(desk.parts[0].closed).toBe(true);
    expect(desk.parts[0].points).toHaveLength(3);
    expect(words()).toMatch(/^Back at the start: \d+ m\./);
  });

  it('follows a drawn line between two taps on it, and can go straight instead', () => {
    const line = { on: 'line', id: 'contour' } as const;
    route.act(tap(0, 200, line), desk);
    route.act(tap(200, 200, line), desk);
    expect(desk.parts[0].points).toHaveLength(3);
    expect(words()).toBe('It follows the contour.');
    straightInstead(desk);
    expect(desk.parts[0].points).toHaveLength(2);
  });

  it('gives a mouse the middle of a free route to bend, and never one that follows a line', () => {
    route.act(tap(0, 0), desk);
    route.act(tap(100, 0), desk);
    const pulls = (pointer: 'mouse' | 'touch') =>
      extrasFor(desk, pointer).find((e) => e.id.startsWith('part:'))?.pull;
    expect([pulls('mouse'), pulls('touch')]).toEqual([true, false]);
    const hit = { on: 'mid', of: 'extra', id: `part:${desk.parts[0].id}`, index: 0 } as const;
    select.act(drag('end', hit, 50, 40), desk);
    expect(desk.parts[0].points).toHaveLength(3);
    on(CAVE);
    route.act(tapNode(CAVE, 'c'), desk);
    expect(pulls('mouse')).toBe(false);
  });

  it('keeps a line drawn by hand as one step', () => {
    const points = Array.from({ length: 30 }, (_, i) => ({ x: i * 5, y: Math.sin(i / 4) * 30 }));
    route.act(stroke(points), desk);
    expect(desk.parts[0].points.length).toBeGreaterThan(3);
    desk.undo();
    expect(desk.parts).toEqual([]);
    expect(route.empty(desk)).toBe('hold');
  });
});

describe('Select', () => {
  const body = (at: number) => ({ on: 'extra', id: `part:${desk.parts[0].id}`, at }) as const;

  beforeEach(() => {
    on(CAVE);
    route.act(tapNode(CAVE, 'd'), desk);
    desk.use('select');
  });

  it('asks where a new part starts, until it has', () => {
    desk.use('route');
    desk.set({ lifted: true, begun: null, resume: null });
    const asks = () => hintFor(route.hint(desk), true).text;
    expect(asks()).toBe('Tap where the new part starts.');
    route.act(tapNode(CAVE, 'a'), desk);
    expect(asks()).not.toContain('new part');
  });

  it('takes a stretch, says how long it is and makes it by scooter', () => {
    select.act(tap(150, 0, body(1.5)), desk);
    expect(said()).toBe('100 m. Drag a small dot to bend it, or say how you went.');
    expect(extrasFor(desk, 'touch').map((e) => e.id)).not.toContain('grips');
    setStretchKind(desk, 'scooter');
    expect(desk.parts[0].legs).toEqual([{ at: 1, kind: 'scooter' }]);
    expect(said()).toBe('100 m by scooter. Drag an end, or a small dot to bend it.');
    expect(extrasFor(desk, 'touch').map((e) => e.id)).toContain('grips');
  });

  it('turns at the place of the stretch', () => {
    select.act(tap(150, 0, body(1.5)), desk);
    turnHereChosen(desk);
    const { turned } = desk.overlay;
    expect(desk.parts[0].points[turned!.point]).toMatchObject({ x: 150, y: 0 });
    expect(said()).toBe('You turned here. Drag it along the route.');
  });

  it('goes on from the end when the end is tapped', () => {
    select.act(tapNode(CAVE, 'd'), desk);
    select.act(
      tap(300, 0, { on: 'point', of: 'extra', id: `part:${desk.parts[0].id}`, index: 3 }),
      desk,
    );
    expect(desk.tool).toBe('route');
    expect(desk.flags.resume).toMatchObject({ end: 'end' });
  });

  it('goes on from the end on a station the route does not use, and says so', () => {
    select.act(tapNode(CAVE, 'e'), desk);
    expect(desk.tool).toBe('route');
    expect(path().at(-1)).toBe('e');
    expect(words()).toBe('Going on from the end. Undo takes it back.');
  });

  it('only lets go of the selection on a tap on nothing', () => {
    select.act(tap(150, 0, body(1.5)), desk);
    select.act(tapNode(CAVE, 'e'), desk);
    expect(desk.chosen).toBeNull();
    expect(path()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('keeps a part that follows the line where it is when it is dragged', () => {
    const before = desk.overlay;
    select.act(drag('start', body(1.5), 150, 20, 0, 20), desk);
    expect(desk.flags.said).toBe('line-part');
    select.act(drag('end', body(1.5), 150, 20, 0, 20), desk);
    expect(desk.overlay).toBe(before);
  });

  it('drags the end along the line, and puts it back when the drag is cancelled', () => {
    const end = { on: 'point', of: 'extra', id: `part:${desk.parts[0].id}`, index: 3 } as const;
    select.act(drag('move', end, 100, 100), desk);
    expect(path()).toEqual(['a', 'b', 'e']);
    select.act(drag('cancel', end, 100, 100), desk);
    expect(path()).toEqual(['a', 'b', 'c', 'd']);
    select.act(drag('end', end, 100, 100), desk);
    expect(path()).toEqual(['a', 'b', 'e']);
  });

  it('removes a free part that is selected', () => {
    desk.use('route');
    route.command({ type: 'letter', letter: 'p' }, desk);
    route.command({ type: 'letter', letter: 'f' }, desk);
    route.act(tap(50, 60), desk);
    route.act(tap(150, 60), desk);
    desk.use('select');
    const free = desk.parts[1].id;
    select.act(tap(100, 60, { on: 'extra', id: `part:${free}`, at: 0.5 }), desk);
    expect(said()).toBe('Off the line, 100 m. Drag a point to correct it.');
    expect(removeChosen(desk)).toBe(true);
    expect(desk.parts).toHaveLength(1);
  });
});

describe('Mark', () => {
  beforeEach(() => void on(CAVE));

  it('puts a note on the station and asks for its text', () => {
    desk.use('mark');
    mark.act(tapNode(CAVE, 'c'), desk);
    expect(desk.overlay.pins[0]).toMatchObject({ node: 'c' });
    expect(desk.overlay.pins[0].kind).toBeUndefined();
    expect(desk.chosen).toMatchObject({ type: 'pin' });
    expect(desk.wantsText).toBe(1);
  });

  it('takes an object only when its sign was tapped, not beside it or on its name', () => {
    on(drawn({ shore: [-80, -80], ship: [0, 0] }, [], 'sitemap'));
    const ship = desk.shownMap!.nodes.find((n) => n.id === 'ship')!;
    Object.assign(ship, { type: 'object', object_kind: 'boat', label: 'Ship' });
    desk.use('mark');
    desk.markKind = 'scooter';
    const far = 30 * desk.k;
    const near = 5 * desk.k;
    mark.act(tap(near, 0, node('ship')), desk);
    mark.act(tap(far, 0, node('ship')), desk);
    mark.act(tap(0, far, { on: 'text', part: 'name', of: node('ship') }), desk);
    expect(desk.overlay.pins.map((p) => [p.x, p.y])).toEqual([
      [0, 0],
      [far, 0],
      [0, far],
    ]);
    expect(desk.overlay.pins.map((p) => p.on)).toEqual([['ship'], undefined, undefined]);
  });

  it('alternates a scooter left and picked up, without selecting it', () => {
    desk.use('mark');
    desk.markKind = 'scooter';
    mark.act(tapNode(CAVE, 'b'), desk);
    expect(desk.chosen).toBeNull();
    mark.act(tapNode(CAVE, 'c'), desk);
    expect(desk.overlay.pins.map((p) => p.kind)).toEqual(['scooter_left', 'scooter_picked_up']);
  });
});

describe('OverlayState', () => {
  it('gives back what is stored until something changes, and null when all is gone', () => {
    const stored = {
      map_id: 'one',
      revision: 3,
      route: [{ from: 'a', to: 'b' }],
      turn: null,
      pins: [],
      path: [],
      turn_at: null,
      note: '',
    };
    desk = new OverlayState();
    desk.load(CAVE, stored);
    expect(desk.dirty).toBe(false);
    expect(desk.result).toBe(stored);
    expect(desk.tool).toBe('select');
    clearRoute(desk);
    expect(desk.result).toBeNull();
    desk.undo();
    expect(desk.result).toBe(stored);
  });
});

describe('Another passage of a loop', () => {
  const LOOP = drawn(
    { a: [0, 0], u: [30, -20], b: [60, 0], l1: [15, 25], l2: [45, 25], c: [100, 0] },
    ['a-u', 'u-b', 'a-l1', 'l1-l2', 'l2-b', 'b-c'],
  );

  it.each([0, 1, 2])('leads the route over it without a detour, pulled at leg %i', (leg) => {
    on(LOOP);
    for (const id of ['l1', 'l2', 'b', 'c']) route.act(tapNode(LOOP, id), desk);
    expect(path()).toEqual(['a', 'l1', 'l2', 'b', 'c']);
    desk.use('select');
    const part = `part:${desk.parts[0].id}`;
    select.act(tap(30, 25, { on: 'extra', id: part, at: leg + 0.5 }), desk);
    const mid = { on: 'mid', of: 'extra', id: part, index: leg } as const;
    select.act(drag('start', mid, 30, 25), desk);
    select.act(drag('end', mid, 30, -20, 0, -45), desk);
    expect(path()).toEqual(['a', 'u', 'b', 'c']);
  });

  it('goes into a dead end and back when it is pulled there', () => {
    on(CAVE);
    route.act(tapNode(CAVE, 'd'), desk);
    desk.use('select');
    const part = `part:${desk.parts[0].id}`;
    select.act(tap(150, 0, { on: 'extra', id: part, at: 1.5 }), desk);
    const mid = { on: 'mid', of: 'extra', id: part, index: 1 } as const;
    select.act(drag('start', mid, 150, 0), desk);
    select.act(drag('end', mid, 100, 100, -50, 100), desk);
    expect(path()).toEqual(['a', 'b', 'e', 'b', 'c', 'd']);
  });
});

describe('Undo and where the next tap goes on', () => {
  const start = () =>
    ({ on: 'point', of: 'extra', id: `part:${desk.parts[0].id}`, index: 0 }) as const;

  it('goes on from the start again after a step from the start is taken back', () => {
    on(LAKE);
    for (const x of [0, 50]) route.act(tap(x, 0), desk);
    desk.use('select');
    select.act(tap(0, 0, start()), desk);
    route.act(tap(-40, 0), desk);
    desk.undo();
    route.act(tap(-20, 0), desk);
    expect(path()).toEqual([
      [-20, 0],
      [0, 0],
      [50, 0],
    ]);
  });

  it('starts a new part again after the first point of one is taken back', () => {
    on(LAKE);
    for (const x of [0, 50]) route.act(tap(x, 0), desk);
    route.command({ type: 'letter', letter: 'p' }, desk);
    route.act(tap(50, 90), desk);
    desk.undo();
    route.act(tap(60, 90), desk);
    expect(desk.parts).toHaveLength(2);
    expect(path()).toHaveLength(2);
    desk.undo();
    desk.redo();
    route.act(tap(80, 90), desk);
    expect(path(1)).toEqual([
      [60, 90],
      [80, 90],
    ]);
  });

  it('lets go of an end when its part is taken back', () => {
    on(LAKE);
    route.act(tap(0, 0), desk);
    desk.set({ resume: { part: desk.parts[0].id, end: 'start' } });
    desk.undo();
    expect(desk.flags.resume).toBeNull();
  });
});

describe('Going on from the start', () => {
  beforeEach(() => {
    on(LAKE);
    for (const x of [0, 50, 100]) route.act(tap(x, 0), desk);
    desk.set({ resume: { part: desk.parts[0].id, end: 'start' } });
  });

  it('draws by hand on from there', () => {
    route.act(stroke(Array.from({ length: 11 }, (_, i) => ({ x: -i * 10, y: 0 }))), desk);
    expect(path()[0]).toEqual([-100, 0]);
    expect(path().at(-1)).toEqual([100, 0]);
  });

  it('takes the point there back with Delete', () => {
    route.command({ type: 'delete' }, desk);
    expect(path()).toEqual([
      [50, 0],
      [100, 0],
    ]);
  });
});

describe('The turning point', () => {
  beforeEach(() => {
    on(CAVE);
    route.act(tapNode(CAVE, 'd'), desk);
    turnedHere(desk);
    desk.use('select');
  });
  const turn = () => {
    const { part, point } = desk.overlay.turned!;
    return desk.parts.find((p) => p.id === part)!.points[point];
  };

  it.each(['e', 'b'])('moves with the point that is dragged along the line to %s', (id) => {
    const end = { on: 'point', of: 'extra', id: `part:${desk.parts[0].id}`, index: 3 } as const;
    const to = CAVE.nodes.find((n) => n.id === id)!;
    select.act(drag('end', end, to.x, to.y), desk);
    expect(path().at(-1)).toBe(id);
    expect(turn()).toMatchObject({ node: id });
  });

  it('is dragged along the route by a finger that is far beside it', () => {
    const end = { on: 'point', of: 'extra', id: `part:${desk.parts[0].id}`, index: 3 } as const;
    desk.select({ type: 'turn' });
    select.act(drag('end', end, 150, 90), desk);
    expect(turn()).toMatchObject({ x: 150, y: 0 });
    expect(path().at(-1)).toBe('d');
  });
});

describe('What is said of what was chosen', () => {
  it('names the sign to put down, and the place where the route would end', () => {
    on(CAVE);
    route.act(tapNode(CAVE, 'c'), desk);
    desk.use('mark');
    desk.markKind = 'scooter';
    expect(hintFor(mark.hint(desk), true)).toEqual({
      strong: 'Scooter left.',
      text: 'Tap where it was.',
    });
    desk.use('select');
    const part = desk.parts[0].id;
    select.act(tap(100, 0, { on: 'extra', id: `part:${part}`, at: 1 }), desk);
    expect(said()).toContain('End here ends the route where you tapped.');
    select.act(tap(50, 0, { on: 'extra', id: `part:${part}`, at: 0.5 }), desk);
    expect(said()).not.toContain('End here');
  });
});

describe('What is said of a note', () => {
  it('no longer asks for a text once there is one', () => {
    on(CAVE);
    desk.use('mark');
    mark.act(tapNode(CAVE, 'c'), desk);
    const hint = () => hintFor(mark.hint(desk), true);
    expect(hint().text).toBe('Type the note, or tap for the next one.');
    const [pin] = desk.overlay.pins;
    desk.commit({ ...desk.overlay, pins: [{ ...pin, note: 'found the jump' }] });
    expect(hint()).toEqual({ strong: 'found the jump.', text: 'Tap for the next one.' });
  });
});

describe('A mark moved with the arrow keys', () => {
  it.each([
    ['a station', { node: 'b' }],
    ['a line', { edge: { from: 'a', to: 'b', at: 1 } }],
    ['an object', { on: ['bus'] }],
  ])('lets go of %s', (_, tie) => {
    on(CAVE);
    const pin = { id: 'p1', x: 100, y: 0, note: 'here', ...tie };
    desk.commit({ ...desk.overlay, pins: [pin] });
    desk.use('select');
    desk.select({ type: 'pin', id: 'p1' });
    select.command({ type: 'nudge', dx: 1, dy: 0, large: false }, desk);
    const [moved] = desk.result!.pins;
    expect(moved.x).toBeGreaterThan(100);
    expect(moved).toEqual({ id: 'p1', x: moved.x, y: 0, note: 'here' });
  });
});

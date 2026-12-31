import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EmptyDrag } from './act.js';
import { createGesture, twisted, type Press, type Step, type ViewChange } from './gesture.js';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const finger = (id: number, x: number, y: number, more: Partial<Press> = {}): Press => ({
  id,
  x,
  y,
  kind: 'touch',
  button: 0,
  shift: false,
  ...more,
});
const mouse = (x: number, y: number, more: Partial<Press> = {}) =>
  finger(1, x, y, { kind: 'mouse', ...more });

function hand({
  takes = false,
  empty = 'pan',
  refuse = [],
}: { takes?: boolean; empty?: EmptyDrag; refuse?: string[] } = {}) {
  const heard: string[] = [];
  const steps: Step[] = [];
  const changes: ViewChange[] = [];
  const state = { takes };
  const gesture = createGesture({
    takes: () => state.takes,
    empty: () => empty,
    step: (step) => {
      steps.push(step);
      heard.push('phase' in step ? `${step.type} ${step.phase}` : step.type);
      return !refuse.includes(step.type);
    },
    change: (change) => void changes.push(change),
  });
  return { gesture, heard, steps, changes, state };
}

describe('one pointer', () => {
  it('taps while it wanders less than its slop', () => {
    const { gesture, heard } = hand();
    gesture.down(finger(1, 100, 100));
    gesture.move(1, { x: 109, y: 100 });
    gesture.up(1, { x: 109, y: 100 });
    gesture.down(mouse(100, 100));
    gesture.up(1, { x: 103, y: 100 });
    expect(heard).toEqual(['tap', 'tap']);
  });

  it('drags what it takes, from 10 px for a finger and 4 for a mouse', () => {
    const { gesture, heard } = hand({ takes: true });
    gesture.down(finger(1, 100, 100));
    gesture.move(1, { x: 110, y: 100 });
    gesture.up(1, { x: 130, y: 100 });
    expect(heard).toEqual(['drag start', 'drag move', 'drag move', 'drag end']);
    gesture.down(mouse(0, 0));
    gesture.move(1, { x: 4, y: 0 });
    expect(gesture.doing).toBe('drag');
  });

  it('pans when there is nothing to take, or the drag is refused', () => {
    for (const { gesture, changes, heard } of [hand(), hand({ takes: true, refuse: ['drag'] })]) {
      gesture.down(finger(1, 100, 100));
      gesture.move(1, { x: 120, y: 90 });
      gesture.move(1, { x: 125, y: 90 });
      gesture.up(1, { x: 125, y: 90 });
      expect(changes.map(({ dx, dy }) => [dx, dy])).toEqual([
        [20, -10],
        [5, 0],
      ]);
      expect(heard).not.toContain('tap');
    }
  });

  it.each([
    ['hold', 'mouse', ['stroke start', 'stroke move', 'stroke end']],
    ['stroke', 'touch', ['stroke start', 'stroke move', 'stroke end']],
    ['hold', 'touch', []],
    ['box', 'touch', ['box start', 'box move', 'box end']],
  ] as const)('with %s a drag on nothing by %s gives %j', (empty, kind, want) => {
    const { gesture, heard } = hand({ empty });
    gesture.down(finger(1, 100, 100, { kind }));
    gesture.move(1, { x: 150, y: 100 });
    gesture.up(1, { x: 150, y: 100 });
    expect(heard).toEqual(want);
  });

  it('boxes with Shift and a mouse, and only with a mouse', () => {
    for (const kind of ['mouse', 'touch'] as const) {
      const { gesture } = hand();
      gesture.down(finger(1, 0, 0, { kind, shift: true }));
      gesture.move(1, { x: 50, y: 50 });
      expect(gesture.doing).toBe(kind === 'mouse' ? 'box' : 'pan');
    }
  });

  it('pans with the middle button and with Space, whatever lies there', () => {
    const { gesture, heard } = hand({ takes: true, empty: 'stroke' });
    gesture.down(mouse(0, 0, { button: 1 }));
    gesture.move(1, { x: 50, y: 0 });
    gesture.up(1, { x: 50, y: 0 });
    gesture.space(true);
    gesture.down(mouse(0, 0));
    gesture.move(1, { x: 50, y: 0 });
    expect(gesture.doing).toBe('pan');
    gesture.up(1, { x: 50, y: 0 });
    gesture.space(false);
    gesture.down(mouse(0, 0, { button: 2 }));
    gesture.up(1, { x: 0, y: 0 });
    expect(heard).toEqual([]);
  });

  it('leaves a drag from the edge of a phone to Safari, but not a tap', () => {
    const { gesture, heard, changes } = hand({ takes: true, empty: 'stroke' });
    gesture.down(finger(1, 10, 100, { edge: true }));
    gesture.move(1, { x: 60, y: 100 });
    gesture.up(1, { x: 60, y: 100 });
    expect([heard, changes]).toEqual([[], []]);
    gesture.down(finger(2, 10, 100, { edge: true }));
    gesture.up(2, { x: 10, y: 100 });
    expect(heard).toEqual(['tap']);
  });
});

describe('a finger held still', () => {
  it('presses after 350 ms, and is no tap any more', () => {
    const { gesture, heard } = hand();
    gesture.down(finger(1, 100, 100));
    vi.advanceTimersByTime(349);
    expect(heard).toEqual([]);
    vi.advanceTimersByTime(1);
    gesture.up(1, { x: 100, y: 100 });
    expect(heard).toEqual(['press']);
  });

  it('stays a tap when the press is refused', () => {
    const { gesture, heard } = hand({ refuse: ['press'] });
    gesture.down(finger(1, 100, 100));
    vi.advanceTimersByTime(400);
    gesture.up(1, { x: 100, y: 100 });
    expect(heard).toEqual(['press', 'tap']);
  });

  it('does not press for a mouse, nor on what it is about to drag', () => {
    const { gesture, heard } = hand({ takes: true });
    gesture.down(finger(1, 0, 0));
    vi.advanceTimersByTime(400);
    gesture.move(1, { x: 20, y: 0 });
    expect(heard[0]).toBe('drag start');
    const other = hand();
    other.gesture.down(mouse(0, 0));
    vi.advanceTimersByTime(400);
    expect(other.heard).toEqual([]);
  });

  it('drags what the press picked', () => {
    const { gesture, heard, state } = hand();
    gesture.down(finger(1, 0, 0));
    vi.advanceTimersByTime(350);
    state.takes = true;
    gesture.move(1, { x: 20, y: 0 });
    expect(heard.slice(0, 2)).toEqual(['press', 'drag start']);
  });

  it('draws by hand in a drawing tool', () => {
    const { gesture, heard } = hand({ empty: 'hold' });
    gesture.down(finger(1, 0, 0));
    vi.advanceTimersByTime(350);
    gesture.move(1, { x: 20, y: 0 });
    gesture.up(1, { x: 20, y: 0 });
    expect(heard).toEqual(['ready', 'stroke start', 'stroke move', 'stroke end']);
    gesture.down(finger(2, 0, 0));
    vi.advanceTimersByTime(350);
    gesture.up(2, { x: 0, y: 0 });
    expect(heard.slice(4)).toEqual(['ready', 'tap']);
  });
});

describe('two fingers', () => {
  it.each(['drag', 'stroke', 'box'] as const)('cancel a %s that is going on', (type) => {
    const { gesture, heard } = hand({
      takes: type === 'drag',
      empty: type === 'drag' ? 'pan' : type,
    });
    gesture.down(finger(1, 100, 100));
    gesture.move(1, { x: 130, y: 100 });
    gesture.down(finger(2, 200, 100));
    expect(heard.at(-1)).toBe(`${type} cancel`);
    gesture.move(2, { x: 260, y: 100 });
    gesture.up(2, { x: 260, y: 100 });
    gesture.up(1, { x: 130, y: 100 });
    expect(heard.at(-1)).toBe(`${type} cancel`);
    expect(gesture.doing).toBe('nothing');
  });

  it('zoom around the middle between them', () => {
    const { gesture, changes, heard } = hand();
    gesture.down(finger(1, 100, 100));
    gesture.down(finger(2, 200, 100));
    gesture.move(2, { x: 300, y: 100 });
    expect(changes).toEqual([{ dx: 50, dy: 0, at: { x: 200, y: 100 }, factor: 2, degrees: 0 }]);
    gesture.up(1, { x: 100, y: 100 });
    gesture.move(2, { x: 310, y: 100 });
    expect(changes.at(-1)).toMatchObject({ dx: 10, factor: 1 });
    gesture.up(2, { x: 310, y: 100 });
    expect(heard).toEqual([]);
  });

  it('turn only after 12 degrees, without a jump', () => {
    const { gesture, changes } = hand();
    gesture.down(finger(1, 0, 0));
    gesture.down(finger(2, 100, 0));
    const to = (degrees: number) => {
      const rad = (degrees * Math.PI) / 180;
      gesture.move(2, { x: 100 * Math.cos(rad), y: 100 * Math.sin(rad) });
      return Math.round(changes.at(-1)!.degrees * 10) / 10;
    };
    expect([to(8), to(11), to(15), to(20), to(5)]).toEqual([0, 0, 3, 5, -15]);
    expect(twisted({ twist: -10, turning: false }, -5).degrees).toBe(-3);
  });
});

it('puts a drag back when the system takes the pointer', () => {
  const { gesture, heard } = hand({ takes: true });
  gesture.down(finger(1, 0, 0));
  gesture.move(1, { x: 20, y: 0 });
  gesture.lost(1);
  expect(heard.at(-1)).toBe('drag cancel');
  gesture.up(1, { x: 20, y: 0 });
  expect(heard.at(-1)).toBe('drag cancel');
  expect(gesture.doing).toBe('nothing');
  gesture.down(finger(2, 0, 0));
  gesture.up(2, { x: 0, y: 0 });
  expect(heard.at(-1)).toBe('tap');
});

it('lets go on Escape, and the rest of the drag counts for nothing', () => {
  const { gesture, heard } = hand({ takes: true });
  expect(gesture.cancel()).toBe(false);
  gesture.down(mouse(0, 0));
  gesture.move(1, { x: 20, y: 0 });
  expect(gesture.cancel()).toBe(true);
  gesture.move(1, { x: 40, y: 0 });
  gesture.up(1, { x: 40, y: 0 });
  expect(heard.at(-1)).toBe('drag cancel');
});

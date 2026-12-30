import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import SiteMapView from '#lib/components/dive/SiteMapView.svelte';
import { normalizeSiteMap } from '#lib/core/dive/sitemap.js';
import type { Act, Hit } from '#lib/core/map/act.js';

const map = normalizeSiteMap({
  kind: 'stickmap',
  nodes: [
    { id: 'a', x: 0, y: 0, label: 'Hall', depth: 5 },
    { id: 'b', x: 60, y: 0 },
  ],
  edges: [{ from: 'a', to: 'b' }],
  areas: [
    {
      id: 'z',
      points: [
        { x: 0, y: 20 },
        { x: 20, y: 20 },
        { x: 20, y: 40 },
      ],
    },
  ],
});
const pins = [{ id: 'p', x: 30, y: 30, note: 'Turtle' }];
let app: Record<string, unknown> | undefined;

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
afterEach(() => {
  if (app) void unmount(app);
  document.body.innerHTML = '';
});

function show(props: Record<string, unknown> = {}) {
  const heard: Act[] = [];
  const onact = vi.fn((act: Act): boolean | void => void heard.push(act));
  app = mount(SiteMapView, { target: document.body, props: { map, pins, onact, ...props } });
  flushSync();
  const svg = document.querySelector<SVGSVGElement>('svg.sitemap')!;
  // Without a layout the drawing counts as 800 pixels wide.
  const [minX, minY, width] = svg.getAttribute('viewBox')!.split(' ').map(Number);
  const k = width / 800;
  const at = (x: number, y: number) => ({ clientX: (x - minX) / k, clientY: (y - minY) / k });
  const fire = (type: string, x: number, y: number, more: PointerEventInit = {}) => {
    const event = new MouseEvent(type, {
      ...at(x, y),
      bubbles: true,
      cancelable: true,
      buttons: 1,
      ...more,
    });
    Object.assign(event, { pointerId: 1, pointerType: 'touch', ...more });
    svg.dispatchEvent(event);
    flushSync();
    return event;
  };
  return { svg, heard, onact, fire, k };
}

describe('a map with onact', () => {
  it('is one tab stop, and says its keys', () => {
    const { svg } = show();
    expect([...document.querySelectorAll('[tabindex], button, a')]).toEqual([svg]);
    expect(svg.getAttribute('role')).toBe('application');
    expect(svg.getAttribute('aria-label')).toContain('Option and an arrow');
    expect(svg.querySelector('.view')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('tells a tap from within the event that ends it', () => {
    const { fire, onact, heard } = show();
    fire('pointerdown', 60, 0);
    expect(onact).not.toHaveBeenCalled();
    const inside = vi.fn(() => onact.mock.calls.length);
    window.addEventListener('pointerup', inside, { once: true });
    fire('pointerup', 60, 0);
    expect(inside).toHaveReturnedWith(1);
    expect(heard[0]).toMatchObject({ type: 'tap', hit: { on: 'node', id: 'b' }, pointer: 'touch' });
    expect(heard[0].x).toBeCloseTo(60);
  });

  it('lets no click of a tap through, but a click that is meant', () => {
    const { fire } = show();
    const clicked = vi.fn();
    const button = document.body.appendChild(document.createElement('button'));
    button.addEventListener('click', clicked);
    fire('pointerdown', 60, 0);
    fire('pointerup', 60, 0);
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    button.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    expect(clicked).not.toHaveBeenCalled();
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    button.click();
    expect(clicked).toHaveBeenCalledTimes(2);
  });

  it('drags a station by its own place, not by the finger', () => {
    const { fire, heard, k } = show({ selection: [{ on: 'node', id: 'b' }] satisfies Hit[] });
    const off = 10 * k;
    fire('pointerdown', 60 + off, 0);
    fire('pointermove', 60 + off, 30);
    expect(document.querySelector('.loupe')).not.toBeNull();
    fire('pointerup', 60 + off, 30);
    expect(document.querySelector('.loupe')).toBeNull();
    const end = heard.at(-1)!;
    expect(end).toMatchObject({ type: 'drag', phase: 'end', hit: { on: 'node', id: 'b' } });
    expect(end.x).toBeCloseTo(60);
    expect(end.y).toBeCloseTo(30);
  });

  it('knows a tap on the texts of the map', () => {
    const { fire, heard, k } = show();
    fire('pointerdown', 30, 0);
    fire('pointerup', 30, 0);
    expect(heard[0].hit).toMatchObject({ on: 'text', part: 'length', of: { on: 'edge' } });
    const label = document.querySelector('.node text.label')!;
    const x = Number(label.getAttribute('x'));
    fire('pointerdown', x + Math.sign(x) * 8 * k, Number(label.getAttribute('y')) - 4 * k);
    fire('pointerup', x + Math.sign(x) * 8 * k, Number(label.getAttribute('y')) - 4 * k);
    expect(heard[1].hit).toEqual({ on: 'text', part: 'name', of: { on: 'node', id: 'a' } });
  });

  it('keeps the wheel from the page and moves the map', () => {
    const { svg } = show();
    const view = () => svg.querySelector('.view')!.getAttribute('transform');
    const before = view();
    const wheel = new WheelEvent('wheel', { deltaX: 5, deltaY: 40, cancelable: true });
    svg.dispatchEvent(wheel);
    flushSync();
    expect(wheel.defaultPrevented).toBe(true);
    expect(view()).not.toBe(before);
  });

  it('zooms with two fingers on the trackpad in Safari, and keeps them from the page', () => {
    const { svg } = show();
    const view = () => svg.querySelector('.view')!.getAttribute('transform');
    const before = view();
    const send = (type: string, scale: number) => {
      const event = Object.assign(new Event(type, { cancelable: true }), {
        scale,
        rotation: 0,
        clientX: 50,
        clientY: 50,
      });
      svg.dispatchEvent(event);
      flushSync();
      return event.defaultPrevented;
    };
    expect(send('gesturestart', 1)).toBe(true);
    expect(send('gesturechange', 2)).toBe(true);
    expect(send('gestureend', 2)).toBe(true);
    expect(view()).not.toBe(before);
  });

  it('says what is selected, in the words of the editor when it has them', () => {
    show({ selection: [{ on: 'node', id: 'a' }] });
    expect(document.querySelector('[aria-live]')?.textContent).toBe(
      'Hall, station, 5 metres, 1 line',
    );
    void unmount(app!);
    show({ selection: [{ on: 'node', id: 'a' }], label: () => 'The hall' });
    expect(document.querySelector('[aria-live]')?.textContent).toBe('The hall');
    void unmount(app!);
    show({
      selection: [
        { on: 'node', id: 'a' },
        { on: 'pin', id: 'p' },
      ],
    });
    expect(document.querySelector('[aria-live]')?.textContent).toBe('2 selected');
    expect(document.querySelectorAll('.edit-layer .ring.chosen')).toHaveLength(2);
  });

  it('goes from thing to thing', () => {
    show({ selection: [{ on: 'node', id: 'a' }] });
    const view = app as { nextThing: (dx: number, dy: number) => Hit | null };
    expect(view.nextThing(1, 0)).toEqual({ on: 'node', id: 'b' });
    expect(view.nextThing(-1, 0)).toBeNull();
  });
});

it('adds nothing to a map without onact', () => {
  app = mount(SiteMapView, { target: document.body, props: { map, pins } });
  flushSync();
  expect(document.querySelector('.edit-layer, .spoken, .loupe, .acts')).toBeNull();
  expect(document.querySelectorAll('.view-controls button').length).toBeGreaterThan(0);
});

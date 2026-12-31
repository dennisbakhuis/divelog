import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { landOn, reveal, watchFocus } from './focus.js';

afterEach(() => {
  document.body.innerHTML = '';
  document.documentElement.removeAttribute('style');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('watchFocus', () => {
  const page = () => {
    document.body.innerHTML =
      '<div id="frame" tabindex="-1"><button id="used">Go</button><button id="other">Other</button><input id="field"><p id="text">Text</p></div>';
    return (id: string) => document.getElementById(id)!;
  };
  const press = (el: Element) => el.dispatchEvent(new Event('pointerdown', { bubbles: true }));

  it('lets the focus be placed when it is nowhere, on the page frame or on the button used', () => {
    const at = page();
    expect(watchFocus(at('used'))()).toBe(true);
    at('frame').focus();
    expect(watchFocus(at('used'))()).toBe(true);
    at('used').focus();
    expect(watchFocus(at('used'))()).toBe(true);
  });

  it('leaves the focus in a field the owner moved to', () => {
    const at = page();
    const free = watchFocus(at('used'));
    at('field').focus();
    expect(free()).toBe(false);
  });

  it('sees a tap on another button, which an iPhone does not focus', () => {
    const at = page();
    at('frame').focus();
    const free = watchFocus(at('used'));
    press(at('other'));
    expect(free()).toBe(false);
    const still = watchFocus(at('used'));
    press(at('text'));
    expect(still()).toBe(true);
  });
});

describe('reveal', () => {
  const box = (el: Element, top: number, bottom: number) =>
    vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ top, bottom } as DOMRect);
  let viewport: EventTarget & { height: number; offsetTop: number };
  let scrollBy: ReturnType<typeof vi.fn>;
  let el: HTMLElement;
  let bar: HTMLElement;

  beforeEach(() => {
    viewport = Object.assign(new EventTarget(), { height: 800, offsetTop: 0 });
    scrollBy = vi.fn();
    vi.stubGlobal('visualViewport', viewport);
    vi.stubGlobal('scrollBy', scrollBy);
    document.documentElement.style.setProperty('--dl-admin-bar-h', '50px');
    el = document.body.appendChild(document.createElement('div'));
    bar = document.body.appendChild(document.createElement('div'));
    box(bar, 700, 800);
  });

  it('does not move what is in sight', () => {
    box(el, 100, 690);
    reveal(el, bar);
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('brings it above the bar at the bottom and below the one at the top', () => {
    box(el, 650, 750);
    reveal(el, bar);
    expect(scrollBy).toHaveBeenLastCalledWith({ top: 58 });
    box(el, 20, 120);
    reveal(el, bar);
    expect(scrollBy).toHaveBeenLastCalledWith({ top: -38 });
  });

  it('follows a keyboard that opens just after, and then lets the page be', () => {
    vi.useFakeTimers();
    box(el, 400, 500);
    reveal(el, bar);
    expect(scrollBy).not.toHaveBeenCalled();
    viewport.height = 450;
    viewport.dispatchEvent(new Event('resize'));
    expect(scrollBy).toHaveBeenLastCalledWith({ top: 58 });
    vi.advanceTimersByTime(1000);
    scrollBy.mockClear();
    viewport.dispatchEvent(new Event('resize'));
    expect(scrollBy).not.toHaveBeenCalled();
  });

  it('looks once more when the keyboard is open, unless the owner took over', () => {
    vi.useFakeTimers();
    for (const [acts, moves] of [
      [false, 1],
      [true, 0],
    ] as const) {
      scrollBy.mockClear();
      box(el, 100, 200);
      reveal(el);
      box(el, 850, 900);
      if (acts) window.dispatchEvent(new Event('touchstart'));
      vi.advanceTimersByTime(1000);
      expect(scrollBy).toHaveBeenCalledTimes(moves);
    }
  });

  it('needs no room for an admin bar that lies above the visible part', () => {
    viewport.offsetTop = 200;
    viewport.height = 400;
    box(el, 210, 300);
    reveal(el);
    expect(scrollBy).not.toHaveBeenCalled();
    box(el, 580, 620);
    reveal(el);
    expect(scrollBy).toHaveBeenLastCalledWith({ top: 28 });
  });
});

describe('landOn', () => {
  it('lands again when the admin bar grows, until the owner scrolls', async () => {
    const el = document.body.appendChild(document.createElement('div'));
    const land = vi.fn();
    el.scrollIntoView = land;
    const barGrows = async (px: number) => {
      document.documentElement.style.setProperty('--dl-admin-bar-h', `${px}px`);
      await Promise.resolve();
    };
    landOn(el);
    expect(land.mock.calls).toEqual([[{ block: 'start' }]]);
    await barGrows(163);
    expect(land).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event('touchstart'));
    await barGrows(200);
    expect(land).toHaveBeenCalledTimes(2);
  });

  it('lands again when something above it loads', () => {
    let resized = () => {};
    const observe = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe = observe;
        disconnect() {}
      },
    );
    const el = document.body.appendChild(document.createElement('div'));
    const land = vi.fn();
    el.scrollIntoView = land;
    landOn(el);
    expect(observe).toHaveBeenCalledWith(document.body);
    resized();
    expect(land).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event('touchstart'));
  });
});

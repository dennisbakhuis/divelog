import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reveal, watchFocus } from './focus.js';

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
    scrollBy.mockClear();
    vi.advanceTimersByTime(1000);
    viewport.dispatchEvent(new Event('resize'));
    expect(scrollBy).not.toHaveBeenCalled();
  });
});

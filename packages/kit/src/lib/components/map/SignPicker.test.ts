import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import SignPicker from './SignPicker.svelte';
import { MARK_KINDS } from '#lib/core/dive/marks.js';
import { OBJECT_KINDS, rememberRecent } from '#lib/core/dive/objects.js';

function open(props: { of: 'objects' | 'marks'; value?: never; findFirst?: boolean }) {
  const target = document.createElement('div');
  document.body.append(target);
  const onpick = vi.fn();
  const app = mount(SignPicker, { target, props: { ...props, onpick } });
  flushSync();
  const input = target.querySelector('input')!;
  return {
    target,
    onpick,
    input,
    names: () => [...target.querySelectorAll('button')].map((b) => b.textContent!.trim()),
    heads: () => [...target.querySelectorAll('h4')].map((h) => h.textContent),
    button: (name: string) =>
      [...target.querySelectorAll('button')].find((b) => b.textContent!.trim() === name)!,
    type(text: string) {
      input.value = text;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      flushSync();
    },
    key(el: Element, key: string) {
      el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      flushSync();
    },
    close() {
      void unmount(app);
      target.remove();
    },
  };
}

describe('SignPicker', () => {
  beforeEach(() => localStorage.clear());

  it('offers every object and every mark in groups', () => {
    const objects = open({ of: 'objects' });
    expect(objects.names()).toHaveLength(OBJECT_KINDS.length - 1);
    expect(objects.names()).not.toContain('Only a name');
    expect(objects.heads()).not.toContain('Only a name');
    expect(objects.heads()[0]).toBe('On wheels');
    objects.close();
    const marks = open({ of: 'marks' });
    expect(marks.names()).toHaveLength(MARK_KINDS.length);
    marks.close();
  });

  it('keeps "Only a name" out of the last used, and finds it by "tekst"', () => {
    rememberRecent('objects', 'text');
    const p = open({ of: 'objects' });
    expect(p.names()).not.toContain('Only a name');
    p.type('tekst');
    expect(p.names()).toEqual(['Only a name']);
    p.close();
  });

  it('puts the last used first', () => {
    rememberRecent('objects', 'gnome');
    rememberRecent('objects', 'no longer there');
    rememberRecent('objects', 'barrel');
    const p = open({ of: 'objects' });
    expect(p.heads()[0]).toBe('Last used');
    expect(p.names().slice(0, 2)).toEqual(['Barrel', 'Garden gnome']);
    p.close();
  });

  it('finds "fiets", and picks it with Enter or a tap', () => {
    const p = open({ of: 'objects' });
    p.type('fiets');
    expect(p.names()).toEqual(['Bicycle', 'Motorbike / moped']);
    expect(p.target.querySelector('[role=status]')!.textContent).toBe('2 found');
    p.key(p.input, 'Enter');
    expect(p.onpick).toHaveBeenLastCalledWith('bicycle');
    expect(p.input.value).toBe('');
    p.type('boomstronk');
    p.button('Tree trunk / roots').click();
    flushSync();
    expect(p.onpick).toHaveBeenLastCalledWith('trunk');
    expect(p.names().slice(0, 2)).toEqual(['Tree trunk / roots', 'Bicycle']);
    p.close();
  });

  it('says what to do when nothing is found', () => {
    const p = open({ of: 'objects' });
    p.type('xyzzy');
    expect(p.target.textContent).toContain('Nothing called "xyzzy"');
    p.close();
  });

  it('has one tab stop among the pictures, and arrows that look without picking', () => {
    const p = open({ of: 'objects' });
    const buttons = [...p.target.querySelectorAll('button')];
    expect(buttons.filter((b) => b.tabIndex === 0)).toEqual([buttons[0]]);
    p.key(p.input, 'ArrowDown');
    expect(document.activeElement).toBe(buttons[0]);
    p.key(buttons[0], 'ArrowRight');
    expect(document.activeElement).toBe(buttons[1]);
    expect(buttons.filter((b) => b.tabIndex === 0)).toEqual([buttons[1]]);
    p.key(buttons[1], 'End');
    expect(document.activeElement).toBe(buttons.at(-1));
    expect(p.onpick).not.toHaveBeenCalled();
    p.close();
  });

  it('keeps the keys it uses from the editor around it', () => {
    const p = open({ of: 'objects' });
    const outside = vi.fn();
    document.body.addEventListener('keydown', outside);
    p.type('bus');
    p.key(p.input, 'Escape');
    expect(p.input.value).toBe('');
    expect(outside).not.toHaveBeenCalled();
    p.key(p.input, 'Escape');
    expect(outside).toHaveBeenCalledOnce();
    document.body.removeEventListener('keydown', outside);
    p.close();
  });

  it('starts in the field when asked', () => {
    const p = open({ of: 'marks', findFirst: true });
    expect(document.activeElement).toBe(p.input);
    p.close();
  });
});

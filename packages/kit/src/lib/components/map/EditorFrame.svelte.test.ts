import { afterEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet, flushSync } from 'svelte';
import EditorFrame from './EditorFrame.svelte';
import { render } from '../ui/__fixtures__/test-utils.js';

const part = (html: string) => createRawSnippet(() => ({ render: () => html }));

function frame(state: { open: boolean; message?: string } = { open: true }) {
  return render(EditorFrame, {
    get open() {
      return state.open;
    },
    get message() {
      return state.message;
    },
    label: 'Map editor',
    closeLabel: 'Close the drawing',
    saveLabel: 'Save',
    status: 'Saved',
    tool: 'select',
    tools: [],
    canUndo: false,
    canRedo: false,
    canSave: true,
    ontool: () => {},
    onundo: () => {},
    onredo: () => {},
    onsave: () => {},
    onclose: () => {},
    children: part('<svg></svg>'),
    hint: part('<span>Tap</span>'),
    strip: part('<input />'),
  });
}

describe('EditorFrame with the keyboard of an iPhone', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(document.documentElement, 'clientHeight');
  });

  function keyboard(screen: number, left: number) {
    const view = Object.assign(new EventTarget(), { height: screen, offsetTop: 0 });
    vi.stubGlobal('visualViewport', view);
    Object.defineProperty(document.documentElement, 'clientHeight', {
      configurable: true,
      value: screen,
    });
    const { target, destroy } = frame();
    target.querySelector('input')!.focus();
    // Safari shrinks both.
    vi.stubGlobal('innerHeight', left);
    view.height = left;
    view.dispatchEvent(new Event('resize'));
    flushSync();
    const { classList } = target.querySelector('dialog')!;
    return { classList, destroy };
  }

  it('makes room for the drawing though the window shrinks along', () => {
    const { classList, destroy } = keyboard(695, 391);
    expect(classList.contains('keyboard')).toBe(true);
    expect(classList.contains('tight')).toBe(false);
    destroy();
  });

  it('leaves only the field on a phone on its side', () => {
    const { classList, destroy } = keyboard(283, 60);
    expect(classList.contains('only-field')).toBe(true);
    destroy();
  });

  it('leaves the list that opened it ready to be tapped again', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
    );
    const list = document.createElement('select');
    document.body.append(list);
    const state = $state({ open: true });
    const { destroy } = frame(state);
    list.focus();
    state.open = false;
    flushSync();
    expect(document.activeElement).toBe(document.body);
    destroy();
    list.remove();
  });

  it('puts a message away, and shows it again when it comes back', () => {
    const state = $state({ open: true, message: 'You are signed out.' });
    const { target, destroy } = frame(state);
    const said = () => target.querySelector('[role="alert"]')?.textContent?.trim();
    expect(said()).toBe('You are signed out.');
    target.querySelector<HTMLButtonElement>('[aria-label="Hide the message"]')!.click();
    flushSync();
    expect(said()).toBeUndefined();
    state.message = '';
    flushSync();
    state.message = 'You are signed out.';
    flushSync();
    expect(said()).toBe('You are signed out.');
    destroy();
  });

  it('holds the page behind in place while it is open', () => {
    const { destroy } = frame();
    expect(document.body.style.position).toBe('fixed');
    destroy();
    expect(document.body.style.position).toBe('');
  });
});

describe('EditorFrame and Escape', () => {
  it('leaves a field first, and closes on the next', () => {
    const onclose = vi.fn();
    const { target, destroy } = render(EditorFrame, {
      open: true,
      label: 'Map editor',
      closeLabel: 'Close the drawing',
      saveLabel: 'Save',
      status: 'Saved',
      tool: 'select',
      tools: [],
      canUndo: false,
      canRedo: false,
      canSave: true,
      ontool: () => {},
      onundo: () => {},
      onredo: () => {},
      onsave: () => {},
      onclose,
      children: part('<svg></svg>'),
      hint: part('<span>Tap</span>'),
      strip: part('<input />'),
    });
    const field = target.querySelector('input')!;
    field.focus();
    const dialog = target.querySelector('dialog')!;
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(onclose).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(field);
    dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
    expect(onclose).toHaveBeenCalledOnce();
    destroy();
  });
});

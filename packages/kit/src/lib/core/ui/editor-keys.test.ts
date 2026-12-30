import { describe, expect, it } from 'vitest';
import { behindDialog, editorCommand, type EditorKey } from './editor-keys.js';

const type = (event: EditorKey, station = false) => editorCommand(event, { station })?.type ?? null;

describe('editorCommand', () => {
  it('takes Cmd and Ctrl alike', () => {
    for (const mod of [{ metaKey: true }, { ctrlKey: true }]) {
      expect(type({ key: 'z', ...mod })).toBe('undo');
      expect(type({ key: 'Z', shiftKey: true, ...mod })).toBe('redo');
      expect(type({ key: 'y', ...mod })).toBe('redo');
      expect(type({ key: 's', ...mod })).toBe('save');
      expect(type({ key: 'd', ...mod })).toBe('duplicate');
    }
  });

  it('leaves the browser its other shortcuts, and Alt', () => {
    expect(type({ key: '+', metaKey: true })).toBeNull();
    expect(type({ key: '0', ctrlKey: true })).toBeNull();
    expect(type({ key: 'r', metaKey: true })).toBeNull();
    expect(type({ key: 'Delete', altKey: true })).toBeNull();
  });

  it('knows the single keys, also where a layout needs Shift for them', () => {
    expect(type({ key: 'Delete' })).toBe('delete');
    expect(type({ key: 'Backspace' })).toBe('delete');
    expect(type({ key: 'Escape' })).toBe('escape');
    expect(type({ key: 'Enter' })).toBe('enter');
    expect(type({ key: '+', shiftKey: true })).toBe('zoom-in');
    expect(type({ key: '=' })).toBe('zoom-in');
    expect(type({ key: '-' })).toBe('zoom-out');
    expect(type({ key: '0' })).toBe('zoom-reset');
    expect(type({ key: '?', shiftKey: true })).toBe('help');
    expect(type({ key: 'q' })).toBeNull();
  });

  it('nudges with the arrows, further with Shift', () => {
    expect(editorCommand({ key: 'ArrowLeft' })).toEqual({
      type: 'nudge',
      dx: -1,
      dy: 0,
      large: false,
    });
    expect(editorCommand({ key: 'ArrowDown', shiftKey: true })).toEqual({
      type: 'nudge',
      dx: 0,
      dy: 1,
      large: true,
    });
  });

  it('gives digits to a selected station', () => {
    expect(editorCommand({ key: '7' }, { station: true })).toEqual({ type: 'digit', digit: '7' });
    expect(type({ key: '0' }, true)).toBe('digit');
    expect(type({ key: '7' })).toBeNull();
  });

  it('leaves a field its keys, except to save', () => {
    for (const target of [
      { tagName: 'INPUT', type: 'text' },
      { tagName: 'TEXTAREA' },
      { tagName: 'SELECT' },
      { tagName: 'DIV', isContentEditable: true },
    ]) {
      for (const key of ['z', 'Delete', 'Backspace', 'Escape', 'Enter', '5'])
        expect(type({ key, target, metaKey: key === 'z' }, true)).toBeNull();
      expect(type({ key: 's', metaKey: true, target })).toBe('save');
    }
    expect(type({ key: 'Delete', target: { tagName: 'INPUT', type: 'checkbox' } })).toBe('delete');
  });

  it('leaves Enter to the button it presses', () => {
    expect(type({ key: 'Enter', target: { tagName: 'BUTTON' } })).toBeNull();
    expect(
      type({ key: 'Enter', target: { tagName: 'g', getAttribute: () => 'button' } }),
    ).toBeNull();
    expect(type({ key: 'Delete', target: { tagName: 'BUTTON' } })).toBe('delete');
  });

  it('ignores a key that was taken or is being composed', () => {
    expect(type({ key: 'Escape', defaultPrevented: true })).toBeNull();
    expect(type({ key: 'Enter', isComposing: true })).toBeNull();
    expect(type({ key: 'Enter', keyCode: 229 })).toBeNull();
  });
});

describe('editorCommand, the full set of the frame', () => {
  const full = (event: EditorKey, context = {}) => editorCommand(event, { full: true, ...context });
  const field = { tagName: 'INPUT', type: 'text' };

  it('adds nothing to the older editors', () => {
    for (const key of ['v', ' ', '[', ']', ',', '5']) expect(type({ key })).toBeNull();
    expect(type({ key: 'f', metaKey: true })).toBeNull();
    expect(type({ key: 'a', metaKey: true })).toBeNull();
    expect(type({ key: 'ArrowUp', altKey: true })).toBeNull();
    expect(type({ key: 'Enter' })).toBe('enter');
  });

  it('knows Find, select all, finish and space', () => {
    expect(full({ key: 'f', metaKey: true })).toEqual({ type: 'find' });
    expect(full({ key: 'a', ctrlKey: true })).toEqual({ type: 'select-all' });
    expect(full({ key: 'Enter' })).toEqual({ type: 'finish' });
    expect(full({ key: ' ' })).toEqual({ type: 'space' });
    expect(full({ key: ' ', target: { tagName: 'BUTTON' } })).toBeNull();
  });

  it('turns with the brackets, also when Option makes them', () => {
    expect(full({ key: '[' })).toEqual({ type: 'turn', dir: -1 });
    expect(full({ key: ']', altKey: true })).toEqual({ type: 'turn', dir: 1 });
  });

  it('goes to the next thing with Option and an arrow', () => {
    expect(full({ key: 'ArrowLeft', altKey: true })).toEqual({ type: 'go', dx: -1, dy: 0 });
    expect(full({ key: 'ArrowDown', altKey: true })).toEqual({ type: 'go', dx: 0, dy: 1 });
    expect(full({ key: 'x', altKey: true })).toBeNull();
  });

  it('takes digits, comma and point as parts of a number', () => {
    for (const key of ['1', '7', ',', '.'])
      expect(full({ key })).toEqual({ type: 'digit', digit: key });
  });

  it('shows the whole map with a 0, also with a station selected', () => {
    expect(full({ key: '0' }, { station: true })).toEqual({ type: 'zoom-reset' });
  });

  it('knows the letters, which can be switched off', () => {
    for (const key of ['v', 'A', 'l', 'r', 'o', 'n', 'c', 's', 'f', 'p', 't', 'm']) {
      expect(full({ key })).toEqual({ type: 'letter', letter: key.toLowerCase() });
      expect(full({ key }, { letters: false })).toBeNull();
    }
    expect(full({ key: 'q' })).toBeNull();
    expect(full({ key: 'v', metaKey: true })).toBeNull();
  });

  it('leaves a field its keys, but for Escape, Find, Save and an undo it cannot use', () => {
    for (const key of ['v', ' ', '[', '5', 'Delete', 'Enter'])
      expect(full({ key, target: field })).toBeNull();
    expect(full({ key: 'Escape', target: field })).toEqual({ type: 'escape' });
    expect(full({ key: 'f', metaKey: true, target: field })).toEqual({ type: 'find' });
    expect(full({ key: 'z', metaKey: true, target: field })).toBeNull();
    expect(full({ key: 'z', metaKey: true, target: field }, { clean: true })).toEqual({
      type: 'undo',
    });
    expect(
      full({ key: 'z', metaKey: true, shiftKey: true, target: field }, { clean: true }),
    ).toEqual({ type: 'redo' });
  });
});

describe('undo in a field that changes the drawing as you type', () => {
  const undo = (attributes: Record<string, string>) => {
    const target = document.createElement('input');
    for (const [name, value] of Object.entries(attributes)) target.setAttribute(name, value);
    return editorCommand({ key: 'z', metaKey: true, target }, { full: true })?.type ?? null;
  };

  it('is the undo of the drawing, unless what is typed is no number yet', () => {
    expect(undo({ 'data-live': '' })).toBe('undo');
    expect(undo({ 'data-live': '', 'aria-invalid': 'true' })).toBeNull();
    expect(undo({})).toBeNull();
  });
});

describe('behindDialog', () => {
  it('counts every open dialog but the drawing frame', () => {
    const root = document.createElement('div');
    root.innerHTML = '<dialog class="map-frame" open></dialog>';
    expect(behindDialog(root)).toBe(false);
    root.innerHTML += '<dialog open></dialog>';
    expect(behindDialog(root)).toBe(true);
  });
});

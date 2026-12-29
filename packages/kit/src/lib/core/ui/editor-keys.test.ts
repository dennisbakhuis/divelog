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

describe('behindDialog', () => {
  it('counts every open dialog but the drawing frame', () => {
    const root = document.createElement('div');
    root.innerHTML = '<dialog class="map-frame" open></dialog>';
    expect(behindDialog(root)).toBe(false);
    root.innerHTML += '<dialog open></dialog>';
    expect(behindDialog(root)).toBe(true);
  });
});

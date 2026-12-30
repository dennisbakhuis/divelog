import { describe, expect, it } from 'vitest';
import { cave, editor, empty } from './__fixtures__/editor.js';

describe('the hint row', () => {
  it('says how to begin', () => {
    expect(editor(empty('stickmap'), { fresh: true }).hint()).toBe('Tap where the entrance is.');
    expect(editor(empty('sitemap'), { fresh: true }).hint()).toBe(
      'Tap the first point, or draw a contour or the shore with Line.',
    );
    const water = editor(cave([[0, 0]], 'sitemap'));
    water.state.setTool('station');
    expect(water.hint()).toBe('Tap where it is.');
    water.tap(20, 0);
    expect(water.hint()).toBe('Point. Tap for the next point.');
  });

  it('says click to a mouse', () => {
    const e = editor(cave([[0, 0]]), { coarse: false });
    expect(e.hint()).toBe('Click something to change or move it.');
    e.state.setTool('station');
    e.state.clearSelection();
    expect(e.hint()).toBe('Click where it starts: a station, a line or an empty spot.');
  });

  it('names what is selected', () => {
    const e = editor(
      cave([
        [0, 0, 10],
        [20, 0, 24.6],
        [20, 24],
      ]),
    );
    e.tapNode('n2');
    expect(e.hint()).toBe('A station, 24.6 m, 2 lines. Drag it to move it.');
    e.tap(20, 12, { on: 'edge', from: 'n2', to: 'n3', at: 0.5 });
    expect(e.hint()).toBe('24 m, 180°.');
    e.state.selectAll();
    expect(e.hint()).toBe('3 selected. Drag one to move them all. Tap or box more.');
  });

  it('runs a station line', () => {
    const e = editor(empty(), { fresh: true });
    e.tap(0, 0);
    expect(e.hint()).toBe('Tap the next point. Tap an old station or line to join it.');
  });

  it('counts a line in the making', () => {
    const e = editor(empty('sitemap'));
    e.state.setTool('line');
    expect(e.hint()).toBe('Tap along the line, or hold and draw.');
    e.tap(0, 0);
    expect(e.hint()).toBe('1 point, 0 m. Tap on.');
  });

  it('speaks of the object to place and the one placed', () => {
    const e = editor(empty('sitemap'));
    e.state.objectKind = 'boat';
    e.state.setTool('object');
    expect(e.hint()).toBe('Tap where the boat lies.');
    e.tap(0, 0);
    expect(e.hint()).toBe('A boat. Give it a name, or tap for the next one.');
    e.state.setTool('select');
    e.tapNode('n1');
    expect(e.hint()).toBe('Boat. Drag it to move it. The round handle turns and sizes it.');
    e.state.setName('Sloop');
    expect(e.hint()).toBe('Sloop. Drag it, or its name. The round handle turns and sizes it.');
  });
});

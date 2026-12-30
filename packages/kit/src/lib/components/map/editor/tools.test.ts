import { describe, expect, it } from 'vitest';
import { kindChips, TEXT_KIND } from './state.svelte.js';
import type { Act } from '#lib/core/map/act.js';
import { toolOf } from './tools/index.js';
import { startPicture } from './tools/picture.js';
import { openNumbers, selectedActions } from './tools/select.js';
import { turnHandle } from './tools/move.js';
import { cave, editor, empty } from './__fixtures__/editor.js';

const line = [
  { x: 0, y: 0 },
  { x: 20, y: 0 },
  { x: 20, y: 20 },
];

describe('the kinds as chips', () => {
  it('have short words, the last used first', () => {
    const words = kindChips('line', 'wall').map((chip) => chip.label);
    expect(words).toEqual(['Wall', 'Shore', 'Contour', 'Rope / line', 'Path', 'Pipe']);
    expect(kindChips('area', 'sand').map((chip) => chip.label)[0]).toBe('Sand');
  });
});

describe('station and point', () => {
  it('opens the name of the first object with a mouse too, but never its depth', () => {
    const e = editor(empty('sitemap'), { coarse: false, fresh: true });
    e.state.setTool('object');
    e.state.objectKind = 'boat';
    e.tap(5, 5);
    expect(e.env.focus).toHaveBeenLastCalledWith('name');
  });

  it('goes on from a station put in the leg that ends at the ringed one', () => {
    const e = editor(
      cave([
        [0, 0],
        [20, 0],
      ]),
      { fresh: true },
    );
    e.tap(10, 0, { on: 'edge', from: 'n1', to: 'n2', at: 0.5 });
    e.tap(10, 10);
    expect(e.state.map.edges.map((edge) => `${edge.from}-${edge.to}`)).toContain('n3-n4');
  });

  it('keeps the keyboard away from the tools of a phone after an area that needs no name', () => {
    for (const [kind, coarse, times] of [
      ['sand', true, 0],
      ['outline', true, 1],
      ['sand', false, 1],
    ] as const) {
      const e = editor(empty('sitemap'), { coarse });
      e.state.setTool('area');
      e.state.areaKind = kind;
      for (const [x, y] of [
        [0, 0],
        [20, 0],
        [20, 20],
      ])
        e.tap(x, y);
      e.action('Finish');
      expect(e.env.focus, `${kind} ${coarse}`).toHaveBeenCalledTimes(times);
    }
  });

  it('puts a point just beside a wreck, and takes the wreck only on its sign', () => {
    const map = empty('sitemap');
    map.nodes.push({ ...cave([[0, 0]]).nodes[0], id: 'w', type: 'object', object_kind: 'boat' });
    const e = editor(map);
    e.state.setTool('station');
    const wreck = { on: 'node', id: 'w' } as const;
    e.tap(3.9, 0, wreck);
    expect(e.state.selection).toEqual([wreck]);
    expect(e.state.map.nodes).toHaveLength(1);
    e.tap(5, 0, wreck);
    expect(e.state.map.nodes).toHaveLength(2);
    expect(e.state.map.nodes[1]).toMatchObject({ x: 5, y: 0 });
  });

  it('lays a cave line station after station, and on open water points alone', () => {
    for (const [kind, lines] of [
      ['stickmap', 2],
      ['sitemap', 0],
    ] as const) {
      const e = editor(empty(kind), { fresh: true });
      e.tap(0, 0);
      e.tap(30, 0);
      e.tap(30, 30);
      expect(e.state.map.nodes).toHaveLength(3);
      expect(e.state.map.edges).toHaveLength(lines);
    }
  });

  it('opens the depth after placing until one is left empty', () => {
    const e = editor(empty(), { fresh: true });
    e.tap(0, 0);
    expect(e.env.focus).toHaveBeenLastCalledWith('depth');
    e.state.setDepth(3);
    e.env.focus.mockClear();
    e.tap(30, 0);
    expect(e.env.focus).toHaveBeenCalledWith('depth');
    e.env.focus.mockClear();
    e.tap(60, 0);
    expect(e.env.focus).not.toHaveBeenCalled();
  });

  it('starts a run at an old station, joins an old one and lets that be undone', () => {
    const e = editor(
      cave([
        [0, 0],
        [20, 0],
        [40, 0],
      ]),
    );
    e.state.setTool('station');
    e.tapNode('n2');
    e.tap(20, 30);
    e.tap(20, 60);
    expect(e.state.map.edges).toHaveLength(4);
    e.tapNode('n1');
    expect(e.state.map.edges).toHaveLength(5);
    expect(e.hint()).toBe('Joined to an old station.');
    e.action('Branch here');
    e.tap(0, 40);
    expect(e.state.map.edges.at(-1)).toMatchObject({ from: 'n1' });
  });

  it('ends a line, so the next tap on an old station starts a side passage there', () => {
    const e = editor(empty(), { fresh: true });
    e.tap(0, 0);
    expect(e.actions()).not.toContain('End line');
    e.tap(30, 0);
    e.tap(60, 0);
    e.action('End line');
    e.tapNode('n2');
    e.tap(30, 30);
    expect(e.state.map.edges.map((x) => [x.from, x.to])).toEqual([
      ['n1', 'n2'],
      ['n2', 'n3'],
      ['n2', 'n4'],
    ]);
  });

  it('ends a side passage of one leg as well, so the next one does not join it', () => {
    const e = editor(empty(), { fresh: true });
    e.tap(0, 0);
    e.tap(30, 0);
    e.tap(60, 0);
    e.action('End line');
    e.tapNode('n2');
    e.tap(30, 30);
    e.action('End line');
    e.tapNode('n3');
    expect(e.state.map.edges.map((x) => `${x.from}-${x.to}`)).toEqual(['n1-n2', 'n2-n3', 'n2-n4']);
  });

  it('branches from a station of the run, or closes the loop', () => {
    const e = editor(empty(), { fresh: true });
    for (const [x, y] of [
      [0, 0],
      [30, 0],
      [30, 30],
    ])
      e.tap(x, y);
    e.tapNode('n1');
    expect(e.state.map.edges).toHaveLength(2);
    expect(e.actions()).toContain('Close the loop');
    e.action('Close the loop');
    expect(e.state.map.edges).toHaveLength(3);
  });

  it('puts a station in a line that was tapped, and joins the run to it', () => {
    const e = editor(
      cave([
        [0, 0, 10],
        [100, 0, 20],
      ]),
    );
    e.state.setTool('station');
    e.tap(50, 0, { on: 'edge', from: 'n1', to: 'n2', at: 0.5 });
    expect(e.state.map.edges.map((x) => [x.from, x.to])).toEqual([
      ['n1', 'n3'],
      ['n3', 'n2'],
    ]);
    expect(e.node('n3').depth).toBeNull();
    expect(e.state.depthGuess).toBe('~15');
    expect(e.hint()).toBe('A station is in the line now. Tap where the new line goes.');
    e.tap(50, 40);
    expect(e.state.map.edges.at(-1)).toMatchObject({ from: 'n3', to: 'n4' });
    e.tap(75, 0, { on: 'edge', from: 'n3', to: 'n2', at: 0.5 });
    expect(e.state.map.nodes).toHaveLength(5);
    expect(e.state.map.edges).toHaveLength(5);
    expect(e.state.run).toEqual([]);
  });

  it('starts again at the same station after a line was laid, not at the line under it', () => {
    const e = editor(
      cave([
        [0, 0],
        [20, 0],
        [20, 20],
      ]),
    );
    const first = () =>
      toolOf(e.state).act(
        {
          type: 'tap',
          pointer: 'mouse',
          shift: false,
          alt: false,
          x: 0,
          y: 0,
          hit: { on: 'node', id: 'n1' },
          under: e.state.map.edges
            .filter((edge) => edge.from === 'n1' || edge.to === 'n1')
            .map(({ from, to }) => ({ on: 'edge', from, to, at: 0 }))
            .reverse(),
        } as Act,
        e.state,
      );
    first();
    e.action('Connect');
    e.tapNode('n3');
    first();
    expect(e.state.selection).toEqual([{ on: 'node', id: 'n1' }]);
  });

  it('takes the station itself after Undo brought it back, and the line under it on the next tap', () => {
    const e = editor(
      cave([
        [0, 0],
        [20, 0],
      ]),
    );
    const again = () =>
      toolOf(e.state).act(
        {
          type: 'tap',
          pointer: 'mouse',
          shift: false,
          alt: false,
          x: 20,
          y: 0,
          hit: { on: 'node', id: 'n2' },
          under: [{ on: 'edge', from: 'n1', to: 'n2', at: 1 }],
        } as Act,
        e.state,
      );
    again();
    e.action('Delete');
    e.state.undo();
    again();
    expect(e.state.station?.id).toBe('n2');
    again();
    expect(e.state.edge).toBeDefined();
  });

  it('connects two stations and leaves the new leg selected for its style', () => {
    const e = editor(
      cave([
        [0, 0],
        [20, 0],
        [20, 20],
      ]),
    );
    e.tapNode('n1');
    e.action('Connect');
    e.tapNode('n3');
    expect(e.state.map.edges).toHaveLength(3);
    expect(e.state.edge).toMatchObject({ from: 'n1', to: 'n3' });
    e.state.patchEdge({ style: 'jump' });
    expect(e.state.map.edges[2].style).toBe('jump');
  });

  it('adds a shot by numbers and can take the last one back', () => {
    const e = editor(cave([[0, 0]]));
    openNumbers(e.state);
    e.tapNode('n1');
    e.state.numbers = { distance: '10', azimuth: '90', depth: '7,5', added: 0 };
    e.command({ type: 'finish' });
    expect(e.node('n2')).toMatchObject({ x: 10, y: 0, depth: 7.5 });
    expect(e.state.numbers).toMatchObject({ distance: '', azimuth: '', depth: '7,5' });
    e.action('Undo last');
    expect(e.state.map.nodes).toHaveLength(1);
  });

  it('keeps the ring on the station before after Delete or Undo', () => {
    for (const way of ['delete', 'undo']) {
      const e = editor(empty(), { fresh: true });
      e.tap(0, 0);
      e.tap(30, 0);
      e.tap(60, 0);
      if (way === 'delete') e.command({ type: 'delete' });
      else e.state.undo();
      e.tap(60, 30);
      expect(e.state.map.nodes).toHaveLength(3);
      expect(e.state.map.edges).toHaveLength(2);
    }
  });

  it('joins the neighbours when a station in the middle of a line goes', () => {
    const e = editor(
      cave([
        [0, 0],
        [20, 0],
        [40, 0],
      ]),
    );
    e.tapNode('n2');
    e.action('Delete');
    expect(e.state.map.edges).toMatchObject([{ from: 'n1', to: 'n3' }]);
  });
});

describe('select', () => {
  it('shows no turn handle over a name that is selected, so it can be dragged', () => {
    const e = editor(empty('sitemap'), { fresh: true });
    e.state.setTool('object');
    e.state.objectKind = 'boat';
    e.tap(5, 5);
    e.state.setTool('select');
    e.tap(8, 5, { on: 'text', of: { on: 'node', id: 'n1' }, part: 'name' });
    expect(turnHandle(e.state)).toBeNull();
  });

  it('opens the field of a text that is tapped', () => {
    const e = editor(
      cave([
        [0, 0, 5],
        [20, 0],
      ]),
    );
    e.tap(0, 1, { on: 'text', of: { on: 'node', id: 'n1' }, part: 'depth' });
    expect(e.env.focus).toHaveBeenCalledWith('depth');
    expect(e.state.node?.id).toBe('n1');
    e.tap(10, 0, { on: 'text', of: { on: 'edge', from: 'n1', to: 'n2', at: 0.5 }, part: 'length' });
    expect(e.env.focus).toHaveBeenLastCalledWith('length');
    expect(e.state.edge).toBeTruthy();
  });

  it('drags a station to the grid as one step, and a cancelled drag leaves the file alone', () => {
    const e = editor(
      cave([
        [0, 0],
        [20, 0],
      ]),
    );
    const before = JSON.stringify(e.state.map);
    e.drag({ on: 'node', id: 'n2' }, { x: 20, y: 0 }, { x: 25.3, y: 0 });
    expect(e.node('n2').x).toBe(25);
    expect(e.state.steps.past).toHaveLength(1);
    e.state.undo();
    expect(JSON.stringify(e.state.map)).toBe(before);
    e.drag({ on: 'node', id: 'n2' }, { x: 20, y: 0 }, { x: 20, y: 0 });
    expect(e.state.steps.past).toHaveLength(0);
  });

  it('drags a name from its place, and puts it back', () => {
    const map = cave([[0, 0]]);
    map.nodes[0].label = 'T1';
    const e = editor(map);
    const text = { on: 'text', of: { on: 'node', id: 'n1' }, part: 'name' } as const;
    e.tap(3, 0, text);
    expect(e.hint()).toBe('Drag the name to a better place.');
    e.drag(text, { x: 3, y: 0 }, { x: 5, y: 2 });
    expect(e.node('n1'), 'from where it stood').toMatchObject({ label_dx: 5, label_dy: 2 });
    e.drag(text, { x: 5, y: 2 }, { x: 5, y: 3 });
    expect(e.node('n1')).toMatchObject({ label_dx: 5, label_dy: 3 });
    e.action('Put it back');
    expect(e.node('n1')).not.toHaveProperty('label_dx');
  });

  it('removes a point of a shape, and bends it by the dot between two', () => {
    const e = editor(empty('sitemap'));
    e.state.setTool('line');
    for (const p of line) e.tap(p.x, p.y);
    e.action('Finish');
    e.tap(20, 0, { on: 'point', of: 'line', id: 'l1', index: 1 });
    expect(e.hint()).toBe('Point 2 of 3. Drag it.');
    e.action('Delete');
    expect(e.state.map.lines[0].points).toHaveLength(2);
    e.drag({ on: 'mid', of: 'line', id: 'l1', index: 0 }, { x: 10, y: 10 }, { x: 12, y: 8 });
    expect(e.state.map.lines[0].points[1]).toEqual({ x: 12, y: 8 });
  });

  it('turns and sizes an object by its handle', () => {
    const e = editor(empty('sitemap'));
    e.state.objectKind = 'bus';
    e.state.setTool('object');
    e.tap(0, 0);
    const handle = turnHandle(e.state)!;
    e.drag({ on: 'point', of: 'extra', id: 'handle', index: 0 }, handle, { x: 0, y: handle.x });
    expect(e.node('n1').turn).toBe(90);
    expect(e.node('n1')).not.toHaveProperty('size');
    const next = turnHandle(e.state)!;
    e.drag({ on: 'point', of: 'extra', id: 'handle', index: 0 }, next, { x: 0, y: 20 });
    expect(e.node('n1').size).toBe(40);
  });

  it('joins no objects with a line of the cave', () => {
    const e = editor(empty());
    e.state.setTool('object');
    e.state.objectKind = 'boat';
    e.tap(0, 0);
    e.tap(20, 0);
    e.state.setTool('select');
    e.box({ x: -5, y: -5 }, { x: 25, y: 5 });
    expect(e.state.selection).toHaveLength(2);
    expect(e.actions()).toEqual(['Duplicate', 'Delete']);
  });

  it('boxes several, moves them together and offers to move the picture too', () => {
    const map = cave([
      [0, 0],
      [20, 0],
      [20, 20],
    ]);
    map.underlay = { ref: 'a', scale: 1, dx: 0, dy: 0, rotation: 0, opacity: 0.5 };
    const e = editor(map);
    e.action('Several');
    e.box({ x: -5, y: -5 }, { x: 25, y: 5 });
    expect(e.state.selection).toHaveLength(2);
    expect(e.actions()).toEqual(['Connect', 'Duplicate', 'Delete']);
    e.command({ type: 'select-all' });
    e.drag({ on: 'node', id: 'n1' }, { x: 0, y: 0 }, { x: 10, y: 0 });
    expect(e.state.map.nodes.map((n) => n.x)).toEqual([10, 30, 30]);
    expect(e.state.map.underlay!.dx).toBe(0);
    e.action('Move the picture too');
    expect(e.state.map.underlay!.dx).toBe(10);
  });

  it('adds with Shift and starts several by holding a finger still', () => {
    const e = editor(
      cave([
        [0, 0],
        [20, 0],
      ]),
      { coarse: false },
    );
    e.tapNode('n1');
    e.tap(20, 0, { on: 'node', id: 'n2' }, true);
    expect(e.state.selection).toHaveLength(2);
    expect(e.press({ on: 'nothing' })).toBe(false);
  });

  it('nudges by a grid step, and leaves the arrows to the view with nothing selected', () => {
    const e = editor(cave([[0, 0]]));
    const nudge = { type: 'nudge', dx: 1, dy: 0, large: true } as const;
    expect(e.command(nudge)).toBe(false);
    e.tapNode('n1');
    e.command(nudge);
    expect(e.node('n1').x).toBe(10);
  });

  it('nudges one point of a line and leaves the others', () => {
    const e = editor(empty('sitemap'));
    e.state.setTool('line');
    for (const x of [0, 20, 40]) e.tap(x, 0);
    e.action('Finish');
    e.state.setTool('select');
    e.state.select({ on: 'point', of: 'line', id: 'l1', index: 1 });
    e.command({ type: 'nudge', dx: 0, dy: 1, large: true });
    expect(e.state.map.lines[0].points.map((p) => p.y)).toEqual([0, 10, 0]);
  });

  it('takes a station in a line that was joined to the ringed one back in one step', () => {
    const e = editor(
      cave([
        [0, 0],
        [20, 0],
        [10, 20],
      ]),
    );
    const before = e.state.map;
    e.state.setTool('station');
    e.tapNode('n3');
    e.tap(5, 0, { on: 'edge', from: 'n1', to: 'n2', at: 0.25 });
    expect(e.state.map.nodes).toHaveLength(4);
    expect(e.state.map.edges.some((l) => l.from === 'n3' && l.to === 'n4')).toBe(true);
    e.state.undo();
    expect(e.state.map).toEqual(before);
  });

  it('gives the whole map its size from one typed length', () => {
    const e = editor(
      cave([
        [0, 0],
        [24, 0],
      ]),
    );
    e.tap(12, 0, { on: 'edge', from: 'n1', to: 'n2', at: 0.5 });
    e.state.patchEdge({ distance: 30 }, 'length');
    expect(e.hint()).toBe('You typed 30 m, it is drawn as 24 m.');
    e.action('Use for the whole map');
    expect(e.node('n2').x).toBe(30);
  });

  it('offers the kind an object is named after', () => {
    const e = editor(empty('sitemap'));
    e.state.objectKind = 'other';
    e.state.setTool('object');
    e.tap(0, 0);
    e.state.setName('Fietsen');
    e.action('Make it a bicycle?');
    expect(e.node('n1').object_kind).toBe('bicycle');
  });

  it('places an object that is only its name', () => {
    const e = editor(empty('sitemap'));
    e.state.objectKind = TEXT_KIND;
    e.state.setTool('object');
    expect(e.hint()).toBe('Tap where the name goes.');
    e.tap(0, 0);
    expect(e.node('n1')).toMatchObject({ type: 'object', object_kind: 'text' });
  });
});

describe('line and area', () => {
  it('finishes points into a contour and asks for its depth', () => {
    const e = editor(empty('sitemap'));
    e.state.setTool('line');
    for (const p of line) e.tap(p.x, p.y);
    expect(e.hint()).toBe('3 points, 40 m. Tap on, or Finish.');
    e.action('Finish');
    expect(e.state.map.lines[0]).toMatchObject({ kind: 'depth', closed: false });
    expect(e.env.focus).toHaveBeenCalledWith('depth');
    expect(e.state.tool).toBe('select');
  });

  it('closes an area on its first point and asks for its name', () => {
    const e = editor(empty('sitemap'));
    e.state.setTool('area');
    for (const p of [...line, line[0]]) e.tap(p.x, p.y);
    expect(e.state.map.areas[0].points).toHaveLength(3);
    expect(e.env.focus).toHaveBeenCalledWith('name');
  });

  it('cleans a stroke into a line in one step, closed when it ends where it began', () => {
    const e = editor(empty('sitemap'));
    e.state.setTool('line');
    const ring = Array.from({ length: 60 }, (_, i) => ({
      x: 20 * Math.cos((i / 60) * 2 * Math.PI),
      y: 20 * Math.sin((i / 60) * 2 * Math.PI),
    }));
    e.stroke([...ring, ring[0]]);
    expect(e.state.map.lines[0].closed).toBe(true);
    expect(e.state.map.lines[0].points.length).toBeLessThan(30);
    e.state.undo();
    expect(e.state.map.lines).toHaveLength(0);
    expect(e.state.draft).toHaveLength(0);
  });

  it('goes on with a line from the nearer end', () => {
    const e = editor(empty('sitemap'));
    e.state.setTool('line');
    for (const p of line) e.tap(p.x, p.y);
    e.action('Finish');
    e.action('Go on');
    e.tap(-10, 0);
    e.command({ type: 'escape' });
    expect(e.state.map.lines[0].points[0]).toEqual({ x: -10, y: 0 });
    expect(e.state.line?.id).toBe('l1');
  });

  it('ties a line to the objects it is tapped on and makes it a guide line', () => {
    const e = editor(empty('sitemap'));
    e.state.objectKind = 'bus';
    e.state.setTool('object');
    e.tap(0, 0);
    e.tap(40, 0);
    e.state.setTool('line');
    e.tapNode('n1');
    e.tapNode('n2');
    e.action('Finish');
    expect(e.state.map.lines[0]).toMatchObject({ kind: 'line', on: ['n1', 'n2'] });
  });

  it('finishes or drops the shape when another tool is chosen, and Undo gives it back', () => {
    const e = editor(empty('sitemap'));
    e.state.setTool('line');
    e.tap(0, 0);
    e.tap(20, 0);
    e.state.setTool('object');
    expect(e.state.map.lines).toHaveLength(1);
    e.state.undo();
    expect(e.state.draft).toHaveLength(2);
    expect(e.state.tool).toBe('line');
  });
});

describe('the tool in use, and what is chosen', () => {
  it('lets everything go when Select is tapped again', () => {
    const e = editor(
      cave([
        [0, 0],
        [10, 0],
        [20, 0],
      ]),
    );
    e.state.setTool('select');
    e.state.selectAll();
    expect(e.state.selection.length).toBeGreaterThan(2);
    e.state.setTool('select');
    expect(e.state.selection).toEqual([]);
    expect(e.state.several).toBe(false);
  });

  it('says how to begin with several, and has nothing to delete yet', () => {
    const e = editor(
      cave([
        [0, 0],
        [10, 0],
      ]),
    );
    e.state.setTool('select');
    e.state.several = true;
    expect(e.hint()).toBe('Tap things, or draw a box round them.');
    const bin = selectedActions(e.state).find((action) => action.id === 'delete');
    expect(bin?.off).toBe(true);
  });

  it('asks for a depth after a name, so a number is no name', () => {
    const e = editor(cave([[0, 0]]));
    e.state.setTool('station');
    e.tap(10, 0);
    e.env.focus.mockClear();
    e.tap(20, 0);
    expect(e.env.focus).not.toHaveBeenCalled();
    e.env.typing.mockReturnValue(true);
    e.tap(30, 0);
    expect(e.env.focus).toHaveBeenCalledWith('depth');
  });
});

describe('placing the picture', () => {
  it('scales it from two spots and a typed distance', () => {
    const map = empty('sitemap');
    map.underlay = { ref: 'a', scale: 0.2, dx: 0, dy: 0, rotation: 0, opacity: 0.5 };
    const e = editor(map);
    startPicture(e.state);
    e.tap(0, 0);
    e.tap(100, 0);
    expect(e.env.focus).toHaveBeenCalledWith('metres');
    expect(e.hint()).toContain('The ring at the corner turns the picture.');
    e.state.picture = { ...e.state.picture!, metres: '50' };
    e.state.finishPicture();
    expect(e.state.map.underlay!.scale).toBeCloseTo(0.1, 6);
    expect(e.state.picture).toBeNull();
    expect(e.env.zoom, 'the picture keeps its size on the screen').toHaveBeenCalledWith(
      { x: 0, y: 0 },
      2,
    );
    expect(e.state.tool, 'an empty map has nothing to select').toBe('station');
  });
});

describe('nothing is lost on the way', () => {
  it('gives a picture its size when another tool is chosen before "Done"', () => {
    const map = empty('sitemap');
    map.underlay = { ref: 'a', scale: 0.2, dx: 0, dy: 0, rotation: 0, opacity: 0.5 };
    const e = editor(map);
    startPicture(e.state);
    e.tap(0, 0);
    e.tap(100, 0);
    e.state.picture = { ...e.state.picture!, metres: '50' };
    e.state.setTool('line');
    expect(e.state.map.underlay!.scale).toBeCloseTo(0.1, 6);
  });

  it('has several things chosen again after their removal is taken back', () => {
    const e = editor(
      cave([
        [0, 0],
        [20, 0],
        [40, 0],
      ]),
    );
    e.action('Several');
    e.box({ x: 15, y: -5 }, { x: 45, y: 5 });
    e.action('Delete');
    e.state.clearSelection();
    e.state.undo();
    expect(e.state.selection).toHaveLength(2);
    expect(e.actions()).toContain('Delete');
    expect(e.hint()).toContain('2 selected');
  });
});

describe('the keyboard remembers each kind of field on its own', () => {
  it('opens the name of the first object after a station whose depth was left empty', () => {
    const e = editor(empty(), { fresh: true });
    e.tap(0, 0);
    e.tap(30, 0);
    e.env.focus.mockClear();
    e.state.setTool('object');
    e.state.objectKind = 'boat';
    e.tap(5, 20);
    expect(e.env.focus).toHaveBeenCalledWith('name');
    e.env.focus.mockClear();
    e.tap(60, 20);
    expect(e.env.focus).not.toHaveBeenCalled();
    e.state.setTool('station');
    e.tap(90, 0);
    expect(e.env.focus).not.toHaveBeenCalled();
  });

  it('keeps contours and areas apart from stations and from each other', () => {
    const e = editor(empty('sitemap'), { fresh: true });
    const contour = (y: number) => {
      e.state.setTool('select');
      e.state.setTool('line');
      e.tap(0, y);
      e.tap(30, y);
      e.action('Finish');
    };
    e.tap(0, -40);
    e.tap(30, -40);
    e.env.focus.mockClear();
    contour(0);
    expect(e.env.focus).toHaveBeenLastCalledWith('depth');
    e.env.focus.mockClear();
    contour(20);
    expect(e.env.focus).not.toHaveBeenCalled();
    e.state.setTool('area');
    e.tap(0, 40);
    e.tap(30, 40);
    e.tap(30, 60);
    e.action('Finish');
    expect(e.env.focus).toHaveBeenLastCalledWith('name');
  });
});

describe('Line on open water', () => {
  const shore = () => {
    const e = editor(empty('sitemap'), { fresh: true });
    e.state.setTool('line');
    e.state.lineKind = 'shoreline';
    e.state.lineKindPicked = true;
    e.tap(0, 0);
    e.tap(30, 0);
    e.action('Finish');
    return e;
  };

  it('always starts with the depth contour, whatever was drawn last', () => {
    const e = shore();
    e.state.setTool('line');
    expect(e.state.lineKind).toBe('depth');
    expect(e.state.lineKindPicked).toBe(false);
  });

  it('stays the last used kind in a cave', () => {
    const e = editor(empty(), { fresh: true });
    e.state.setTool('line');
    e.state.lineKind = 'pipe';
    e.state.setTool('select');
    e.state.setTool('line');
    expect(e.state.lineKind).toBe('pipe');
  });
});

describe('the pink of a run', () => {
  const run = () => {
    const e = editor(
      cave([
        [0, 0],
        [40, 0],
      ]),
      { fresh: true },
    );
    e.state.clearSelection();
    return e;
  };

  it('leaves both halves of an old line as they were', () => {
    const e = run();
    e.tap(20, 0, { on: 'edge', from: 'n1', to: 'n2', at: 0.5 });
    expect(e.state.legs).toEqual([]);
    e.tap(20, 30);
    expect(e.state.legs).toEqual(['n3|n4']);
  });

  it('keeps a leg of this run pink when a station is put in it, and lets go on undo', () => {
    const e = editor(empty(), { fresh: true });
    e.tap(0, 0);
    e.tap(40, 0);
    e.tap(20, 0, { on: 'edge', from: 'n1', to: 'n2', at: 0.5 });
    expect(e.state.legs).toContain('n1|n3');
    expect(e.state.legs).toContain('n2|n3');
    e.state.undo();
    e.state.undo();
    expect(e.state.legs).toEqual([]);
  });
});

describe('the handle and a name that was dragged under it', () => {
  const boat = (label_dx?: number) => {
    const map = empty('sitemap');
    return {
      ...map,
      nodes: [
        {
          id: 'n1',
          x: 0,
          y: 0,
          type: 'object' as const,
          object_kind: 'boat' as const,
          label: 'Boei',
          depth: null,
          left: null,
          right: null,
          color: null,
          ...(label_dx === undefined ? {} : { label_dx, label_dy: 0 }),
        },
      ],
    };
  };
  const select = (label_dx?: number) => {
    const e = editor(boat(label_dx));
    e.tapNode('n1');
    return e;
  };

  it('stands to the other side of the object then', () => {
    expect(turnHandle(select().state)!.x).toBeGreaterThan(0);
    expect(turnHandle(select(7).state)!.x).toBeLessThan(0);
    expect(turnHandle(select(-7).state)!.x).toBeGreaterThan(0);
  });

  it('does not turn the object by a jump when it is taken there', () => {
    const e = select(7);
    const at = turnHandle(e.state)!;
    e.drag({ on: 'point', of: 'extra', id: 'handle', index: 0 }, at, { x: at.x, y: at.y - 0.01 });
    expect(Math.abs(e.node('n1').turn ?? 0)).toBeLessThanOrEqual(1);
    expect(e.node('n1').size ?? null).toBeNull();
  });
});

describe('ids of the session', () => {
  const three = () =>
    editor(
      cave([
        [0, 0],
        [20, 0],
        [40, 0],
      ]),
    );
  const added = (e: ReturnType<typeof editor>) => {
    e.state.setTool('station');
    e.state.clearSelection();
    e.tap(0, 90);
    return e.state.map.nodes.at(-1)!.id;
  };

  it('gives a new station no id of one that went by Undo or with the whole map', () => {
    const e = three();
    const first = added(e);
    e.state.undo();
    expect(added(e)).not.toBe(first);
    e.state.commit({ ...e.state.map, nodes: [], edges: [] });
    expect(['n1', 'n2', 'n3', first]).not.toContain(added(e));
  });

  it('gives a new station no id of one that an earlier version did not have', () => {
    const e = three();
    const { nodes, edges } = e.state.map;
    e.state.commit({ ...e.state.map, nodes: nodes.slice(0, 2), edges: edges.slice(0, 1) });
    expect(added(e)).not.toBe('n3');
  });

  it('keeps every other way to make a station, line or area to free ids too', () => {
    const old = ['n', 'l', 'a'].flatMap((p) => [1, 2, 3, 4, 5].map((n) => `${p}${n}`));
    const full = cave([
      [0, 0],
      [20, 0],
    ]);
    const s = editor(full, {
      stored: { ...full, retired_nodes: old.filter((id) => id !== 'n1' && id !== 'n2') },
    });
    s.state.select({ on: 'edge', from: 'n1', to: 'n2', at: 0.5 });
    s.action('Station here');
    s.state.setTool('station');
    openNumbers(s.state);
    s.state.numbers = { distance: '5', azimuth: '90', depth: '', added: 0 };
    s.state.shot();
    expect(s.env.show, 'the new station comes in view').toHaveBeenCalled();
    s.state.setTool('object');
    s.state.objectKind = 'boat';
    s.tap(0, 60);
    s.state.duplicate();
    s.state.setTool('line');
    for (const p of line) s.tap(p.x, p.y + 100);
    s.action('Finish');
    s.state.setTool('area');
    for (const p of line) s.tap(p.x, p.y + 200);
    s.action('Finish');
    s.state.selectAll();
    s.state.duplicate();
    const { nodes, lines, areas } = s.state.map;
    const ids = [...nodes, ...lines, ...areas].map((t) => t.id);
    expect(nodes.length + lines.length + areas.length).toBe(16);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => old.includes(id))).toEqual(['n1', 'n2']);
  });
});

describe('the answer to a save', () => {
  /** A map with a station that the server stores under another id. */
  const saved = () => {
    const e = editor(
      cave([
        [0, 0],
        [20, 0],
        [40, 0],
      ]),
    );
    const start = e.state.map;
    e.state.commit({ ...start, nodes: start.nodes.slice(0, 2), edges: start.edges.slice(0, 1) });
    e.state.commit({
      ...start,
      nodes: start.nodes.map((n) => (n.id === 'n3' ? { ...n, x: 0, y: 50 } : n)),
    });
    const sent = e.state.map;
    const stored = {
      ...sent,
      nodes: sent.nodes.map((n) => (n.id === 'n3' ? { ...n, id: 'n4' } : n)),
      edges: sent.edges.map((edge) => (edge.to === 'n3' ? { ...edge, to: 'n4' } : edge)),
      retired_nodes: ['n3'],
    };
    return { e, sent, stored };
  };
  const ids = (e: ReturnType<typeof editor>) => e.state.map.nodes.map((n) => n.id);

  it('brings its ids into what was drawn meanwhile, the selection and Undo', () => {
    const { e, sent, stored } = saved();
    e.tapNode('n3');
    e.state.setDepth(7);
    const now = e.state.accept(sent, stored);
    expect(now).toEqual(stored);
    expect(ids(e)).toEqual(['n1', 'n2', 'n4']);
    expect(e.state.map.edges.at(-1)).toMatchObject({ from: 'n2', to: 'n4' });
    expect(e.state.map.retired_nodes).toEqual(['n3']);
    expect(e.state.node).toMatchObject({ id: 'n4', depth: 7 });
    expect(e.changed).toHaveBeenLastCalledWith(e.state.map);
    e.state.undo();
    expect(e.node('n4').depth).toBeNull();
    expect(JSON.stringify(e.state.map)).toBe(JSON.stringify(now));
    e.state.undo();
    expect(ids(e)).toEqual(['n1', 'n2']);
    e.state.undo();
    expect(ids(e), 'the first n3 at its old place keeps its id').toEqual(['n1', 'n2', 'n3']);
    expect(e.node('n3')).toMatchObject({ x: 40, y: 0 });
  });

  it('gives a station that was drawn meanwhile another id when the server took it', () => {
    const { e, sent, stored } = saved();
    e.state.setTool('station');
    e.state.clearSelection();
    e.tap(90, 90);
    expect(ids(e)).toEqual(['n1', 'n2', 'n3', 'n4']);
    e.state.accept(sent, stored);
    expect(ids(e)).toEqual(['n1', 'n2', 'n4', 'n5']);
    expect(e.node('n5')).toMatchObject({ x: 90, y: 90 });
    expect(e.state.node?.id).toBe('n5');
  });

  it('changes nothing when the map was stored as it was sent', () => {
    const { e, sent } = saved();
    e.changed.mockClear();
    expect(e.state.accept(sent, structuredClone(sent))).toBe(sent);
    expect(e.changed).not.toHaveBeenCalled();
  });
});

describe('several cave lines', () => {
  const four = () =>
    editor(
      cave([
        [0, 0],
        [20, 0],
        [40, 0],
        [60, 0],
      ]),
    );
  const legs = (e: ReturnType<typeof editor>) => {
    e.state.several = true;
    e.tap(10, 0, { on: 'edge', from: 'n1', to: 'n2', at: 0.5 });
    e.tap(30, 0, { on: 'edge', from: 'n2', to: 'n3', at: 0.5 });
  };

  it('go without the stations at their ends', () => {
    const e = four();
    legs(e);
    e.action('Delete');
    expect(e.state.map.nodes).toHaveLength(4);
    expect(e.state.map.edges).toMatchObject([{ from: 'n3', to: 'n4' }]);
  });

  it('go with a station that is selected too, and only that one', () => {
    const e = four();
    legs(e);
    e.tapNode('n2');
    e.action('Delete');
    expect(e.state.map.nodes.map((n) => n.id)).toEqual(['n1', 'n3', 'n4']);
    expect(e.state.map.edges).toMatchObject([{ from: 'n3', to: 'n4' }]);
  });

  it('are not copied as stations, but still move with their ends', () => {
    const e = four();
    legs(e);
    e.state.duplicate();
    expect(e.state.map.nodes).toHaveLength(4);
    expect(e.state.canUndo).toBe(false);
    e.tapNode('n4');
    e.state.duplicate();
    expect(e.state.map.nodes).toHaveLength(5);
    e.state.undo();
    e.tapNode('n4');
    e.drag({ on: 'edge', from: 'n1', to: 'n2', at: 0.5 }, { x: 10, y: 0 }, { x: 10, y: 10 });
    expect(e.state.map.nodes.map((n) => n.y)).toEqual([10, 10, 10, 0]);
  });
});

describe('single points in a box', () => {
  it('go with Delete, as they are shown', () => {
    const e = editor(empty('sitemap'));
    e.state.setTool('line');
    for (const p of [...line, { x: 40, y: 20 }]) e.tap(p.x, p.y);
    e.action('Finish');
    e.state.clearSelection();
    e.action('Several');
    e.box({ x: -5, y: -5 }, { x: 25, y: 5 });
    expect(e.hint()).toContain('2 selected');
    e.action('Delete');
    expect(e.state.map.lines[0].points).toEqual([
      { x: 20, y: 20 },
      { x: 40, y: 20 },
    ]);
  });
});

describe('going on with a line', () => {
  const guide = () => {
    const e = editor(empty('sitemap'));
    e.state.objectKind = 'bus';
    e.state.setTool('object');
    for (const x of [0, 40, 80]) e.tap(x, 0);
    e.state.setTool('line');
    e.tapNode('n1');
    e.tapNode('n2');
    e.action('Finish');
    e.action('Go on');
    return e;
  };

  it('goes on after Undo while the line is there', () => {
    const e = guide();
    e.tap(60, 30);
    e.state.undo();
    e.tap(60, 40);
    expect(e.state.map.lines).toHaveLength(1);
    expect(e.state.map.lines[0].points).toHaveLength(3);
    e.state.undo();
    e.state.undo();
    expect(e.state.map.lines).toHaveLength(0);
    expect(e.state.going).toBeNull();
  });

  it('has the kind of the line itself: its points are tied to objects', () => {
    const e = guide();
    expect(e.state.kindOfLine).toBe('line');
    e.tapNode('n3');
    expect(e.state.map.lines[0].on).toEqual(['n1', 'n2', 'n3']);
    e.state.setKindOfLine('pipe');
    expect(e.state.map.lines[0].kind).toBe('pipe');
  });
});

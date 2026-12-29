import { describe, expect, it } from 'vitest';
import { TEXT_KIND } from './state.svelte.js';
import type { Act } from '#lib/core/map/act.js';
import { toolOf } from './tools/index.js';
import { startPicture } from './tools/picture.js';
import { openNumbers } from './tools/select.js';
import { turnHandle } from './tools/move.js';
import { cave, editor, empty } from './__fixtures__/editor.js';

const line = [
  { x: 0, y: 0 },
  { x: 20, y: 0 },
  { x: 20, y: 20 },
];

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
    expect(e.state.depthGuess).toBe('about 15');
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
    expect(e.node('n1')).toMatchObject({ label_dx: 2, label_dy: 2 });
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

describe('placing the picture', () => {
  it('scales it from two spots and a typed distance', () => {
    const map = empty('sitemap');
    map.underlay = { ref: 'a', scale: 0.2, dx: 0, dy: 0, rotation: 0, opacity: 0.5 };
    const e = editor(map);
    startPicture(e.state);
    e.tap(0, 0);
    e.tap(100, 0);
    expect(e.env.focus).toHaveBeenCalledWith('metres');
    e.state.picture = { ...e.state.picture!, metres: '50' };
    e.state.finishPicture();
    expect(e.state.map.underlay!.scale).toBeCloseTo(0.1, 6);
    expect(e.state.picture).toBeNull();
    expect(e.env.zoom, 'the picture keeps its size on the screen').toHaveBeenCalledWith(
      { x: 0, y: 0 },
      2,
    );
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

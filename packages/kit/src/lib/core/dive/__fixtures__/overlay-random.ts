import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { OldMap, OverlayPart, OverlayPoint, PlaceMap } from '../overlay.js';
import { caseOverlay } from './overlay-cases.js';
import type { DiveMapAnnotation, MapPoint } from '../sitemap.js';

/** The same numbers every run, so a failure can be repeated. */
export function dice(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** `first` is the station of the first map that this one is; a new one has none. */
type Node = MapPoint & { type: string; first?: string };
/** `made` holds the lines of the first map this one was made from; none for a new passage. */
type Edge = { from: string; to: string; made: Set<string> };
type Shape = { id: string; points: MapPoint[] };

/** A map that knows, through every change, which of the first lines each line comes from. */
export type Traced = {
  nodes: Map<string, Node>;
  edges: Edge[];
  lines: Shape[];
  areas: Shape[];
  renamed: Record<string, string>;
};

export const edgeOf = (a: string, b: string) => [a, b].sort().join('|');

export function traced(map: PlaceMap): Traced {
  const nodes = new Map(
    map.nodes.map((n) => [n.id, { x: n.x, y: n.y, type: n.type ?? 'station', first: n.id }]),
  );
  const seen = new Set<string>();
  const edges = map.edges.flatMap(({ from, to }) => {
    const id = edgeOf(from, to);
    if (from === to || seen.has(id) || !nodes.has(from) || !nodes.has(to)) return [];
    seen.add(id);
    return [{ from, to, made: new Set([id]) }];
  });
  return {
    nodes,
    edges,
    lines: map.lines.map((l) => ({ id: l.id, points: l.points })),
    areas: map.areas.map((a) => ({ id: a.id, points: a.points })),
    renamed: {},
  };
}

export function asMap(map: Traced, revision: number): PlaceMap & OldMap {
  return {
    revision,
    nodes: [...map.nodes].map(([id, { x, y, type }]) => ({ id, x, y, type })),
    edges: map.edges.map(({ from, to }) => ({ from, to })),
    lines: map.lines,
    areas: map.areas,
    renamed_nodes: map.renamed,
  };
}

const copy = (map: Traced): Traced => ({
  nodes: new Map(map.nodes),
  edges: [...map.edges],
  lines: map.lines,
  areas: map.areas,
  renamed: { ...map.renamed },
});

let fresh = 0;

/** One change as someone correcting a map would make it. */
export function edit(before: Traced, roll: () => number): Traced {
  const map = copy(before);
  const ids = [...map.nodes.keys()];
  const any = <T>(list: T[]): T => list[Math.floor(roll() * list.length)];
  const near = (p: MapPoint, metres: number) => ({
    x: p.x + (roll() - 0.5) * 2 * metres,
    y: p.y + (roll() - 0.5) * 2 * metres,
  });
  const add = (from: string, to: string, made: Set<string>) => {
    if (from !== to && !map.edges.some((e) => edgeOf(e.from, e.to) === edgeOf(from, to)))
      map.edges.push({ from, to, made });
  };
  const station = (p: MapPoint) => {
    const id = `new${++fresh}`;
    map.nodes.set(id, { ...p, type: 'station' });
    return id;
  };
  const drop = (id: string) => {
    map.nodes.delete(id);
    map.edges = map.edges.filter((e) => e.from !== id && e.to !== id);
  };
  if (!ids.length) return map;
  const id = any(ids);
  const node = map.nodes.get(id)!;
  const change = roll();
  if (change < 0.2) map.nodes.set(id, { ...node, ...near(node, 6) });
  else if (change < 0.4 && map.edges.length) {
    const e = any(map.edges);
    const [a, b] = [map.nodes.get(e.from)!, map.nodes.get(e.to)!];
    const f = 0.2 + roll() * 0.6;
    const t = station(near({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }, 0.5));
    map.edges = map.edges.filter((other) => other !== e);
    add(e.from, t, e.made);
    add(t, e.to, e.made);
  } else if (change < 0.55) {
    const on = map.edges.filter((e) => e.from === id || e.to === id);
    drop(id);
    if (on.length === 2) {
      const [a, b] = on.map((e) => (e.from === id ? e.to : e.from));
      add(a, b, new Set([...on[0].made, ...on[1].made]));
    }
  } else if (change < 0.65 && map.edges.length) {
    const e = any(map.edges);
    map.edges = map.edges.filter((other) => other !== e);
  } else if (change < 0.85) {
    // A passage nobody dived yet, often back to the line a little further on.
    let last = id;
    for (let i = Math.ceil(roll() * 3); i > 0; i--) {
      const next = station(near(map.nodes.get(last)!, 12));
      add(last, next, new Set());
      last = next;
    }
    const close = ids.filter((other) => {
      const p = map.nodes.get(other)!;
      return other !== id && Math.hypot(p.x - node.x, p.y - node.y) < 40;
    });
    if (close.length && roll() < 0.7) add(last, any(close), new Set());
  } else if (change < 0.95) {
    const other = `new${++fresh}`;
    const again = roll();
    map.nodes.delete(id);
    map.nodes.set(other, node);
    map.edges = map.edges.map((e) => ({
      from: e.from === id ? other : e.from,
      to: e.to === id ? other : e.to,
      made: e.made,
    }));
    if (again < 0.3 && node.first === id) {
      // The old id goes to a new station at the end of a passage nearby.
      map.renamed[id] = other;
      map.nodes.set(id, { ...near(node, 15), type: 'station' });
      add(other, id, new Set());
    } else if (roll() < 0.7) map.renamed[id] = other;
  } else {
    const turn = roll() * 6.28;
    const size = 0.5 + roll() * 2;
    const [a, b, dx, dy] = [size * Math.cos(turn), size * Math.sin(turn), roll() * 90, roll() * 90];
    const move = (p: MapPoint) => ({ x: a * p.x - b * p.y + dx, y: b * p.x + a * p.y + dy });
    map.nodes = new Map([...map.nodes].map(([key, n]) => [key, { ...n, ...move(n) }]));
    const shapes = (list: Shape[]) => list.map((s) => ({ id: s.id, points: s.points.map(move) }));
    map.lines = shapes(map.lines);
    map.areas = shapes(map.areas);
  }
  return map;
}

/**
 * The part of a map on one side moved as one, as after a survey was put right; `moved` tells for
 * a spot which way the nearest station went.
 */
export function moveSide(map: PlaceMap, roll: () => number) {
  const across = map.nodes.map((n) => n.x).sort((a, b) => a - b);
  const border = across[Math.floor(across.length * (0.2 + roll() * 0.6))];
  const [dx, dy] = [(roll() < 0.5 ? -1 : 1) * (3 + roll() * 25), roll() * 25];
  const to = (p: MapPoint) => (p.x > border ? { x: p.x + dx, y: p.y + dy } : { x: p.x, y: p.y });
  const now: PlaceMap = {
    ...map,
    revision: 2,
    nodes: map.nodes.map((n) => ({ ...n, ...to(n) })),
  };
  const moved = (p: MapPoint): MapPoint => {
    const off = (n: MapPoint) => Math.hypot(n.x - p.x, n.y - p.y);
    const near = map.nodes.reduce((a, b) => (off(b) < off(a) ? b : a));
    return { x: to(near).x - near.x, y: to(near).y - near.y };
  };
  return { now, moved };
}

/** The same map with its stations numbered from two of them on: the ids mean something else. */
export function numbered(map: PlaceMap, roll: () => number): [PlaceMap, PlaceMap] {
  const beside = new Map<string, string[]>(map.nodes.map((n) => [n.id, []]));
  for (const { from, to } of map.edges) {
    beside.get(from)?.push(to);
    beside.get(to)?.push(from);
  }
  const from = (start: string, revision: number): PlaceMap => {
    const order = [start];
    for (const id of order)
      for (const to of beside.get(id)!) if (!order.includes(to)) order.push(to);
    const names = new Map(order.map((id, i) => [id, `n${i + 1}`]));
    return {
      revision,
      nodes: order.map((id) => ({ ...map.nodes.find((n) => n.id === id)!, id: names.get(id)! })),
      edges: map.edges
        .filter((e) => names.has(e.from) && names.has(e.to))
        .map((e) => ({ from: names.get(e.from)!, to: names.get(e.to)! })),
      lines: [],
      areas: [],
    };
  };
  const first = map.nodes[Math.floor(roll() * map.nodes.length)].id;
  const reached = [first];
  for (const id of reached)
    for (const to of beside.get(id)!) if (!reached.includes(to)) reached.push(to);
  return [from(first, 1), from(reached[Math.floor(roll() * reached.length)], 2)];
}

/** A dive along the line, with a turn halfway a leg now and then, and a free piece. */
export function randomDive(map: Traced, roll: () => number): DiveMapAnnotation {
  const ids = [...map.nodes.keys()].filter((id) =>
    map.edges.some((e) => e.from === id || e.to === id),
  );
  const parts: OverlayPart[] = [];
  const at = (id: string): OverlayPoint => {
    const { x, y } = map.nodes.get(id)!;
    return { x, y, node: id };
  };
  if (ids.length) {
    let here = ids[Math.floor(roll() * ids.length)];
    const points = [at(here)];
    for (let i = Math.ceil(roll() * 40); i > 0; i--) {
      const on = map.edges.filter((e) => e.from === here || e.to === here);
      const { from, to } = on[Math.floor(roll() * on.length)];
      const next = from === here ? to : from;
      if (roll() < 0.1) {
        const share = 0.1 + roll() * 0.8;
        const [a, b] = [map.nodes.get(from)!, map.nodes.get(to)!];
        const spot = { x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share };
        points.push({ ...spot, edge: { from, to, at: share } }, at(here));
        continue;
      }
      points.push(at(next));
      here = next;
    }
    parts.push({ id: '1', points });
  }
  parts.push({ id: '2', points: [1, 2, 3].map(() => ({ x: roll() * 50, y: roll() * 50 })) });
  return caseOverlay({ parts });
}

/** The lines of the first map that a dive went over. */
export function divedLines(dive: DiveMapAnnotation): Set<string> {
  const out = new Set<string>();
  for (const { points } of dive.parts ?? [])
    points.forEach((p, i) => {
      if (p.edge) out.add(edgeOf(p.edge.from, p.edge.to));
      const q = points[i + 1];
      if (p.node && q?.node) out.add(edgeOf(p.node, q.node));
    });
  return out;
}

/** A cave of `size` stations: passages with side passages and a few loops. */
export function madeUpCave(size: number, seed: number): PlaceMap {
  const roll = dice(seed);
  const nodes = [{ id: 's0', x: 0, y: 0, type: 'entrance' }];
  const edges: { from: string; to: string }[] = [];
  let heading = 0;
  let from = 0;
  while (nodes.length < size) {
    if (roll() < 0.08) from = Math.floor(roll() * nodes.length);
    heading += (roll() - 0.5) * 1.4;
    const step = 4 + roll() * 20;
    const id = `s${nodes.length}`;
    const p = nodes[from];
    nodes.push({
      id,
      x: p.x + Math.cos(heading) * step,
      y: p.y + Math.sin(heading) * step,
      type: 'station',
    });
    edges.push({ from: p.id, to: id });
    from = nodes.length - 1;
    const close = nodes.find((n) => {
      const metres = Math.hypot(n.x - nodes[from].x, n.y - nodes[from].y);
      return metres > 1 && metres < 9 && n !== p;
    });
    if (close && roll() < 0.3) edges.push({ from: id, to: close.id });
  }
  return { nodes, edges, lines: [], areas: [] };
}

/** A maze: a passage beside every passage, so that a wrong way is never far. */
export function maze(across: number, metres: number): PlaceMap {
  const id = (x: number, y: number) => `m${x}_${y}`;
  const cells = Array.from({ length: across * across }, (_, i) => [
    i % across,
    Math.floor(i / across),
  ]);
  return {
    nodes: cells.map(([x, y]) => ({ id: id(x, y), x: x * metres, y: y * metres })),
    edges: cells.flatMap(([x, y]) =>
      [
        [x + 1, y],
        [x, y + 1],
        [x + 1, y + 1],
      ]
        .filter(([u, v]) => u < across && v < across)
        .map(([u, v]) => ({ from: id(x, y), to: id(u, v) })),
    ),
    lines: [],
    areas: [],
  };
}

/** Every drawn map on this computer, largest first; none where the repositories are not there. */
export function drawnMaps(): { id: string; map: PlaceMap }[] {
  return ['website-bakhuis-content', 'divelog-sites']
    .map((repo) => join(homedir(), 'repos', repo, 'maps', 'drawn'))
    .filter((folder) => existsSync(folder))
    .flatMap((folder) =>
      readdirSync(folder)
        .filter((file) => file.endsWith('.json'))
        .map((file) => {
          const raw = JSON.parse(readFileSync(join(folder, file), 'utf8')) as PlaceMap;
          return { id: file, map: { ...raw, lines: raw.lines ?? [], areas: raw.areas ?? [] } };
        }),
    )
    .sort((a, b) => b.map.nodes.length - a.map.nodes.length);
}

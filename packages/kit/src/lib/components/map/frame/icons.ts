/** 24 × 24 outlines, one per tool or action; both editors use the same ones. */
export const FRAME_ICONS = {
  select: 'M6 3l12 9-5.5 1.2L9.5 19z',
  point: 'M12 7a5 5 0 1 0 0 10a5 5 0 1 0 0-10M12 2v3M12 19v3M2 12h3M19 12h3',
  line: 'M4 18l5-9 6 5 5-9',
  connect: 'M5 20a2 2 0 1 0 0-4a2 2 0 1 0 0 4M19 8a2 2 0 1 0 0-4a2 2 0 1 0 0 4M6.5 16.5l11-9',
  area: 'M5 8l8-4 7 7-4 9H6z',
  object: 'M12 5a2 2 0 1 0 0-4a2 2 0 1 0 0 4M12 5v17M5 13c0 5 3 9 7 9s7-4 7-9M8 9h8',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  undo: 'M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M16 5l4 4-4 4M20 9H10a6 6 0 0 0 0 12h3',
  close: 'M6 6l12 12M18 6L6 18',
  route:
    'M5 19a2 2 0 1 0 0-4a2 2 0 1 0 0 4M19 9a2 2 0 1 0 0-4a2 2 0 1 0 0 4M7 17h8a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h8',
  turn: 'M7 21V9a5 5 0 0 1 10 0v7M13 12l4 4 4-4',
  pin: 'M12 22s7-7 7-12a7 7 0 0 0-14 0c0 5 7 12 7 12zM12 12a2 2 0 1 0 0-4a2 2 0 1 0 0 4',
  delete: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6',
  duplicate: 'M9 9h11v11H9zM15 9V4H4v11h5',
  details: 'M4 7h9M19 7h1M16 4v6M4 17h1M11 17h9M8 14v6',
  find: 'M10.5 17a6.5 6.5 0 1 0 0-13a6.5 6.5 0 1 0 0 13M15.5 15.5L21 21',
} as const;

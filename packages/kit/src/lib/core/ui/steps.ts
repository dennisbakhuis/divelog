/** Undo and redo as plain data: what was there before, and what was taken back. */
export interface Steps<T> {
  past: T[];
  future: T[];
  /** What the last step changed, so that typing on in one field stays one step. */
  tag: string | null;
}

export const STEP_LIMIT = 100;

export function noSteps<T>(): Steps<T> {
  return { past: [], future: [], tag: null };
}

/**
 * Note a change that started from `before`. A second change with the same `tag` belongs to the
 * step before it; a new change ends what could be redone.
 */
export function record<T>(steps: Steps<T>, before: T, tag: string | null = null): Steps<T> {
  if (tag !== null && tag === steps.tag && steps.past.length)
    return { past: steps.past, future: [], tag };
  return { past: [...steps.past.slice(1 - STEP_LIMIT), before], future: [], tag };
}

/** One step back from `now`; null when there is none. */
export function undoStep<T>(steps: Steps<T>, now: T): { steps: Steps<T>; value: T } | null {
  const value = steps.past.at(-1);
  if (value === undefined) return null;
  return {
    steps: { past: steps.past.slice(0, -1), future: [now, ...steps.future], tag: null },
    value,
  };
}

/** One step forward again from `now`; null when there is none. */
export function redoStep<T>(steps: Steps<T>, now: T): { steps: Steps<T>; value: T } | null {
  const [value, ...future] = steps.future;
  if (value === undefined) return null;
  return { steps: { past: [...steps.past, now], future, tag: null }, value };
}

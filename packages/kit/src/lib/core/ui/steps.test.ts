import { describe, expect, it } from 'vitest';
import { STEP_LIMIT, noSteps, record, redoStep, undoStep } from './steps.js';

describe('steps', () => {
  it('goes back and forward one step at a time', () => {
    const steps = record(record(noSteps<string>(), 'a'), 'b');
    const back = undoStep(steps, 'c')!;
    expect(back.value).toBe('b');
    const further = undoStep(back.steps, back.value)!;
    expect(further.value).toBe('a');
    expect(undoStep(further.steps, further.value)).toBeNull();
    const again = redoStep(further.steps, further.value)!;
    expect(again.value).toBe('b');
    expect(redoStep(again.steps, again.value)!.value).toBe('c');
  });

  it('forgets what could be redone after a new change', () => {
    const back = undoStep(record(noSteps<string>(), 'a'), 'b')!;
    expect(redoStep(record(back.steps, back.value), 'x')).toBeNull();
  });

  it('keeps typing in one field one step, and not across an undo', () => {
    const typed = record(record(noSteps<string>(), '', 'note'), 'h', 'note');
    expect(typed.past).toEqual(['']);
    const back = undoStep(typed, 'hi')!;
    expect(record(back.steps, back.value, 'note').past).toEqual(['']);
    expect(record(typed, 'hi', 'label').past).toEqual(['', 'hi']);
  });

  it('keeps a limited number of steps', () => {
    let steps = noSteps<number>();
    for (let i = 0; i < STEP_LIMIT + 20; i += 1) steps = record(steps, i);
    expect(steps.past).toHaveLength(STEP_LIMIT);
    expect(steps.past.at(-1)).toBe(STEP_LIMIT + 19);
  });
});

import { describe, expect, it } from 'vitest';
import {
  boldEdit,
  depthAt,
  factsLine,
  lineEdit,
  momentLine,
  promptEdit,
  usedPrompts,
  wordCount,
  type TextEdit,
} from './diary.js';

/** The text after an edit, with `|` at the cursor. */
function apply(text: string, edit: TextEdit): string {
  const next = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
  return `${next.slice(0, edit.cursor)}|${next.slice(edit.cursor)}`;
}

describe('promptEdit', () => {
  it('starts a part in an empty diary and after free text', () => {
    expect(apply('', promptEdit('', 'The dive'))).toBe('## The dive\n\n|');
    expect(apply('Cold.', promptEdit('Cold.', 'The dive'))).toBe('Cold.\n\n## The dive\n\n|');
  });

  it('keeps the parts in the order of a dive', () => {
    const text = '## The dive\n\nDown.\n\n## Next time\n\nWarmer gloves.';
    expect(apply(text, promptEdit(text, 'What I saw'))).toBe(
      '## The dive\n\nDown.\n\n## What I saw\n\n|\n\n## Next time\n\nWarmer gloves.',
    );
  });

  it('goes to a part that is there instead of adding it again', () => {
    const text = '## The dive\n\nDown.\n\n## Next time\n\nWarmer gloves.';
    expect(apply(text, promptEdit(text, 'The dive'))).toBe(
      '## The dive\n\nDown.|\n\n## Next time\n\nWarmer gloves.',
    );
    const bare = '## The dive\n\n';
    expect(apply(bare, promptEdit(bare, 'The dive'))).toBe('## The dive\n\n|');
  });

  it('knows which parts are used, whatever the heading level', () => {
    expect([...usedPrompts('# next time\n\nx\n\n### Other')]).toEqual(['Next time']);
  });
});

describe('the other helpers', () => {
  it('puts a line under the line of the cursor, or on an empty one', () => {
    expect(apply('one\ntwo', lineEdit('one\ntwo', 1, '- '))).toBe('one\n- |\ntwo');
    expect(apply('one\n', lineEdit('one\n', 4, '- '))).toBe('one\n- |');
  });

  it('sets bold and takes it off again', () => {
    expect(apply('a big b', boldEdit('a big b', 2, 5))).toBe('a **big**| b');
    expect(apply('a **big** b', boldEdit('a **big** b', 4, 7))).toBe('a big| b');
    expect(apply('', boldEdit('', 0, 0))).toBe('**|**');
  });

  it('gives a moment its depth from the profile', () => {
    const samples = [
      { t: 0, d: 0 },
      { t: 60, d: 10 },
      { t: 180, d: 20 },
    ];
    expect(depthAt(samples, 2)).toBe(15);
    expect(depthAt(samples, 4)).toBeNull();
    expect(depthAt(null, 1)).toBeNull();
    expect(momentLine(2, samples)).toBe('- **2 min, 15 m**: ');
    expect(momentLine(9, samples)).toBe('- **9 min**: ');
  });

  it('says what the form knows, and nothing when it knows nothing', () => {
    const nothing = {
      site: null,
      buddies: [],
      duration: null,
      depth: null,
      water: null,
      visibility: null,
    };
    expect(factsLine(nothing)).toBe('');
    expect(
      factsLine({
        site: 'Put van Ekeren',
        buddies: ['Ann', 'Bo', 'Cy'],
        duration: 90,
        depth: 16.3,
        water: 16,
        visibility: null,
      }),
    ).toBe('Put van Ekeren with Ann, Bo and Cy. 90 min, to 16.3 m, water 16 °C.');
  });

  it('counts words, not marks', () => {
    expect(wordCount('## The dive\n\n- **Dark** and cold')).toBe(5);
    expect(wordCount('')).toBe(0);
  });
});

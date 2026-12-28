import { afterEach, describe, expect, it } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import DiaryEditor from './DiaryEditor.svelte';

const SOURCE = 'from dive computer (record #638); never logged on paper';
let done: (() => void) | undefined;

function editor(value: string) {
  const props = $state({
    value,
    control: {
      id: 'body',
      'aria-describedby': undefined,
      'aria-invalid': undefined,
      required: undefined,
    },
    facts: {
      site: 'Put van Ekeren',
      buddies: [],
      duration: 90,
      depth: null,
      water: null,
      visibility: null,
    },
    profile: [
      { t: 0, d: 0 },
      { t: 600, d: 10 },
    ],
  });
  const target = document.createElement('div');
  document.body.append(target);
  const app = mount(DiaryEditor, { target, props });
  flushSync();
  done = () => {
    void unmount(app);
    target.remove();
  };
  const button = (name: string) =>
    [...target.querySelectorAll('button')].find((b) => b.textContent?.trim() === name)!;
  return { props, target, button, area: target.querySelector('textarea')! };
}

afterEach(() => done?.());

describe('DiaryEditor', () => {
  it('changes nothing by opening, and keeps the line about the source out of the text', () => {
    const { props, area, target } = editor(SOURCE);
    expect(area.value).toBe('');
    expect(target.textContent).toContain(SOURCE);
    expect(props.value).toBe(SOURCE);
  });

  it('writes the story before the line about the source', () => {
    const { props, area } = editor(SOURCE);
    area.value = 'Dark and cold.\n';
    area.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    expect(props.value).toBe(`Dark and cold.\n\n\n${SOURCE}`);
    expect(area.value).toBe('Dark and cold.\n');
  });

  it('adds a part, marks it as used and puts the cursor in it', () => {
    const { props, area, button } = editor('');
    button('+ What I saw').click();
    flushSync();
    expect(props.value).toBe('## What I saw\n\n');
    expect(area.selectionStart).toBe(area.value.length);
    expect(button('What I saw').className).toContain('used');
  });

  it('adds the facts and a moment with its depth', async () => {
    const { props, button, target } = editor('');
    button('Dive facts').click();
    flushSync();
    expect(props.value).toBe('Put van Ekeren. 90 min.');
    button('Moment').click();
    flushSync();
    const minute = target.querySelector<HTMLInputElement>('input')!;
    minute.value = '5';
    minute.dispatchEvent(new Event('input', { bubbles: true }));
    flushSync();
    button('Add').click();
    flushSync();
    expect(props.value).toBe('Put van Ekeren. 90 min.\n- **5 min, 5 m**: ');
    expect(target.querySelector('input')).toBeNull();
  });
});

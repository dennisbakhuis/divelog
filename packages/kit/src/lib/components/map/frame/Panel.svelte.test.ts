import { describe, expect, it, vi } from 'vitest';
import { createRawSnippet } from 'svelte';
import Panel from './Panel.svelte';
import { render } from '../../ui/__fixtures__/test-utils.js';

const part = (html: string) => createRawSnippet(() => ({ render: () => html }));

describe('Panel', () => {
  it('has a title, buttons in its head and a cross', () => {
    const onclose = vi.fn();
    const { target, destroy } = render(Panel, {
      title: 'Which object?',
      head: part('<button>Only a name</button>'),
      children: part('<p>pictures</p>'),
      onclose,
    });
    expect(target.querySelector('h2')!.textContent).toBe('Which object?');
    expect(target.textContent).toContain('Only a name');
    target.querySelector<HTMLButtonElement>('[aria-label="Close which object"]')!.click();
    expect(onclose).toHaveBeenCalled();
    destroy();
  });

  it('gives the focus back to the button that opened it', () => {
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const { target, destroy } = render(Panel, {
      title: 'Details',
      children: part('<input />'),
      onclose: () => {},
    });
    target.querySelector('input')!.focus();
    destroy();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });
});

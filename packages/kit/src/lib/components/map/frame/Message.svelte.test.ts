import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import Message from './Message.svelte';
import type { FrameMessage } from './types.js';
import { render } from '../../ui/__fixtures__/test-utils.js';

function message(first: FrameMessage | null) {
  const state = $state({ message: first });
  const mounted = render(Message, {
    get message() {
      return state.message;
    },
  });
  const said = () => mounted.target.querySelector('p')?.textContent ?? null;
  const hide = () => {
    mounted.target.querySelector<HTMLButtonElement>('[aria-label="Hide the message"]')!.click();
    flushSync();
  };
  return { ...mounted, state, said, hide };
}

const say = (state: { message: FrameMessage | null }, next: FrameMessage | null) => {
  state.message = next;
  flushSync();
};

describe('Message', () => {
  afterEach(() => vi.useRealTimers());

  it('stays put away, and shows another text, another id or the same one again', () => {
    const alert: FrameMessage = { kind: 'alert', text: 'No connection.' };
    const { state, said, hide, destroy } = message(alert);
    hide();
    say(state, { ...alert });
    expect(said()).toBeNull();
    say(state, { ...alert, id: '2' });
    expect(said()).toBe('No connection.');
    hide();
    say(state, null);
    say(state, alert);
    expect(said()).toBe('No connection.');
    destroy();
  });

  it('lets a status without a button leave after 6 s, but not an alert', () => {
    vi.useFakeTimers();
    const { state, said, destroy } = message({ kind: 'status', text: 'Saved.' });
    vi.advanceTimersByTime(5999);
    flushSync();
    expect(said()).toBe('Saved.');
    vi.advanceTimersByTime(1);
    flushSync();
    expect(said()).toBeNull();
    say(state, { kind: 'alert', text: 'Log in again.' });
    vi.advanceTimersByTime(60000);
    flushSync();
    expect(said()).toBe('Log in again.');
    destroy();
  });

  it('makes the first button bright, unless that one is quiet', () => {
    const { state, target, destroy } = message({
      kind: 'status',
      text: 'Not saved yet.',
      actions: [{ label: 'Back', quiet: true }],
    });
    expect(target.querySelector('.dl-chip')!.classList).not.toContain('dl-main');
    say(state, { kind: 'status', text: 'Look.', actions: [{ label: 'Show it' }] });
    expect(target.querySelector('.dl-chip')!.classList).toContain('dl-main');
    destroy();
  });

  it('keeps a status with a button, and draws links and buttons', () => {
    vi.useFakeTimers();
    const onclick = vi.fn();
    const { target, said, destroy } = message({
      kind: 'status',
      text: 'Saved.',
      actions: [
        { label: 'Show it', onclick },
        { label: 'Sign in', href: '/login', newTab: true },
      ],
    });
    vi.advanceTimersByTime(60000);
    flushSync();
    expect(said()).toBe('Saved.');
    [...target.querySelectorAll('button')].find((b) => b.textContent === 'Show it')!.click();
    expect(onclick).toHaveBeenCalled();
    expect(target.querySelector('a')!.getAttribute('target')).toBe('_blank');
    destroy();
  });
});

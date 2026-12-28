import { afterEach, beforeEach, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import ConfirmHost from './ConfirmHost.svelte';
import { render, settle } from './__fixtures__/test-utils.js';
import { confirmDialog } from '#lib/core/ui/confirm.js';

const proto = HTMLDialogElement.prototype;
const before = { showModal: proto.showModal, close: proto.close };

beforeEach(() => {
  proto.showModal = function () {
    this.setAttribute('open', '');
  };
  // Like a browser: the event comes in a later task.
  proto.close = function () {
    this.removeAttribute('open');
    setTimeout(() => this.dispatchEvent(new Event('close')), 5);
  };
});

afterEach(() => void Object.assign(proto, before));

it('asks a second question that comes right after the first was answered', async () => {
  const { target, destroy } = render(ConfirmHost, {});
  const stay = () => target.querySelector<HTMLButtonElement>('.dl-confirm-cancel')!.click();
  const first = confirmDialog({ title: 'Leave?' });
  flushSync();
  stay();
  flushSync();
  expect(await first).toBe(false);
  let answer: boolean | undefined;
  void confirmDialog({ title: 'Really leave?' }).then((ok) => (answer = ok));
  flushSync();
  await new Promise((resolve) => setTimeout(resolve, 20));
  await settle();
  expect(answer).toBeUndefined();
  expect(target.querySelector('dialog')?.hasAttribute('open')).toBe(true);
  target.querySelector<HTMLButtonElement>('.dl-confirm-ok')!.click();
  await settle();
  expect(answer).toBe(true);
  destroy();
});

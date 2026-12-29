<script lang="ts" module>
  /** The panel of a dive was closed while a buddy still had to answer, on this visit. */
  const closedKey = (number: number) => `dl-buddy-notes-closed:${number}`;

  function closedThisVisit(number: number): boolean {
    try {
      return globalThis.sessionStorage?.getItem(closedKey(number)) === '1';
    } catch {
      return false;
    }
  }

  function setClosed(number: number, closed: boolean) {
    try {
      if (closed) globalThis.sessionStorage?.setItem(closedKey(number), '1');
      else globalThis.sessionStorage?.removeItem(closedKey(number));
    } catch {
      // storage blocked: the panel opens again next time
    }
  }

  /** A new request went out: the panel of dive `number` opens again until it is answered. */
  export function openForNewRequest(number: number) {
    setClosed(number, false);
  }
</script>

<script lang="ts">
  import { tick, untrack, type Snippet } from 'svelte';
  import { adminApi, adminJson, AdminApiError } from '#lib/core/admin/client.js';
  import {
    listNames,
    mailFailedMessage,
    notesStanding,
    signedOn,
    signRequestsMessage,
    wasAsked,
    type BuddyRow,
  } from '#lib/core/dive/buddy-notes.js';
  import { getDivelog } from '#lib/core/dive/context.js';
  import type {
    BuddyNoteInput,
    DiveAdmin,
    SignLinkOut,
    SignRequest,
    SignRequestsIn,
    SignRequestsOut,
  } from '#lib/core/dive/types.js';
  import { announce } from '#lib/core/ui/announce.js';
  import { confirmDialog } from '#lib/core/ui/confirm.js';
  import { reveal, watchFocus } from '#lib/core/ui/focus.js';
  import { toast } from '#lib/components/stores/toast.svelte.js';
  import Disclosure from '#lib/components/ui/Disclosure.svelte';
  import Field from '#lib/components/ui/Field.svelte';
  import SignatureImage from '#lib/components/dive/SignatureImage.svelte';

  let {
    number,
    rows,
    choices,
    draft = false,
    savedPeople,
    address,
    open = $bindable(false),
    onpublic,
    onrequests,
    ondeleted,
  }: {
    /** The saved dive's number. */
    number: number;
    /** The dive's buddies with their notes and requests, in the dive's order. */
    rows: BuddyRow[];
    /** The form's `public` choices per note, saved with the form. */
    choices: readonly BuddyNoteInput[];
    /** The saved dive is a draft, which cannot be sent for signing: asking is off. */
    draft?: boolean;
    /** The person ids on the saved dive: only they can be asked. */
    savedPeople: readonly string[];
    /** The field that gives a buddy without an e-mail address one. */
    address: Snippet<[BuddyRow]>;
    open?: boolean;
    /** The owner switched a note's `public`; the form saves it. */
    onpublic: (person: string, value: boolean) => void;
    /** The requests after asking, a Resend or a Withdraw. */
    onrequests: (requests: SignRequest[]) => void;
    /** A note was deleted on the server. */
    ondeleted: (person: string) => void;
  } = $props();

  const { urls } = getDivelog();

  /** The slug of the buddy an action runs for, or `ALL`. */
  let busy = $state<string | null>(null);
  const ALL = '*';
  let panel = $state<HTMLElement>();

  // ── Open from the start while a buddy still has to answer ──

  const waiting = untrack(() => rows.some((row) => row.state === 'open'));

  $effect.pre(() => {
    if (waiting) open = !untrack(() => closedThisVisit(number));
  });

  /** Closing counts only while a request is open: it says nothing about one still to come. */
  function rememberClosed(nowOpen: boolean) {
    setClosed(number, !nowOpen && rows.some((row) => row.state === 'open'));
  }

  // ── Who can be asked ──

  const isSaved = (row: BuddyRow) => savedPeople.includes(row.id);
  const added = $derived(rows.filter((row) => !isSaved(row)));
  const takenOff = $derived(savedPeople.some((id) => !rows.some((row) => row.id === id)));
  const canAsk = (row: BuddyRow) => row.state === 'none' && !draft && isSaved(row);
  const canCopy = (row: BuddyRow) => row.state !== 'signed' && !draft && isSaved(row);
  const again = $derived(rows.filter((row) => wasAsked(row) && row.email && isSaved(row)));

  function isPublic(row: BuddyRow): boolean {
    return choices.find((c) => c.person === row.slug)?.public ?? row.note?.public ?? false;
  }

  function stateLine(row: BuddyRow): string {
    return wasAsked(row) && !row.email
      ? `${requestLine(row)}; no e-mail address`
      : requestLine(row);
  }

  function requestLine(row: BuddyRow): string {
    const sent = row.request?.sent_at;
    const expires = row.request?.expires_at;
    switch (row.state) {
      case 'signed':
        return row.note ? `signed on ${signedOn(row.note.signed_at)}` : 'signed';
      case 'open':
        return `asked on ${sent ? signedOn(sent) : '?'}${expires ? `, expires on ${signedOn(expires)}` : ''}`;
      case 'expired':
        return expires && new Date(expires) <= new Date()
          ? `asked on ${sent ? signedOn(sent) : '?'}, expired on ${signedOn(expires)}`
          : `asked on ${sent ? signedOn(sent) : '?'}; the link no longer signs`;
      case 'no_email':
        return 'no e-mail address';
      default:
        return 'not asked';
    }
  }

  function failed(what: string, err: unknown) {
    toast.show({
      kind: 'error',
      message: `${what} failed: ${err instanceof AdminApiError ? err.message : 'no answer'}`,
    });
  }

  const nameOf = (slug: string) => rows.find((row) => row.slug === slug)?.name ?? slug;

  /**
   * An action disables or removes the button it started from, which drops the focus: give it
   * back to that button, or to the first one that now takes its place. `free` comes from
   * `watchFocus` at the start of the action.
   */
  async function keepFocus(from: HTMLElement, free: () => boolean, row?: BuddyRow) {
    await tick();
    if (!free()) return;
    if (from.isConnected && !from.matches(':disabled')) return from.focus({ preventScroll: true });
    const items = [...(panel?.querySelectorAll<HTMLElement>('[data-buddy]') ?? [])];
    const item = items.find((el) => el.dataset.buddy === row?.id) ?? items[0];
    const next =
      item?.querySelector<HTMLElement>('.actions button:not(:disabled, .danger)') ??
      item?.querySelector<HTMLElement>('a');
    next?.focus({ preventScroll: true });
  }

  /** Mail these buddies a link in one request; `resend` replaces the links they have. */
  async function send(targets: BuddyRow[], resend: boolean): Promise<SignRequestsOut | null> {
    const what = resend ? 'Resending' : 'Asking';
    const people = targets.map((row) => row.slug);
    const before = targets.flatMap((row) => row.request ?? []);
    try {
      const body: SignRequestsIn = { people, resend };
      const result = await adminJson<SignRequestsOut>(
        adminApi('dives', number, 'sign-requests'),
        'POST',
        body,
      );
      onrequests(result.sign_requests);
      return result;
    } catch (err) {
      // Some mails may have gone out all the same: show the requests as they stand now.
      const after = await storedRequests();
      if (after) onrequests(after);
      if (after && err instanceof AdminApiError && /^Mail to /.test(err.message))
        toast.show({ kind: 'error', message: mailFailedMessage(people, before, after, nameOf) });
      else if (err instanceof AdminApiError) failed(what, err);
      else
        toast.show({
          kind: 'error',
          message: `${what}: no answer from the server. A mail may have been sent, so look at the dates before you try again.`,
        });
      return null;
    }
  }

  async function storedRequests(): Promise<SignRequest[] | null> {
    try {
      const stored = await adminJson<DiveAdmin>(adminApi('dives', number));
      return stored.sign_requests ?? null;
    } catch {
      return null;
    }
  }

  async function ask(row: BuddyRow, from: HTMLElement) {
    const free = watchFocus(from);
    busy = row.slug;
    const result = await send([row], false);
    if (result) toast.show(signRequestsMessage(result, nameOf));
    busy = null;
    await keepFocus(from, free, row);
  }

  async function resend(row: BuddyRow, from: HTMLElement) {
    const free = watchFocus(from);
    busy = row.slug;
    const result = await send([row], true);
    if (result)
      toast.show(
        result.sent.includes(row.slug)
          ? { kind: 'success', message: `Sent to ${row.name} again` }
          : signRequestsMessage(result, nameOf),
      );
    busy = null;
    await keepFocus(from, free, row);
  }

  async function resendAll(from: HTMLElement) {
    const targets = again;
    const ok = await confirmDialog({
      title: `Send ${listNames(targets.map((row) => row.name))} a new link?`,
      body: 'Each gets a new mail, and every older link to sign this dive stops working.',
      confirmLabel: 'Send new links',
    });
    if (!ok) return;
    const free = watchFocus(from);
    busy = ALL;
    const result = await send(targets, true);
    if (result) toast.show(signRequestsMessage(result, nameOf, true));
    busy = null;
    await keepFocus(from, free);
  }

  // ── A link the owner passes on, by WhatsApp for example ──

  type MadeLink = { url: string; expires: string; sentAt: string | null; copied: boolean };

  /**
   * The links made here, by slug. The server keeps only a hash, so a link shows once: it
   * lives in this component alone and goes with it.
   */
  let links = $state<Record<string, MadeLink>>({});

  /** The link made here, as long as no later request took its place. */
  function linkOf(row: BuddyRow): MadeLink | null {
    const link = links[row.slug];
    return link && row.state === 'open' && row.request?.sent_at === link.sentAt ? link : null;
  }

  function linkHint(row: BuddyRow, link: MadeLink): string {
    const what = link.copied ? 'Copied. Send it' : 'Copy it and send it';
    return `${what} to ${row.name} yourself. It signs once, until ${signedOn(link.expires)}, and is not shown again later.`;
  }

  /**
   * Copy a text that is still on its way. Safari refuses a copy that starts after the answer
   * came, outside the tap, so the clipboard gets the promise.
   */
  async function copyComing(text: Promise<string>): Promise<boolean> {
    text.catch(() => {});
    try {
      if (typeof ClipboardItem === 'undefined') await navigator.clipboard.writeText(await text);
      else {
        const blob = text.then((t) => new Blob([t], { type: 'text/plain' }));
        blob.catch(() => {});
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
      }
      return true;
    } catch {
      return false;
    }
  }

  async function makeLink(row: BuddyRow, from: HTMLElement) {
    if (row.state === 'open') {
      const ok = await confirmDialog({
        title: `Make a new link for ${row.name}?`,
        body: `The link ${row.name} has now, mailed or copied, stops working. No mail is sent.`,
        confirmLabel: 'Make new link',
      });
      if (!ok) return;
    }
    const free = watchFocus(from);
    busy = row.slug;
    const making = adminJson<SignLinkOut>(
      adminApi('dives', number, 'sign-requests', row.slug, 'link'),
      'POST',
    );
    const copying = copyComing(making.then((made) => made.url));
    try {
      const made = await making;
      links[row.slug] = {
        url: made.url,
        expires: made.expires_at,
        sentAt: made.sign_requests.find((r) => r.person === row.slug)?.sent_at ?? null,
        copied: false,
      };
      onrequests(made.sign_requests);
    } catch (err) {
      const after = await storedRequests();
      if (after) onrequests(after);
      if (err instanceof AdminApiError) failed('Making a link', err);
      else
        toast.show({
          kind: 'error',
          message: `Making a link: no answer from the server. An earlier link to ${row.name} may have stopped working, so try again.`,
        });
      busy = null;
      await keepFocus(from, free, row);
      return;
    }
    busy = null;
    await tick();
    const shown = document.getElementById(linkId(row))?.closest('.link');
    if (shown) reveal(shown, panel?.closest('form')?.querySelector('.save-bar'));
    if (await copying) {
      copied(row);
      await keepFocus(from, free, row);
    } else if (free()) selectLink(row);
  }

  /** The text under the link says it was copied; a toast would lie over the fields here. */
  function copied(row: BuddyRow) {
    if (links[row.slug]) links[row.slug].copied = true;
    announce(`Link for ${row.name} copied; no mail was sent`);
  }

  const linkId = (row: BuddyRow) => `dl-dive-sign-link-${row.id}`;

  function selectLink(row: BuddyRow) {
    const input = document.getElementById(linkId(row)) as HTMLInputElement | null;
    input?.focus();
    input?.select();
  }

  async function copyAgain(row: BuddyRow, url: string, from: HTMLElement) {
    const free = watchFocus(from);
    try {
      await navigator.clipboard.writeText(url);
      copied(row);
      await keepFocus(from, free, row);
    } catch {
      free();
      selectLink(row);
      toast.show({
        kind: 'error',
        message: 'The browser did not copy it. The link is selected: copy it by hand.',
      });
    }
  }

  async function withdraw(row: BuddyRow, from: HTMLElement) {
    const ok = await confirmDialog({
      title: `Withdraw the request to ${row.name}?`,
      body: 'Their link stops working. Asking again sends a new one.',
      confirmLabel: 'Withdraw',
    });
    if (!ok) return;
    const free = watchFocus(from);
    busy = row.slug;
    try {
      await adminJson(adminApi('dives', number, 'sign-requests', row.slug), 'DELETE');
      onrequests(
        rows.flatMap((r) =>
          r.request
            ? [
                r.slug === row.slug
                  ? {
                      ...r.request,
                      state: r.email ? ('none' as const) : ('no_email' as const),
                      sent_at: null,
                      expires_at: null,
                    }
                  : r.request,
              ]
            : [],
        ),
      );
      toast.show({ kind: 'success', message: `Request to ${row.name} withdrawn` });
    } catch (err) {
      failed('Withdrawing', err);
    } finally {
      busy = null;
    }
    await keepFocus(from, free, row);
  }

  async function remove(row: BuddyRow, from: HTMLElement) {
    const ok = await confirmDialog({
      title: `Delete ${row.name}'s note?`,
      body: 'The comment and the signature are removed from the dive. This cannot be undone here.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    const free = watchFocus(from);
    busy = row.slug;
    try {
      await adminJson(adminApi('dives', number, 'buddy-notes', row.slug), 'DELETE');
      ondeleted(row.slug);
      toast.show({ kind: 'success', message: `${row.name}'s note deleted` });
    } catch (err) {
      failed('Deleting the note', err);
    } finally {
      busy = null;
    }
    await keepFocus(from, free, row);
  }
</script>

<Disclosure
  summary="Buddy notes"
  bind:open
  persistKey={waiting ? '' : 'dive-form-buddy-notes'}
  count={notesStanding(rows)}
  ontoggle={rememberClosed}
  class="section"
>
  <div class="dl-buddy-notes-panel" data-section="buddy-notes" bind:this={panel}>
    <p class="muted">
      Buddies sign through a personal link that you mail, or copy and send yourself. Their notes
      show on the dive page when public.
    </p>
    {#if draft}
      <p class="notice">
        This dive is saved as a draft. Publish it before you ask buddies to sign.
      </p>
    {:else if added.length}
      <p class="notice">
        Save the dive before you ask {listNames(added.map((row) => row.name))}: only buddies on the
        saved dive can be asked.
      </p>
    {/if}
    {#if takenOff}
      <p class="notice">
        You took a buddy off this dive. Save it to make that final; until then a link they got keeps
        working.
      </p>
    {/if}
    <ul class="rows">
      {#each rows as row (row.id)}
        {const link = $derived(linkOf(row))}
        <li class="row" data-state={row.state} data-buddy={row.id}>
          <div class="who">
            <a href={urls.admin.person(row.id)}>{row.name}</a>
            <span class="state">{stateLine(row)}</span>
          </div>
          {#if !row.email && row.state !== 'signed'}{@render address(row)}{/if}
          {#if row.note}
            <div class="note">
              {#if row.note.strokes?.length}
                <SignatureImage
                  strokes={row.note.strokes}
                  label="Signature of {row.name}"
                  width={160}
                />
              {/if}
              {#if row.note.comment}<p class="comment">“{row.note.comment}”</p>{/if}
            </div>
          {/if}
          <div class="actions">
            {#if row.note}
              <label class="check">
                <input
                  type="checkbox"
                  checked={isPublic(row)}
                  disabled={busy === row.slug}
                  onchange={(e) => onpublic(row.slug, e.currentTarget.checked)}
                />
                Public<span class="dl-visually-hidden">
                  : show {row.name}'s note on the dive page
                </span>
              </label>
              <button
                type="button"
                class="dl-btn dl-btn-ghost dl-btn-sm danger"
                disabled={busy === row.slug}
                onclick={(e) => remove(row, e.currentTarget)}
              >
                Delete <span class="dl-visually-hidden">{row.name}'s note</span>
              </button>
            {/if}
            {#if canAsk(row)}
              <button
                type="button"
                class="dl-btn dl-btn-ghost dl-btn-sm"
                disabled={busy === row.slug || busy === ALL}
                onclick={(e) => ask(row, e.currentTarget)}
              >
                Ask <span class="dl-visually-hidden">{row.name} to sign</span>
              </button>
            {:else if wasAsked(row)}
              <button
                type="button"
                class="dl-btn dl-btn-ghost dl-btn-sm"
                disabled={busy === row.slug || busy === ALL || draft || !row.email}
                onclick={(e) => resend(row, e.currentTarget)}
              >
                Resend <span class="dl-visually-hidden">to {row.name}</span>
              </button>
            {/if}
            {#if canCopy(row)}
              <button
                type="button"
                class="dl-btn dl-btn-ghost dl-btn-sm"
                disabled={busy === row.slug || busy === ALL}
                onclick={(e) => makeLink(row, e.currentTarget)}
              >
                Copy link <span class="dl-visually-hidden">for {row.name}</span>
              </button>
            {/if}
            {#if row.state === 'open'}
              <button
                type="button"
                class="dl-btn dl-btn-ghost dl-btn-sm"
                disabled={busy === row.slug || busy === ALL}
                onclick={(e) => withdraw(row, e.currentTarget)}
              >
                Withdraw <span class="dl-visually-hidden">the request to {row.name}</span>
              </button>
            {/if}
          </div>
          {#if link}
            <div class="link">
              <Field label="Sign link for {row.name}" id={linkId(row)} hint={linkHint(row, link)}>
                {#snippet children(c)}
                  <input
                    {...c}
                    type="text"
                    readonly
                    autocomplete="off"
                    value={link.url}
                    onfocus={(e) => e.currentTarget.select()}
                  />
                {/snippet}
              </Field>
              <button
                type="button"
                class="dl-btn dl-btn-ghost dl-btn-sm"
                onclick={(e) => copyAgain(row, link.url, e.currentTarget)}
              >
                Copy <span class="dl-visually-hidden">the sign link for {row.name}</span>
              </button>
            </div>
          {/if}
        </li>
      {/each}
    </ul>
    {#if again.length > 1 && !draft}
      <button
        type="button"
        class="dl-btn dl-btn-ghost dl-btn-sm all"
        disabled={busy !== null}
        onclick={(e) => resendAll(e.currentTarget)}
      >
        Send {again.length} buddies a new link
      </button>
    {/if}
  </div>
</Disclosure>

<style>
  .dl-buddy-notes-panel {
    display: flex;
    flex-direction: column;
    gap: var(--dl-space-3, 12px);
  }
  .muted {
    color: var(--dl-color-text-faint);
    font-size: var(--dl-text-micro);
    margin: 0;
  }
  .notice {
    margin: 0;
    font-size: var(--dl-text-label);
    color: var(--dl-color-text-muted);
  }
  .all {
    align-self: flex-start;
  }
  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--dl-space-3, 12px);
  }
  .row {
    display: flex;
    flex-direction: column;
    gap: var(--dl-space-2, 8px);
    padding-bottom: var(--dl-space-3, 12px);
    border-bottom: 1px solid var(--dl-color-border);
  }
  .row:last-child {
    border-bottom: none;
    padding-bottom: 0;
  }
  .who {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 10px;
  }
  .who > a:first-child {
    font-weight: 600;
  }
  .state {
    font-size: var(--dl-text-micro);
    color: var(--dl-color-text-muted);
  }
  [data-state='signed'] .state {
    color: var(--dl-color-accent);
  }
  .note {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--dl-space-3, 12px);
  }
  .comment {
    margin: 0;
    font-style: italic;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--dl-space-2, 8px);
  }
  .link {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--dl-space-2);
    max-width: 32rem;
  }
  .link > :global(.dl-field) {
    width: 100%;
  }
  .actions:empty {
    display: none;
  }
  .check {
    display: inline-flex;
    flex-direction: row !important;
    align-items: center;
    gap: 6px;
    min-height: 32px;
  }
  .danger:hover {
    color: var(--dl-color-error);
  }
  @media (pointer: coarse) {
    .check,
    .who > a,
    .dl-buddy-notes-panel .dl-btn {
      min-height: var(--dl-tap-min, 44px);
    }
    .who > a {
      display: inline-flex;
      align-items: center;
    }
  }
</style>

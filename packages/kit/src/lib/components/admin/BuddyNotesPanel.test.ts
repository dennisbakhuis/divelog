import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRawSnippet } from 'svelte';
import BuddyNotesPanel from './BuddyNotesPanel.svelte';
import type { BuddyRow } from '#lib/core/dive/buddy-notes.js';
import { render, settle } from '#lib/components/ui/__fixtures__/test-utils.js';
import { toast } from '#lib/components/stores/toast.svelte.js';
import * as confirmModule from '#lib/core/ui/confirm.js';

function row(overrides: Partial<BuddyRow>): BuddyRow {
  return {
    id: 'kim_de_boer',
    slug: 'kim',
    name: 'Kim',
    email: 'kim@example.com',
    note: null,
    request: null,
    state: 'none',
    ...overrides,
  };
}

let destroy: (() => void) | undefined;
afterEach(() => {
  destroy?.();
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

function mountPanel(rows: BuddyRow[], extra: Record<string, unknown> = {}) {
  const props = {
    number: 7,
    rows,
    choices: [],
    savedPeople: rows.map((r) => r.id),
    address: createRawSnippet((of: () => BuddyRow) => ({
      render: () => `<span class="address">address of ${of().slug}</span>`,
    })),
    open: true,
    onpublic: vi.fn(),
    onrequests: vi.fn(),
    ondeleted: vi.fn(),
    ...extra,
  };
  const view = render(BuddyNotesPanel, props);
  destroy = view.destroy;
  return { ...view, props };
}

const texts = (target: HTMLElement) =>
  [...target.querySelectorAll('li')].map((li) => li.querySelector('.state')?.textContent);

describe('BuddyNotesPanel', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-28T12:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('words every state of a request', () => {
    const { target } = mountPanel([
      row({ state: 'none' }),
      row({ id: 'robin', slug: 'robin', name: 'Robin', email: null, state: 'no_email' }),
      row({
        id: 'alex',
        slug: 'alex',
        name: 'Alex',
        state: 'expired',
        request: {
          person: 'alex',
          state: 'expired',
          sent_at: '2025-10-01T10:00:00Z',
          expires_at: '2025-10-08T10:00:00Z',
          signed_at: null,
        },
      }),
      row({
        id: 'sam',
        slug: 'sam',
        name: 'Sam',
        state: 'expired',
        request: {
          person: 'sam',
          state: 'expired',
          sent_at: '2026-10-20T10:00:00Z',
          expires_at: '2099-10-27T10:00:00Z',
          signed_at: null,
        },
      }),
    ]);
    expect(texts(target)).toEqual([
      'not asked',
      'no e-mail address',
      'asked on 1 October 2025, expired on 8 October 2025',
      'asked on 20 October; the link no longer signs',
    ]);
    expect([...target.querySelectorAll('.address')].map((a) => a.textContent)).toEqual([
      'address of robin',
    ]);
    expect(target.querySelectorAll('li')[1].querySelector('a')!.getAttribute('href')).toBe(
      '/admin/people/robin',
    );
  });

  it('offers Resend on an expired request but not on a draft', () => {
    const expired = row({
      state: 'expired',
      request: {
        person: 'kim',
        state: 'expired',
        sent_at: '2025-10-01T10:00:00Z',
        expires_at: '2025-10-08T10:00:00Z',
        signed_at: null,
      },
    });
    const live = mountPanel([expired]);
    const resend = [...live.target.querySelectorAll('button')].find(
      (b) => b.textContent === 'Resend to Kim',
    )!;
    expect(resend.disabled).toBe(false);
    expect(live.target.textContent).not.toContain('Withdraw');
    destroy?.();
    const draft = mountPanel([expired], { draft: true });
    expect(
      [...draft.target.querySelectorAll('button')].find((b) => b.textContent === 'Resend to Kim')!
        .disabled,
    ).toBe(true);
  });

  it('keeps a note when the owner cancels the delete', async () => {
    vi.stubGlobal('confirm', () => false);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const { target, props } = mountPanel([
      row({
        state: 'signed',
        note: {
          person: 'kim',
          comment: null,
          strokes: [[[1, 1]]],
          signed_at: '2026-10-27T10:00:00Z',
          public: false,
        },
      }),
    ]);
    expect(target.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(false);
    expect(target.querySelector('.comment')).toBeNull();
    [...target.querySelectorAll('button')]
      .find((b) => b.textContent === "Delete Kim's note")!
      .click();
    await settle();
    expect(fetch).not.toHaveBeenCalled();
    expect(props.ondeleted).not.toHaveBeenCalled();
  });

  it('reports the public switch of a note the form did not open with', () => {
    const { target, props } = mountPanel([
      row({
        state: 'signed',
        note: {
          person: 'kim',
          comment: 'Hi',
          strokes: null,
          signed_at: '2026-10-27T10:00:00Z',
          public: true,
        },
      }),
    ]);
    expect(target.querySelector('svg')).toBeNull();
    target.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    expect(props.onpublic).toHaveBeenCalledWith('kim', false);
  });

  describe('under hostile input', () => {
    const HOSTILE = '<img src=x onerror="alert(1)"><script>alert(2)</script>"\'&amp;';
    const signed = (overrides: Partial<BuddyRow> = {}) =>
      row({
        state: 'signed',
        note: {
          person: 'kim',
          comment: HOSTILE,
          strokes: [
            [
              ['<x>', NaN],
              [1, 2],
            ],
            null,
            [[3, 4]],
          ] as unknown as number[][][],
          signed_at: '2026-10-27T10:00:00Z',
          public: true,
        },
        ...overrides,
      });

    it('writes names and comments as text and keeps odd strokes from breaking the row', () => {
      const { target } = mountPanel([signed({ name: HOSTILE })]);
      expect(target.querySelector('img[src="x"]')).toBeNull();
      expect(target.querySelector('script')).toBeNull();
      expect(target.querySelector('[onerror]')).toBeNull();
      expect(target.querySelector('.comment')!.textContent).toBe(`“${HOSTILE}”`);
      expect(target.querySelector('svg path')!.getAttribute('d')).toBe('M1 2 L1 2 M3 4 L3 4');
      expect(target.querySelector('svg')!.getAttribute('aria-label')).toBe(
        `Signature of ${HOSTILE}`,
      );
    });

    it('encodes a person id into the link to the person page', () => {
      const { target } = mountPanel([signed({ id: '../x?y=1#"><b>' })]);
      const href = target.querySelector('.who a')!.getAttribute('href')!;
      expect(href).toBe('/admin/people/..%2Fx%3Fy%3D1%23%22%3E%3Cb%3E');
      expect(target.querySelector('.who b')).toBeNull();
    });

    it('words a request whose dates are broken instead of throwing', () => {
      const request = {
        person: 'kim',
        state: 'open' as const,
        sent_at: 'not a date',
        expires_at: '2026-13-40T00:00:00Z',
        signed_at: null,
      };
      const { target } = mountPanel([row({ state: 'open', request })]);
      expect(texts(target)[0]).toBe('asked on not a date, expires on 2026-13-40T00:00:00Z');
    });
  });

  describe('when the server refuses', () => {
    const note = {
      person: 'kim',
      comment: 'Hi',
      strokes: null,
      signed_at: '2026-10-27T10:00:00Z',
      public: true,
    };
    beforeEach(() => {
      vi.spyOn(confirmModule, 'confirmDialog').mockResolvedValue(true);
    });
    afterEach(() => vi.restoreAllMocks());

    it('keeps the note and says so when the delete fails', async () => {
      const show = vi.spyOn(toast, 'show');
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response('{"detail":"locked"}', { status: 500 })),
      );
      const { target, props } = mountPanel([row({ state: 'signed', note })]);
      [...target.querySelectorAll('button')]
        .find((b) => b.textContent?.startsWith('Delete'))!
        .click();
      await settle();
      expect(props.ondeleted).not.toHaveBeenCalled();
      expect(show).toHaveBeenCalledWith({
        kind: 'error',
        message: 'Deleting the note failed: locked',
      });
      expect(
        [...target.querySelectorAll('button')].find((b) => b.textContent?.startsWith('Delete'))!
          .disabled,
      ).toBe(false);
    });

    it('sends the delete to the slug, not the person id', async () => {
      const fetch = vi.fn(async () => new Response(null, { status: 204 }));
      vi.stubGlobal('fetch', fetch);
      const { target, props } = mountPanel([
        row({ id: 'kim_de_boer', slug: 'kim', state: 'signed', note }),
      ]);
      [...target.querySelectorAll('button')]
        .find((b) => b.textContent?.startsWith('Delete'))!
        .click();
      await settle();
      expect(fetch).toHaveBeenCalledWith(
        '/api/v1/admin/dives/7/buddy-notes/kim',
        expect.objectContaining({ method: 'DELETE' }),
      );
      expect(props.ondeleted).toHaveBeenCalledWith('kim');
    });

    it('says the buddy signed meanwhile when a resend is skipped', async () => {
      const show = vi.spyOn(toast, 'show');
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            new Response(
              JSON.stringify({
                sent: [],
                skipped: [{ person: 'kim', reason: 'signed' }],
                sign_requests: [],
              }),
              { status: 200 },
            ),
        ),
      );
      const request = {
        person: 'kim',
        state: 'open' as const,
        sent_at: '2026-10-25T10:00:00Z',
        expires_at: '2026-11-01T10:00:00Z',
        signed_at: null,
      };
      const { target } = mountPanel([row({ state: 'open', request })]);
      [...target.querySelectorAll('button')]
        .find((b) => b.textContent?.startsWith('Resend'))!
        .click();
      await settle();
      expect(show).toHaveBeenCalledWith({
        kind: 'info',
        message: 'Nobody new to ask; Kim signed already',
      });
    });
  });
});

describe('BuddyNotesPanel asking', () => {
  const asked = (slug: string, name: string, overrides: Partial<BuddyRow> = {}) =>
    row({
      id: `${slug}_id`,
      slug,
      name,
      email: `${slug}@example.com`,
      state: 'open',
      request: {
        person: slug,
        state: 'open',
        sent_at: '2026-10-25T10:00:00Z',
        expires_at: '2099-11-01T10:00:00Z',
        signed_at: null,
      },
      ...overrides,
    });
  const signedRow = row({
    id: 'sam_id',
    slug: 'sam',
    name: 'Sam',
    state: 'signed',
    note: {
      person: 'sam',
      comment: 'Hi',
      strokes: null,
      signed_at: '2026-10-27T10:00:00Z',
      public: true,
    },
  });
  const find = (target: HTMLElement, text: string) =>
    [...target.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const notices = (target: HTMLElement) =>
    [...target.querySelectorAll('.notice')].map((p) => p.textContent?.replace(/\s+/g, ' ').trim());
  let show: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    show = vi.spyOn(toast, 'show');
  });
  afterEach(() => vi.restoreAllMocks());

  it('asks one buddy, keeping the focus in the row', async () => {
    const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
      answer({ sent: ['kim'], skipped: [], sign_requests: [] }),
    );
    vi.stubGlobal('fetch', fetch);
    const { target, props } = mountPanel([row({})]);
    const ask = find(target, 'Ask Kim to sign')!;
    ask.focus();
    ask.click();
    await settle();
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0][0]).toBe('/api/v1/admin/dives/7/sign-requests');
    expect(JSON.parse(fetch.mock.calls[0][1].body as string)).toEqual({
      people: ['kim'],
      resend: false,
    });
    expect(props.onrequests).toHaveBeenCalledWith([]);
    expect(show).toHaveBeenCalledWith({ kind: 'success', message: 'Sent to Kim' });
    expect(target.querySelector('li')!.contains(document.activeElement)).toBe(true);
  });

  it('offers no asking on a draft and says why', () => {
    const { target } = mountPanel([row({}), asked('alex', 'Alex'), asked('robin', 'Robin')], {
      draft: true,
    });
    expect(find(target, 'Ask Kim to sign')).toBeUndefined();
    expect(target.textContent).not.toContain('a new link');
    expect(notices(target)).toEqual([
      'This dive is saved as a draft. Publish it before you ask buddies to sign.',
    ]);
  });

  it('asks only buddies on the saved dive', () => {
    const { target } = mountPanel([row({})], { savedPeople: ['someone_else'] });
    expect(find(target, 'Ask Kim to sign')).toBeUndefined();
    expect(notices(target)).toEqual([
      'Save the dive before you ask Kim: only buddies on the saved dive can be asked.',
      'You took a buddy off this dive. Save it to make that final; until then a link they got keeps working.',
    ]);
  });

  it('sends everybody who was asked a new link in one request, after a confirmation', async () => {
    const confirm = vi.spyOn(confirmModule, 'confirmDialog').mockResolvedValue(true);
    const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
      answer({ sent: ['alex', 'robin'], skipped: [], sign_requests: [] }),
    );
    vi.stubGlobal('fetch', fetch);
    const { target } = mountPanel([
      row({}),
      asked('alex', 'Alex'),
      asked('robin', 'Robin', { state: 'expired' }),
      signedRow,
    ]);
    const all = find(target, 'Send 2 buddies a new link')!;
    all.focus();
    all.click();
    await settle();
    expect(confirm.mock.calls[0][0].title).toBe('Send Alex and Robin a new link?');
    expect(fetch).toHaveBeenCalledOnce();
    expect(JSON.parse(fetch.mock.calls[0][1].body as string)).toEqual({
      people: ['alex', 'robin'],
      resend: true,
    });
    expect(show).toHaveBeenCalledWith({
      kind: 'success',
      message: 'New link sent to Alex and Robin',
    });
    expect(document.activeElement).toBe(all);
  });

  it('leaves a buddy who is not on the saved dive out of the links', async () => {
    vi.spyOn(confirmModule, 'confirmDialog').mockResolvedValue(true);
    const fetch = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(async () =>
      answer({ sent: ['alex', 'robin'], skipped: [], sign_requests: [] }),
    );
    vi.stubGlobal('fetch', fetch);
    const { target } = mountPanel(
      [asked('alex', 'Alex'), asked('robin', 'Robin'), asked('kim', 'Kim')],
      { savedPeople: ['alex_id', 'robin_id'] },
    );
    expect(find(target, 'Copy link for Alex')).toBeDefined();
    expect(find(target, 'Copy link for Kim')).toBeUndefined();
    find(target, 'Send 2 buddies a new link')!.click();
    await settle();
    expect(JSON.parse(fetch.mock.calls[0][1].body as string).people).toEqual(['alex', 'robin']);
  });

  it.each([
    ['Resend to Alex', 'Resend to Alex'],
    ['Copy link for Alex', 'Copy link for Alex'],
    ['Withdraw the request to Alex', 'Withdraw the request to Alex'],
  ])('puts the focus on "%s" on an iPhone, which leaves it on the page frame', async (used, on) => {
    vi.spyOn(confirmModule, 'confirmDialog').mockResolvedValue(true);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        answer({
          sent: ['alex'],
          skipped: [],
          url: 'https://x/1',
          expires_at: '',
          sign_requests: [],
        }),
      ),
    );
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => {} },
    });
    const { target } = mountPanel([asked('alex', 'Alex')]);
    target.tabIndex = -1;
    target.focus();
    find(target, used)!.click();
    await settle();
    await settle();
    expect(document.activeElement).toBe(find(target, on));
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('leaves the focus where the owner went meanwhile', async () => {
    let done: (r: Response) => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise<Response>((resolve) => (done = resolve))),
    );
    const { target } = mountPanel([asked('alex', 'Alex')]);
    const field = document.body.appendChild(document.createElement('input'));
    find(target, 'Resend to Alex')!.click();
    field.focus();
    done(answer({ sent: ['alex'], skipped: [], sign_requests: [] }));
    await settle();
    expect(document.activeElement).toBe(field);
    field.remove();
  });

  it('gives the focus back without scrolling the page', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => answer({ sent: ['alex'], skipped: [], sign_requests: [] })),
    );
    const { target } = mountPanel([asked('alex', 'Alex')]);
    const resend = find(target, 'Resend to Alex')!;
    const focus = vi.spyOn(resend, 'focus');
    resend.click();
    await settle();
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
  });

  it('sends nothing when the confirmation is cancelled', async () => {
    vi.spyOn(confirmModule, 'confirmDialog').mockResolvedValue(false);
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const { target } = mountPanel([asked('alex', 'Alex'), asked('robin', 'Robin')]);
    find(target, 'Send 2 buddies a new link')!.click();
    await settle();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('has no button for all with one buddy left, or for one without an address', () => {
    const { target } = mountPanel([
      asked('alex', 'Alex'),
      asked('robin', 'Robin', { email: null }),
      signedRow,
    ]);
    expect(target.textContent).not.toContain('a new link');
    expect(find(target, 'Resend to Robin')!.disabled).toBe(true);
    expect(target.querySelector('.address')!.textContent).toBe('address of robin');
  });

  it('tells who got a mail when some could not be sent', async () => {
    vi.spyOn(confirmModule, 'confirmDialog').mockResolvedValue(true);
    const rows = [asked('alex', 'Alex'), asked('robin', 'Robin')];
    const after = [
      { ...rows[0].request!, sent_at: '2026-10-28T10:00:00Z' },
      { ...rows[1].request! },
    ];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) =>
        init.method === 'POST'
          ? answer({ detail: 'Mail to Robin could not be sent; sent to alex' }, 502)
          : answer({ sign_requests: after }),
      ),
    );
    const { target, props } = mountPanel(rows);
    find(target, 'Send 2 buddies a new link')!.click();
    await settle();
    expect(props.onrequests).toHaveBeenCalledWith(after);
    expect(show).toHaveBeenCalledWith({
      kind: 'error',
      message:
        'The mail to Robin could not be sent; the earlier link stays as it was; Alex got a mail',
    });
  });

  it('warns that a mail may be out when the server does not answer', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Load failed');
      }),
    );
    const { target } = mountPanel([row({})]);
    find(target, 'Ask Kim to sign')!.click();
    await settle();
    expect(show).toHaveBeenCalledWith({
      kind: 'error',
      message:
        'Asking: no answer from the server. A mail may have been sent, so look at the dates before you try again.',
    });
    expect(find(target, 'Ask Kim to sign')!.disabled).toBe(false);
  });

  describe('open at the start', () => {
    const details = (target: HTMLElement) => target.querySelector('details')!;
    const toggle = async (target: HTMLElement, open: boolean) => {
      details(target).open = open;
      details(target).dispatchEvent(new Event('toggle'));
      await settle();
    };

    it('tells how it stands in the heading', () => {
      const { target } = mountPanel([asked('alex', 'Alex'), signedRow], { open: false });
      expect(target.querySelector('summary')!.textContent?.replace(/\s+/g, ' ')).toContain(
        '1 of 2 signed',
      );
    });

    it('opens while a request waits for an answer, also when it was remembered closed', () => {
      localStorage.setItem('dl-disclosure:dive-form-buddy-notes', '0');
      const { target } = mountPanel([asked('alex', 'Alex')], { open: false });
      expect(details(target).open).toBe(true);
    });

    it('stays closed on this dive once closed, and opens on another', async () => {
      const first = mountPanel([asked('alex', 'Alex')], { open: false });
      await toggle(first.target, false);
      expect(localStorage.getItem('dl-disclosure:dive-form-buddy-notes')).toBeNull();
      first.destroy();
      const again = mountPanel([asked('alex', 'Alex')], { open: false });
      expect(details(again.target).open).toBe(false);
      again.destroy();
      const other = mountPanel([asked('alex', 'Alex')], { open: false, number: 8 });
      expect(details(other.target).open).toBe(true);
    });

    it('opens for a first request, also when it was closed before anyone was asked', async () => {
      const first = mountPanel([row({})]);
      await toggle(first.target, false);
      first.destroy();
      const again = mountPanel([asked('kim', 'Kim')], { open: false });
      expect(details(again.target).open).toBe(true);
    });

    it('keeps the remembered state when nobody has to answer', async () => {
      const first = mountPanel([signedRow], { open: false });
      expect(details(first.target).open).toBe(false);
      await toggle(first.target, true);
      expect(localStorage.getItem('dl-disclosure:dive-form-buddy-notes')).toBe('1');
      first.destroy();
      const again = mountPanel([row({})], { open: false });
      expect(details(again.target).open).toBe(true);
    });
  });
});

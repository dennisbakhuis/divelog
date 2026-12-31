import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  adminApi,
  adminJson,
  adminUpload,
  adminUploadMany,
  AdminApiError,
  configureAdminClient,
  fieldPath,
  parseFieldErrors,
} from './client.js';

function response(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

describe('admin client', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('sends JSON bodies with credentials', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(201, { id: '1' }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await adminJson<{ id: string }>('/admin/dives', 'POST', { number: 1 });
    expect(result).toEqual({ id: '1' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/admin/dives');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('same-origin');
    expect(init.body).toBe('{"number":1}');
  });

  it('gives up on a server that does not answer, only when asked to', async () => {
    const fetchMock = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init.signal?.addEventListener('abort', () => reject(init.signal!.reason as Error));
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await expect(adminJson('/x', 'PUT', {}, 5)).rejects.toMatchObject({ name: 'TimeoutError' });
    void adminJson('/x', 'PUT', {});
    expect(fetchMock.mock.calls[1]![1].signal).toBeUndefined();
  });

  it('handles 204 and string errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    expect(await adminJson('/x', 'DELETE')).toBeUndefined();

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(409, { detail: 'exists' })));
    await expect(adminJson('/x')).rejects.toMatchObject({ status: 409, message: 'exists' });
  });

  it('flattens pydantic validation errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          response(422, { detail: [{ loc: ['body', 'max_depth_m'], msg: 'too deep' }] }),
        ),
    );
    const err = await adminJson('/x').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AdminApiError);
    expect((err as AdminApiError).message).toBe('max_depth_m: too deep');
    expect((err as AdminApiError).fieldErrors).toEqual({ max_depth_m: 'too deep' });
  });

  it('keys field errors by their dotted path, first message per field', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        response(422, {
          detail: [
            { loc: ['body', 'tanks', 0, 'o2_pct'], msg: 'at most 100' },
            { loc: ['body', 'tanks', 0, 'o2_pct'], msg: 'second message' },
            { loc: ['query', 'limit'], msg: 'too large' },
            { loc: ['body'], msg: 'whole body' },
          ],
        }),
      ),
    );
    const err = (await adminJson('/x').catch((e: unknown) => e)) as AdminApiError;
    expect(err.message).toBe(
      'tanks.0.o2_pct: at most 100; tanks.0.o2_pct: second message; limit: too large; : whole body',
    );
    expect(err.fieldErrors).toEqual({
      'tanks.0.o2_pct': 'at most 100',
      limit: 'too large',
      body: 'whole body',
    });
  });

  it('has no field errors for other failures', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(409, { detail: 'exists' })));
    const err = (await adminJson('/x').catch((e: unknown) => e)) as AdminApiError;
    expect(err.fieldErrors).toEqual({});
    expect(new AdminApiError(500, 'boom').fieldErrors).toEqual({});
  });

  it('says in plain words what is wrong with a value and what to do', () => {
    const say = (type: string, field: string, ctx?: Record<string, unknown>) =>
      parseFieldErrors([{ loc: ['body', field], msg: 'Input should be a raw one', type, ctx }])[
        field
      ];
    const whole = 'Enter a whole number';
    expect(say('int_from_float', 'o2_pct')).toBe(
      `${whole}; a measured value goes in Measured O₂ %`,
    );
    expect(say('int_parsing', 'he_pct')).toBe(whole);
    expect(say('int_from_float', 'sort')).toBe(whole);
    for (const type of ['int_type', 'float_type', 'float_parsing', 'finite_number'])
      expect(say(type, 'max_depth_m')).toBe('Enter a number');
    expect(say('greater_than_equal', 'rating', { ge: 1 })).toBe('Enter 1 or more');
    expect(say('less_than_equal', 'o2_pct', { le: 100 })).toBe('Enter 100 or less');
    expect(say('greater_than', 'volume_l', { gt: 0 })).toBe('Enter more than 0');
    expect(say('less_than', 'x', { lt: 9 })).toBe('Enter less than 9');
    const date = 'Enter a date as year-month-day, such as 2026-05-31';
    for (const type of [
      'date_type',
      'date_parsing',
      'date_from_datetime_parsing',
      'date_from_datetime_inexact',
    ])
      expect(say(type, 'start_date')).toBe(date);
    expect(say('string_pattern_mismatch', 'time_in')).toBe(
      'Enter a time as hours and minutes, such as 09:30',
    );
    expect(say('string_pattern_mismatch', 'slug')).toBe(
      'This is not written the way this field expects',
    );
    expect(say('missing', 'name')).toBe('Fill in this field');
    expect(say('string_too_short', 'name')).toBe('Fill in this field');
    expect(say('string_too_long', 'title', { max_length: 200 })).toBe(
      'Shorten this to at most 200 characters',
    );
    expect(say('too_long', 'tanks', { max_length: 8 })).toBe('Keep at most 8 entries');
    expect(say('literal_error', 'visibility')).toBe('Input should be a raw one');
  });

  it('drops the prefix of a sentence the server wrote itself', () => {
    const detail = [{ loc: ['body'], type: 'value_error', msg: 'Value error, two maps' }];
    expect(parseFieldErrors(detail)).toEqual({ body: 'Two maps' });
  });

  it('puts the plain words in the message of the whole answer too', async () => {
    const detail = [
      { loc: ['body', 'tanks', 0, 'he_pct'], type: 'int_parsing', msg: 'Input should be raw' },
    ];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(422, { detail })));
    await expect(adminJson('/x')).rejects.toMatchObject({
      message: 'tanks.0.he_pct: Enter a whole number',
    });
  });

  it('parses field paths and ignores malformed details', () => {
    expect(fieldPath(['body', 'site', 'lat'])).toBe('site.lat');
    expect(fieldPath(['name'])).toBe('name');
    expect(fieldPath([])).toBe('');
    expect(parseFieldErrors('nope')).toEqual({});
    expect(parseFieldErrors([{ msg: 'no loc' }, { loc: ['body', 'x'] }, null])).toEqual({});
  });

  it('falls back to status text when the error body is not JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('x', { status: 500, statusText: 'Server Error' })),
    );
    await expect(adminJson('/x')).rejects.toMatchObject({ message: 'Server Error' });
  });

  it('passes on why a file is too large, and says so itself when nobody else does', async () => {
    const file = new File(['data'], 'photo.jpg', { type: 'image/jpeg' });
    const said = 'This file is over 20 MB, the most the log takes.';
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response(413, { detail: said })));
    await expect(adminUpload('/x', file)).rejects.toMatchObject({ message: said });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>', { status: 413 })));
    await expect(adminUpload('/x', file)).rejects.toMatchObject({
      message: 'The file is too large to upload.',
    });
  });

  it('uploads multipart with query fields', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(response(201, { id: 'a' })));
    vi.stubGlobal('fetch', fetchMock);
    const file = new File(['data'], 'photo.jpg', { type: 'image/jpeg' });
    await adminUpload('/admin/dives/1/attachments', file, { kind: 'scan' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/admin/dives/1/attachments?kind=scan');
    expect(init.body).toBeInstanceOf(FormData);
    expect((init.body as FormData).get('file')).toBeInstanceOf(File);
    await adminUpload('/plain', file);
    expect((fetchMock.mock.calls[1] as [string])[0]).toBe('/api/v1/plain');
  });

  it('uploads several files under one field', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(response(200, {})));
    vi.stubGlobal('fetch', fetchMock);
    const files = [new File(['a'], 'a.xml'), new File(['b'], 'b.xml')];
    await adminUploadMany('/admin/import/shearwater', files, { dry_run: 'true' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/v1/admin/import/shearwater?dry_run=true');
    const names = (init.body as FormData).getAll('files').map((f) => (f as File).name);
    expect(names).toEqual(['a.xml', 'b.xml']);
    await adminUploadMany('/x', files, {}, 'file');
    expect((fetchMock.mock.calls[1] as [string])[0]).toBe('/api/v1/x');
    expect(
      ((fetchMock.mock.calls[1] as [string, RequestInit])[1].body as FormData).getAll('file'),
    ).toHaveLength(2);
  });
});

describe('admin client base', () => {
  afterEach(() => {
    configureAdminClient('/api/v1');
    vi.unstubAllGlobals();
  });

  it('builds owner API paths', () => {
    expect(adminApi('dives')).toBe('/admin/dives');
    expect(adminApi('dives', 650, 'attachments')).toBe('/admin/dives/650/attachments');
  });

  it('sends requests to the configured API base', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(response(200, {})));
    vi.stubGlobal('fetch', fetchMock);
    configureAdminClient('https://api.example.org/v2/');
    await adminJson(adminApi('sites'));
    await adminUpload(adminApi('sites', 'x', 'attachments'), new File(['a'], 'a.jpg'));
    expect((fetchMock.mock.calls[0] as [string])[0]).toBe('https://api.example.org/v2/admin/sites');
    expect((fetchMock.mock.calls[1] as [string])[0]).toBe(
      'https://api.example.org/v2/admin/sites/x/attachments',
    );
  });
});

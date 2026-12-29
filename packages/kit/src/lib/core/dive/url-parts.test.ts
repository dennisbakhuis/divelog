import { describe, expect, it, vi } from 'vitest';
import { apiPath, createUrls, DEFAULT_CONFIG, pathPart } from './config.js';
import { adminApi } from '#lib/core/admin/client.js';
import { sectionOf } from '#lib/core/admin/dive-input.js';
import { publicRoutes, type PublicPageData } from '../../routes/public.js';
import { matchRoute } from '../../routes/table.js';
import { fakeDivelog, fakeEvent } from '#lib/testing/fake.js';

const resolved = (path: string) => new URL(`http://backend/api/v1${path}`).pathname;

describe('slugs and ids in addresses', () => {
  it.each(['.', '..', '../dives/650', '..\\dives\\650', 'a?b#c', '%2e%2e'])(
    'keeps %j one part of the owner API path',
    (id) => {
      const path = adminApi('attachments', id);
      expect(resolved(path)).toBe(`/api/v1${path}`);
      expect(path.split('/')).toHaveLength(4);
    },
  );

  it('encodes once, and leaves ordinary ids as they are', () => {
    expect(adminApi('dives', 650)).toBe('/admin/dives/650');
    expect(apiPath('dive', 'sites', 'a b')).toBe('/dive/sites/a%20b');
    expect(pathPart('x.y')).toBe('x.y');
    expect(() => pathPart('\ud800')).not.toThrow();
  });

  it('encodes them in page links', () => {
    const urls = createUrls(DEFAULT_CONFIG);
    for (const href of [
      urls.site('..\\x'),
      urls.region('a?b'),
      urls.trip('a#b'),
      urls.person('a b'),
      urls.og('site', 'a?b'),
      urls.admin.site('..'),
      urls.admin.region('..\\dives'),
      urls.admin.person('a?b'),
      urls.admin.trip('a?b'),
      urls.admin.siteMaps('a?b'),
    ]) {
      expect(href).not.toMatch(/[\\?# ]/);
      expect(new URL(`http://site${href}`).pathname).toBe(href);
    }
  });

  it.each(['sites', 'regions', 'trips', 'people'])(
    'sends a name under %s to the backend as one part',
    async (section) => {
      const divelog = fakeDivelog();
      const api = vi.fn(async (_event: unknown, path: string) => {
        throw new Error(path);
      });
      divelog.apiOrError = api as unknown as typeof divelog.apiOrError;
      const match = matchRoute(publicRoutes, `${section}/..\\..\\media\\x.json`)!;
      const load = match.route.load as (...args: unknown[]) => Promise<PublicPageData>;
      await load(divelog, match.params, fakeEvent()).catch(() => {});
      expect(api.mock.calls[0][1]).toBe(`/api/v1/dive/${section}/..%5C..%5Cmedia%5Cx.json`);
    },
  );
});

describe('the sections of the dive editor', () => {
  it('keeps only fields visitors never see under "private"', () => {
    expect(sectionOf('guide')).toBe('essentials');
    expect(sectionOf('computer')).toBe('gas');
    expect(sectionOf('operator')).toBe('private');
  });
});

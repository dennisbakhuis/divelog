import { expect, test } from '@playwright/test';

test('the server gets the address the app sees, not the one a visitor claims', async ({
  request,
}) => {
  const answer = await request.get('/api/v1/_e2e/headers', {
    headers: { 'x-forwarded-for': '203.0.113.7', forwarded: 'for=203.0.113.7' },
  });
  const headers = (await answer.json()) as Record<string, string>;
  expect(headers['x-forwarded-for']).toMatch(/^(::1|(::ffff:)?127\.0\.0\.1)$/);
  expect(headers).not.toHaveProperty('forwarded');
});

test('a page cannot be framed', async ({ request }) => {
  for (const path of ['/', '/dive', '/admin/login']) {
    const answer = await request.get(path);
    expect(answer.headers()['x-frame-options'], path).toBe('DENY');
  }
});

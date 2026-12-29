import { sequence, type Handle } from '@sveltejs/kit/hooks';
import { handleDivelog } from '@divelog/kit/server';
import { divelog } from '#lib/divelog.server.ts';
import { proxyBackend } from '#lib/proxy.server.ts';

/** No page may stand in a frame of another site, where its buttons could be pressed unseen. */
const refuseFrames: Handle = async ({ event, resolve }) => {
  const response = await resolve(event);
  if ((response.headers.get('content-type') ?? '').includes('text/html')) {
    response.headers.set('X-Frame-Options', 'DENY');
  }
  return response;
};

export const handle = sequence(
  refuseFrames,
  proxyBackend(divelog),
  handleDivelog(divelog, { skip: (pathname) => pathname === '/health' }),
);

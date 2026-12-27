import { sequence } from '@sveltejs/kit/hooks';
import { handleDivelog } from '@divelog/kit/server';
import { divelog } from '#lib/divelog.server.ts';
import { proxyBackend } from '#lib/proxy.server.ts';

export const handle = sequence(
  proxyBackend(divelog),
  handleDivelog(divelog, { skip: (pathname) => pathname === '/health' }),
);

import { redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';

/**
 * The dive log's server hook: resolves the signed-in owner from the session
 * cookie, gates the editor behind the login page, keeps the editor out of
 * search engines and the owner's pages out of shared caches. The backend renews
 * the cookie of a session in use on its answer to this hook, so it is passed on.
 */
import type { Divelog } from './divelog.js';

export type HandleDivelogOptions = {
  /** Paths that skip owner resolution entirely, such as a healthcheck. */
  skip?: (pathname: string) => boolean;
};

async function resolveOwner(
  divelog: Divelog,
  cookie: string | null,
  fetchFn: typeof fetch,
): Promise<{ owner: string | null; renewed: string[] }> {
  if (!cookie) return { owner: null, renewed: [] };
  const renewed: string[] = [];
  const readCookies: typeof fetch = async (input, init) => {
    const response = await fetchFn(input, init);
    renewed.push(...response.headers.getSetCookie());
    return response;
  };
  try {
    const me = await divelog.api<{ email: string }>(readCookies, divelog.urls.api('/auth/me'), {
      cookie,
    });
    return { owner: me.email, renewed };
  } catch {
    return { owner: null, renewed: [] };
  }
}

export function handleDivelog(divelog: Divelog, options: HandleDivelogOptions = {}): Handle {
  const { urls } = divelog;
  const login = urls.admin.login();

  return async ({ event, resolve }) => {
    const { pathname } = event.url;
    if (options.skip?.(pathname)) return resolve(event);

    // Any page may show the owner's private view, so the cookie is resolved
    // everywhere; a request without one costs nothing.
    const { owner, renewed } = await resolveOwner(
      divelog,
      event.request.headers.get('cookie'),
      event.fetch,
    );
    event.locals.owner = owner;
    const isAdmin = pathname.startsWith(urls.admin.base);
    if (isAdmin) {
      const isLogin = pathname === login || pathname === `${login}/`;
      if (!event.locals.owner && !isLogin) redirect(303, urls.admin.login(pathname));
      // "Sign out" comes here first and ends the session once the page before it is left.
      const leaving = event.url.searchParams.has('out');
      if (event.locals.owner && isLogin && !leaving) redirect(303, urls.admin.root());
    }

    const response = await resolve(event);
    const isHtml = (response.headers.get('content-type') ?? '').includes('text/html');
    // Only on answers no shared cache keeps: pages and their data, never an image or a feed.
    if (isHtml || event.isDataRequest)
      for (const cookie of renewed) response.headers.append('set-cookie', cookie);
    if (isHtml) {
      if (isAdmin) response.headers.set('X-Robots-Tag', 'noindex, nofollow');
      if (event.locals.owner) response.headers.set('Cache-Control', 'private, no-store');
    }
    return response;
  };
}

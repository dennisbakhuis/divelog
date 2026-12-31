/**
 * Page meta for the dive log: static meta of its index pages and the
 * generated Open Graph card for dive and site pages.
 */
import { escapeRegExp, type DivelogUrls } from '#lib/core/dive/config.js';

export type PageMeta = {
  title: string;
  description: string;
  /** Site-relative or absolute Open Graph image; defaults per route in `ogImageFor`. */
  image?: string;
};

/** Static meta for the dive log's index pages, keyed by their paths. */
export function diveMetaFor(diveUrls: DivelogUrls, name: string): Record<string, PageMeta> {
  return {
    [diveUrls.log()]: {
      title: `Dive log — ${name}`,
      description: 'All dives with statistics, a map of the dive sites and the gear.',
    },
    [diveUrls.gear()]: {
      title: `Dive gear — ${name}`,
      description: 'Gear setups and the items they are made of.',
    },
    [diveUrls.sites()]: {
      title: `Dive sites — ${name}`,
      description: 'Dive sites by country, with maps.',
    },
    [diveUrls.trips()]: {
      title: `Dive trips — ${name}`,
      description: 'Dive trips abroad, with a map of the sites and the dives day by day.',
    },
  };
}

/**
 * The site-relative Open Graph card for a dive or site page path, or null
 * for any other path.
 */
export function diveOgImageFor(diveUrls: DivelogUrls, pathname: string): string | null {
  const base = escapeRegExp(diveUrls.base);
  const dive = new RegExp(`^${base}\\/(\\d+)\\/?$`).exec(pathname);
  if (dive) return diveUrls.og('dive', dive[1]);
  const site = new RegExp(`^${base}\\/sites\\/([a-z0-9-]+)\\/?$`).exec(pathname);
  if (site) return diveUrls.og('site', site[1]);
  return null;
}

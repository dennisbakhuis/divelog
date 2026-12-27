import { defineEnvVars } from '@sveltejs/kit/env';

/* All optional and read when the server starts, so one image serves every deployment. */
const optional = { schema: (value: string | undefined) => value };

export const variables = defineEnvVars({
  DIVELOG_BACKEND_URL: optional,
  DIVELOG_SITE_NAME: optional,
  DIVELOG_OWNER_NAME: optional,
  DIVELOG_SITE_URL: optional,
  DIVELOG_TITLE_SUFFIX: optional,
});

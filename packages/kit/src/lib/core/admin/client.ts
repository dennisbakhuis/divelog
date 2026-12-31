/**
 * Browser-side client for the owner API. Relative URLs: the Vite dev server
 * (dev) or Caddy (prod) proxies /api/* to the backend on the same origin,
 * so the session cookie rides along without any CORS.
 */
import { apiPath, DEFAULT_CONFIG } from '#lib/core/dive/config.js';

let apiBase = DEFAULT_CONFIG.apiBase;

/** Point the client at the API base of the mounted dive log. */
export function configureAdminClient(base: string): void {
  apiBase = base.replace(/\/+$/, '');
}

/** One entry of a FastAPI/Pydantic 422 `detail` list. */
interface ValidationDetail {
  loc?: (string | number)[];
  msg?: string;
  type?: string;
  ctx?: Record<string, unknown>;
}

/** What to do about a number with a fraction, or text, in a field that takes whole numbers. */
export function wholeNumberMessage(path: string): string {
  return /(^|\.)o2_pct$/.test(path)
    ? 'Enter a whole number; a measured value goes in Measured O₂ %'
    : 'Enter a whole number';
}

/** What to do about a number outside its limits. */
export function limitMessage(limit: 'ge' | 'le' | 'gt' | 'lt', value: unknown): string {
  const words = {
    ge: `${value} or more`,
    le: `${value} or less`,
    gt: `more than ${value}`,
    lt: `less than ${value}`,
  };
  return `Enter ${words[limit]}`;
}

const DATE_MESSAGE = 'Enter a date as year-month-day, such as 2026-05-31';

/**
 * A validation error in words the owner can act on. The server's own sentences stay as they
 * are, and so does any type not listed here.
 */
function plainMessage({ type = '', ctx = {}, msg = '' }: ValidationDetail, path: string): string {
  switch (type) {
    case 'int_from_float':
    case 'int_parsing':
      return wholeNumberMessage(path);
    case 'int_type':
    case 'float_type':
    case 'float_parsing':
    case 'finite_number':
      return 'Enter a number';
    case 'greater_than_equal':
      return limitMessage('ge', ctx.ge);
    case 'less_than_equal':
      return limitMessage('le', ctx.le);
    case 'greater_than':
      return limitMessage('gt', ctx.gt);
    case 'less_than':
      return limitMessage('lt', ctx.lt);
    case 'date_type':
    case 'date_parsing':
    case 'date_from_datetime_parsing':
    case 'date_from_datetime_inexact':
      return DATE_MESSAGE;
    case 'string_pattern_mismatch':
      return /(^|\.)time_(in|out)$/.test(path)
        ? 'Enter a time as hours and minutes, such as 09:30'
        : 'This is not written the way this field expects';
    case 'missing':
    case 'string_too_short':
      return 'Fill in this field';
    case 'string_too_long':
      return `Shorten this to at most ${ctx.max_length} characters`;
    case 'too_long':
      return `Keep at most ${ctx.max_length} entries`;
    case 'value_error': {
      const own = msg.replace(/^Value error, /, '');
      return own.charAt(0).toUpperCase() + own.slice(1);
    }
    default:
      return msg;
  }
}

const LOC_ROOTS = new Set(['body', 'query', 'path', 'header', 'cookie']);

/**
 * The field a validation error belongs to, as a dotted path without the
 * request part: `['body', 'tanks', 0, 'o2_pct']` → `tanks.0.o2_pct`.
 */
export function fieldPath(loc: readonly (string | number)[]): string {
  const parts = loc.length > 1 && LOC_ROOTS.has(String(loc[0])) ? loc.slice(1) : loc;
  return parts.map(String).join('.');
}

/** Field errors keyed by `fieldPath`, in plain words; the first message per field wins. */
export function parseFieldErrors(detail: unknown): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!Array.isArray(detail)) return errors;
  for (const d of detail as ValidationDetail[]) {
    const path = fieldPath(d?.loc ?? []);
    if (path && d?.msg && !(path in errors)) errors[path] = plainMessage(d, path);
  }
  return errors;
}

export class AdminApiError extends Error {
  /** Per-field messages of a 422, keyed by dotted field path (`max_depth_m`, `tanks.0.o2_pct`). */
  public fieldErrors: Record<string, string>;

  constructor(
    public status: number,
    message: string,
    fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.fieldErrors = fieldErrors;
  }
}

/** A 413 without a message of the server comes from a proxy in front of it. */
const TOO_LARGE = 'The file is too large to upload.';

async function handle<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let detail = response.status === 413 ? TOO_LARGE : response.statusText;
    let fieldErrors: Record<string, string> = {};
    try {
      const body = (await response.json()) as { detail?: unknown };
      if (typeof body.detail === 'string') detail = body.detail;
      else if (Array.isArray(body.detail)) {
        detail = (body.detail as ValidationDetail[])
          .map((d) => {
            const path = (d.loc ?? []).slice(1).join('.');
            return `${path}: ${plainMessage(d, path)}`;
          })
          .join('; ');
        fieldErrors = parseFieldErrors(body.detail);
      }
    } catch {
      // keep the text for the status
    }
    throw new AdminApiError(response.status, detail, fieldErrors);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

/** A path under the owner API from raw parts, encoded here: `adminApi('dives', 650)`. */
export function adminApi(...segments: (string | number)[]): string {
  return apiPath('admin', ...segments);
}

/** How long a save may stay without an answer: Safari itself waits minutes. */
export const SAVE_TIMEOUT_MS = 30_000;

/** `timeout` (ms) gives up on a server that does not answer, with a `TimeoutError`. */
export async function adminJson<T>(
  path: string,
  method = 'GET',
  body?: unknown,
  timeout?: number,
): Promise<T> {
  const response = await fetch(`${apiBase}${path}`, {
    method,
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
    signal: timeout === undefined ? undefined : AbortSignal.timeout(timeout),
  });
  return handle<T>(response);
}

export async function adminUpload<T>(
  path: string,
  file: File,
  fields: Record<string, string> = {},
): Promise<T> {
  const form = new FormData();
  form.set('file', file, file.name);
  const query = new URLSearchParams(fields).toString();
  const response = await fetch(`${apiBase}${path}${query ? `?${query}` : ''}`, {
    method: 'POST',
    body: form,
    credentials: 'same-origin',
  });
  return handle<T>(response);
}

/** Several files in one multipart request under one field name (`files` by default). */
export async function adminUploadMany<T>(
  path: string,
  files: readonly File[],
  fields: Record<string, string> = {},
  fieldName = 'files',
): Promise<T> {
  const form = new FormData();
  for (const file of files) form.append(fieldName, file, file.name);
  const query = new URLSearchParams(fields).toString();
  const response = await fetch(`${apiBase}${path}${query ? `?${query}` : ''}`, {
    method: 'POST',
    body: form,
    credentials: 'same-origin',
  });
  return handle<T>(response);
}

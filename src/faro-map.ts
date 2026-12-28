import { clip } from './strings.js';

export type FaroFailureKind = 'network' | 'rate_limit' | 'validation' | 'server' | 'turnstile';

export type FetchFailureMapping = { kind: 'network'; status: 0 };

const UUID_SEGMENT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HEX_ID = /^[0-9a-f]{16,}$/i;
const ALL_DIGITS = /^\d+$/;
const BASE64URL_ISH = /^[A-Za-z0-9_-]{20,}={0,2}$/;
/** Dots are allowed only here: `example.v1.UserService` is a route name. */
const JWT = /^eyJ[\w-]*\.[\w-]+\.[\w-]*$/;
const PLACEHOLDER = /^(:[A-Za-z_][A-Za-z0-9_]*|\{[A-Za-z_][A-Za-z0-9_]*\})$/;
const ENCODED_AT = /%(?:25)*40/i;
const PATH_PARAMS = /(?:;|%(?:25)*3b).*$/i;
const ENDPOINT_MAX = 100;

function errorName(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'name' in error) {
    const name = (error as { name?: unknown }).name;
    return typeof name === 'string' ? name : '';
  }
  return '';
}

function isTimeoutError(error: unknown): boolean {
  if (errorName(error) === 'TimeoutError') {
    return true;
  }
  if (typeof error === 'object' && error !== null && 'cause' in error) {
    return errorName((error as { cause?: unknown }).cause) === 'TimeoutError';
  }
  return false;
}

function isAbortError(error: unknown): boolean {
  return errorName(error) === 'AbortError';
}

export function mapStatusToKind(status: number, code?: string): FaroFailureKind {
  if (status === 0) {
    return 'network';
  }
  if (status === 429) {
    return 'rate_limit';
  }
  // User-input only (400/413/422). 401/404/415 and 403 origin_not_allowed stay
  // `server` so they alert.
  if (status === 400 || status === 413 || status === 422) {
    return 'validation';
  }
  if (status === 403 && code === 'turnstile_failed') {
    return 'turnstile';
  }
  return 'server';
}

export function mapFetchErrorToFailure(
  error: unknown,
  options?: { timedOut?: boolean },
): FetchFailureMapping | null {
  if (options?.timedOut === true || isTimeoutError(error)) {
    return { kind: 'network', status: 0 };
  }
  if (isAbortError(error)) {
    return null;
  }
  return { kind: 'network', status: 0 };
}

function containsAt(segment: string): boolean {
  return segment.includes('@') || ENCODED_AT.test(segment);
}

function looksLikeId(segment: string): boolean {
  let decoded = segment;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    decoded = segment;
  }
  if (decoded.includes('@')) {
    return true;
  }
  if (
    ALL_DIGITS.test(decoded) ||
    UUID_SEGMENT.test(decoded) ||
    HEX_ID.test(decoded) ||
    JWT.test(decoded)
  ) {
    return true;
  }
  if (BASE64URL_ISH.test(decoded)) {
    const hasDigit = /\d/.test(decoded);
    const hasUnderscore = decoded.includes('_');
    const hasMixedCase = /[A-Z]/.test(decoded) && /[a-z]/.test(decoded);
    return hasDigit || hasUnderscore || hasMixedCase;
  }
  return false;
}

function pathnameOf(endpoint: string): string | undefined {
  const trimmed = endpoint.trim();
  if (!trimmed) {
    return undefined;
  }
  if (/^[a-zA-Z][a-zA-Z+\-.]*:/.test(trimmed) || trimmed.startsWith('//')) {
    const absolute = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
    const url = new URL(absolute);
    return url.pathname;
  }
  const withoutHash = trimmed.split('#')[0] ?? '';
  const withoutQuery = withoutHash.split('?')[0] ?? '';
  return withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
}

export function sanitiseEndpointTemplate(endpoint: string): string {
  try {
    if (typeof endpoint !== 'string') {
      return '/';
    }
    const path = pathnameOf(endpoint);
    if (path === undefined) {
      return '/';
    }
    const sanitised = path
      .split('/')
      .map((rawSegment, index) => {
        if (containsAt(rawSegment)) {
          return ':id';
        }
        const segment = rawSegment.replace(PATH_PARAMS, '');
        if (index === 0 && segment === '') {
          return '';
        }
        if (!segment) {
          return segment;
        }
        if (PLACEHOLDER.test(segment) || segment.startsWith(':') || /^\{\w+\}$/.test(segment)) {
          return segment;
        }
        return looksLikeId(segment) ? ':id' : segment;
      })
      .join('/');
    const clipped = clip(sanitised === '' ? '/' : sanitised, ENDPOINT_MAX);
    return clipped ?? '/';
  } catch {
    return '/';
  }
}

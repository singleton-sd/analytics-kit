import { PII_QUERY_PARAM_STRIP_LIST, REFERRER_MAX } from './constants.js';
import { clip } from './strings.js';

function normaliseKey(key: string): string {
  return key
    .toLowerCase()
    .replace(/\[\d*\]$/, '')
    .replace(/[^a-z0-9]/g, '');
}

const STRIP_KEYS = new Set(PII_QUERY_PARAM_STRIP_LIST.map(normaliseKey));

function decodedValueContainsAt(value: string): boolean {
  try {
    return decodeURIComponent(value).includes('@');
  } catch {
    return value.includes('@');
  }
}

function dropPiiSearchParams(url: URL): void {
  const drop = new Set<string>();
  for (const [key, value] of url.searchParams) {
    if (STRIP_KEYS.has(normaliseKey(key)) || decodedValueContainsAt(value)) {
      drop.add(key);
    }
  }
  for (const key of drop) {
    url.searchParams.delete(key);
  }
}

function isHttpOrHttps(url: URL): boolean {
  return url.protocol === 'http:' || url.protocol === 'https:';
}

/** `URL.canParse` is missing in older browsers. */
function parseAbsolute(href: string): URL | undefined {
  try {
    return new URL(href);
  } catch {
    return undefined;
  }
}

export function stripPiiQueryParams(href: string): string {
  if (!href) {
    return href;
  }
  try {
    const absolute = parseAbsolute(href);
    const url = absolute ?? new URL(href, 'https://ssd.invalid');
    url.password = '';
    url.username = '';
    url.hash = '';
    dropPiiSearchParams(url);
    if (absolute) {
      return url.toString();
    }
    return `${url.pathname}${url.search}`;
  } catch {
    // Not a URL at all: keep only what comes before the query, without userinfo.
    return href.replace(/[?#].*$/s, '').replace(/^([a-z][a-z\d+.-]*:)?\/\/[^/\\]*@/i, '$1//');
  }
}

export function sanitiseLandingPage(href: string): string | undefined {
  const trimmed = href.trim();
  if (!trimmed) {
    return undefined;
  }
  try {
    const url = new URL(trimmed);
    if (!isHttpOrHttps(url)) {
      return undefined;
    }
    url.password = '';
    url.username = '';
    url.hash = '';
    dropPiiSearchParams(url);
    return url.toString();
  } catch {
    return undefined;
  }
}

export function sanitiseReferrer(referrer: string): string | undefined {
  const trimmed = referrer.trim();
  if (!trimmed) {
    return undefined;
  }
  try {
    const url = new URL(trimmed);
    url.search = '';
    url.hash = '';
    const pathname =
      url.pathname.length > 1 && url.pathname.endsWith('/')
        ? url.pathname.slice(0, -1)
        : url.pathname;
    const originAndPath = pathname === '/' ? url.origin : `${url.origin}${pathname}`;
    return clip(originAndPath, REFERRER_MAX);
  } catch {
    return undefined;
  }
}

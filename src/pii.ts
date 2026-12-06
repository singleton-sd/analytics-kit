import { PII_QUERY_PARAM_STRIP_LIST, REFERRER_MAX } from './constants.js';
import { clip } from './strings.js';

const STRIP_KEYS = new Set(PII_QUERY_PARAM_STRIP_LIST.map((key) => key.toLowerCase()));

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
    if (STRIP_KEYS.has(key.toLowerCase()) || decodedValueContainsAt(value)) {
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

export function stripPiiQueryParams(href: string): string {
  if (!href) {
    return href;
  }
  try {
    const absolute = URL.canParse(href);
    const url = absolute ? new URL(href) : new URL(href, 'https://ssd.invalid');
    url.password = '';
    url.username = '';
    url.hash = '';
    dropPiiSearchParams(url);
    if (absolute) {
      return url.toString();
    }
    return `${url.pathname}${url.search}`;
  } catch {
    const queryAt = href.indexOf('?');
    const hashAt = href.indexOf('#');
    const cut = [queryAt, hashAt].filter((index) => index !== -1);
    return cut.length === 0 ? href : href.slice(0, Math.min(...cut));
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

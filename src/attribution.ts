import {
  ATTRIBUTION_MAX_AGE_MS,
  ATTRIBUTION_STORAGE_KEY,
  ATTRIBUTION_VERSION,
  LANDING_PAGE_MAX,
  REFERRER_MAX,
  UTM_FIELD_MAX,
} from './constants.js';
import { sanitiseLandingPage, sanitiseReferrer } from './pii.js';
import { clip, omitUndefined } from './strings.js';

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export type AttributionOptions = {
  now?: Date;
  href?: string;
  referrer?: string;
  storage?: StorageLike | null;
};

export type AttributionRecord = {
  v: 1;
  capturedAt: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  landingPage?: string;
  referrer?: string;
};

export type LeadAttributionFields = {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  landingPage?: string;
  referrer?: string;
};

function readGlobalHref(): string | undefined {
  try {
    const href = globalThis.window?.location?.href;
    return typeof href === 'string' ? href : undefined;
  } catch {
    return undefined;
  }
}

function readGlobalReferrer(): string | undefined {
  try {
    const referrer = globalThis.document?.referrer;
    return typeof referrer === 'string' ? referrer : undefined;
  } catch {
    return undefined;
  }
}

function defaultStorage(): StorageLike | null {
  try {
    const win = globalThis.window;
    if (win === undefined) {
      return null;
    }
    const storage = win.localStorage;
    if (!storage) {
      return null;
    }
    return storage;
  } catch {
    return null;
  }
}

function resolveStorage(options: AttributionOptions | undefined): StorageLike | null {
  if (options && 'storage' in options) {
    return options.storage ?? null;
  }
  return defaultStorage();
}

function readStored(storage: StorageLike): string | null {
  try {
    return storage.getItem(ATTRIBUTION_STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStored(storage: StorageLike, value: string): boolean {
  try {
    storage.setItem(ATTRIBUTION_STORAGE_KEY, value);
    return true;
  } catch {
    return false;
  }
}

function removeStored(storage: StorageLike): void {
  try {
    storage.removeItem(ATTRIBUTION_STORAGE_KEY);
  } catch {
    // Missing or throwing storage must not surface to callers.
  }
}

function fieldMax(
  key:
    | 'utmSource'
    | 'utmMedium'
    | 'utmCampaign'
    | 'utmContent'
    | 'utmTerm'
    | 'landingPage'
    | 'referrer',
): number {
  switch (key) {
    case 'landingPage':
      return LANDING_PAGE_MAX;
    case 'referrer':
      return REFERRER_MAX;
    case 'utmSource':
    case 'utmMedium':
    case 'utmCampaign':
    case 'utmContent':
    case 'utmTerm':
      return UTM_FIELD_MAX;
    default: {
      const exhaustive: never = key;
      return exhaustive;
    }
  }
}

function isIsoUtcString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) {
    return false;
  }
  const parsed = Date.parse(value);
  return !Number.isNaN(parsed);
}

function parseRecord(raw: string): AttributionRecord | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    if (record.v !== ATTRIBUTION_VERSION) {
      return null;
    }
    if (typeof record.capturedAt !== 'string' || !isIsoUtcString(record.capturedAt)) {
      return null;
    }
    const capturedAt = record.capturedAt;
    const strings = [
      'utmSource',
      'utmMedium',
      'utmCampaign',
      'utmContent',
      'utmTerm',
      'landingPage',
      'referrer',
    ] as const;
    const fields: LeadAttributionFields = {};
    for (const key of strings) {
      const value = record[key];
      if (typeof value !== 'string') {
        continue;
      }
      if (key === 'landingPage') {
        const sanitised = sanitiseLandingPage(value);
        const clippedLanding = clip(sanitised, LANDING_PAGE_MAX);
        if (clippedLanding) {
          fields[key] = clippedLanding;
        }
        continue;
      }
      if (key === 'referrer') {
        const referrer = sanitiseReferrer(value);
        if (referrer) {
          fields[key] = referrer;
        }
        continue;
      }
      const clipped = clip(value, fieldMax(key));
      if (clipped) {
        fields[key] = clipped;
      }
    }
    return { v: 1, capturedAt, ...fields };
  } catch {
    return null;
  }
}

function isExpired(record: AttributionRecord, now: Date): boolean {
  const capturedAtMs = Date.parse(record.capturedAt);
  if (Number.isNaN(capturedAtMs)) {
    return true;
  }
  return now.getTime() - capturedAtMs > ATTRIBUTION_MAX_AGE_MS;
}

function utmFromLandingPage(landingPage: string): LeadAttributionFields {
  try {
    const url = new URL(landingPage);
    return omitUndefined({
      utmSource: clip(url.searchParams.get('utm_source'), UTM_FIELD_MAX),
      utmMedium: clip(url.searchParams.get('utm_medium'), UTM_FIELD_MAX),
      utmCampaign: clip(url.searchParams.get('utm_campaign'), UTM_FIELD_MAX),
      utmContent: clip(url.searchParams.get('utm_content'), UTM_FIELD_MAX),
      utmTerm: clip(url.searchParams.get('utm_term'), UTM_FIELD_MAX),
    });
  } catch {
    return {};
  }
}

function buildRecord(options: AttributionOptions | undefined, now: Date): AttributionRecord | null {
  const href = options?.href ?? readGlobalHref();
  const referrer = options?.referrer ?? readGlobalReferrer();
  const cleanedLanding = href ? sanitiseLandingPage(href) : undefined;
  const sanitisedReferrer = referrer ? sanitiseReferrer(referrer) : undefined;
  const landingPage = clip(cleanedLanding, LANDING_PAGE_MAX);
  if (!landingPage && !sanitisedReferrer) {
    return null;
  }
  const utm = cleanedLanding ? utmFromLandingPage(cleanedLanding) : {};
  return {
    v: 1,
    capturedAt: now.toISOString(),
    ...utm,
    ...(landingPage ? { landingPage } : {}),
    ...(sanitisedReferrer ? { referrer: sanitisedReferrer } : {}),
  };
}

export function get(options?: AttributionOptions): AttributionRecord | null {
  const storage = resolveStorage(options);
  if (!storage) {
    return null;
  }
  const raw = readStored(storage);
  if (!raw) {
    return null;
  }
  const record = parseRecord(raw);
  if (!record) {
    return null;
  }
  const now = options?.now ?? new Date();
  if (isExpired(record, now)) {
    removeStored(storage);
    return null;
  }
  const cleaned = JSON.stringify(record);
  if (cleaned !== raw) {
    writeStored(storage, cleaned);
  }
  return record;
}

export function capture(options?: AttributionOptions): AttributionRecord | null {
  const existing = get(options);
  if (existing) {
    return existing;
  }
  const storage = resolveStorage(options);
  const now = options?.now ?? new Date();
  const record = buildRecord(options, now);
  if (!record) {
    return null;
  }
  if (!storage) {
    return null;
  }
  const wrote = writeStored(storage, JSON.stringify(record));
  return wrote ? record : null;
}

export function attributionForLead(
  record: AttributionRecord | null | undefined,
): LeadAttributionFields {
  if (!record) {
    return {};
  }
  return omitUndefined({
    utmSource: record.utmSource,
    utmMedium: record.utmMedium,
    utmCampaign: record.utmCampaign,
    utmContent: record.utmContent,
    utmTerm: record.utmTerm,
    landingPage: record.landingPage,
    referrer: record.referrer,
  });
}

import { attributionForLead, capture, get, type AttributionOptions } from './attribution.js';
import {
  FETCH_TIMEOUT_MS,
  LEAD_BODY_MAX_BYTES,
  LEAD_COMPANY_MAX,
  LEAD_CONSENT_TEXT_VERSION_MAX,
  LEAD_EMAIL_MAX,
  LEAD_FEATURE_MAX,
  LEAD_INTAKE_URL,
  LEAD_MESSAGE_MAX,
  LEAD_NAME_MAX,
  LEAD_PHONE_MAX,
  LEAD_SOURCE_PAGE_MAX,
  LEAD_TURNSTILE_TOKEN_MAX,
  LEAD_WEBSITE_MAX,
} from './constants.js';
import { reportFlow } from './faro-flow.js';
import { mapFetchErrorToFailure, mapStatusToKind, type FaroFailureKind } from './faro-map.js';
import { clip, omitUndefined, present } from './strings.js';

export type LeadFormType = 'contact' | 'waitlist';

export type LeadInput = {
  sourceSite: string;
  sourcePage?: string;
  submissionId: string;
  name: string;
  email: string;
  company?: string;
  phone?: string;
  message?: string;
  feature?: string;
  consent: true;
  consentTextVersion: string;
  marketingOptIn?: boolean;
  turnstileToken: string;
  website?: string;
  formType: LeadFormType;
  product?: string;
};

export type LeadRequestBody = {
  sourceSite: string;
  sourcePage?: string;
  submissionId: string;
  name: string;
  email: string;
  company?: string;
  phone?: string;
  message?: string;
  feature?: string;
  consent: true;
  consentTextVersion: string;
  marketingOptIn?: boolean;
  turnstileToken: string;
  website?: string;
  formType: LeadFormType;
  product?: string;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  landingPage?: string;
  referrer?: string;
};

export type LeadSubmitSuccess = { ok: true; id: string };

export type LeadSubmitFailure = {
  ok: false;
  kind: 'validation' | 'unavailable' | 'retry';
  message: string;
  fields: string[];
  /** HTTP status. Missing when no response arrived. */
  status?: number;
  /** The `error` value of the response body, such as `turnstile_failed`. */
  code?: string;
  /** Before the next attempt, make a new `submissionId` and get a new Turnstile token. */
  needsNewSubmissionId?: true;
  /** From `Retry-After` on a 429 or 503. */
  retryAfterSeconds?: number;
};

export type LeadSubmitOptions = AttributionOptions & {
  /** When the request fails, send one `<flow>_failed` event to Faro. */
  flow?: string;
  /** Page label for that event. */
  page?: string;
};

export type LeadSubmitResult = LeadSubmitSuccess | LeadSubmitFailure;

const FIELD_LABELS: Record<string, string> = {
  sourceSite: 'Source site',
  sourcePage: 'Source page',
  submissionId: 'Submission',
  name: 'Name',
  email: 'Email',
  company: 'Organisation',
  phone: 'Phone',
  feature: 'Feature',
  consent: 'Consent',
  consentTextVersion: 'Consent version',
  marketingOptIn: 'Marketing opt-in',
  turnstileToken: 'Verification',
  website: 'Website',
  formType: 'Form type',
  product: 'Product',
  message: 'Message',
};

type LeadErrorBody = {
  error?: unknown;
  details?: unknown;
  message?: unknown;
  fields?: unknown;
};

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string');
}

function fieldLabels(paths: string[]): string[] {
  return paths.map((path) => FIELD_LABELS[path] ?? path);
}

export function parseLeadErrorBody(data: unknown): {
  code: string;
  fields: string[];
} {
  if (!data || typeof data !== 'object') {
    return { code: '', fields: [] };
  }
  const record = data as LeadErrorBody;
  const code = typeof record.error === 'string' ? record.error : '';
  const fields = [...asStringArray(record.details), ...asStringArray(record.fields)];
  return { code, fields };
}

function validationMessage(fields: string[]): string {
  const labels = fieldLabels(fields);
  if (labels.length === 0) {
    return 'Please check the highlighted fields and try again.';
  }
  return `Please check: ${labels.join(', ')}.`;
}

const SHORTEN_MESSAGE = 'Please shorten the message and try again.';

const HTTP_DATE = /^[a-z]{3}, \d{2} [a-z]{3} \d{4} \d{2}:\d{2}:\d{2} GMT$/i;

function parseRetryAfter(value: string | null | undefined): number | undefined {
  const text = value?.trim();
  if (!text) {
    return undefined;
  }
  if (/^\d+$/.test(text)) {
    return Number(text);
  }
  const at = HTTP_DATE.test(text) ? Date.parse(text) : NaN;
  return Number.isNaN(at) ? undefined : Math.max(0, Math.ceil((at - Date.now()) / 1000));
}

export function mapLeadHttpError(
  status: number,
  data: unknown,
  retryAfter?: string | null,
): LeadSubmitFailure {
  const { code } = parseLeadErrorBody(data);
  const failure: LeadSubmitFailure = { ...describeHttpError(status, data), status };
  if (code) {
    failure.code = code;
  }
  // Intake checks Turnstile once per submission ID, so a new token needs a new ID.
  // A 403 without a readable code may be a rejected token too.
  if ((status === 403 && (code === 'turnstile_failed' || !code)) || status === 409) {
    failure.needsNewSubmissionId = true;
  }
  if (status === 429 || status === 503) {
    const seconds = parseRetryAfter(retryAfter);
    if (seconds !== undefined) {
      failure.retryAfterSeconds = seconds;
    }
  }
  return failure;
}

function describeHttpError(status: number, data: unknown): LeadSubmitFailure {
  const { code, fields } = parseLeadErrorBody(data);

  if (status === 400) {
    return {
      ok: false,
      kind: 'validation',
      message: validationMessage(fields),
      fields,
    };
  }

  if (status === 413) {
    return {
      ok: false,
      kind: 'validation',
      message: SHORTEN_MESSAGE,
      fields: ['message'],
    };
  }

  if (status === 415) {
    return {
      ok: false,
      kind: 'retry',
      message: 'We could not send your request. Please try again shortly.',
      fields: [],
    };
  }

  if (status === 404 && code === 'function_disabled') {
    return {
      ok: false,
      kind: 'unavailable',
      message: 'Lead intake is temporarily unavailable. Please try again later.',
      fields: [],
    };
  }

  if (status === 403 || status === 429 || status >= 500) {
    return {
      ok: false,
      kind: 'retry',
      message: 'We could not send your request. Please try again shortly.',
      fields: [],
    };
  }

  if (status === 404) {
    return {
      ok: false,
      kind: 'unavailable',
      message: 'Lead intake is temporarily unavailable. Please try again later.',
      fields: [],
    };
  }

  return {
    ok: false,
    kind: 'retry',
    message: 'We could not send your request. Please try again shortly.',
    fields: [],
  };
}

function isAbortError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) {
    return false;
  }
  if ('name' in err && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
    return true;
  }
  if ('cause' in err) {
    const cause = err.cause;
    return (
      typeof cause === 'object' &&
      cause !== null &&
      'name' in cause &&
      cause.name === 'TimeoutError'
    );
  }
  return false;
}

function abortAfter(ms: number): { signal: AbortSignal; dispose: () => void } {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return { signal: AbortSignal.timeout(ms), dispose: () => undefined };
  }
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort(new DOMException('Timeout', 'TimeoutError'));
  }, ms);
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timeoutId);
    },
  };
}

function jsonBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

export function leadRequestBytes(body: LeadRequestBody): number {
  return jsonBytes(body);
}

/**
 * `sourceSite`, `submissionId` and `product` have no length cap: intake matches them exactly
 * (an allowlist or a UUID), so a shortened value would be wrong or name another submission.
 */
function oversizedBodyFailure(body: LeadRequestBody): LeadSubmitFailure {
  let largest = 'message';
  let largestBytes = 0;
  for (const [field, value] of Object.entries(body)) {
    const bytes = jsonBytes(value);
    if (bytes > largestBytes) {
      largest = field;
      largestBytes = bytes;
    }
  }
  return {
    ok: false,
    kind: 'validation',
    message: largest === 'message' ? SHORTEN_MESSAGE : validationMessage([largest]),
    fields: [largest],
  };
}

export function buildLeadRequest(input: LeadInput, options?: AttributionOptions): LeadRequestBody {
  capture(options);
  const attribution = attributionForLead(get(options));
  const websiteProvided = Object.prototype.hasOwnProperty.call(input, 'website');
  const website = websiteProvided ? (clip(input.website, LEAD_WEBSITE_MAX) ?? '') : undefined;

  return omitUndefined({
    sourceSite: present(input.sourceSite) ?? '',
    sourcePage: clip(input.sourcePage, LEAD_SOURCE_PAGE_MAX),
    submissionId: input.submissionId.trim(),
    name: clip(input.name, LEAD_NAME_MAX) ?? '',
    email: (clip(input.email, LEAD_EMAIL_MAX) ?? '').toLowerCase(),
    company: clip(input.company, LEAD_COMPANY_MAX),
    phone: clip(input.phone, LEAD_PHONE_MAX),
    message: clip(input.message, LEAD_MESSAGE_MAX),
    feature: clip(input.feature, LEAD_FEATURE_MAX),
    consent: true as const,
    consentTextVersion: clip(input.consentTextVersion, LEAD_CONSENT_TEXT_VERSION_MAX) ?? '',
    marketingOptIn: input.marketingOptIn,
    turnstileToken: clip(input.turnstileToken, LEAD_TURNSTILE_TOKEN_MAX) ?? '',
    website,
    formType: input.formType,
    product: present(input.product),
    ...attribution,
  });
}

export async function submitLead(
  input: LeadInput,
  fetchImpl: typeof fetch = fetch,
  options?: LeadSubmitOptions,
): Promise<LeadSubmitResult> {
  const body = buildLeadRequest(input, options);
  if (leadRequestBytes(body) > LEAD_BODY_MAX_BYTES) {
    return oversizedBodyFailure(body);
  }

  const report = (kind: FaroFailureKind, status: number): void => {
    if (options?.flow) {
      reportFlow(options.flow, { kind, status, page: options.page ?? '' });
    }
  };

  let timeout: ReturnType<typeof abortAfter> | undefined;
  try {
    timeout = abortAfter(FETCH_TIMEOUT_MS);
    const response = await fetchImpl(LEAD_INTAKE_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      credentials: 'omit',
      signal: timeout.signal,
      body: JSON.stringify(body),
    });

    let data: unknown = null;
    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      try {
        data = await response.json();
      } catch {
        data = null;
      }
    }

    if (response.status === 202) {
      const id =
        data && typeof data === 'object' && 'id' in data && typeof data.id === 'string'
          ? data.id
          : body.submissionId;
      return { ok: true, id };
    }

    const failure = mapLeadHttpError(response.status, data, response.headers.get('retry-after'));
    report(mapStatusToKind(response.status, failure.code), response.status);
    return failure;
  } catch (err) {
    const mapped = mapFetchErrorToFailure(err, { timedOut: timeout?.signal.aborted === true });
    if (mapped) {
      report(mapped.kind, mapped.status);
    }
    return {
      ok: false,
      kind: 'unavailable',
      // Without a timeout nothing was sent, so the connection is not to blame.
      message:
        !timeout || isAbortError(err)
          ? 'Lead intake is temporarily unavailable. Please try again later.'
          : 'We could not reach the server. Check your connection and try again.',
      fields: [],
    };
  } finally {
    timeout?.dispose();
  }
}

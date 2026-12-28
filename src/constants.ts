export const ATTRIBUTION_STORAGE_KEY = 'ssd:attribution';
export const ATTRIBUTION_VERSION = 1;
export const ATTRIBUTION_MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

export const UTM_FIELD_MAX = 150;
export const LANDING_PAGE_MAX = 500;
export const REFERRER_MAX = 500;

export const ANALYTICS_HOST_URL = 'https://analytics.singletonsd.com';
export const ANALYTICS_SCRIPT_PATH = '/script.js';

export const LEAD_INTAKE_URL = 'https://api.singletonsd.com/v1/leads';
export const LEAD_BODY_MAX_BYTES = 16 * 1024;
export const FETCH_TIMEOUT_MS = 15_000;

export const LEAD_NAME_MAX = 120;
export const LEAD_EMAIL_MAX = 254;
export const LEAD_COMPANY_MAX = 160;
export const LEAD_PHONE_MAX = 40;
export const LEAD_MESSAGE_MAX = 4000;
export const LEAD_FEATURE_MAX = 80;
export const LEAD_SOURCE_PAGE_MAX = 500;
export const LEAD_CONSENT_TEXT_VERSION_MAX = 64;
export const LEAD_TURNSTILE_TOKEN_MAX = 4096;
export const LEAD_WEBSITE_MAX = 500;

/**
 * Matched without case, separators and a trailing `[]` or `[0]`: `first_name` also covers
 * `firstName` and `first-name`, and `email` covers `e-mail` and `email[]`.
 */
export const PII_QUERY_PARAM_STRIP_LIST = [
  'email',
  'e',
  'mail',
  'token',
  'access_token',
  'id_token',
  'refresh_token',
  'code',
  'state',
  'password',
  'pass',
  'pwd',
  'auth',
  'key',
  'apikey',
  'api_key',
  'session',
  'sid',
  'phone',
  'tel',
  'mobile',
  'name',
  'first_name',
  'last_name',
  'fname',
  'lname',
  'user_email',
  'phone_number',
  'full_name',
  'username',
] as const;

export type PiiQueryParamName = (typeof PII_QUERY_PARAM_STRIP_LIST)[number];

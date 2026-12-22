export {
  ANALYTICS_HOST_URL,
  ANALYTICS_SCRIPT_PATH,
  ATTRIBUTION_MAX_AGE_MS,
  ATTRIBUTION_STORAGE_KEY,
  ATTRIBUTION_VERSION,
  FETCH_TIMEOUT_MS,
  LANDING_PAGE_MAX,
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
  PII_QUERY_PARAM_STRIP_LIST,
  REFERRER_MAX,
  UTM_FIELD_MAX,
} from './constants.js';
export type { PiiQueryParamName } from './constants.js';

export { attributionForLead, capture, get } from './attribution.js';
export type {
  AttributionOptions,
  AttributionRecord,
  LeadAttributionFields,
  StorageLike,
} from './attribution.js';

export { sanitiseLandingPage, sanitiseReferrer } from './pii.js';

export {
  buildLeadRequest,
  leadRequestBytes,
  mapLeadHttpError,
  parseLeadErrorBody,
  submitLead,
} from './leads.js';
export type {
  LeadFormType,
  LeadInput,
  LeadRequestBody,
  LeadSubmitFailure,
  LeadSubmitOptions,
  LeadSubmitResult,
  LeadSubmitSuccess,
} from './leads.js';

export { initAnalytics, trackEvent } from './init.js';
export type { InitAnalyticsOptions, TrackEventData } from './init.js';

export { resolveFaroEnvironment } from './faro-env.js';
export type { FaroEnvironment, ResolveFaroEnvironmentInput } from './faro-env.js';

export { mapFetchErrorToFailure, mapStatusToKind, sanitiseEndpointTemplate } from './faro-map.js';
export type { FaroFailureKind, FetchFailureMapping } from './faro-map.js';

export {
  configureFaroReporting,
  reportApiCallFailed,
  reportFlowFailed,
  reportFormSubmitFailed,
} from './faro.js';
export type { FaroFailureInput, FaroReportingOptions } from './faro.js';

export { fetchWithFailureReporting } from './faro-fetch.js';
export type { FetchWithFailureReportingOptions } from './faro-fetch.js';

export { createTurnstileFailureGate } from './faro-turnstile.js';
export type { TurnstileFailureGate } from './faro-turnstile.js';

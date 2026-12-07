import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import * as root from './index.js';

const ROOT_EXPORTS = [
  'ANALYTICS_HOST_URL',
  'ANALYTICS_SCRIPT_PATH',
  'ATTRIBUTION_MAX_AGE_MS',
  'ATTRIBUTION_STORAGE_KEY',
  'ATTRIBUTION_VERSION',
  'FETCH_TIMEOUT_MS',
  'LANDING_PAGE_MAX',
  'LEAD_BODY_MAX_BYTES',
  'LEAD_COMPANY_MAX',
  'LEAD_CONSENT_TEXT_VERSION_MAX',
  'LEAD_EMAIL_MAX',
  'LEAD_FEATURE_MAX',
  'LEAD_INTAKE_URL',
  'LEAD_MESSAGE_MAX',
  'LEAD_NAME_MAX',
  'LEAD_PHONE_MAX',
  'LEAD_SOURCE_PAGE_MAX',
  'LEAD_TURNSTILE_TOKEN_MAX',
  'LEAD_WEBSITE_MAX',
  'PII_QUERY_PARAM_STRIP_LIST',
  'REFERRER_MAX',
  'UTM_FIELD_MAX',
  'attributionForLead',
  'buildLeadRequest',
  'capture',
  'configureFaroReporting',
  'createTurnstileFailureGate',
  'fetchWithFailureReporting',
  'get',
  'initAnalytics',
  'leadRequestBytes',
  'mapFetchErrorToFailure',
  'mapLeadHttpError',
  'mapStatusToKind',
  'parseLeadErrorBody',
  'reportApiCallFailed',
  'reportFlowFailed',
  'reportFormSubmitFailed',
  'resolveFaroEnvironment',
  'sanitiseEndpointTemplate',
  'sanitiseLandingPage',
  'sanitiseReferrer',
  'submitLead',
  'trackEvent',
];

describe('public API surface', () => {
  it('exports exactly the documented names from the root entry point', () => {
    assert.deepEqual(Object.keys(root).sort(), [...ROOT_EXPORTS].sort());
  });
});

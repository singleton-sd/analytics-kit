import type { AttributionRecord } from './attribution.js';
import type { LeadRequestBody } from './leads.js';

/** First-touch URL from the GitHub issue contract. Hash and PII must not survive. */
export const SAMPLE_FIRST_TOUCH_HREF =
  'https://leasemate.singletonsd.com/waitlist/?utm_source=instagram&utm_medium=social&utm_campaign=waitlist-launch&utm_content=bio&utm_term=lease-management&email=alex.taylor@example.com#section';

export const SAMPLE_FIRST_TOUCH_HREF_WITHOUT_TERM =
  'https://leasemate.singletonsd.com/waitlist/?utm_source=instagram&utm_medium=social&utm_campaign=waitlist-launch&utm_content=bio&email=alex.taylor@example.com#section';

export const SAMPLE_DOCUMENT_REFERRER = 'https://www.instagram.com/p/AbC123/?igsh=xyz#comments';

export const SAMPLE_CAPTURED_AT = '2026-11-28T02:11:00.000Z';

/** `localStorage['ssd:attribution']` value. `capturedAt` and `v` stay here only. */
export const SAMPLE_STORED_ATTRIBUTION: AttributionRecord = {
  v: 1,
  capturedAt: SAMPLE_CAPTURED_AT,
  utmSource: 'instagram',
  utmMedium: 'social',
  utmCampaign: 'waitlist-launch',
  utmContent: 'bio',
  utmTerm: 'lease-management',
  landingPage:
    'https://leasemate.singletonsd.com/waitlist/?utm_source=instagram&utm_medium=social&utm_campaign=waitlist-launch&utm_content=bio&utm_term=lease-management',
  referrer: 'https://www.instagram.com/p/AbC123',
};

export const SAMPLE_LEAD_CALLER = {
  sourceSite: 'https://leasemate.singletonsd.com',
  sourcePage: '/waitlist',
  submissionId: '11111111-1111-4111-8111-111111111111',
  name: 'Alex Taylor',
  email: 'alex.taylor@example.com',
  company: 'Example Pty Ltd',
  consent: true as const,
  consentTextVersion: 'leasemate-privacy-2026-11-23',
  marketingOptIn: true,
  turnstileToken: 'test-turnstile-token',
  website: '',
  formType: 'waitlist' as const,
  product: 'leasemate',
  feature: 'waitlist',
};

/** Lead POST body the shared client should be able to build. No `capturedAt` or `v`. */
export const SAMPLE_LEAD_POST_BODY: LeadRequestBody = {
  sourceSite: 'https://leasemate.singletonsd.com',
  sourcePage: '/waitlist',
  submissionId: '11111111-1111-4111-8111-111111111111',
  name: 'Alex Taylor',
  email: 'alex.taylor@example.com',
  company: 'Example Pty Ltd',
  consent: true,
  consentTextVersion: 'leasemate-privacy-2026-11-23',
  marketingOptIn: true,
  turnstileToken: 'test-turnstile-token',
  website: '',
  formType: 'waitlist',
  product: 'leasemate',
  feature: 'waitlist',
  utmSource: 'instagram',
  utmMedium: 'social',
  utmCampaign: 'waitlist-launch',
  utmContent: 'bio',
  utmTerm: 'lease-management',
  landingPage:
    'https://leasemate.singletonsd.com/waitlist/?utm_source=instagram&utm_medium=social&utm_campaign=waitlist-launch&utm_content=bio&utm_term=lease-management',
  referrer: 'https://www.instagram.com/p/AbC123',
};

# @singleton-sd/analytics-kit

Shared first-touch attribution helper, lead-intake client, and Umami init for
Singleton SD marketing sites and apps. Install from the public npm registry; no
`.npmrc` is required.

```sh
pnpm add @singleton-sd/analytics-kit
```

## First-touch attribution

Call `capture()` on landing pages. First touch wins for 90 days. `get()` returns
the stored record, or `null` when it is missing, expired, or unreadable.

```ts
import { capture, get } from '@singleton-sd/analytics-kit';

capture();
const stored = get();
```

Storage key: `ssd:attribution`. Shape:

```ts
{
  v: 1,
  capturedAt: string, // ISO 8601 UTC
  utmSource?: string,
  utmMedium?: string,
  utmCampaign?: string,
  utmContent?: string,
  utmTerm?: string,
  landingPage?: string,
  referrer?: string,
}
```

`capturedAt` and `v` stay in `localStorage`. They are never sent to `/v1/leads`.

URL query names are snake_case (`utm_source`); stored and posted fields are
camelCase (`utmSource`). Values are trimmed, then truncated (`utm*` 150,
`landingPage` / `referrer` 500) in UTF-16 code units. A cut that would split a
surrogate pair, and any lone surrogates already in the value, are replaced with
U+FFFD so JSON posted to `/v1/leads` stays well-formed. Empty values are omitted
rather than sent as `""`. `get()` re-clips stored fields so a lone surrogate
written by an older version is replaced on read.

`referrer` is origin + path only. `landingPage` keeps its query string after
dropping userinfo, the fragment, a fixed PII parameter strip list, and any
parameter whose decoded value contains `@`. Only `http` and `https` URLs are
kept. `get()` re-sanitises a stored `landingPage` so records written by older
versions are cleaned on read. The strip list is exported as
`PII_QUERY_PARAM_STRIP_LIST`.

`capture()` and `get()` do not throw when `window` or `localStorage` is missing
or throws (SSR and locked-down browsers). `get()` returns `null` in those
cases.

## Lead intake

Every lead form should post through `submitLead`. The client always attaches
the seven attribution fields from `get()` (calling `capture()` first if
needed): `utmSource`, `utmMedium`, `utmCampaign`, `utmContent`, `utmTerm`,
`landingPage`, `referrer`. The caller supplies site, product, consent, Turnstile,
honeypot, and form fields. This package does not invent a product.

```ts
import { submitLead } from '@singleton-sd/analytics-kit';

await submitLead({
  sourceSite: 'https://www.singletonsd.com',
  sourcePage: '/contact', // pathname only
  submissionId,
  name,
  email,
  consent: true,
  consentTextVersion,
  marketingOptIn,
  turnstileToken,
  website: '', // honeypot; send empty or omit for a real lead
  formType: 'contact',
  product,
  feature,
  message,
});
```

The request is `POST https://api.singletonsd.com/v1/leads` with
`Content-Type: application/json` and `credentials: "omit"`. Success is HTTP 202. The Turnstile field name is `turnstileToken` only. The honeypot field name
is `website`.

## `initAnalytics`

Call `initAnalytics` once per page with the website ID from that site's Umami
settings. This package does not hard-code a website ID.

```ts
import { initAnalytics, trackEvent } from '@singleton-sd/analytics-kit';

initAnalytics({ websiteId });
```

The default host is `https://analytics.singletonsd.com`. Optional `hostUrl` must
serve Umami tracker **v2.18.0 or later** (`data-before-send`). Optional `domains`
and `autoTrack` are written onto the tag only when the caller passes them
(`autoTrack` defaults to Umami's own true). A second call does not inject a
second tag.

```ts
initAnalytics({
  websiteId,
  hostUrl: 'https://analytics.singletonsd.com',
  domains: 'www.example.com,example.com',
  autoTrack: false,
});
```

This injects one `<script defer src="${hostUrl}/script.js" data-website-id="${websiteId}">`
and a named `data-before-send` hook that strips PII query names, userinfo, and
the fragment from pageview `url` and `referrer` (UTMs and other safe params
stay). Hash routing is not tracked. If that hook cannot be installed, the tag
sets `data-exclude-search` and `data-exclude-hash` instead. It is a no-op when
`window` or `document` is missing (SSR) or when `websiteId` is empty, and it
never throws.

`trackEvent(name, data?)` calls `window.umami.track` when that function exists.
Otherwise it is a no-op.

Attribution is independent: `initAnalytics` does not capture or overwrite
first-touch data, and nothing from `ssd:attribution` is sent to Umami. Session
replay and heatmaps stay off.

## License

Proprietary. See `LICENSE`.

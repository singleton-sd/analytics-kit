# @singleton-sd/analytics-kit

Shared first-touch attribution helper, lead-intake client, and Umami init for
Singleton SD marketing sites and apps. Install from the public npm registry; no
`.npmrc` is required.

```sh
pnpm add @singleton-sd/analytics-kit
```

Apps that also use private `@singleton-sd` packages from GitHub Packages (for
example `kit-ui`) map the whole scope there, because npm and pnpm allow one
registry per scope. For them every release is also mirrored, byte for byte, to
GitHub Packages (`npm.pkg.github.com`) by the `mirror to GitHub Packages` job in
`release.yml`. Install it like the other packages, with the `.npmrc` scope
mapping and `NODE_AUTH_TOKEN` (`read:packages`).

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

A failure has `kind`, `message` and `fields`, and these when they apply:

| Field                  | Meaning                                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------ |
| `status`               | HTTP status. Missing when no response arrived.                                                               |
| `code`                 | The `error` value of the response, such as `turnstile_failed`.                                               |
| `needsNewSubmissionId` | `true` after a rejected Turnstile token or a 409: make a new `submissionId`, reset the widget.               |
| `retryAfterSeconds`    | Delay from `Retry-After` on a 429 or 503. A browser sees that header only if intake exposes it through CORS. |

To report failures to Faro, call `configureFaroReporting` once and pass a flow
name. Each failed request sends one `<flow>_failed` event, without form data. Do
not report the same failure again yourself.

```ts
await submitLead(lead, undefined, { flow: 'contact_submit', page: 'contact' });
```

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

## Failure reporting (Faro)

Call `configureFaroReporting` once per app with the collector URL, app name, and
production hostnames from that app. This package does not default a collector,
app name, or hostname. Blank `collectorUrl` or `appName` disables reporting
without throwing. The call is synchronous and does not load the Faro SDK.

```ts
import {
  configureFaroReporting,
  fetchWithFailureReporting,
  reportApiCallFailed,
  reportFlowFailed,
  reportFormSubmitFailed,
  createTurnstileFailureGate,
} from '@singleton-sd/analytics-kit';

configureFaroReporting({
  collectorUrl: 'https://faro.example.invalid/collect/test',
  appName: 'example-app',
  productionHostnames: ['www.example.invalid'],
  defaultPage: 'example-form', // optional; defaults to 'unknown'; never 'test'
});
```

`configureFaroReporting` is idempotent: a second call with the same values is a
no-op. A different value replaces the config only if the SDK has not been
initialised yet. Reporting before configuration is a silent no-op. The public
surface never throws.

### Event contract

One event per failed attempt. If a valid flow name is given, emit only
`<flow>_failed` `{kind, page, status}` and suppress `api_call_failed`. Otherwise
emit `api_call_failed` `{kind, page, status, endpoint}`.

```ts
reportApiCallFailed('server', 500, '/v1/things/:id', 'example-form');
// pushEvent('api_call_failed', { kind, page, status, endpoint })

reportApiCallFailed('server', 500, '/v1/things/:id', 'example-form', 'waitlist_submit');
// pushEvent('waitlist_submit_failed', { kind, page, status }) — no api_call_failed
```

`reportFlowFailed` / `reportFormSubmitFailed` still exist for failures that never
hit fetch (for example a Turnstile widget error). Do not also call them for the
same POST that already passed `flow` to `fetchWithFailureReporting` or
`reportApiCallFailed`.

```ts
reportFlowFailed('waitlist_submit', { kind: 'network', page: 'example-form', status: 0 });
// pushEvent('waitlist_submit_failed', { kind, page, status })

reportFormSubmitFailed('contact', { kind: 'validation', page: 'example-form', status: 422 });
// pushEvent('contact_submit_failed', { kind, page, status })
```

- `kind` is exactly one of `network | rate_limit | validation | server | turnstile`.
- `page` is a stable low-cardinality label, never a URL. The value `test` is
  reserved for alert tests; this library never invents it.
- `status` is always sent as a string. Use `'0'` when there is no response.
- `endpoint` is a route template only (see `sanitiseEndpointTemplate`).
- Attribute objects are built from scratch. Extra caller keys never leak.
- `flow` must match `/^[a-z][a-z0-9_]{0,62}$/` and must not already end in
  `_failed`. With an invalid flow the failure is sent as `api_call_failed`
  instead (`endpoint` is `/` when it came from `reportFlowFailed`).
- Retries are separate attempts. Client-side validation that never sent a
  request must not report.

### Mapping

```ts
import { mapStatusToKind, mapFetchErrorToFailure } from '@singleton-sd/analytics-kit';

mapStatusToKind(0); // 'network'
mapStatusToKind(429); // 'rate_limit'
mapStatusToKind(400); // 'validation' (user-input; also 413, 422)
mapStatusToKind(401); // 'server' (also 404, 415)
mapStatusToKind(403, 'turnstile_failed'); // 'turnstile'
mapStatusToKind(403, 'origin_not_allowed'); // 'server'
mapStatusToKind(500); // 'server'

mapFetchErrorToFailure(new TypeError('Failed to fetch')); // { kind: 'network', status: 0 }
mapFetchErrorToFailure(new DOMException('Aborted', 'AbortError')); // null (caller cancel)
mapFetchErrorToFailure(new DOMException('Timeout', 'TimeoutError')); // { kind: 'network', status: 0 }
```

A fetch reject or a timeout abort reports as `network` / `0`. A timeout abort
is an abort whose reason `name` is `TimeoutError`. Mark it with
`AbortSignal.timeout(ms)`, or with `controller.abort(reason)` where that
reason's `name` is `TimeoutError`. A caller cancel or a plain
`controller.abort()` with no timeout marker is silent.

```ts
const timedOut = AbortSignal.timeout(15_000);
await fetchWithFailureReporting(url, { signal: timedOut }, options);

const controller = new AbortController();
controller.abort(new DOMException('Timeout', 'TimeoutError'));
```

`{ timedOut: true }` on `mapFetchErrorToFailure` is internal plumbing used by
the fetch wrapper. It is not a caller-facing timeout marker.

### Fetch wrapper

```ts
const response = await fetchWithFailureReporting(url, init, {
  endpoint: '/v1/things/:id',
  page: 'example-form',
});
// failed attempt → api_call_failed

await fetchWithFailureReporting(url, init, {
  endpoint: '/v1/leads',
  page: 'example-form',
  flow: 'waitlist_submit',
});
// failed attempt → waitlist_submit_failed only
```

The wrapper returns the original `Response` or rethrows the original rejection.
Without `flow` it reports `api_call_failed` once per failed attempt. With `flow`
it reports `<flow>_failed` instead. 2xx (including 202), 3xx (including 304) and
opaque responses report nothing. For HTTP 403 it clones the body to read `error`
and does not consume the caller's response. It returns the 403 without waiting
for that body, and reports it as `server` if the body takes longer than 3 seconds. The event can
be lost if the page is left, and is not sent if the caller aborts, before the body
arrives. Rely on `page` for these events: the page URL that the SDK adds is the one
at the time of sending.

### Endpoint sanitiser

Always pass a route template such as `/v1/users/:id`, never the real path. The
sanitiser is a safety net: it cannot tell a name or a token made only of letters
(`john-smith`, a long lowercase token) from a route name, and keeps it. It also
keeps phone numbers with a `+`, short mixed ids, tokens with dots other than a JWT,
ids that were encoded twice, and what follows an encoded `/`, `?` or `#`.

```ts
sanitiseEndpointTemplate(
  'https://api.example.invalid/v1/users/7f9c2b1e-3d4a-4e5f-8a9b-0c1d2e3f4a5b/orders?token=abc',
);
// '/v1/users/:id/orders'
```

Origin, userinfo, query, and fragment are dropped. `:param` and `{param}`
placeholders are kept. Segments that look like ids (digits, UUID, long hex,
base64url-ish, or a JWT) become `:id`, and so do segments containing `@`, even
when it was encoded several times. Path parameters (`;jsessionid=…`) are dropped.
Output is clipped to 100 characters. Unparseable input becomes `'/'`.

### Environment

```ts
resolveFaroEnvironment({
  hostname: location.hostname,
  pathname: location.pathname,
  productionHostnames: ['www.example.invalid'],
});
```

- `isProductionBuild === false` → `dev`
- `localhost`, `*.localhost`, `127.0.0.1`, `[::1]` / `::1`, `0.0.0.0`, or a
  missing hostname → `dev`
- pathname starting with `/pr-preview/` → `preview`
- hostname in `productionHostnames` (case-insensitive exact match) → `production`
- any other hostname → `preview`

An empty allowlist never yields `production`. Init also forces `dev` when
`NODE_ENV` is `test` or the process is the Node test runner, so tests cannot
report production. Init reads `globalThis.location` defensively. SSR (no
`window`) emits nothing and does not queue events.

### Turnstile gate

Framework-agnostic. The consumer wires `onFailure` to
`reportFormSubmitFailed` or `reportApiCallFailed`. Widget expiry or error
before `beginAttempt()` (user still typing, or client-side validation failed)
reports nothing. `settle()` after a POST clears eligibility.

```ts
const gate = createTurnstileFailureGate({
  onFailure: (failure) => {
    reportFormSubmitFailed('waitlist', { ...failure, page: 'example-form' });
  },
});

const unwatch = gate.watchScript(turnstileScriptElement); // script-load / ad blocker

function onSubmit() {
  gate.settle();
  if (!clientValid) return;
  if (!gate.beginAttempt()) return; // script already failed; do not POST
  fetchWithFailureReporting(url, init, {
    endpoint: '/v1/leads',
    page: 'example-form',
    flow: 'waitlist_submit',
  }).finally(() => {
    gate.settle();
  });
}
```

`onScriptLoadError` remembers a blocked script and reports once when a later
`beginAttempt()` happens. It never reports on page load.

### Lazy loading and bundle budget

The Faro SDK is loaded on the first failure that has a valid config, via
`@grafana/faro-core` plus `SessionInstrumentation`, `FetchTransport`, and
`createPageMeta` only. Auto-instrumentation stays off. The lazy chunk is kept
at or under 25 KB gzip. Importing `reportApiCallFailed` does not pull Faro into
the eager graph. `window.faro` is never exposed.

`@grafana/faro-core` 2.16.0 depends on `@opentelemetry/api` `^1.9.0`. Downstream
OTEL packages want `<1.10.0`, so this repo pins `@opentelemetry/api` to `1.9.0`
via `overrides` in `pnpm-workspace.yaml`. pnpm 11 ignores a `package.json`
`pnpm.overrides` field.

Session instrumentation is required by the collector (payloads without a
session id are rejected). A first failure therefore also produces one
`session_start` event from the SDK. That event is upstream behaviour and is not
suppressed.

## License

Proprietary. See `LICENSE`.

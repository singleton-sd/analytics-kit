# AGENTS.md — analytics-kit

Public shared TypeScript library: first-touch attribution, the lead-intake
client, and Umami `initAnalytics`. **Not** a product app.

## Agent rules (read first)

Read `.cursor/rules/00-baseline.mdc` (org baseline for every Singleton SD repo)
and `.cursor/rules/review-lessons.mdc` before starting.

- Never rebase.
- Never force-push (including `--force-with-lease`).
- Bring in `origin/main` with `git merge` only.
- One commit and one push per round, at most 3 rounds.
- Never `[skip ci]` or `--no-verify` on feature commits. The copied release-it
  commit message may keep `chore(release): v${version} [skip ci]` only as copied
  from the release flow, to prevent a release loop on main.
- Agents never add or remove labels.
- Never post `@coderabbitai`. CodeRabbit is optional: never wait on its review.
  For each thread, fix or reply, then resolve, at most 2 rounds.
- Agents never merge, approve or enable auto-merge.

## Hard limits

- Branch + PR only. Never merge, push `main`, rebase or force-push. Pato merges
  by hand.
- This repository is public. PR bodies use `Closes #N`. Do not mention ClickUp
  in the PR, commits, comments, or docs.
- Do not publish to npm, tag a release, or dispatch `release.yml`. Release runs
  only after a human merge to `main`.
- Do not fetch `https://analytics.singletonsd.com` or POST to
  `https://api.singletonsd.com/v1/leads` from CI, tests, or the agent. Tests
  must not load the live tracker script. Tests must not contact the real Faro
  collector (`*.grafana.net`).
- Do not wire callers (marketing sites or apps). Do not hardcode a product as a
  package default.
- Framework-agnostic library core: no React, no Astro.

## v1 shape

- `localStorage` key `ssd:attribution`. First touch wins. Records older than 90
  days may be overwritten. `v` and `capturedAt` stay client-side.
- Seven lead fields: `utmSource`, `utmMedium`, `utmCampaign`, `utmContent`,
  `utmTerm`, `landingPage`, `referrer`.
- Lead client: `POST` JSON to `https://api.singletonsd.com/v1/leads`,
  `credentials: "omit"`, success HTTP 202. Turnstile field is `turnstileToken`.
  Honeypot field is `website`.
- `initAnalytics({ websiteId, hostUrl, domains?, autoTrack? })` injects one
  deferred Umami `script.js` tag. SSR / empty `websiteId` / a second call are
  no-ops. `trackEvent` calls `window.umami.track` only when it exists.
  Attribution is independent of Umami.
- Faro failure reporting: `configureFaroReporting({ collectorUrl, appName,
productionHostnames })` then `reportApiCallFailed` /
  `reportFlowFailed` / `fetchWithFailureReporting`. No collector, app name, or
  hostname default. `kind` is `network | rate_limit | validation | server |
turnstile`. `page` is a label, never `test` from the library. A valid
  optional `flow` on `reportApiCallFailed` / `fetchWithFailureReporting` emits
  only `<flow>_failed` and suppresses `api_call_failed`; an invalid one falls back
  to `api_call_failed`. Lazy-load Faro on the first
  failure; never throw; never expose `window.faro`.

## Verify

```bash
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

## PRs

- Open as a draft. Mark it ready only when CI is green on the latest head.
- The PR body has:
  - `Closes #N`;
  - `Agent id: bc-…`;
  - Summary, Test plan, Automated checks (gate output);
  - **Self-review** against `review-lessons.mdc`.
- Release runs only after a human merge (`.github/workflows/release.yml`).
  Agents never publish.

## Engineering rules

The full agent rules live in https://github.com/singleton-sd/engineering (private); read its `AGENTS.md` first.
The baseline rule `.cursor/rules/00-baseline.mdc` is a synced copy: edit `templates/00-baseline.mdc` there, not here.

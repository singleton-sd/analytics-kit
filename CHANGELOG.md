# Changelog

## [0.4.6](https://github.com/singleton-sd/analytics-kit/compare/0.4.5...0.4.6) (2027-01-01)

## [0.4.5](https://github.com/singleton-sd/analytics-kit/compare/0.4.4...0.4.5) (2026-12-31)

## [0.4.4](https://github.com/singleton-sd/analytics-kit/compare/0.4.3...0.4.4) (2026-12-30)

## [0.4.3](https://github.com/singleton-sd/analytics-kit/compare/0.4.2...0.4.3) (2026-12-28)

### Bug Fixes

* do not report a cancelled 403 and mask dotted tokens in endpoints ([09a7f81](https://github.com/singleton-sd/analytics-kit/commit/09a7f8110ba89d2d705f2c25a567a544e353a443))
* report a non-JSON 403 after an abort and keep dotted route names ([0f364dd](https://github.com/singleton-sd/analytics-kit/commit/0f364dd158d49a89afdf0dd487dc52853af9b0fd))
* report Faro failures without delay and without losing events ([554924e](https://github.com/singleton-sd/analytics-kit/commit/554924e6c0d31ecd4bf94cf4469038424635bd6d))

## [0.4.2](https://github.com/singleton-sd/analytics-kit/compare/0.4.1...0.4.2) (2026-12-28)

### Bug Fixes

* keep stored referrers stable and drop emails used as parameter names ([e53b023](https://github.com/singleton-sd/analytics-kit/commit/e53b023f07747a5b98970e9d69d13db1aa52ea3b))
* strip more PII query parameter names and clean stored attribution ([4e7af88](https://github.com/singleton-sd/analytics-kit/commit/4e7af88ef1253a874cc1b00d58ccac0288fb88c7))

## [0.4.1](https://github.com/singleton-sd/analytics-kit/compare/0.4.0...0.4.1) (2026-12-28)

### Bug Fixes

* name the oversized lead field and keep timeout errors inside submitLead ([c380fb6](https://github.com/singleton-sd/analytics-kit/commit/c380fb6ecfcd840e9feed0e0769140cefd9e0e04))

## [0.4.0](https://github.com/singleton-sd/analytics-kit/compare/0.3.5...0.4.0) (2026-12-22)

### Features

* return status, code and retry details from submitLead ([c78e1c9](https://github.com/singleton-sd/analytics-kit/commit/c78e1c9bc7dc762b4ab7f477d1498cff11a1be55)), closes [#21](https://github.com/singleton-sd/analytics-kit/issues/21)

## [0.3.5](https://github.com/singleton-sd/analytics-kit/compare/0.3.4...0.3.5) (2026-12-20)

## [0.3.4](https://github.com/singleton-sd/analytics-kit/compare/0.3.3...0.3.4) (2026-12-19)

## [0.3.3](https://github.com/singleton-sd/analytics-kit/compare/0.3.2...0.3.3) (2026-12-19)

## [0.3.2](https://github.com/singleton-sd/analytics-kit/compare/0.3.1...0.3.2) (2026-12-18)

### Bug Fixes

* document the TimeoutError timeout-abort marker and move submitLead onto it ([20b6e47](https://github.com/singleton-sd/analytics-kit/commit/20b6e4784764e578156d6b2fbe5a0649c3f9bf21))
* fall back when AbortSignal.timeout is missing ([2fc02fe](https://github.com/singleton-sd/analytics-kit/commit/2fc02fe051e164ddaaef72a1943e89b8020d4b67))

## [0.3.1](https://github.com/singleton-sd/analytics-kit/compare/0.3.0...0.3.1) (2026-12-17)

## [0.3.0](https://github.com/singleton-sd/analytics-kit/compare/0.2.3...0.3.0) (2026-12-14)

### Features

* shared Faro failure-reporting module for api_call_failed and flow events ([61dd142](https://github.com/singleton-sd/analytics-kit/commit/61dd1424b8043c31558d03a1ba3a13e59c9f5a31))

### Bug Fixes

* emit only a dedicated flow event per failed attempt ([9173f16](https://github.com/singleton-sd/analytics-kit/commit/9173f16b1ab5308c0013501dab228ee23f12b829))
* skip Faro enqueue without window and cover fetch-reject with flow ([a7f7e1d](https://github.com/singleton-sd/analytics-kit/commit/a7f7e1d8f7cee780f00272b52a02089a82a758f7))

## [0.2.3](https://github.com/singleton-sd/analytics-kit/compare/0.2.2...0.2.3) (2026-12-06)

### Bug Fixes

* make clip() surrogate-safe so lead intake accepts emoji UTMs ([001a3bd](https://github.com/singleton-sd/analytics-kit/commit/001a3bdda6733922f021474f19dcc9af282992e5))

## [0.2.2](https://github.com/singleton-sd/analytics-kit/compare/0.2.1...0.2.2) (2026-12-06)

### Bug Fixes

* drop Umami pageview fragment and userinfo ([602a3ea](https://github.com/singleton-sd/analytics-kit/commit/602a3ead852bec5dc22a2f18ee845e64d6b47d96))
* exclude hash on Umami fallback and document v2.18 ([1fe08c8](https://github.com/singleton-sd/analytics-kit/commit/1fe08c83500b49db72cd6fb8fe544fd7d6e6cdd1))
* strip PII from Umami pageviews and landingPage userinfo ([c5a4148](https://github.com/singleton-sd/analytics-kit/commit/c5a41481728ff0373af0a6cf5fccb8ed344b30b6))

## [0.2.1](https://github.com/singleton-sd/analytics-kit/compare/0.2.0...0.2.1) (2026-12-06)

## 0.2.0 (2026-11-28)

### Features

* load Umami tracker from initAnalytics ([bbc3dcd](https://github.com/singleton-sd/analytics-kit/commit/bbc3dcde78aa781569a35a669bdf81c9784ef869))
* shared attribution helper and lead-intake client ([69de4ef](https://github.com/singleton-sd/analytics-kit/commit/69de4efc6820ec1110a7efcf32b9f64ab781c574))

### Bug Fixes

* require window before using default storage ([4203c07](https://github.com/singleton-sd/analytics-kit/commit/4203c076ef69008915d7dcb0adb27025e2dc3755))

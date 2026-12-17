#!/usr/bin/env bash
# Tests for mirror-to-github-packages.sh with a stub `npm` on PATH (no network).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
script="$here/mirror-to-github-packages.sh"
fails=0

run_case() { # name, expected exit, expected log regex, env...
  local name="$1" want_exit="$2" want_log="$3"; shift 3
  local dir; dir="$(mktemp -d)"
  mkdir -p "$dir/bin"
  cat > "$dir/bin/npm" <<'STUB'
#!/usr/bin/env bash
echo "npm $*" >> "$STUB_LOG"
case "$*" in
  "--version") echo "${STUB_NPM_VERSION:-10.9.2}" ;;
  "view @singleton-sd/analytics-kit dist-tags.latest"*) echo "$STUB_LATEST" ;;
  "view @singleton-sd/analytics-kit@"*" version --registry https://npm.pkg.github.com"*)
    [[ "$STUB_ON_GHP" == "true" ]] && echo "$STUB_LATEST" || exit 1 ;;
  "view @singleton-sd/analytics-kit@"*" dist.integrity"*) echo "$STUB_INTEGRITY" ;;
  "pack "*) printf 'tarball-bytes' > singleton-sd-analytics-kit.tgz; echo singleton-sd-analytics-kit.tgz ;;
  "publish "*) [[ "${STUB_PUBLISH_FAIL:-false}" == "true" ]] && exit 1 || true ;;
  *) echo "unexpected npm call: $*" >&2; exit 99 ;;
esac
STUB
  chmod +x "$dir/bin/npm"
  local good="sha512-$(printf 'tarball-bytes' | openssl dgst -sha512 -binary | base64 -w0)"
  local code=0
  env PATH="$dir/bin:$PATH" STUB_LOG="$dir/log" NODE_AUTH_TOKEN=stub \
    STUB_LATEST=0.3.0 STUB_ON_GHP=false STUB_INTEGRITY="$good" "$@" \
    bash "$script" >"$dir/out" 2>&1 || code=$?
  if [[ "$code" != "$want_exit" ]] || ! grep -Eq -e "$want_log" "$dir/out" "$dir/log" 2>/dev/null; then
    echo "FAIL $name (exit $code, want $want_exit)"; cat "$dir/out" "$dir/log" 2>/dev/null; fails=$((fails + 1))
  else
    echo "ok   $name"
  fi
  rm -rf "$dir"
}

run_case "publishes latest npmjs tarball to GitHub Packages" 0 \
  'npm publish singleton-sd-analytics-kit.tgz --ignore-scripts --registry https://npm.pkg.github.com .*--provenance=false --tag latest$'
run_case "skips a version already on GitHub Packages" 0 'already on GitHub Packages' STUB_ON_GHP=true
run_case "refuses an integrity mismatch" 1 'does not match npmjs' STUB_INTEGRITY=sha512-wrong
run_case "refuses a prerelease latest" 1 'not a plain X.Y.Z' STUB_LATEST=0.4.0-rc.1
run_case "dry run passes --dry-run" 0 '--tag latest --dry-run$' DRY_RUN=true
run_case "publish failure fails the run" 1 'npm publish' STUB_PUBLISH_FAIL=true
run_case "refuses npm older than 10" 1 'need npm >= 10' STUB_NPM_VERSION=9.8.1
run_case "requires NODE_AUTH_TOKEN" 1 'NODE_AUTH_TOKEN must be set' NODE_AUTH_TOKEN=

exit "$fails"

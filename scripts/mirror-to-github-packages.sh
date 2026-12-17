#!/usr/bin/env bash
# Mirror the latest @singleton-sd/analytics-kit release from registry.npmjs.org
# to GitHub Packages, byte for byte (issue #12).
#
# Downloads the exact tarball npmjs serves, checks its sha512 against the
# integrity npmjs records, and publishes that file to npm.pkg.github.com.
# No install, no build, no package scripts. Idempotent: a version already on
# GitHub Packages is skipped, so a re-run after a partial failure finishes or
# does nothing.
#
# Env: NODE_AUTH_TOKEN (packages: write, GitHub Packages only),
#      DRY_RUN=true (optional; npm publish --dry-run).
set -euo pipefail

NAME="@singleton-sd/analytics-kit"
NPMJS="https://registry.npmjs.org"
GHP="https://npm.pkg.github.com"

: "${NODE_AUTH_TOKEN:?NODE_AUTH_TOKEN must be set (GitHub Packages)}"

# npm >= 10 lets CLI flags win over the tarball's publishConfig (provenance: true);
# GitHub Packages has no provenance and this job has no id-token.
npm_major="$(npm --version | cut -d. -f1)"
if (( npm_major < 10 )); then
  echo "Refusing to mirror: npm $(npm --version) may let publishConfig.provenance override --provenance=false; need npm >= 10." >&2
  exit 1
fi
DRY_RUN="${DRY_RUN:-false}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"

# Anonymous reads from npmjs: the user config holds no auth for it.
# Only npmjs latest is mirrored, so --tag latest never moves latest back.
VERSION="$(npm view "$NAME" dist-tags.latest --registry "$NPMJS")"
if [[ ! "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "Refusing to mirror: '$VERSION' is not a plain X.Y.Z release." >&2
  exit 1
fi

# --userconfig scopes the token to GitHub Packages only.
cat > "$work/.npmrc-ghp" <<NPMRC
@singleton-sd:registry=$GHP
//npm.pkg.github.com/:_authToken=\${NODE_AUTH_TOKEN}
NPMRC

if npm view "$NAME@$VERSION" version --registry "$GHP" --userconfig "$work/.npmrc-ghp" >/dev/null 2>&1; then
  echo "$NAME@$VERSION is already on GitHub Packages; nothing to do."
  exit 0
fi

expected="$(npm view "$NAME@$VERSION" dist.integrity --registry "$NPMJS")"
tarball="$(npm pack "$NAME@$VERSION" --registry "$NPMJS" --silent)"
actual="sha512-$(openssl dgst -sha512 -binary "$tarball" | base64 -w0)"
if [[ "$actual" != "$expected" ]]; then
  echo "Refusing to mirror: $tarball integrity $actual does not match npmjs $expected." >&2
  exit 1
fi

args=(publish "$tarball" --ignore-scripts --registry "$GHP" --userconfig "$work/.npmrc-ghp"
  --provenance=false --tag latest)
if [[ "$DRY_RUN" == "true" ]]; then
  args+=(--dry-run)
fi
npm "${args[@]}"
echo "Mirrored $NAME@$VERSION to GitHub Packages ($expected)."

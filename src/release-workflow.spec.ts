import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const workflow = readFileSync(path.join(repoRoot, '.github/workflows/release.yml'), 'utf8');
const releaseConfig = readFileSync(path.join(repoRoot, '.release-it.js'), 'utf8');

/** Text of one top-level job, from its `  name:` key to the next job key. */
function job(name: string): string {
  const lines = workflow.split('\n');
  const start = lines.indexOf(`  ${name}:`);
  assert.notEqual(start, -1, `job ${name} not found`);
  let end = lines.findIndex((line, i) => i > start && /^ {2}[a-z][a-z0-9-]*:\s*$/.test(line));
  if (end === -1) end = lines.length;
  return lines.slice(start, end).join('\n');
}

/** Lines that are not comments, so the checks read only what runs. */
function code(text: string): string {
  return text
    .split('\n')
    .filter((line) => !/^\s*#/.test(line))
    .join('\n');
}

describe('release workflow (.github#110 split)', () => {
  it('prepare runs repo code with no credentials', () => {
    const prepare = code(job('prepare'));
    assert.match(prepare, /pnpm install --frozen-lockfile/);
    assert.match(prepare, /--no-git\.commit --no-git\.tag --no-git\.push/);
    assert.match(prepare, /--no-npm\.publish --no-github\.release/);
    assert.match(prepare, /persist-credentials: false/);
    assert.doesNotMatch(prepare, /id-token/);
    assert.doesNotMatch(prepare, /secrets\./);
    assert.doesNotMatch(prepare, /release-app-token/);
  });

  it('publish runs no repo code', () => {
    const publish = code(job('publish'));
    assert.match(publish, /id-token:\s*write/);
    assert.doesNotMatch(publish, /\bpnpm\b|\bnpx\b|release-it|scripts\//);
    assert.doesNotMatch(publish, /npm (install|ci|run)\b(?! -g npm@11\.5\.1)/);
    assert.doesNotMatch(publish, /(^|[\s;&|(])node\s/m);
    assert.match(publish, /npm publish "\$\{tgz_path\}" --ignore-scripts/);
    assert.match(publish, /persist-credentials: false/);
  });

  it('publishes with OIDC Trusted Publishing, provenance, and public access', () => {
    assert.doesNotMatch(code(workflow), /secrets\.NPM_TOKEN|NPM_TOKEN:/);
    assert.doesNotMatch(code(workflow), /registry-url:/);
    assert.match(workflow, /npm@11\.5\.1/);
    assert.match(workflow, /--ignore-scripts --access public --provenance/);
    assert.match(releaseConfig, /--access',\s*'public'/);
    assert.match(releaseConfig, /--provenance/);
    assert.match(releaseConfig, /requireBranch:\s*'main'/);
  });

  it('mints the App token from Key Vault, scoped to this repository', () => {
    const publish = code(job('publish'));
    assert.match(publish, /singleton-sd\/\.github\/actions\/release-app-token@v1/);
    assert.match(publish, /key-vault-name: \$\{\{ vars\.AZURE_RELEASE_KEY_VAULT_NAME \}\}/);
    assert.match(publish, /repositories:\s*\$\{\{\s*github\.event\.repository\.name\s*\}\}/);
  });

  it('only releases the commit prepare validated', () => {
    const publish = code(job('publish'));
    assert.match(publish, /git rev-parse HEAD\)" == "\$\{PREPARED_SHA\}"/);
    assert.match(publish, /\[\[ "\$\{tip\}" == "\$\{PREPARED_SHA\}" \]\]/);
    assert.match(publish, /push --atomic --no-verify origin HEAD:main "refs\/tags\/\$\{VERSION\}"/);
    assert.match(publish, /chore\(release\): v\$\{VERSION\} \[skip ci\]/);
    assert.match(publish, /is not one major, minor or patch step above/);
  });
});

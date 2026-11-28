import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const distDir = path.dirname(fileURLToPath(import.meta.url));

function importSpecifiersOf(file: string): string[] {
  const source = readFileSync(file, 'utf8');
  return [...source.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1]!);
}

function collectGraph(entry: string): { files: string[]; external: Set<string> } {
  const seen = new Set<string>();
  const external = new Set<string>();
  const queue = [entry];

  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) {
      continue;
    }
    seen.add(file);

    for (const specifier of importSpecifiersOf(file)) {
      if (specifier.startsWith('.')) {
        queue.push(path.resolve(path.dirname(file), specifier));
      } else {
        external.add(specifier);
      }
    }
  }

  return { files: [...seen], external };
}

describe('public entry point boundary', () => {
  it('keeps Node built-ins out of the browser-facing graph', () => {
    const { external } = collectGraph(path.join(distDir, 'index.js'));
    const offenders = [...external].filter((specifier) => specifier.startsWith('node:'));
    assert.deepEqual(
      offenders,
      [],
      `the root entry point must stay isomorphic, found: ${offenders.join(', ')}`,
    );
  });
});

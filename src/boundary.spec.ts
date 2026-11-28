import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const distDir = path.dirname(fileURLToPath(import.meta.url));

const BARE_BUILTINS = new Set(builtinModules.filter((name) => !name.startsWith('node:')));

function importSpecifiersFromSource(source: string): string[] {
  const fromImports = [...source.matchAll(/\bfrom\s+'([^']+)'/g)].map((match) => match[1]!);
  const sideEffect = [...source.matchAll(/(?:^|;)\s*import\s+'([^']+)';/gm)].map(
    (match) => match[1]!,
  );
  const dynamicImports = [...source.matchAll(/\bimport\s*\(\s*'([^']+)'\s*\)/g)].map(
    (match) => match[1]!,
  );
  return [...fromImports, ...sideEffect, ...dynamicImports];
}

function importSpecifiersOf(file: string): string[] {
  return importSpecifiersFromSource(readFileSync(file, 'utf8'));
}

function isNodeBuiltin(specifier: string): boolean {
  if (specifier.startsWith('node:')) {
    return true;
  }
  return BARE_BUILTINS.has(specifier);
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

function offendersOf(external: Iterable<string>): string[] {
  return [...external].filter((specifier) => isNodeBuiltin(specifier));
}

describe('public entry point boundary', () => {
  it('keeps Node built-ins out of the browser-facing graph', () => {
    const { external } = collectGraph(path.join(distDir, 'index.js'));
    assert.deepEqual(
      offendersOf(external),
      [],
      `the root entry point must stay isomorphic, found: ${offendersOf(external).join(', ')}`,
    );
  });

  it('detects side-effect node imports', () => {
    assert.deepEqual(importSpecifiersFromSource("import { join } from 'node:path';\n"), [
      'node:path',
    ]);
    assert.deepEqual(importSpecifiersFromSource("import 'node:fs';\n"), ['node:fs']);
    assert.ok(offendersOf(['node:fs']).includes('node:fs'));
  });

  it('flags reachable bare Node built-in specifiers', () => {
    assert.deepEqual(offendersOf(['fs', '@scope/pkg']), ['fs']);
    assert.equal(isNodeBuiltin('fs'), true);
    assert.equal(isNodeBuiltin('node:fs'), true);
    assert.equal(isNodeBuiltin('@scope/pkg'), false);
  });

  it('detects literal dynamic imports of Node built-ins and relative modules', () => {
    assert.deepEqual(importSpecifiersFromSource("export const load = () => import('node:fs');\n"), [
      'node:fs',
    ]);
    assert.deepEqual(
      importSpecifiersFromSource("export const load = () => import('./dep.js');\n"),
      ['./dep.js'],
    );
    assert.ok(offendersOf(['node:fs']).includes('node:fs'));
  });

  it('follows relative dynamic imports when scanning the graph', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'boundary-'));
    try {
      writeFileSync(path.join(dir, 'entry.js'), "export const load = () => import('./dep.js');\n");
      writeFileSync(path.join(dir, 'dep.js'), "import 'node:fs';\n");
      const { external } = collectGraph(path.join(dir, 'entry.js'));
      assert.deepEqual(offendersOf(external), ['node:fs']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

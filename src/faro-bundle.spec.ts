import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

import * as esbuild from 'esbuild';

const distDir = path.dirname(fileURLToPath(import.meta.url));
const GZIP_BUDGET = 25 * 1024;

describe('Faro lazy chunk budget', () => {
  it('keeps Faro SDK code out of the eager entry and under 25 KB gzip', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'faro-bundle-'));
    try {
      const entry = path.join(dir, 'entry.js');
      const outfileDir = path.join(dir, 'out');
      const distIndex = path.join(distDir, 'index.js');
      writeFileSync(
        entry,
        `import { reportApiCallFailed } from ${JSON.stringify(distIndex)};\nreportApiCallFailed('server', 500, '/v1/x');\n`,
      );

      await esbuild.build({
        absWorkingDir: path.resolve(distDir, '..'),
        bundle: true,
        entryPoints: [entry],
        format: 'esm',
        minify: true,
        outdir: outfileDir,
        platform: 'browser',
        splitting: true,
        write: true,
      });

      const jsFiles = readdirSync(outfileDir)
        .filter((name) => name.endsWith('.js'))
        .map((name) => path.join(outfileDir, name));
      const entryFiles = jsFiles.filter((file) => path.basename(file) === 'entry.js');
      const lazyFiles = jsFiles.filter((file) => path.basename(file) !== 'entry.js');
      assert.ok(entryFiles.length >= 1, 'expected an entry chunk');

      let entryGzip = 0;
      for (const file of entryFiles) {
        const source = readFileSync(file, 'utf8');
        assert.equal(
          source.includes('initializeFaro'),
          false,
          'entry chunk contains initializeFaro',
        );
        assert.equal(source.includes('@grafana'), false, 'entry chunk contains @grafana');
        entryGzip += gzipSync(readFileSync(file)).length;
      }

      let lazyGzip = 0;
      for (const file of lazyFiles) {
        lazyGzip += gzipSync(readFileSync(file)).length;
      }

      assert.ok(
        lazyGzip <= GZIP_BUDGET,
        `lazy Faro chunks were ${lazyGzip} bytes gzip (budget ${GZIP_BUDGET}); entry gzip ${entryGzip}`,
      );
      assert.ok(lazyFiles.length >= 1, 'expected at least one lazy chunk for the Faro SDK');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('keeps Faro out of a single-file bundle that only sends leads', async () => {
    const result = await esbuild.build({
      bundle: true,
      format: 'iife',
      minify: true,
      platform: 'browser',
      stdin: {
        contents: `import { submitLead } from './index.js';\nwindow.send = submitLead;\n`,
        resolveDir: distDir,
      },
      write: false,
    });
    const source = result.outputFiles[0]?.text ?? '';
    assert.ok(source.includes('/v1/leads'));
    assert.equal(source.includes('initializeFaro'), false);
    assert.ok(source.length < 10 * 1024, `${source.length} bytes`);
  });
});

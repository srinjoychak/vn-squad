import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const FAKE = `#!/usr/bin/env node
require('fs').writeFileSync(process.env.FAKE_LOG, JSON.stringify(process.argv.slice(2)));
`;

for (const pkg of ['scripts', 'codex-vnsq/scripts', 'agy-vnsq/scripts']) {
  for (const cli of ['claude', 'codex']) {
    test(`${pkg}/${cli}-ask.js: a flag before the prompt is not the prompt`, () => {
      const dir = mkdtempSync(join(tmpdir(), 'ask-test-'));
      writeFileSync(join(dir, cli), FAKE);
      chmodSync(join(dir, cli), 0o755);
      const log = join(dir, 'log.json');
      spawnSync(process.execPath, [join(root, pkg, `${cli}-ask.js`), '--model', 'm1', 'the question', '--work-dir', dir],
        { env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, FAKE_LOG: log } });
      const argv = JSON.parse(readFileSync(log));
      assert.ok(argv.includes('the question'), argv.join(' '));
      assert.equal(argv[argv.indexOf('--model') + 1], 'm1');
      if (cli === 'claude') assert.ok(!argv[argv.indexOf('--allowedTools') + 1].includes('Bash'));
    });
  }
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const scripts = execFileSync('git', ['ls-files', '*.sh'], { cwd: root, encoding: 'utf8' }).trim().split('\n');

for (const file of scripts) {
  test(`${file} has LF endings and parses`, () => {
    assert.ok(!readFileSync(join(root, file), 'utf8').includes('\r'), 'contains CR');
    execFileSync('bash', ['-n', file], { cwd: root });
  });
}

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');

// Gemini CLI is gone. What may still say "gemini" is Antigravity's own naming
// (model IDs and names, its ~/.gemini folder) and the removal of old installs.
const ALLOWED = [
  /gemini-(helium|\d)[\w.-]*/gi,               // AGY model IDs
  /Gemini (\d[\d.]* )?(Flash|Pro|Helium|Hydrogen)( \(\w+\))?/g, // AGY model names
  /\.gemini\b/g,                               // AGY's config folder
  /'\.gemini'/g,
  /\bGEMINI\.md\b/g,                           // rules file AGY reads
];

test('no Gemini CLI or agent references remain', () => {
  const lines = execFileSync('git', ['grep', '-in', 'gemini', '--', '.',
    ':!docs/plans', ':!.claude/agent-memory', ':!tests/no-gemini.test.mjs', ':!tests/deploy.test.mjs',
    ':!codex-vnsq/scripts/uninstall-codex-vnsq.sh'], { cwd: root, encoding: 'utf8' })
    .trim().split('\n').filter(Boolean);
  // Deploy scripts name old files in order to remove them, and tag those lines.
  const left = lines.filter((line) => !/legacy-gemini/.test(line)).filter((line) => {
    const text = line.replace(/^[^:]+:\d+:/, '');
    return /gemini/i.test(ALLOWED.reduce((t, re) => t.replace(re, ''), text));
  });
  assert.deepEqual(left, []);
});

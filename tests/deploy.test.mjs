import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');

// Scripts run from an unrelated directory against a throwaway HOME.
function sandbox() {
  const home = mkdtempSync(join(tmpdir(), 'deploy-test-'));
  const put = (path, text) => {
    mkdirSync(join(home, path, '..'), { recursive: true });
    writeFileSync(join(home, path), text);
  };
  const run = (script) => execFileSync('bash', [join(root, script)],
    { cwd: home, env: { ...process.env, HOME: home, CODEX_HOME: join(home, '.codex') }, stdio: 'pipe' });
  const backups = (dir, name) => readdirSync(join(home, dir)).filter((f) => f.startsWith(`${name}.bak-`))
    .map((f) => readFileSync(join(home, dir, f), 'utf8'));
  return { home, put, run, backups, has: (p) => existsSync(join(home, p)) };
}

test('codex deploy and uninstall keep what is not ours', () => {
  const s = sandbox();
  s.put('.codex/skills/mine/SKILL.md', 'mine');
  s.put('.codex/AGENTS.md', 'my rules');
  s.put('.codex/skills/vn-gemini/SKILL.md', 'runs gemini-ask.js');
  s.run('codex-vnsq/scripts/deploy-codex-vnsq.sh');
  assert.ok(s.has('.codex/skills/mine/SKILL.md'));
  assert.ok(s.has('.codex/skills/vn-agy/SKILL.md'));
  assert.ok(!s.has('.codex/skills/vn-gemini'));
  assert.deepEqual(s.backups('.codex', 'AGENTS.md'), ['my rules']);
  s.put('.codex/AGENTS.md', 'rewritten by me');
  s.run('codex-vnsq/scripts/uninstall-codex-vnsq.sh');
  assert.ok(s.has('.codex/AGENTS.md'));
  assert.ok(s.has('.codex/skills/mine/SKILL.md'));
});

test('claude deploy backs up CLAUDE.md and removes only old vn-squad files', () => {
  const s = sandbox();
  s.put('.claude/CLAUDE.md', 'my rules');
  s.put('.claude/commands/gemini.md', 'runs scripts/gemini-ask.js');
  s.put('.claude/agents/gemini-worker.md', 'my own unrelated agent');
  s.run('claude-vnsq/scripts/deploy-vn-squad.sh');
  assert.deepEqual(s.backups('.claude', 'CLAUDE.md'), ['my rules']);
  assert.ok(!s.has('.claude/commands/gemini.md'));
  assert.ok(s.has('.claude/agents/gemini-worker.md'));
});

test('agy deploy removes the old skill', () => {
  const s = sandbox();
  s.put('.gemini/skills/vn-gemini/SKILL.md', 'runs gemini-ask.js');
  s.put('.gemini/skills/mine/SKILL.md', 'mine');
  s.run('agy-vnsq/scripts/deploy-agy-squad.sh');
  assert.ok(!s.has('.gemini/skills/vn-gemini'));
  assert.ok(s.has('.gemini/skills/mine/SKILL.md'));
  assert.ok(s.has('.gemini/skills/vn-agy/SKILL.md'));
});

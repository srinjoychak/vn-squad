import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, existsSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');

// Stand-in worker: the prompt says what it does in its worktree.
const WORKER = `const fs = require('fs'), { execFileSync } = require('child_process');
const [prompt, , dir] = process.argv.slice(2);
if (prompt.includes('edit') || prompt.includes('commit')) fs.writeFileSync(dir + '/result.txt', 'work');
if (prompt.includes('commit')) {
  execFileSync('git', ['-C', dir, 'add', '-A']);
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'w']);
}
console.log(JSON.stringify({ summary: 'did ' + prompt }));
process.exit(prompt.includes('fail') ? 1 : 0);
`;

function dispatch(lines, ...flags) {
  const repo = join(realpathSync(mkdtempSync(join(tmpdir(), 'vnsq-test-'))), 'repo');
  const scripts = join(repo, 'codex-vnsq/scripts');
  mkdirSync(scripts, { recursive: true });
  copyFileSync(join(root, 'codex-vnsq/scripts/vn-dispatch.js'), join(scripts, 'vn-dispatch.js'));
  writeFileSync(join(scripts, 'codex-ask.js'), WORKER);
  writeFileSync(join(repo, '.gitignore'), '.worktrees/\n');
  writeFileSync(join(repo, 'package.json'), '{"type":"commonjs"}');
  writeFileSync(join(scripts, 'package.json'), '{"type":"module"}');
  writeFileSync(join(scripts, 'codex-ask.js'), WORKER.replace(/const fs = require.*\n/,
    "import fs from 'node:fs';\nimport { execFileSync } from 'node:child_process';\n"));
  const git = (...a) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { stdio: 'pipe' });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'seed');
  const r = spawnSync(process.execPath, [join(scripts, 'vn-dispatch.js'), ...flags], { input: lines, encoding: 'utf8' });
  return { ...r, out: r.stdout ? JSON.parse(r.stdout) : null };
}

test('reports every task and keeps failed work', () => {
  const r = dispatch('[codex] edit then fail\n[codex] fail quietly\n');
  assert.equal(r.status, 1);
  const [edited, quiet] = r.out.results;
  assert.ok(existsSync(join(edited.worktree, 'result.txt')), 'uncommitted work was deleted');
  assert.ok(!existsSync(quiet.worktree), 'empty worktree should be removed');
});

test('--cleanup removes only worktrees with nothing to lose', () => {
  const r = dispatch('[codex] edit\n[codex] commit\n[codex] look\n', '--cleanup');
  assert.equal(r.status, 0, r.stderr);
  const [edited, committed, looked] = r.out.results;
  assert.ok(existsSync(join(edited.worktree, 'result.txt')));
  assert.ok(existsSync(join(committed.worktree, 'result.txt')));
  assert.ok(!existsSync(looked.worktree));
  assert.equal(edited.kept, true);
});

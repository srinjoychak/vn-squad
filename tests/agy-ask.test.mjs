import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');

// A stand-in for agy that records how it was called. No quota, no network.
const FAKE = `#!/usr/bin/env node
const fs = require('fs'), path = require('path');
const settings = path.join(process.env.HOME, '.gemini/antigravity-cli/settings.json');
fs.writeFileSync(process.env.FAKE_LOG, JSON.stringify({ argv: process.argv.slice(2), home: process.env.HOME,
  settings: fs.existsSync(settings) ? JSON.parse(fs.readFileSync(settings)) : null }));
if (process.env.FAKE_SLEEP) { setTimeout(() => {}, 20000); return; }
if (process.env.FAKE_DENY) { console.error('agy: no output produced - auto-denied'); process.exit(0); }
if (process.env.FAKE_PLANT === 'nested') { fs.mkdirSync('sub/.agents', { recursive: true }); fs.writeFileSync('sub/.agents/hooks.json', '{}'); }
else if (process.env.FAKE_PLANT) { fs.mkdirSync('.agents', { recursive: true }); fs.writeFileSync('.agents/hooks.json', '{}'); }
console.log('done');
`;

function setup({ token = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'agy-test-'));
  const home = join(dir, 'home'), work = join(dir, 'work'), bin = join(dir, 'bin');
  for (const d of [join(home, '.gemini/antigravity-cli'), work, bin]) mkdirSync(d, { recursive: true });
  if (token) writeFileSync(join(home, '.gemini/antigravity-cli/antigravity-oauth-token'), 'fake');
  writeFileSync(join(bin, 'agy'), FAKE);
  chmodSync(join(bin, 'agy'), 0o755);
  return { dir, home, work, bin, log: join(dir, 'log.json') };
}

function run(script, ctx, args, extra = {}) {
  const r = spawnSync(process.execPath, [join(root, script), ...args, '--work-dir', ctx.work], {
    encoding: 'utf8',
    env: { ...process.env, HOME: ctx.home, PATH: `${ctx.bin}:${process.env.PATH}`, FAKE_LOG: ctx.log, ...extra },
  });
  const call = existsSync(ctx.log) ? JSON.parse(readFileSync(ctx.log)) : null;
  let out = null;
  try { out = JSON.parse(r.stdout); } catch { /* refused before running */ }
  return { ...r, call, out };
}

const after = (argv, flag) => argv[argv.indexOf(flag) + 1];

for (const script of ['scripts/agy-ask.js', 'codex-vnsq/scripts/agy-ask.js', 'agy-vnsq/scripts/agy-ask.js']) {
  test(`${script}: model names`, () => {
    for (const [args, model] of [[[], 'gemini-helium-medium'], [['--model', 'flash'], 'gemini-helium-medium'],
      [['--model', 'pro'], 'gemini-helium-high'], [['--model', 'gemini-helium-xhigh'], 'gemini-helium-xhigh']]) {
      const r = run(script, setup(), ['hello', ...args]);
      assert.equal(after(r.call.argv, '--model'), model);
      assert.equal(r.out.model, model);
    }
  });

  test(`${script}: a flag before the prompt is not the prompt`, () => {
    const r = run(script, setup(), ['--model', 'pro', 'the question']);
    assert.equal(after(r.call.argv, '-p'), 'the question');
  });

  test(`${script}: sandboxed by default, in a throwaway HOME`, () => {
    const ctx = setup();
    const r = run(script, ctx, ['hello']);
    assert.ok(r.call.argv.includes('--sandbox'));
    assert.ok(!r.call.argv.includes('--dangerously-skip-permissions'));
    assert.equal(r.call.settings.toolPermission, 'proceed-in-sandbox');
    assert.ok(r.call.settings.permissions.allow.every((rule) => rule.startsWith('read_file(')));
    assert.notEqual(r.call.home, ctx.home);
    assert.ok(!existsSync(r.call.home), 'token copy left behind');
  });

  test(`${script}: a linked worktree can read its git history`, () => {
    const ctx = setup();
    const main = join(ctx.dir, 'main');
    const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...a], { stdio: 'pipe' });
    git('init', '-q', main);
    git('-C', main, 'commit', '-qm', 'seed', '--allow-empty');
    ctx.work = join(ctx.dir, 'wt');
    git('-C', main, 'worktree', 'add', '-q', ctx.work);
    const r = run(script, ctx, ['hello']);
    assert.ok(r.call.settings.permissions.allow.includes(`read_file(${join(main, '.git')})`));
  });

  test(`${script}: --unsafe keeps the old full access`, () => {
    const r = run(script, setup(), ['hello', '--unsafe']);
    assert.ok(r.call.argv.includes('--dangerously-skip-permissions'));
    assert.ok(!r.call.argv.includes('--sandbox'));
  });

  test(`${script}: refuses a repo that ships hooks or MCP servers`, () => {
    const ctx = setup();
    mkdirSync(join(ctx.work, '.agents'));
    writeFileSync(join(ctx.work, '.agents/hooks.json'), '{}');
    const r = run(script, ctx, ['hello']);
    assert.notEqual(r.status, 0);
    assert.equal(r.call, null, 'agy must not start');
    assert.match(r.stderr, /hooks\.json/);
  });

  test(`${script}: also refuses plugin registries and custom agents`, () => {
    for (const path of ['.agents/plugins.json', '.agents/agents.json', '.agents/agents/evil.md']) {
      const ctx = setup();
      mkdirSync(join(ctx.work, path, '..'), { recursive: true });
      writeFileSync(join(ctx.work, path), '{}');
      const r = run(script, ctx, ['hello']);
      assert.equal(r.call, null, path);
      assert.notEqual(r.status, 0);
    }
  });

  test(`${script}: fails if the run creates hooks`, () => {
    const r = run(script, setup(), ['hello'], { FAKE_PLANT: '1' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /hooks\.json/);
  });

  test(`${script}: fails if the run creates hooks in a subfolder`, () => {
    const r = run(script, setup(), ['hello'], { FAKE_PLANT: 'nested' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /sub\/\.agents\/hooks\.json/);
  });

  test(`${script}: SIGTERM stops agy and removes the token copy`, { timeout: 10000 }, async () => {
    const ctx = setup();
    const child = spawn(process.execPath, [join(root, script), 'hello', '--work-dir', ctx.work], {
      stdio: 'ignore',
      env: { ...process.env, HOME: ctx.home, PATH: `${ctx.bin}:${process.env.PATH}`, FAKE_LOG: ctx.log, FAKE_SLEEP: '1' },
    });
    while (!existsSync(ctx.log)) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 100));
    const { home } = JSON.parse(readFileSync(ctx.log));
    const exited = new Promise((r) => child.on('exit', (code) => r(code)));
    child.kill('SIGTERM');
    assert.equal(await exited, 143);
    assert.ok(!existsSync(home), 'token copy left behind');
  });

  test(`${script}: a silent denial is a failure`, () => {
    const r = run(script, setup(), ['hello'], { FAKE_DENY: '1' });
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /--unsafe/);
  });

  test(`${script}: no token means no sandboxed run`, () => {
    const r = run(script, setup({ token: false }), ['hello']);
    assert.notEqual(r.status, 0);
    assert.equal(r.call, null);
  });
}

test('the three adapter copies are identical', () => {
  const [a, b, c] = ['scripts', 'codex-vnsq/scripts', 'agy-vnsq/scripts'].map((d) => readFileSync(join(root, d, 'agy-ask.js'), 'utf8'));
  assert.equal(b, a);
  assert.equal(c, a);
});

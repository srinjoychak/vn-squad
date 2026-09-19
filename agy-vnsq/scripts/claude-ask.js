#!/usr/bin/env node
/**
 * claude-ask.js — Lightweight Claude CLI adapter for Agy-VN-Squad
 *
 * Calls the Claude CLI directly in headless mode.
 */

import { spawnSync } from 'node:child_process';

// --- Windows CLI resolution -------------------------------------------------
// npm global binaries on Windows are .cmd shims. Node cannot exec them directly
// (ENOENT bare; EINVAL on .cmd under the CVE-2024-27980 hardening), and routing
// through `shell: true` hands the command line to cmd.exe, which does NOT treat
// \" as an escaped quote (-> command injection), truncates the line at any
// newline (-> silent loss of multi-line prompts), and expands %VAR% even inside
// double quotes (-> env-var/secret leakage). All three were reproduced.
//
// Instead: read the .cmd shim, extract the JS entry point it invokes, and spawn
// `node <entry>` with shell:false -- Node then applies its own correct Windows
// argument escaping. POSIX is unchanged: the bare binary is spawned directly.
//
// Kept self-contained rather than a shared import on purpose: the deploy scripts
// copy each adapter as a single standalone file into install targets that have
// no lib/ directory alongside it.
import { join as __cliJoin, delimiter as __cliDelim } from 'node:path';
import { existsSync as __cliExists, readFileSync as __cliRead } from 'node:fs';

const IS_WIN = process.platform === 'win32';

function resolveCli(bin) {
  if (!IS_WIN) return { command: bin, prefix: [] };
  for (const dir of (process.env.PATH || '').split(__cliDelim)) {
    if (!dir) continue;
    const shim = __cliJoin(dir, `${bin}.cmd`);
    if (!__cliExists(shim)) continue;
    try {
      const m = __cliRead(shim, 'utf8').match(/"%dp0%\\(.+?\.js)"/i);
      if (!m) continue;
      const entry = __cliJoin(dir, m[1]);
      if (__cliExists(entry)) return { command: process.execPath, prefix: [entry] };
    } catch { /* unreadable shim -- fall through to the bare binary name */ }
  }
  return { command: bin, prefix: [] };
}
// ----------------------------------------------------------------------------


// --- Parse args ---
const args = process.argv.slice(2);
const promptIdx = args.findIndex(a => !a.startsWith('--'));
const prompt = promptIdx !== -1 ? args[promptIdx] : null;
const modelFlag = args.indexOf('--model');
const model = modelFlag !== -1 ? args[modelFlag + 1] : null;
const workDirFlag = args.indexOf('--work-dir');
const workDir = workDirFlag !== -1 ? args[workDirFlag + 1] : process.cwd();
const unsafe = args.includes('--unsafe');

if (!prompt) {
  console.error('Usage: node scripts/claude-ask.js "<prompt>" [--model sonnet|opus] [--work-dir <path>] [--unsafe]');
  process.exit(1);
}

// --- Permissions ---
const permArgs = unsafe
  ? ['--dangerously-skip-permissions']
  : ['--allowedTools', 'Edit,Write,Bash,Glob,Grep,Read'];

// --- Main ---
const cliArgs = ['-p', prompt, '--output-format', 'json', ...permArgs];
if (model) cliArgs.push('--model', model);

const MAX_BUFFER = 32 * 1024 * 1024;
const { command: __cliCmd, prefix: __cliPrefix } = resolveCli('claude');
const result = spawnSync(__cliCmd, [...__cliPrefix, ...cliArgs], {
  shell: false,
  cwd: workDir,
  env: process.env,
  encoding: 'utf8',
  maxBuffer: MAX_BUFFER,
  stdio: ['ignore', 'pipe', 'pipe'],
});

if (result.error) {
  console.error('Failed to spawn claude CLI:', result.error.message);
  process.exit(1);
}

// Check for buffer truncation
if (result.stdout && result.stdout.length >= MAX_BUFFER * 0.9) {
  console.error('WARNING: output near buffer limit (32MB), response may be truncated');
}

let summary = '';
let tokenUsage = undefined;
let exitCode = result.status;

try {
  const parsed = JSON.parse(result.stdout.trim());
  summary = parsed.result ?? '';
  tokenUsage = parsed.usage ? {
    input: parsed.usage.input_tokens ?? 0,
    output: parsed.usage.output_tokens ?? 0,
    total: (parsed.usage.input_tokens ?? 0) + (parsed.usage.output_tokens ?? 0)
  } : undefined;
} catch (e) {
  summary = result.stdout.trim() || result.stderr.trim();
}

const output = {
  summary,
  model: model ?? 'claude-3-5-sonnet',
  exitCode,
  tokenUsage,
};

process.stdout.write(JSON.stringify(output, null, 2) + '\n');
process.exit(exitCode ?? 0);

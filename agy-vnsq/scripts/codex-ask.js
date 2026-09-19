#!/usr/bin/env node
/**
 * codex-ask.js — Lightweight Codex CLI adapter for Agy-VN-Squad
 *
 * Calls the Codex CLI in non-interactive (exec) mode.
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

if (!prompt) {
  console.error('Usage: node scripts/codex-ask.js "<prompt>" [--model model] [--work-dir <path>]');
  process.exit(1);
}

// --- Main ---
const cliArgs = ['exec', '--json', prompt];
if (model) cliArgs.push('--model', model);

const MAX_BUFFER = 32 * 1024 * 1024;
const { command: __cliCmd, prefix: __cliPrefix } = resolveCli('codex');
const result = spawnSync(__cliCmd, [...__cliPrefix, ...cliArgs], {
  shell: false,
  cwd: workDir,
  env: process.env,
  encoding: 'utf8',
  maxBuffer: MAX_BUFFER,
  stdio: ['ignore', 'pipe', 'pipe'],
});

if (result.error) {
  console.error('Failed to spawn codex CLI:', result.error.message);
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
  const lines = (result.stdout ?? '').split('\n').filter(l => l.trim());
  for (const line of lines) {
    const parsed = JSON.parse(line);
    if (parsed.type === 'item.completed' && parsed.item?.type === 'agent_message') {
      summary = parsed.item.text ?? '';
    }
    if (parsed.type === 'turn.completed' && parsed.usage) {
      tokenUsage = {
        input: parsed.usage.input_tokens ?? 0,
        output: parsed.usage.output_tokens ?? 0,
        total: (parsed.usage.input_tokens ?? 0) + (parsed.usage.output_tokens ?? 0)
      };
    }
  }
} catch (e) {
  summary = result.stdout.trim() || result.stderr.trim();
}

const output = {
  summary,
  model: model ?? 'gpt-5.4-mini',
  exitCode,
  tokenUsage,
};

process.stdout.write(JSON.stringify(output, null, 2) + '\n');
process.exit(exitCode ?? 0);

#!/usr/bin/env node
/**
 * agy-ask.js — Lightweight Antigravity CLI adapter for VN-Squad v2
 *
 * Calls the Antigravity CLI (`agy`) directly (no Docker) with isolated auth.
 *
 * Usage:
 *   node agy-ask.js "<prompt>" [--model flash|pro|<agy model id>] [--work-dir <path>] [--unsafe]
 *
 * By default agy runs sandboxed: it can change files under the work dir, but its
 * shell has no network and sees nothing else, so it cannot install packages or
 * commit from a linked worktree. --unsafe skips all permission checks.
 * The sandbox is applied on Linux only; elsewhere the run is unsandboxed.
 *
 * This file is copied verbatim to codex-vnsq/scripts/ and agy-vnsq/scripts/.
 */

import { join, resolve } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { mkdtemp, mkdir, copyFile, rm, chmod } from 'node:fs/promises';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';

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
let prompt = null;
let model = 'flash';
let workDirArg = process.cwd();
let unsafe = false;
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--model') model = args[++i] ?? model;
  else if (args[i] === '--work-dir') workDirArg = args[++i] ?? workDirArg;
  else if (args[i] === '--unsafe') unsafe = true;
  else if (!args[i].startsWith('--')) prompt ??= args[i];
}
// Resolve to absolute: agy resolves --add-dir relative to its own cwd (already
// workDir), so a relative value would double up into a wrong nested path.
const workDir = resolve(workDirArg);

if (!prompt) {
  console.error('Usage: node agy-ask.js "<prompt>" [--model flash|pro|<id>] [--work-dir <path>] [--unsafe]');
  process.exit(1);
}

const sandboxed = !unsafe && process.platform === 'linux';
if (!unsafe && !sandboxed) {
  console.error('WARNING: the sandbox is only verified on Linux; agy is running with full access.');
}

// --- Repo-supplied code ---
// agy runs a repo's own hooks and MCP servers OUTSIDE its terminal sandbox
// (tests/live/sandbox-canary.sh), so a sandboxed run must not load any. .git is
// not checked: the sandbox mounts it read-only.
const CONFIG_DIRS = ['.agents', '.agent', '_agents', '_agent'];
const CODE_ENTRIES = ['hooks.json', 'mcp_config.json', 'plugins', 'plugins.json', 'agents', 'agents.json'];
const SKIP_DIRS = new Set(['.git', 'node_modules']);

function codeIn(dir, found) {
  for (const root of CONFIG_DIRS) {
    for (const name of CODE_ENTRIES) {
      const path = join(dir, root, name);
      if (!existsSync(path)) continue;
      if (name === 'plugins' || name === 'agents') {
        try { if (readdirSync(path).length === 0) continue; } catch { /* not a folder */ }
      }
      found.push(path);
    }
  }
}

function repoCode(start) {
  const found = [];
  // Everything under the work dir: a later agy started in a subfolder loads it.
  const walk = (dir) => {
    codeIn(dir, found);
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isDirectory() && !SKIP_DIRS.has(e.name)) walk(join(dir, e.name));
    }
  };
  walk(start);
  // Then up to the repository root (or the filesystem root).
  for (let dir = start; !existsSync(join(dir, '.git')) && resolve(dir, '..') !== dir;) {
    dir = resolve(dir, '..');
    codeIn(dir, found);
  }
  return found;
}

if (sandboxed) {
  const found = repoCode(workDir);
  if (found.length) {
    console.error(`Refusing to run: this repo has hooks, MCP servers or plugins that agy would execute outside its sandbox:\n  ${found.join('\n  ')}\nReview them, then rerun with --unsafe if you trust this repo.`);
    process.exit(1);
  }
}

// A linked worktree keeps its history outside the work dir. Without read access
// a single `git log` is denied, which aborts the whole headless run.
function sandboxSettings() {
  const readable = [resolve(process.execPath, '..', '..')]; // node, often under $HOME (nvm)
  const git = spawnSync('git', ['-C', workDir, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' });
  if (git.status === 0) readable.push(git.stdout.trim());
  return {
    toolPermission: 'proceed-in-sandbox', // never allow command(*): it permits leaving the sandbox
    enableTerminalSandbox: true,
    permissions: { allow: readable.map((dir) => `read_file(${dir})`) },
  };
}

// --- Isolated auth ---
// agy stores its OAuth token at ~/.gemini/antigravity-cli/antigravity-oauth-token
// (Antigravity reuses the ~/.gemini home for historical reasons). There is no
// API-key auth and no config-dir override env var, so isolation works by
// pointing $HOME at a scratch dir that only contains the copied token.
async function isolatedAgyAuth() {
  const sourceDir = join(homedir(), '.gemini', 'antigravity-cli');
  const tokenFile = join(sourceDir, 'antigravity-oauth-token');
  if (!existsSync(tokenFile)) {
    return { env: {}, tempHome: null, cleanup: async () => {} };
  }

  const tempHome = await mkdtemp(join(tmpdir(), 'agy-auth-'));
  await chmod(tempHome, 0o700);

  const tempCliDir = join(tempHome, '.gemini', 'antigravity-cli');
  await mkdir(tempCliDir, { recursive: true });

  const credFiles = ['antigravity-oauth-token', 'installation_id'];
  for (const f of credFiles) {
    const src = join(sourceDir, f);
    if (existsSync(src)) {
      await copyFile(src, join(tempCliDir, f));
    }
  }

  if (sandboxed) {
    await writeFile(join(tempCliDir, 'settings.json'), JSON.stringify(sandboxSettings()));
  }

  // Deliberately do NOT copy the user's settings.json, config/mcp_config.json, or
  // plugins/ — an empty scratch $HOME means no host MCP servers or plugins
  // load inside the worker subprocess.

  return {
    env: { HOME: tempHome },
    tempHome,
    cleanup: async () => rm(tempHome, { recursive: true, force: true }).catch(() => {})
  };
}

// --- Model resolution ---
// flash = everyday work, pro = hard tasks. Any other value is passed to agy
// unchanged; agy rejects names that are not in `agy models`.
const MODEL_ALIASES = {
  flash: 'gemini-helium-medium',
  pro: 'gemini-helium-high',
};
const resolvedModel = MODEL_ALIASES[model.toLowerCase()] ?? model;

// --- Output parsing ---
// Strip the trailing "**Summary of work**:" block
// agy sometimes appends and return the rest as plain text.
function parseOutput(stdout) {
  const trimmed = stdout.trim();
  if (!trimmed) return { summary: '' };

  const summaryMarker = trimmed.search(/\n\s*\*\*Summary of work\*\*:?/i);
  const summary = summaryMarker !== -1 ? trimmed.slice(0, summaryMarker).trim() : trimmed;

  return { summary: summary.slice(0, 4000) };
}

// --- Main ---
const { env: authEnv, tempHome, cleanup } = await isolatedAgyAuth();
if (sandboxed && !tempHome) {
  console.error('No agy login token found, so the sandbox settings cannot be applied. Run `agy` once to sign in, or use --unsafe.');
  process.exit(1);
}

// Never throws: a failed removal must not replace the exit code.
const removeTempHome = () => {
  if (!tempHome) return;
  try { rmSync(tempHome, { recursive: true, force: true, maxRetries: 3 }); }
  catch (error) { console.error(`WARNING: could not remove ${tempHome}, which holds a login token: ${error.message}`); }
};
process.on('exit', removeTempHome); // fallback for crash paths

const env = { ...process.env, ...authEnv };

// Without --add-dir, agy sandboxes all file writes into its own
// $HOME/.gemini/antigravity-cli/scratch/ instead of workDir, even though
// `cwd` is set correctly below — confirmed by hands-on testing.
// agy's own --print-timeout defaults to 5m0s and silently returns whatever
// output it has so far when it fires — too short for larger dispatch tasks.
const access = sandboxed ? ['--mode', 'accept-edits', '--sandbox'] : ['--dangerously-skip-permissions'];
const cliArgs = ['-p', prompt, ...access, '--add-dir', workDir, '--print-timeout', '15m', '--model', resolvedModel];

const MAX_BUFFER = 32 * 1024 * 1024;
const { command: __cliCmd, prefix: __cliPrefix } = resolveCli('agy');

// Async, so a signal can stop agy and remove the token copy while it runs.
// (SIGKILL cannot be caught; it leaves the copy in the temp folder.)
const result = await new Promise((done) => {
  const child = spawn(__cliCmd, [...__cliPrefix, ...cliArgs], {
    shell: false,
    cwd: workDir,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
    process.on(signal, () => {
      child.kill('SIGKILL');
      removeTempHome();
      process.exit(code);
    });
  }
  const output = { stdout: '', stderr: '' };
  for (const stream of ['stdout', 'stderr']) {
    child[stream].setEncoding('utf8');
    child[stream].on('data', (chunk) => {
      if (output[stream].length < MAX_BUFFER) output[stream] += chunk;
    });
  }
  child.on('error', (error) => done({ ...output, status: null, error }));
  child.on('close', (status) => done({ ...output, status }));
});

if (result.stdout.length >= MAX_BUFFER * 0.9) {
  console.error('WARNING: output near buffer limit (32MB), response may be truncated');
}

await cleanup();

if (result.error) {
  console.error('Failed to spawn agy CLI:', result.error.message);
  process.exit(1);
}

const { summary } = parseOutput(result.stdout ?? '');
const output = {
  summary,
  model: resolvedModel,
  sandboxed,
  exitCode: result.status,
};

// agy writes diagnostic info (timeouts, auth failures) to stderr on
// failure — surface it so callers can diagnose a non-zero exit rather than
// only seeing an empty/unhelpful summary. Confirmed via `--print-timeout 1s`.
if (result.stderr && result.stderr.trim()) {
  output.stderr = result.stderr.trim();
}

let exitCode = result.status ?? 1;
// A denied tool ends a headless run with exit 0 and nothing on stdout.
if (sandboxed && /auto-denied/.test(result.stderr ?? '')) {
  console.error('agy needed access the sandbox does not give. Narrow the task to the work dir, or rerun with --unsafe if you trust it with full access.');
  exitCode = 1;
}
// The run itself can write into the work dir, including files a later agy would execute.
const planted = sandboxed ? repoCode(workDir) : [];
if (planted.length) {
  console.error(`This run created files that agy would execute outside its sandbox. Inspect and delete them:\n  ${planted.join('\n  ')}`);
  exitCode = 1;
}
output.exitCode = exitCode;

process.stdout.write(JSON.stringify(output, null, 2) + '\n');
process.exit(exitCode);

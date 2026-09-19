---
name: windows-shellquote-bugs
description: History of the Windows CLI-spawn fix in scripts/*-ask.js — rejected shell:true+shellQuote attempt, then the accepted resolveCli() shim-parsing approach in commit 1460260
metadata:
  type: project
---

## Rejected attempt (superseded, do not resurrect)

The original `IS_WIN`/`shellQuote`/`spawnArgs` helper (`spawnSync(..., { shell: IS_WIN })`) had three
proven Critical bugs: cmd.exe quote-breakout injection (`\"` is not cmd.exe's escape convention),
silent multi-line prompt truncation at the first newline, and `%VAR%` env-var expansion/leakage even
inside double quotes. This approach was fully discarded, not patched.

## Accepted fix: commit 1460260 "fix: spawn npm CLI shims safely on Windows" (base 56b9b8f)

Applied identically to all nine `*-ask.js` adapters (`scripts/`, `agy-vnsq/scripts/`,
`codex-vnsq/scripts/` × `claude-ask.js`, `codex-ask.js`, `agy-ask.js` — gemini-ask.js was retired in
56b9b8f, replaced by agy-ask.js, hence nine files not the historical count).

```js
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
    } catch { /* falls through to next PATH dir, not to bare-name -- see below */ }
  }
  return { command: bin, prefix: [] };
}
```
Then `spawnSync(command, [...prefix, ...cliArgs], { shell: false, ... })` at each of the nine call
sites — verified all nine spread `[...__cliPrefix, ...args]` correctly and consistently.

**Verified genuinely correct and Critical-clean** (reviewed 2026-09-19, commit 1460260): built real
fixture `.cmd` shims in a scratch dir (copied the exact real-world npm cmd-shim template, confirmed
against the actual `gemini.cmd` present on the review machine at
`%APPDATA%\npm\gemini.cmd`) and ran the literal `resolveCli` body end-to-end with a prompt containing
all three original hazards at once (embedded `"`, embedded `\n`, and `%SECRET%`). Result: argv arrived
at the child byte-for-byte intact, no shell was ever invoked (`shell: false` throughout, confirmed via
repo-wide grep that no `shell: true` remains anywhere). Also empirically confirmed the stated root
cause is real on this Node version (v24.18.0): `spawnSync('claude.cmd_full_path', ..., {shell:false})`
→ `EINVAL` (CVE-2024-27980 hardening); bare `spawnSync('claude', ..., {shell:false})` when only a
`.cmd` (no `.exe`) exists for that name on PATH → `ENOENT`. Both match the commit message's claim
exactly.

**Important gaps found (not Critical — no shell reachable, fails closed):**
1. The regex is npm-cmd-shim-specific. If it can't match on ANY PATH entry (pnpm/yarn/hand-rolled
   shim, or a future npm template change), `resolveCli` silently exhausts the whole PATH loop and
   returns the bare bin name — reproducing the original ENOENT bug. The failure *is* surfaced
   (`result.error` is checked and printed in every adapter), but the message ("Failed to spawn X CLI:
   spawn X ENOENT") gives no hint that the real cause is a shim-format mismatch, not a missing install.
2. Zero automated tests for `resolveCli()` despite this being the site of two consecutive rounds of
   Critical bugs in this exact code area. All verification is manual/anecdotal per the commit message.
3. **The commit's own "verified end to end on Windows" claim likely did not exercise the new
   regex-parsing branch for the `claude` adapter at all.** On the review machine, `claude` (installed
   per the project's own documented `npm install -g @anthropic-ai/claude-code`) resolved to a **native
   `.exe`** at `~/.local/bin/claude.exe` — there is no `claude.cmd` anywhere on PATH. So `resolveCli`
   falls through to the bare-name path for `claude` specifically, which happens to work only because
   libuv's bare-name Windows spawn resolution finds `.exe` files fine (confirmed empirically) — this
   accidentally masks the fact that the new shim-parsing code is unexercised for the most common
   adapter. `codex` and `agy` are not installed on this machine at all (see [[vn-squad-env-state]] in
   user memory), so the regex-parsing branch has, as far as this review could determine, never actually
   run against a real npm shim in this repo/environment — only against a synthetic fixture built during
   this review.
4. Minor: the regex captures only the trailing `.js` path, silently dropping any node flags that
   precede it in the shim (confirmed present in real-world shims: `gemini.cmd` on this machine has
   `--no-warnings=DEP0040` between the interpreter and the JS path, which `resolveCli` drops). Low
   impact for that specific flag (just a deprecation warning suppressor) but the extraction is
   generally lossy.
5. Minor: `resolveCli` only ever looks for `<bin>.cmd`, never `<bin>.exe/.bat/.com`. In a PATH with
   both an old `.cmd` shim and a newer `.exe` install for the same name at different positions, it can
   silently resolve to a different binary than plain `where <bin>`/typing the name in a shell would.
   Low probability, no security impact.

**Verdict at review time: APPROVE.** No residual shell-reachable path, all three original Criticals
empirically closed. Gaps above are Important (fix opportunistically, not blocking) given they fail
closed rather than reopening the injection/truncation/leak bugs.

**How to apply:** If this file is touched again, re-run the empirical fixture test (build a
`.cmd` shim matching the real npm cmd-shim template, put it on a scratch PATH, call `resolveCli`
directly) rather than trusting a "verified on Windows" claim at face value — this review found that
claim didn't actually exercise the parsing branch for `claude` on a real dev machine. See also
[[vn-squad-deploy-wrapper]] for the unrelated deploy-wrapper change reviewed alongside the original
shellQuote bugs.

**Caution for future reviewers:** testing the bare-name fallback path on a machine with a real CLI
installed can accidentally invoke the real (billed) CLI — this happened once during this review (a
`spawnSync('claude', ...)` test with a broad PATH picked up the real `claude.exe` and made one real,
billed API call, ~$0.16). Always scope `env.PATH` down to just the scratch fixture directories (plus
`C:\Windows\System32` if `cmd.exe`-adjacent behavior needs testing) before spawning a bare CLI name in
a test.

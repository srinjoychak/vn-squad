---
name: windows-shellquote-bugs
description: Proven exploitable bugs in the shared shellQuote() Windows shim used by scripts/claude-ask.js, codex-ask.js, gemini-ask.js
metadata:
  type: project
---

The `IS_WIN`/`shellQuote`/`spawnArgs` helper (identical copy-pasted block in `scripts/claude-ask.js`,
`scripts/codex-ask.js`, `scripts/gemini-ask.js`) that gates `spawnSync(..., { shell: IS_WIN })` on
win32 has three real, empirically-reproduced bugs as of the 2026-09-19 review (commit range not yet
merged — working tree diff on master):

```js
const shellQuote = (a) => /[\s"^&|<>()%!]/.test(String(a)) ? `"${String(a).replace(/"/g, '\\"')}"` : String(a);
```

1. **Command injection via quote-breakout.** `\"` is C-runtime/argv escaping, not cmd.exe escaping —
   cmd.exe's own tokenizer does not treat `\` as an escape character for `"`, so a prompt containing
   `"` followed by `&`/`|`/etc. closes the quoted region early and the remainder is executed as a real
   shell command. Proven: prompt `foo" & echo X > breakout.txt & "bar` through `spawnSync(cmd, {shell:true})`
   → `breakout.txt` was actually created. Any prompt containing a bare `"` is exploitable.
2. **Silent multi-line prompt truncation.** A literal newline inside a quoted arg passed through
   `cmd.exe /d /s /c "..."` truncates the argument at the first `\n` — the rest of the prompt is
   dropped with **no error, exit code 0**. Proven with a real npm-style `.cmd` shim: a two-line prompt
   arrived at the child process as just the first line. This will hit nearly every real multi-line
   prompt (the common case for these AI-CLI adapters), not an edge case.
3. **`%VAR%` env-var expansion leaks into the prompt.** cmd.exe expands `%NAME%` even inside double
   quotes; quoting does not neutralize it. Proven: a prompt containing `%PATH%` arrived at the child
   with the full PATH value substituted in place. Since these scripts spawn CLIs that read API keys
   from env (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GEMINI_API_KEY`, etc.), a prompt that happens to
   contain `%ANTHROPIC_API_KEY%`-shaped text (plausible in generated code/docs, not just malice) would
   ship the secret value to the LLM API in the prompt text.

**Why:** cmd.exe's command-line parsing is not compatible with the intuition that "wrap in quotes and
escape inner quotes with backslash" is safe — that's the CommandLineToArgvW/C-runtime convention used by
the *final* process's own argv parser, but the string has to survive cmd.exe's own tokenizer first, and
cmd.exe's tokenizer/percent-expander behave differently (no backslash-escape support, % expands even
inside quotes).

**How to apply:** When this shellQuote helper (or any near-identical successor) is touched again in this
repo, don't just read the regex — reproduce empirically via a real npm-style `.cmd` shim +
`spawnSync(cmd, {shell:true})` on actual Windows (Git Bash on the host works fine; use `MSYS_NO_PATHCONV=1`
or `//c` when invoking `cmd.exe` directly from Git Bash since MSYS path-mangles bare `/c`). A safe fix
generally needs: forbid/strip embedded `"` or use `""`-doubling per cmd.exe's actual algorithm, reject
or escape embedded newlines instead of passing them through, and either avoid `shell:true` entirely (e.g.
resolve the actual `.cmd`/`.exe` path once with `which`/`where` and spawn it directly with
`shell:false`) or run the child via `cmd.exe /c` using an argv array with `windowsVerbatimArguments`
handled correctly — quoting the value alone is not sufficient. Severity is Critical even though this is
a local dev tool: prompts routinely flow from one agent's free-form output into another adapter's `-p`
argument in this dispatch architecture, so "attacker input" doesn't require a malicious actor, just
ordinary text containing a quote, a newline, or a percent sign.

See also [[vn-squad-deploy-wrapper]] for the unrelated (correct) `deploy-vn-squad.sh` wrapper change
reviewed in the same diff.

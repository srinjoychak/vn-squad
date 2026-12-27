---
name: vn-agy
description: Delegate a research, analysis, or large-context prompt to Antigravity CLI via the agy-ask.js adapter.
---

# `vn-agy` — Antigravity CLI Adapter

Delegate a research, analysis, or planning prompt to Antigravity CLI via
`codex-vnsq/scripts/agy-ask.js`.

## Invocation

```text
vn-agy [--model flash|pro] <prompt>
```

## Model Selection

| Model | Runs | Best for |
|---|---|---|
| `flash` (default) | `gemini-helium-medium` | Everyday coding and tests, research, docs |
| `pro` | `gemini-helium-high` | Hard debugging, security review, architecture |

Any exact ID from `agy models` also works: `gemini-helium-low` for trivial lookups and
boilerplate, `gemini-helium-xhigh` for the hardest problem or after `pro` has failed.

## Sandbox

On Linux (including WSL2) agy runs sandboxed: it can change files under the work dir, but its shell has no network and
cannot see anything else, so it cannot install packages or commit from a linked worktree. The
adapter refuses repos that ship agy hooks, MCP servers, plugins or agents, which would run
outside the sandbox. macOS and Windows runs are not sandboxed. `--unsafe` removes all of this. Add it only when the user asks for it;
never add it on your own to get past a failure.

## Workflow

Announce: `Delegating to Antigravity ($MODEL): $PROMPT`

Run:

```bash
node codex-vnsq/scripts/agy-ask.js "$PROMPT" --model "$MODEL"
```

Parse the JSON output and present `summary` to the user.

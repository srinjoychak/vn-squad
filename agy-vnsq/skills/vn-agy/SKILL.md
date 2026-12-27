---
name: vn-agy
description: Delegate a research, analysis, or large-context prompt to Antigravity CLI via the agy-ask.js adapter.
---

# /vn-agy — Antigravity CLI Adapter

*Sourced from VN-Squad v2 (Claude setup)*

Delegate a research, analysis, or planning prompt to Antigravity CLI via the lightweight
`agy-ask.js` adapter. No Docker required.

## Finding the adapter script

The install layout varies by deployment scope — check in this order and use whichever exists:
1. `agy-vnsq/scripts/agy-ask.js` relative to the git repo root (working directly in this repo)
2. `.gemini/scripts/agy-ask.js` relative to the git repo root (workspace-scoped deploy)
3. `~/.gemini/scripts/agy-ask.js` (global deploy — confirmed working; `~/.agents/scripts/` is NOT
   discovered by Antigravity despite its own bundled docs describing that location)

Use `git rev-parse --show-toplevel` to find the repo root for options 1 and 2.

## Invocation

```
/vn-agy [--model flash|pro] <prompt>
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

**Announce:** "Delegating to Antigravity (`$MODEL`): $PROMPT"

Run (substituting whichever adapter path was found above):
```bash
node <agy-ask.js path> "$PROMPT" --model "$MODEL"
```

Parse the JSON output and present `summary` to the user.

## When to Use Antigravity

- **Research**: Compare libraries, explain concepts, survey documentation
- **Large context**: Analyze many files at once
- **Docs**: Write comprehensive documentation
- **Planning**: Explore design alternatives before `/vn-argue`

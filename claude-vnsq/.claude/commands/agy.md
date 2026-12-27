# /agy — Antigravity CLI Adapter

Delegate a research, analysis, or planning prompt to Antigravity CLI via the lightweight
`scripts/agy-ask.js` adapter. No Docker required.

## Invocation

```
/agy [--model flash|pro] [--unsafe] <prompt>
```

**Examples:**
```
/agy what are the tradeoffs of Drizzle ORM vs Prisma for SQLite?

/agy --model pro analyze the security implications of the auth middleware

/agy --model flash summarize the last 50 git commits

/agy --model pro review the entire src/ directory for architectural issues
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

**Find the adapter:** `scripts/agy-ask.js` in the git repo root, otherwise
`~/.claude/scripts/agy-ask.js` (global install).

**Announce:** "Delegating to Antigravity (`$MODEL`): $PROMPT"

Run:
```bash
node <agy-ask.js path> "$PROMPT" --model "$MODEL"   # add --unsafe only if the user passed it
```

Parse the JSON output:
```json
{
  "summary": "...",
  "model": "gemini-helium-medium",
  "sandboxed": true,
  "exitCode": 0
}
```

Present `summary` to the user. The adapter does not report token usage.

If `exitCode != 0`:
- Report the error, including `stderr`
- A blocked or refused run says so; tell the user, and let them decide about `--unsafe`
- Suggest: `agy --version` to verify CLI is installed
- Suggest: run `agy` interactively once to complete OAuth login (no API-key auth is available)

## When to Use Antigravity

- **Research**: Compare libraries, explain concepts, survey documentation
- **Large context**: Analyze many files at once
- **Docs**: Write comprehensive documentation, READMEs, API docs
- **Planning**: Explore design alternatives before `/argue`
- **Quota conservation**: Tasks where Claude quota is scarce

## Prerequisites

```bash
# Install Antigravity CLI — see https://antigravity.google/docs/cli-overview
agy                                # run once to complete OAuth login
node scripts/agy-ask.js "test"     # verify adapter works
```

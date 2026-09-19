---
name: vn-squad-deploy-wrapper
description: scripts/deploy-vn-squad.sh is now a thin exec wrapper delegating to claude-vnsq/scripts/deploy-vn-squad.sh
metadata:
  type: project
---

As of the 2026-09-19 review, `scripts/deploy-vn-squad.sh` (repo root) was reduced from ~130 lines of
install logic to a 9-line wrapper:

```bash
REPO="$(git -C "$(dirname "$0")/.." rev-parse --show-toplevel)"
exec bash "$REPO/claude-vnsq/scripts/deploy-vn-squad.sh" "$@"
```

Real logic now lives in `claude-vnsq/scripts/deploy-vn-squad.sh` (which appends `/claude-vnsq` to its
own resolved repo root to find `.claude/commands`, `.claude/agents`, etc., and uses
`$(dirname "$REPO")` to reach back up to the top-level `scripts/gemini-ask.js` and
`config/gemini-settings.json`). This was necessitated by a restructure that moved `.claude/commands/`
out of the repo root into `claude-vnsq/`. Verified correct: `claude-vnsq` is a plain tracked directory,
not a git submodule, so `rev-parse --show-toplevel` from either script resolves to the same top-level
repo root; `$@` passthrough and `exec` preserve argument handling and exit codes (tested: an invalid
project-dir argument correctly propagates exit code 1 through the wrapper). No issues found in this
part of the diff.

Caution for future reviewers: actually running `deploy-vn-squad.sh` (even just to test the failure path)
performs a real global install — it overwrites `~/.claude/commands/`, `~/.claude/agents/`,
`~/.claude/CLAUDE.md`, `~/.claude/scripts/`. Running it as part of a review has a real side effect on the
reviewer's own machine; be aware this happened once during verification of the exit-code contract.

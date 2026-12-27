---
name: vn-dispatch
description: Dispatch independent tasks to specialized agents working in parallel using Codex, Claude, and Antigravity worker scripts.
---

# `vn-dispatch` — Parallel Agent Dispatch

Dispatch independent tasks to specialized agents working in parallel, each in their own
isolated context and git worktree.

Any agent can handle any task type. Routing is by explicit annotation.

## Annotation syntax

```text
[agent] task description
[agent --model <model>] task description
```

| Annotation | Routes to | Model flag |
|---|---|---|
| `[codex]` | `codex-vnsq/scripts/codex-ask.js` | e.g. `--model gpt-5.4-mini` |
| `[claude]` | `codex-vnsq/scripts/claude-ask.js` | e.g. `--model sonnet` |
| `[agy]` | `codex-vnsq/scripts/agy-ask.js` | `--model flash|pro` |

`[agy]` workers are sandboxed on Linux: work dir only, no network, no package installs. Give such
work to another agent, or ask the user before using `agy-ask.js --unsafe`.

The dispatcher never deletes a worktree that has changes or commits, even with `--cleanup`; review and
remove those yourself.

Each annotated task should run in its own isolated git worktree. Use `vn-worktrees` first or let
the dispatcher create the worktrees for you.

## Execution protocol

Run the dispatcher script with the annotated task block:

```bash
node codex-vnsq/scripts/vn-dispatch.js --worktree-root .worktrees <<'EOF'
[codex] create hello.js with console.log('hello')
[claude] create hello.sh with echo 'hello'
[agy --model flash] summarize the README in one paragraph
EOF
```

The dispatcher will:
- parse the annotations
- create one worktree per task
- launch the matching worker adapter
- write `/tmp/vnsq-<id>.stdout.json`, `/tmp/vnsq-<id>.stderr.log`, and `/tmp/vnsq-<id>.exit`
- return a JSON summary with per-task exit codes

## Job state tracking (optional — requires vnsq-mcp)

If `vnsq_job_start` is available as an MCP tool, call it for each task before running
`vn-dispatch.js`, and call `vnsq_job_complete` for each task after reading its `.exit` file.
Run `vn-status` to render the job board.

---

If you want to clean up worktrees after inspection, use:

```bash
git worktree remove --force <worktree-path>
git branch -D <branch-name>
git worktree prune
```

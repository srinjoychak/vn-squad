# vnsq-mcp

Persistent dispatch job state for VN-Squad. SQLite backend, stdio MCP transport, zero extra dependencies.

Tracks every `/dispatch` job (agent, prompt, branch, exit code, summary) across sessions.
Powers the `/vn-status` job board.

## Architecture

```
Claude / AGY / Codex    ──stdio──▶ MCP Hub ──stdio──▶ server.py ──▶ SQLite (data/jobs.db)
```

**1 table**: `jobs` — running | completed | failed  
**4 tools**: `vnsq_job_start`, `vnsq_job_complete`, `vnsq_jobs_list`, `vnsq_jobs_clear`

## Setup

```bash
cd vnsq-mcp
uv venv && uv pip install mcp
```

Register in MCP Hub (`~/.config/mcphub/servers.json`):

```json
"vnsq": {
  "autoApprove": true,
  "command": "uv",
  "args": ["run", "--directory", "/path/to/copilot_adapter/vnsq-mcp", "python", "server.py"]
}
```

Restart MCP Hub. Verify: run `/vn-status` in Claude Code — it should call `vnsq_jobs_list`.

## Tools

| Tool | When to call |
|---|---|
| `vnsq_job_start` | Before each agent task in `/dispatch` |
| `vnsq_job_complete` | After each agent task returns |
| `vnsq_jobs_list` | To render the job board (`/vn-status`) |
| `vnsq_jobs_clear` | To prune old completed/failed jobs |

## Usage

Works with all three Tech Lead variants — Claude Code, Antigravity CLI, Codex.
The dispatch skills (`/dispatch`, `/vn-dispatch`) include optional MCP call instructions.

Run `/vn-status` at any time to see the current job board.

---
name: vn-status
description: Show the VN-Squad dispatch job board for the current workspace. Requires vnsq-mcp to be registered.
---

# /vn-status — Dispatch Job Board

Show the current state of all VN-Squad dispatch jobs for this workspace.

## What to do

1. Determine the current workspace name — use the basename of the current working directory.

2. Call the `vnsq_jobs_list` MCP tool:
   ```
   vnsq_jobs_list(workspace="<basename>")
   ```

3. Render the result as a table:

   ```
   ## VN-Squad Job Board — <workspace>

   | # | Agent | Status | Prompt (truncated) | Branch | Duration |
   |---|---|---|---|---|---|
   | 1 | claude | ✅ completed | fix the type error in... | vnsq-... | 42s |
   | 2 | gemini | ✅ completed | write JSDoc for src/... | vnsq-... | 18s |
   | 3 | codex  | ❌ failed    | review auth middleware  | vnsq-... | 7s  |

   Running: 0  |  Completed: 2  |  Failed: 1  |  Total: 3
   ```

   Status icons: `🔄 running` | `✅ completed` | `❌ failed`

4. For any **failed** jobs, show the stderr_file path:
   ```
   ⚠️  Failed jobs — inspect stderr:
   - codex / review auth middleware: /tmp/vnsq-3-codex-review-auth.stderr.log
   ```

5. If no jobs found: "No jobs recorded yet. Run /vn-dispatch to start tracking."

## Notes

- If `vnsq_jobs_list` is unavailable: "vnsq-mcp is not running. See vnsq-mcp/README.md."
- To clear old jobs: `vnsq_jobs_clear(workspace="<basename>", older_than_days=7)`

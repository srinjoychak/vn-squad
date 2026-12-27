# /vn-status — Dispatch Job Board

Show the current state of all VN-Squad dispatch jobs for this workspace.

## What to do

1. Determine the current workspace name — use the basename of the current working directory
   (e.g. if cwd is `/mnt/d/projects/my-app`, workspace is `my-app`).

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
   | 2 | agy    | ✅ completed | write JSDoc for src/... | vnsq-... | 18s |
   | 3 | codex  | ❌ failed    | review auth middleware  | vnsq-... | 7s  |

   Running: 0  |  Completed: 2  |  Failed: 1  |  Total: 3
   ```

   Status icons: `🔄 running` | `✅ completed` | `❌ failed`

   Duration = `completed_at - started_at` (skip if either is null).

4. For any **failed** jobs, show the stderr_file path so the user can inspect it:
   ```
   ⚠️  Failed jobs — inspect stderr:
   - codex / review auth middleware: /tmp/vnsq-3-codex-review-auth.stderr.log
   ```

5. If no jobs are found for this workspace, say:
   ```
   No jobs recorded yet. Run /dispatch to start tracking.
   ```

## Notes

- If `vnsq_jobs_list` is not available (MCP server not registered), say:
  "vnsq-mcp is not running. See vnsq-mcp/README.md to set it up."
- To see all workspaces: call `vnsq_jobs_list()` with no workspace filter.
- To clear old jobs: call `vnsq_jobs_clear(workspace="<basename>", older_than_days=7)`.

-- VN-Squad MCP Schema
-- Tracks dispatch job state across sessions. One table, no FTS5.

PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;

CREATE TABLE IF NOT EXISTS jobs (
    id           TEXT PRIMARY KEY,          -- vnsq-<taskId> from vn-dispatch.js
    workspace    TEXT NOT NULL,             -- basename of REPO_ROOT
    agent        TEXT NOT NULL,             -- claude | gemini | codex
    model        TEXT,                      -- optional model flag (e.g. pro, gpt-5.4-mini)
    prompt       TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'running',  -- running | completed | failed
    branch       TEXT,                      -- git branch created for this task
    exit_code    INTEGER,                   -- 0 = success, non-zero = failure
    summary      TEXT,                      -- agent output summary
    stdout_file  TEXT,                      -- /tmp/vnsq-<id>.stdout.json
    stderr_file  TEXT,                      -- /tmp/vnsq-<id>.stderr.log
    started_at   TEXT NOT NULL,             -- ISO 8601 UTC
    completed_at TEXT                       -- ISO 8601 UTC, NULL while running
);

CREATE INDEX IF NOT EXISTS idx_jobs_workspace ON jobs(workspace);
CREATE INDEX IF NOT EXISTS idx_jobs_status    ON jobs(status);
CREATE INDEX IF NOT EXISTS idx_jobs_agent     ON jobs(agent);
CREATE INDEX IF NOT EXISTS idx_jobs_started   ON jobs(started_at DESC);

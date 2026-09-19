"""VN-Squad Dispatch Job State — MCP Server.

Tracks agent dispatch jobs (start/complete/list) across sessions.
stdio transport, SQLite backend, zero external dependencies beyond mcp.

Server pattern copied from memory_mcp/server.py (same project).
"""

from __future__ import annotations

import json
import os
from typing import Any

from mcp.server.fastmcp import FastMCP

from db import JobDB

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------

DB_PATH = os.environ.get(
    "VNSQ_DB_PATH",
    os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "jobs.db"),
)

# ---------------------------------------------------------------------------
# Server & DB init (pattern from memory_mcp/server.py)
# ---------------------------------------------------------------------------

mcp = FastMCP(
    "vnsq-jobs",
    instructions=(
        "Track VN-Squad dispatch job state. "
        "Call vnsq_job_start when a task is dispatched, vnsq_job_complete when it finishes. "
        "Call vnsq_jobs_list to render the current job board (/vn-status)."
    ),
)

db = JobDB(DB_PATH)


def _json_result(data: dict[str, Any]) -> str:
    return json.dumps(data, default=str, ensure_ascii=False)


# ---------------------------------------------------------------------------
# Tool 1: vnsq_job_start
# ---------------------------------------------------------------------------

@mcp.tool()
def vnsq_job_start(
    job_id: str,
    workspace: str,
    agent: str,
    prompt: str,
    branch: str | None = None,
    stdout_file: str | None = None,
    stderr_file: str | None = None,
    model: str | None = None,
) -> str:
    """Record the start of a dispatch job.

    Call this immediately before launching each agent task in /dispatch or /vn-dispatch.

    Args:
        job_id: Unique job ID — use the task slug from vn-dispatch.js, or any unique string.
        workspace: Project/repo name (basename of the working directory).
        agent: Which agent is handling this — 'claude', 'gemini', or 'codex'.
        prompt: The task prompt sent to the agent.
        branch: Git branch created for this task (optional).
        stdout_file: Path to the stdout capture file (optional).
        stderr_file: Path to the stderr capture file (optional).
        model: Model flag used (optional, e.g. 'pro', 'gpt-5.4-mini').

    Returns:
        JSON confirming the job was recorded.
    """
    db.job_start(
        job_id=job_id,
        workspace=workspace,
        agent=agent,
        prompt=prompt,
        branch=branch,
        stdout_file=stdout_file,
        stderr_file=stderr_file,
        model=model,
    )
    return _json_result({
        "job_id": job_id,
        "status": "running",
        "agent": agent,
        "workspace": workspace,
        "message": f"Job started: [{agent}] {prompt[:60]}",
    })


# ---------------------------------------------------------------------------
# Tool 2: vnsq_job_complete
# ---------------------------------------------------------------------------

@mcp.tool()
def vnsq_job_complete(
    job_id: str,
    exit_code: int,
    summary: str | None = None,
) -> str:
    """Record the completion of a dispatch job.

    Call this after each agent task finishes (success or failure).

    Args:
        job_id: The same job_id used in vnsq_job_start.
        exit_code: Exit code from the agent — 0 = success, non-zero = failure.
        summary: Short summary of what the agent did or why it failed (optional).

    Returns:
        JSON confirming the status update.
    """
    found = db.job_complete(job_id=job_id, exit_code=exit_code, summary=summary)
    status = "completed" if exit_code == 0 else "failed"

    if not found:
        return _json_result({
            "job_id": job_id,
            "error": "Job not found — was vnsq_job_start called first?",
        })

    return _json_result({
        "job_id": job_id,
        "status": status,
        "exit_code": exit_code,
        "message": f"Job {status}: {job_id}",
    })


# ---------------------------------------------------------------------------
# Tool 3: vnsq_jobs_list
# ---------------------------------------------------------------------------

@mcp.tool()
def vnsq_jobs_list(
    workspace: str | None = None,
    agent: str | None = None,
    status: str | None = None,
    limit: int = 20,
) -> str:
    """List dispatch jobs — the /vn-status job board.

    Args:
        workspace: Filter by project name (omit to see all workspaces).
        agent: Filter by agent — 'claude', 'gemini', or 'codex'.
        status: Filter by status — 'running', 'completed', or 'failed'.
        limit: Maximum results (default 20).

    Returns:
        JSON with job list and counts.
    """
    jobs = db.jobs_list(workspace=workspace, agent=agent, status=status, limit=limit)
    counts = db.stats()

    return _json_result({
        "jobs": jobs,
        "total_shown": len(jobs),
        "counts": counts,
        "filters": {
            "workspace": workspace,
            "agent": agent,
            "status": status,
        },
    })


# ---------------------------------------------------------------------------
# Tool 4: vnsq_jobs_clear
# ---------------------------------------------------------------------------

@mcp.tool()
def vnsq_jobs_clear(
    workspace: str | None = None,
    older_than_days: int = 7,
) -> str:
    """Delete completed and failed jobs older than N days.

    Does NOT delete running jobs.

    Args:
        workspace: Limit cleanup to this workspace (omit to clean all).
        older_than_days: Age threshold in days (default 7).

    Returns:
        JSON with count of deleted jobs.
    """
    deleted = db.jobs_clear(workspace=workspace, older_than_days=older_than_days)
    return _json_result({
        "deleted": deleted,
        "older_than_days": older_than_days,
        "workspace": workspace,
        "message": f"Cleared {deleted} job(s).",
    })


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

def main() -> None:
    mcp.run(transport="stdio")


if __name__ == "__main__":
    main()

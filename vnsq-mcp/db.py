"""SQLite database for VN-Squad dispatch job state.

DB infrastructure copied from memory_mcp/db.py (same project).
Job CRUD methods are new — tailored to dispatch job schema.
"""

from __future__ import annotations

import json
import os
import sqlite3
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any


# --- Helpers (verbatim from memory_mcp/db.py) ---

def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _uuid() -> str:
    return str(uuid.uuid4())


class JobDB:
    """SQLite-backed dispatch job store. WAL mode, chmod 600, no FTS5."""

    def __init__(self, db_path: str) -> None:
        self.db_path = db_path

        if db_path != ":memory:":
            os.makedirs(os.path.dirname(os.path.abspath(db_path)), mode=0o700, exist_ok=True)

        self.conn = sqlite3.connect(db_path, check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        self._apply_pragmas()
        self._apply_schema()

        if db_path != ":memory:" and os.path.exists(db_path):
            os.chmod(db_path, 0o600)

    # --- Infrastructure (verbatim from memory_mcp/db.py) ---

    def _apply_pragmas(self) -> None:
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA foreign_keys=ON")
        self.conn.execute("PRAGMA busy_timeout=5000")

    def _apply_schema(self) -> None:
        schema_path = Path(__file__).parent / "schema.sql"
        schema_sql = schema_path.read_text()
        lines = [
            line for line in schema_sql.splitlines()
            if not line.strip().upper().startswith("PRAGMA")
        ]
        self.conn.executescript("\n".join(lines))
        self.conn.row_factory = sqlite3.Row

    def close(self) -> None:
        self.conn.close()

    # --- Job CRUD ---

    def job_start(
        self,
        job_id: str,
        workspace: str,
        agent: str,
        prompt: str,
        branch: str | None = None,
        stdout_file: str | None = None,
        stderr_file: str | None = None,
        model: str | None = None,
    ) -> str:
        """Insert a job record with status=running. Returns job_id."""
        self.conn.execute(
            """INSERT OR REPLACE INTO jobs
               (id, workspace, agent, model, prompt, status,
                branch, stdout_file, stderr_file, started_at)
               VALUES (?, ?, ?, ?, ?, 'running', ?, ?, ?, ?)""",
            (job_id, workspace, agent, model, prompt,
             branch, stdout_file, stderr_file, _now()),
        )
        self.conn.commit()
        return job_id

    def job_complete(
        self,
        job_id: str,
        exit_code: int,
        summary: str | None = None,
    ) -> bool:
        """Update job to completed or failed based on exit_code. Returns True if found."""
        status = "completed" if exit_code == 0 else "failed"
        result = self.conn.execute(
            """UPDATE jobs
               SET status = ?, exit_code = ?, summary = ?, completed_at = ?
               WHERE id = ?""",
            (status, exit_code, summary, _now(), job_id),
        )
        self.conn.commit()
        return result.rowcount > 0

    def jobs_list(
        self,
        workspace: str | None = None,
        agent: str | None = None,
        status: str | None = None,
        limit: int = 20,
    ) -> list[dict[str, Any]]:
        """Return jobs filtered by workspace / agent / status, newest first."""
        sql = "SELECT * FROM jobs WHERE 1=1"
        params: list[Any] = []

        if workspace:
            sql += " AND workspace = ?"
            params.append(workspace)
        if agent:
            sql += " AND agent = ?"
            params.append(agent)
        if status:
            sql += " AND status = ?"
            params.append(status)

        sql += " ORDER BY started_at DESC LIMIT ?"
        params.append(limit)

        rows = self.conn.execute(sql, params).fetchall()
        return [dict(r) for r in rows]

    def jobs_clear(
        self,
        workspace: str | None = None,
        older_than_days: int = 7,
    ) -> int:
        """Delete completed/failed jobs older than N days. Returns deleted count."""
        from datetime import timedelta
        cutoff_str = (datetime.now(timezone.utc) - timedelta(days=older_than_days)).isoformat()

        sql = "DELETE FROM jobs WHERE status != 'running' AND started_at < ?"
        params: list[Any] = [cutoff_str]

        if workspace:
            sql += " AND workspace = ?"
            params.append(workspace)

        result = self.conn.execute(sql, params)
        self.conn.commit()
        return result.rowcount

    def stats(self) -> dict[str, Any]:
        """Return simple counts by status."""
        rows = self.conn.execute(
            "SELECT status, COUNT(*) as n FROM jobs GROUP BY status"
        ).fetchall()
        counts = {r["status"]: r["n"] for r in rows}
        total = self.conn.execute("SELECT COUNT(*) as n FROM jobs").fetchone()["n"]
        return {"total": total, **counts}

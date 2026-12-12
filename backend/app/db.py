"""SQLite event store. Every statistic is computed from recorded events only."""
import sqlite3
import threading
from pathlib import Path

COLUMNS = ("id", "ts", "mode", "predicted", "final", "confidence", "bin", "rotation", "tilt",
           "inference_ms", "duration_ms", "model_version", "status", "confirmation", "error")


class EventStore:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.lock = threading.Lock()  # one connection for all request threads: mixed reads return wrong or empty rows
        cols = ", ".join(f"{c} TEXT PRIMARY KEY" if c == "id" else c for c in COLUMNS)
        with self.db:
            self.db.execute(f"CREATE TABLE IF NOT EXISTS events ({cols})")

    def add(self, ev: dict) -> None:
        with self.lock, self.db:
            self.db.execute(f"INSERT INTO events VALUES ({', '.join('?' * len(COLUMNS))})",
                            [ev.get(c) for c in COLUMNS])

    def list(self, mode: str | None = None, limit: int = 100) -> list[dict]:
        with self.lock:
            rows = self.db.execute("SELECT * FROM events WHERE ? IS NULL OR mode = ? ORDER BY ts DESC LIMIT ?",
                                   (mode, mode, limit)).fetchall()
        return [dict(r) for r in rows]

    def stats(self, mode: str | None = None) -> dict:
        where, args = "WHERE (? IS NULL OR mode = ?)", (mode, mode)
        with self.lock:
            row = self.db.execute(
                f"SELECT COUNT(*) total, AVG(CASE WHEN status='sorted' THEN confidence END) avg_confidence, "
                f"AVG(duration_ms) avg_duration_ms, AVG(inference_ms) avg_inference_ms FROM events {where}", args).fetchone()
            by_status = dict(self.db.execute(f"SELECT status, COUNT(*) FROM events {where} GROUP BY status", args).fetchall())
            by_bin = dict(self.db.execute(
                f"SELECT bin, COUNT(*) FROM events {where} AND status='sorted' GROUP BY bin", args).fetchall())
        return {**dict(row), "by_status": by_status, "sorted_by_bin": by_bin}

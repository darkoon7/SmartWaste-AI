from concurrent.futures import ThreadPoolExecutor

from app.db import EventStore


def test_reads_from_several_threads_never_mix(tmp_path):
    """FastAPI serves each request in its own thread: the dashboard asks for two statistics at once."""
    store = EventStore(tmp_path / "e.db")
    for i in range(30):
        store.add({"id": str(i), "ts": f"2026-12-12T10:00:{i:02d}", "mode": "hardware" if i < 10 else "simulation",
                   "status": "sorted", "bin": "plastic", "confidence": 0.9, "duration_ms": 1000})
    expected = {None: 30, "hardware": 10, "simulation": 20}

    def read(i):
        mode = [None, "hardware", "simulation"][i % 3]
        if i % 5 == 0:
            return len(store.list(mode, limit=1000)) == expected[mode]
        s = store.stats(mode)
        return s["total"] == s["by_status"]["sorted"] == s["sorted_by_bin"]["plastic"] == expected[mode]

    with ThreadPoolExecutor(8) as pool:
        assert all(pool.map(read, range(2000)))

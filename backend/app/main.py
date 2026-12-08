"""FastAPI app: REST + WebSocket + built frontend. Run: uvicorn app.main:create_app --factory"""
import csv
import io
import logging
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException, Query, Response, WebSocket, WebSocketDisconnect
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator

from . import __version__
from .cycle import Busy, CycleRunner, HardwareError
from .db import COLUMNS, EventStore
from .settings import ROOT, Settings, load_settings
from .sim import SimActuators

FRONTEND = ROOT / "frontend" / "dist"

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")

Confidence = Annotated[float, Field(ge=0, le=1)]
Mode = Literal["simulation", "hardware"]


class Drop(BaseModel):
    """Simulated deposit: either one category repeated over min_agreeing_frames, or explicit frames."""
    category: str | None = None
    confidence: Confidence = 0.9
    frames: list[tuple[str, Confidence]] | None = Field(None, min_length=1, max_length=100)

    @model_validator(mode="after")
    def _one_source(self):
        if (self.category is None) == (self.frames is None):
            raise ValueError("give either category or frames")
        return self


class Fault(BaseModel):
    fault: Literal["timeout", "nack"] | None


def create_app(settings: Settings | None = None) -> FastAPI:
    s = settings or load_settings()
    if s.mode != "simulation":
        raise RuntimeError("Hardware mode is not implemented yet (Phase 4). Set mode to 'simulation'.")
    store = EventStore(s.db_path)
    actuators = SimActuators(s)
    clients: set[WebSocket] = set()

    async def notify(msg: dict) -> None:
        for ws in list(clients):
            try:
                await ws.send_json(msg)
            except Exception:
                clients.discard(ws)

    runner = CycleRunner(s, actuators, store, notify)
    app = FastAPI(title="SmartWaste AI", version=__version__)
    app.state.runner, app.state.actuators = runner, actuators

    @app.get("/api/health")
    def health():
        return {"status": "ok", "version": __version__, "mode": s.mode, "state": runner.state.value}

    @app.get("/api/state")
    def state():
        return runner.last

    @app.post("/api/simulate/drop", status_code=202)
    async def drop(d: Drop):
        frames = d.frames or [(d.category, d.confidence)] * s.min_agreeing_frames
        try:
            return {"cycle_id": runner.start(frames)}
        except Busy as e:
            raise HTTPException(409, f"cycle in progress or blocked: {e}") from None

    @app.post("/api/simulate/fault")
    def fault(f: Fault):
        actuators.fault = f.fault
        return {"fault": f.fault}

    @app.post("/api/reset")
    async def reset():
        try:
            await runner.reset()
        except Busy as e:
            raise HTTPException(409, f"cannot reset during {e}") from None
        except HardwareError as e:
            raise HTTPException(503, str(e)) from None
        return runner.last

    @app.get("/api/events")
    def events(mode: Mode | None = None, limit: int = Query(100, ge=1, le=1000)):
        return store.list(mode, limit)

    @app.get("/api/stats")
    def stats(mode: Mode | None = None):
        return store.stats(mode)

    @app.get("/api/events.csv")
    def events_csv(mode: Mode | None = None):
        buf = io.StringIO()
        writer = csv.DictWriter(buf, COLUMNS)
        writer.writeheader()
        writer.writerows(store.list(mode, limit=1_000_000))
        return Response(buf.getvalue(), media_type="text/csv",
                        headers={"Content-Disposition": "attachment; filename=smartwaste-events.csv"})

    @app.get("/api/config")
    def config():
        return s.model_dump(mode="json", include={"mode", "home", "bins", "confidence_threshold",
                                                  "min_agreeing_frames", "angle_min", "angle_max"})

    @app.websocket("/ws")
    async def ws(websocket: WebSocket):
        await websocket.accept()
        clients.add(websocket)
        try:
            await websocket.send_json(runner.last)
            while True:
                await websocket.receive_text()
        except WebSocketDisconnect:
            pass
        finally:
            clients.discard(websocket)

    if FRONTEND.is_dir():  # built UI (npm run build); mounted last so /api and /ws win
        app.mount("/", StaticFiles(directory=FRONTEND, html=True), name="ui")
    return app

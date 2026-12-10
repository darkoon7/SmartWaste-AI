"""FastAPI app: REST + WebSocket + built frontend. Run: uvicorn app.main:create_app --factory"""
import asyncio
import csv
import io
import logging
from contextlib import asynccontextmanager
from typing import Annotated, Literal

from fastapi import FastAPI, HTTPException, Query, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, model_validator

from . import __version__
from .cycle import Busy, CycleRunner, HardwareError, State
from .db import COLUMNS, EventStore
from .settings import ROOT, Settings, load_settings
from .sim import SimActuators

FRONTEND = ROOT / "frontend" / "dist"


class UIFiles(StaticFiles):
    """Static UI where the HTML is always revalidated: a kiosk must pick up a new build on reload.
    Hashed assets (assets/index-*.js) keep normal caching."""

    async def get_response(self, path, scope):
        r = await super().get_response(path, scope)
        if r.media_type == "text/html":
            r.headers["Cache-Control"] = "no-cache"
        return r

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
    store = EventStore(s.db_path)
    if s.mode == "hardware":
        from .hardware import HttpActuators
        actuators = HttpActuators(s.actuators_url, s.command_timeout_s)
    else:
        actuators = SimActuators(s)
    clients: set[WebSocket] = set()

    def simulation_only() -> None:
        if s.mode != "simulation":  # never mix simulated inputs into hardware events
            raise HTTPException(409, "simulation only: not available in hardware mode")

    async def notify(msg: dict) -> None:
        for ws in list(clients):
            try:
                await ws.send_json(msg)
            except Exception:
                clients.discard(ws)

    runner = CycleRunner(s, actuators, store, notify)
    vision = None
    if s.camera is not None:
        from .vision import Camera, Classifier, VisionLoop  # pulls in cv2 + ultralytics only when used
        if not s.model_path.exists():
            raise RuntimeError(f"camera is set but model not found: {s.model_path}. Train it (scripts\\train_model.ps1).")
        classifier = Classifier(s.model_path)
        runner.model_version = classifier.version
        vision = VisionLoop(Camera(s.camera, s.camera_crop), classifier, runner, s.frames_per_decision)

    async def home_at_startup() -> None:
        """The firmware sends no pulse after boot: level, then rotate home once. On failure the runner
        stays in ERROR until a manual reset."""
        try:
            await runner.reset()
        except (HardwareError, Busy) as e:
            logging.getLogger("smartwaste").error("startup homing failed: %s", e)

    @asynccontextmanager
    async def lifespan(_):
        homing = asyncio.create_task(home_at_startup()) if s.mode == "hardware" else None
        task = asyncio.create_task(vision.run()) if vision else None
        yield
        if homing:
            homing.cancel()
        if vision:
            task.cancel()
            vision.camera.stop()

    app = FastAPI(title="SmartWaste AI", version=__version__, lifespan=lifespan)
    app.state.runner, app.state.actuators, app.state.vision = runner, actuators, vision

    @app.get("/api/health")
    def health():
        return {"status": "ok", "version": __version__, "mode": s.mode, "state": runner.state.value}

    @app.get("/api/state")
    def state():
        return runner.last

    @app.post("/api/simulate/drop", status_code=202)
    async def drop(d: Drop):
        simulation_only()
        frames = d.frames or [(d.category, d.confidence)] * s.min_agreeing_frames
        try:
            return {"cycle_id": runner.start(frames)}
        except Busy as e:
            raise HTTPException(409, f"cycle in progress or blocked: {e}") from None

    @app.post("/api/simulate/fault")
    def fault(f: Fault):
        simulation_only()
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

    @app.get("/api/camera")
    def camera():
        if not vision:
            return {"enabled": False}
        cam = vision.camera
        region = vision.presence.region
        return {"enabled": True, "connected": cam.connected, "presence": vision.status,
                "model_version": runner.model_version, "source": str(cam.source),
                "fps": cam.fps if cam.connected else 0,
                "region": [round(v, 3) for v in region] if region else None}

    @app.post("/api/camera/calibrate")
    def calibrate():
        """Take the current image as the empty-plate reference."""
        if not vision:
            raise HTTPException(404, "no camera configured")
        if runner.state is not State.IDLE:
            raise HTTPException(409, f"cannot calibrate during {runner.state.value}")
        vision.recalibrate = True
        return {"calibrating": True}

    @app.get("/api/camera.mjpg")
    async def camera_stream():
        if not vision:
            raise HTTPException(404, "no camera configured")
        import cv2

        async def frames():
            while True:
                frame = vision.camera.latest()
                if frame is not None:
                    ok, jpg = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 85])
                    if ok:
                        yield b"--frame\r\nContent-Type: image/jpeg\r\n\r\n" + jpg.tobytes() + b"\r\n"
                await asyncio.sleep(0.1)

        return StreamingResponse(frames(), media_type="multipart/x-mixed-replace; boundary=frame")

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
        app.mount("/", UIFiles(directory=FRONTEND, html=True), name="ui")
    return app

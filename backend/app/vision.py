"""Camera loop: presence detection -> multi-frame YOLO classification -> sorting cycle.

Same code for the PC webcam (camera "0") and the ESP32-CAM stream (camera "http://<ip>/stream").
cv2 and ultralytics are imported lazily so the backend runs and tests without a camera or model.
"""
import asyncio
import json
import logging
import threading
import time
from pathlib import Path

import numpy as np

from .cycle import Busy, CycleRunner, State

log = logging.getLogger("smartwaste.vision")

SMALL = (160, 120)  # presence works on a blurred grayscale thumbnail


class Presence:
    """Decides when a still object lies on the plate, and triggers once per object.

    A trigger needs: enough pixels different from the empty-plate reference, then `still_frames`
    frames without motion. After a trigger it re-arms only when the plate is empty again, or
    when the object was moved (a repositioned UNCERTAIN object gets a new analysis)."""

    def __init__(self, diff=28, area=0.02, still_frames=8):
        self.diff, self.area, self.still_frames = diff, area, still_frames
        self.ref: np.ndarray | None = None
        self.prev: np.ndarray | None = None
        self.last_trigger: np.ndarray | None = None
        self.still = 0
        self.armed = True

    def calibrate(self, small: np.ndarray) -> None:
        self.ref = small.astype(np.float32)
        self.armed, self.still, self.last_trigger = True, 0, None

    def _changed(self, a: np.ndarray, b: np.ndarray) -> float:
        return float((np.abs(a.astype(np.float32) - b.astype(np.float32)) > self.diff).mean())

    def update(self, small: np.ndarray, can_trigger: bool) -> str:
        """Feed one thumbnail. Returns empty | settling | ready | occupied ("ready" = trigger now)."""
        if self.ref is None:
            self.calibrate(small)
        moving = self.prev is not None and self._changed(small, self.prev) > self.area / 4
        self.prev = small
        if self._changed(small, self.ref) <= self.area:
            self.still, self.armed, self.last_trigger = 0, True, None
            self.ref = 0.95 * self.ref + 0.05 * small  # follow slow lighting drift, only while empty
            return "empty"
        if moving:
            self.still = 0
            return "settling"
        self.still += 1
        if not self.armed and self.last_trigger is not None and self._changed(small, self.last_trigger) > self.area:
            self.armed = True  # object moved since its last analysis
        if self.armed and self.still >= self.still_frames and can_trigger:
            self.armed, self.last_trigger = False, small
            return "ready"
        return "occupied" if not self.armed else "settling"


class Camera:
    """Background reader keeping the latest frame, reconnecting forever on failure."""

    def __init__(self, source: str):
        self.source = int(source) if source.isdigit() else source
        self.frame: np.ndarray | None = None
        self.stamp = 0.0
        self.connected = False
        self._stop = threading.Event()
        threading.Thread(target=self._run, daemon=True, name="camera").start()

    def _run(self):
        import cv2
        while not self._stop.is_set():
            cap = cv2.VideoCapture(self.source, cv2.CAP_DSHOW) if isinstance(self.source, int) else cv2.VideoCapture(self.source)
            while not self._stop.is_set() and cap.isOpened():
                ok, frame = cap.read()
                if not ok:
                    break
                self.frame, self.stamp, self.connected = frame, time.monotonic(), True
            cap.release()
            if not self._stop.is_set():
                self.connected = False
                log.warning("camera %s unavailable, retrying in 2 s", self.source)
                self._stop.wait(2)

    def latest(self, max_age=1.0) -> np.ndarray | None:
        return self.frame if self.connected and time.monotonic() - self.stamp < max_age else None

    def stop(self):
        self._stop.set()


class Classifier:
    def __init__(self, weights: Path):
        from ultralytics import YOLO
        self.model = YOLO(weights)
        meta = weights.with_suffix(".json")
        self.version = json.loads(meta.read_text())["version"] if meta.exists() else weights.stem

    def __call__(self, frames: list[np.ndarray]) -> tuple[list[tuple[str, float]], float]:
        t = time.perf_counter()
        results = self.model.predict(frames, imgsz=224, device="cpu", verbose=False)
        ms = (time.perf_counter() - t) * 1000 / len(frames)
        return [(r.names[int(r.probs.top1)], float(r.probs.top1conf)) for r in results], round(ms, 1)


def thumbnail(frame: np.ndarray) -> np.ndarray:
    import cv2
    return cv2.GaussianBlur(cv2.cvtColor(cv2.resize(frame, SMALL), cv2.COLOR_BGR2GRAY), (5, 5), 0)


class VisionLoop:
    def __init__(self, camera: Camera, classifier: Classifier, runner: CycleRunner, frames_per_decision: int):
        self.camera, self.classify, self.runner, self.n = camera, classifier, runner, frames_per_decision
        self.presence = Presence()
        self.status = "starting"
        self.recalibrate = False

    async def run(self):
        while True:
            await asyncio.sleep(0.1)  # ~10 Hz is plenty for a person placing an object
            frame = self.camera.latest()
            if frame is None:
                self.status = "camera_offline"
                continue
            small = thumbnail(frame)
            if self.recalibrate:
                self.presence.calibrate(small)
                self.recalibrate = False
            self.status = self.presence.update(small, can_trigger=self.runner.state is State.IDLE)
            if self.status == "ready":
                await self._analyse(frame)

    async def _analyse(self, first: np.ndarray):
        frames = [first]
        while len(frames) < self.n:
            await asyncio.sleep(0.08)
            f = self.camera.latest()
            if f is not None and f is not frames[-1]:
                frames.append(f)
        try:
            preds, ms = await asyncio.to_thread(self.classify, frames)
            self.runner.start(preds, ms)
            log.info("analysed %d frames: %s (%.1f ms/frame)", len(frames), preds, ms)
        except Busy:
            self.presence.armed = True  # not consumed: retry when the runner is free
        except Exception:
            log.exception("classification failed")  # stays disarmed: no retry loop on the same object

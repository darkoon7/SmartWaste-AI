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
WARMUP_S = 3.0  # auto-exposure settles after (re)connection; a reference taken earlier fakes an object


class Presence:
    """Decides when a still object lies on the plate, and triggers once per object.

    A trigger needs: enough pixels different from the empty-plate reference, then `still_frames`
    frames without motion. After a trigger it re-arms only when the plate is empty again, or
    when the object was moved (a repositioned UNCERTAIN object gets a new analysis).
    More than `max_area` changed for `shift_frames` frames in a row (~3 s) means the camera moved or the
    lens is covered, not an object: nothing triggers until the view comes back or the empty plate is
    recalibrated. Shorter, it is a hand passing over the plate (close to the lens, so it looks big):
    "settling", so the kiosk never blames the camera for a normal deposit."""

    def __init__(self, diff=28, area=0.02, still_frames=8, max_area=0.6, shift_frames=30):
        self.diff, self.area, self.still_frames, self.max_area = diff, area, still_frames, max_area
        self.shift_frames = shift_frames
        self.big = 0  # consecutive frames with more than max_area changed
        self.ref: np.ndarray | None = None
        self.prev: np.ndarray | None = None
        self.last_trigger: np.ndarray | None = None
        self.still = 0
        self.armed = True
        self.region: tuple[float, float, float, float] | None = None  # changed area, x y w h in 0..1

    def calibrate(self, small: np.ndarray) -> None:
        self.ref = small.astype(np.float32)
        self.armed, self.still, self.last_trigger = True, 0, None

    def _changed(self, a: np.ndarray, b: np.ndarray) -> float:
        return float((np.abs(a.astype(np.float32) - b.astype(np.float32)) > self.diff).mean())

    def update(self, small: np.ndarray, can_trigger: bool) -> str:
        """Feed one thumbnail. Returns empty | settling | ready | occupied | shifted ("ready" = trigger now)."""
        if self.ref is None:
            self.calibrate(small)
        moving = self.prev is not None and self._changed(small, self.prev) > self.area / 4
        self.prev = small
        self.region = None
        changed = self._changed(small, self.ref)
        self.big = self.big + 1 if changed > self.max_area else 0
        if changed <= self.area:
            self.still, self.armed, self.last_trigger = 0, True, None
            self.ref = 0.95 * self.ref + 0.05 * small  # follow slow lighting drift, only while empty
            return "empty"
        if changed > self.max_area:
            self.still = 0
            return "shifted" if self.big >= self.shift_frames else "settling"
        ys, xs = np.nonzero(np.abs(small.astype(np.float32) - self.ref) > self.diff)
        h, w = small.shape
        self.region = (xs.min() / w, ys.min() / h, (xs.max() + 1 - xs.min()) / w, (ys.max() + 1 - ys.min()) / h)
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


def split_jpegs(buf: bytes) -> tuple[list[bytes], bytes]:
    """Cut complete JPEGs (SOI ff d8 ... EOI ff d9) out of an MJPEG byte stream; return them and the rest."""
    out = []
    while (start := buf.find(b"\xff\xd8")) != -1 and (end := buf.find(b"\xff\xd9", start + 2)) != -1:
        out.append(buf[start:end + 2])
        buf = buf[end + 2:]
    return out, buf[-1_000_000:]  # bound memory if the stream sends garbage


def crop(frame: np.ndarray, box: tuple[float, float, float, float]) -> np.ndarray:
    """Keep the x, y, width, height part of the frame, given in 0..1."""
    h, w = frame.shape[:2]
    x, y, bw, bh = box
    return frame[round(y * h):round((y + bh) * h), round(x * w):round((x + bw) * w)]


class Camera:
    """Background reader keeping the latest frame, reconnecting forever on failure.
    HTTP MJPEG (ESP32-CAM) is parsed directly: OpenCV's FFmpeg reader stalls on its chunked stream."""

    def __init__(self, source: str, crop: tuple[float, float, float, float] | None = None):
        self.source = int(source) if source.isdigit() else source
        self.crop = crop
        self.frame: np.ndarray | None = None
        self.stamp = 0.0
        self.since = 0.0  # when the current connection delivered its first frame
        self.connected = False
        self.fps = 0.0
        self._count, self._window = 0, time.monotonic()
        self._stop = threading.Event()
        threading.Thread(target=self._run, daemon=True, name="camera").start()

    def _set(self, frame: np.ndarray) -> None:
        if self.crop:  # cropped at capture, so presence, YOLO and the live feed all see the same plate
            frame = crop(frame, self.crop)
        now = time.monotonic()
        if not self.connected:
            self.since = now
        self.frame, self.stamp, self.connected = frame, now, True
        self._count += 1
        if now - self._window >= 2:
            self.fps, self._count, self._window = round(self._count / (now - self._window), 1), 0, now

    def _read_device(self):
        import cv2
        cap = cv2.VideoCapture(self.source, cv2.CAP_DSHOW)
        try:
            while not self._stop.is_set() and cap.isOpened():
                ok, frame = cap.read()
                if not ok:
                    return
                self._set(frame)
        finally:
            cap.release()

    def _read_http(self):
        import urllib.request

        import cv2
        with urllib.request.urlopen(self.source, timeout=5) as stream:
            rest = b""
            while not self._stop.is_set():
                chunk = stream.read1(65536)
                if not chunk:
                    return
                jpegs, rest = split_jpegs(rest + chunk)
                if jpegs:  # only the newest frame matters
                    frame = cv2.imdecode(np.frombuffer(jpegs[-1], np.uint8), cv2.IMREAD_COLOR)
                    if frame is not None:
                        self._set(frame)

    def _run(self):
        while not self._stop.is_set():
            try:
                self._read_device() if isinstance(self.source, int) else self._read_http()
            except Exception as e:
                log.warning("camera %s error: %s", self.source, e)
            self.connected = False
            if not self._stop.is_set():
                log.warning("camera %s unavailable, retrying in 2 s", self.source)
                self._stop.wait(2)

    def latest(self, max_age=2.0) -> np.ndarray | None:  # Wi-Fi streams have >1 s hiccups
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
            if time.monotonic() - self.camera.since < WARMUP_S:
                self.status = "warming_up"
                self.presence.ref = None  # first frame after warm-up becomes the empty-plate reference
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

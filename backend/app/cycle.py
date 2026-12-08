"""Sorting cycle: multi-frame decision + explicit state machine. Shared by simulation and hardware."""
import asyncio
import logging
import time
import uuid
from collections import Counter
from datetime import datetime, timezone
from enum import Enum
from typing import Awaitable, Callable, Protocol

from .settings import UNKNOWN, Category, Settings

log = logging.getLogger("smartwaste.cycle")

Frame = tuple[str, float]  # (label, confidence) for one image

CATEGORIES = {c.value for c in Category}


class State(str, Enum):
    IDLE = "IDLE"
    OBJECT_DETECTED = "OBJECT_DETECTED"
    ANALYZING = "ANALYZING"
    CLASSIFIED = "CLASSIFIED"
    UNCERTAIN = "UNCERTAIN"
    ROTATING = "ROTATING"
    TILTING = "TILTING"
    RETURNING = "RETURNING"
    COMPLETED = "COMPLETED"
    ERROR = "ERROR"
    MAINTENANCE = "MAINTENANCE"


STATUS = {State.COMPLETED: "sorted", State.UNCERTAIN: "uncertain", State.ERROR: "error"}


class Busy(Exception):
    pass


class HardwareError(Exception):
    pass


class Actuators(Protocol):
    async def command(self, cmd_id: str, axis: str, angle: float) -> dict:
        """Move one axis. Must return an ack {"id": cmd_id, "ok": bool, "error"?: str}."""


def decide(frames: list[Frame], threshold: float, min_agree: int) -> tuple[str | None, float, str]:
    """Return (top label, its mean confidence, final label). Final is UNKNOWN unless a
    known category holds at least min_agree confident frames and a strict majority of all frames."""
    confident = [(label, conf) for label, conf in frames if conf >= threshold]
    votes = Counter(label for label, _ in confident)
    if not votes:
        best = max(frames, key=lambda f: f[1], default=(None, 0.0))
        return best[0], round(best[1], 4), UNKNOWN
    label, n = votes.most_common(1)[0]
    conf = round(sum(c for lab, c in confident if lab == label) / n, 4)
    ok = label in CATEGORIES and n >= min_agree and n * 2 > len(frames)
    return label, conf, label if ok else UNKNOWN


class CycleRunner:
    def __init__(self, settings: Settings, actuators: Actuators, store, notify: Callable[[dict], Awaitable[None]],
                 model_version: str = "simulated"):
        self.s, self.act, self.store, self.notify = settings, actuators, store, notify
        self.model_version = model_version
        self.state = State.IDLE
        self.position = settings.home.model_dump()  # last acknowledged command, not a measured position
        self.last: dict = {"state": self.state.value, "position": dict(self.position)}
        self._task: asyncio.Task | None = None

    def start(self, frames: list[Frame], inference_ms: float | None = None) -> str:
        if self.state is not State.IDLE:
            raise Busy(self.state.value)
        self.state = State.OBJECT_DETECTED  # reserved before any await: one cycle at a time
        cycle_id = uuid.uuid4().hex
        self._task = asyncio.create_task(self._run(cycle_id, frames, inference_ms))
        return cycle_id

    async def reset(self) -> None:
        """Manual recovery from ERROR: level the plate, then rotate home."""
        if self.state not in (State.ERROR, State.IDLE):
            raise Busy(self.state.value)
        await self._set(State.MAINTENANCE)
        try:
            await self._move("tilt", self.s.home.tilt)
            await self._move("rotation", self.s.home.rotation)
        except HardwareError as e:
            await self._set(State.ERROR, error=str(e))
            raise
        await self._set(State.IDLE)

    async def _set(self, state: State, **info) -> None:
        self.state = state
        self.last = {"state": state.value, "position": dict(self.position), **info}
        log.info("state=%s %s", state.value, info)
        await self.notify(self.last)

    async def _move(self, axis: str, angle: float) -> None:
        if not self.s.angle_min <= angle <= self.s.angle_max:
            raise HardwareError(f"{axis} angle {angle} outside limits")
        cmd_id = uuid.uuid4().hex
        try:
            ack = await asyncio.wait_for(self.act.command(cmd_id, axis, angle), self.s.command_timeout_s)
        except TimeoutError:
            raise HardwareError(f"{axis} command timeout") from None
        if ack.get("id") != cmd_id or not ack.get("ok"):
            raise HardwareError(f"{axis} command rejected: {ack.get('error', 'bad ack')}")
        self.position[axis] = angle

    async def _run(self, cycle_id: str, frames: list[Frame], inference_ms: float | None) -> None:
        t0 = time.perf_counter()
        ev = {"id": cycle_id, "ts": datetime.now(timezone.utc).isoformat(), "mode": self.s.mode,
              "inference_ms": inference_ms, "model_version": self.model_version,
              "confirmation": "simulated" if self.s.mode == "simulation" else "command_ack"}
        try:
            state = await self._sequence(cycle_id, frames, ev)
        except Exception as e:
            log.exception("cycle %s failed", cycle_id)
            state, ev["error"] = State.ERROR, str(e) or type(e).__name__
        ev["status"] = STATUS[state]
        ev["duration_ms"] = round((time.perf_counter() - t0) * 1000, 1)
        try:
            self.store.add(ev)
        except Exception:
            log.exception("cannot record cycle %s", cycle_id)
            state, ev["error"] = State.ERROR, "event not recorded"
        await self._set(state, cycle_id=cycle_id, category=ev.get("final"),
                        confidence=ev.get("confidence"), error=ev.get("error"))
        if state is not State.ERROR:  # ERROR waits for a manual reset: no automatic movement
            await asyncio.sleep(self.s.result_hold_s)
            await self._set(State.IDLE)

    async def _sequence(self, cycle_id: str, frames: list[Frame], ev: dict) -> State:
        await self._set(State.OBJECT_DETECTED, cycle_id=cycle_id)
        await self._set(State.ANALYZING, cycle_id=cycle_id)
        predicted, conf, final = decide(frames, self.s.confidence_threshold, self.s.min_agreeing_frames)
        ev.update(predicted=predicted, final=final, confidence=conf)
        if final == UNKNOWN:
            return State.UNCERTAIN
        pose = self.s.bins[Category(final)]
        ev.update(bin=final, rotation=pose.rotation, tilt=pose.tilt)
        info = {"cycle_id": cycle_id, "category": final, "confidence": conf, "target": pose.model_dump()}
        await self._set(State.CLASSIFIED, **info)
        await self._set(State.ROTATING, **info)
        await self._move("rotation", pose.rotation)
        await self._set(State.TILTING, **info)
        await self._move("tilt", pose.tilt)
        await asyncio.sleep(self.s.tilt_hold_s)
        await self._set(State.RETURNING, **info)
        await self._move("tilt", self.s.home.tilt)  # always level before rotating
        await self._move("rotation", self.s.home.rotation)
        return State.COMPLETED

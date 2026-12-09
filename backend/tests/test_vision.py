import asyncio

import numpy as np

from app.cycle import CycleRunner
from app.db import EventStore
from app.sim import SimActuators
from app.vision import Presence, VisionLoop, split_jpegs


def test_split_jpegs_across_chunks():
    a, b = b"\xff\xd8AAA\xff\xd9", b"\xff\xd8BBBB\xff\xd9"
    stream = b"\r\n--frame\r\nContent-Length: 7\r\n\r\n" + a + b"\r\n--frame\r\n\r\n" + b
    jpegs, rest = split_jpegs(stream[:30])
    assert jpegs == []
    jpegs, rest = split_jpegs(rest + stream[30:])
    assert jpegs == [a, b] and rest == b""
    jpegs, rest = split_jpegs(b"\xff\xd8partial")
    assert jpegs == [] and rest == b"\xff\xd8partial"

EMPTY = np.full((120, 160), 90, dtype=np.uint8)


def with_object(x=60, y=40, value=200):
    f = EMPTY.copy()
    f[y:y + 40, x:x + 40] = value
    return f


def feed(p, frame, n, can_trigger=True):
    return [p.update(frame, can_trigger) for _ in range(n)]


def test_empty_plate_and_lighting_drift_never_trigger():
    p = Presence()
    assert set(feed(p, EMPTY, 20)) == {"empty"}
    assert set(feed(p, EMPTY + 12, 20)) == {"empty"}  # global brightness change below the pixel threshold


def test_one_object_triggers_exactly_once():
    p = Presence(still_frames=8)
    feed(p, EMPTY, 3)
    out = feed(p, with_object(), 60)
    assert out.count("ready") == 1
    assert out[0] == "settling"  # motion on arrival
    assert out[-1] == "occupied"


def test_region_locates_object_and_clears_when_empty():
    p = Presence()
    feed(p, EMPTY, 3)
    assert p.region is None
    p.update(with_object(x=60, y=40), True)  # 40x40 square in a 160x120 frame
    assert p.region == (60 / 160, 40 / 120, 40 / 160, 40 / 120)
    p.update(EMPTY, True)
    assert p.region is None


def test_hand_moving_delays_trigger():
    p = Presence(still_frames=8)
    feed(p, EMPTY, 3)
    moving = [p.update(with_object(x=20 + 6 * i), True) for i in range(10)]
    assert "ready" not in moving


def test_rearms_after_removal():
    p = Presence(still_frames=5)
    feed(p, EMPTY, 3)
    assert feed(p, with_object(), 20).count("ready") == 1
    feed(p, EMPTY, 3)
    assert feed(p, with_object(x=20), 20).count("ready") == 1


def test_moved_object_is_analysed_again():
    p = Presence(still_frames=5)
    feed(p, EMPTY, 3)
    assert feed(p, with_object(x=20), 20).count("ready") == 1
    assert feed(p, with_object(x=100), 20).count("ready") == 1  # repositioned after UNCERTAIN


def test_camera_shift_never_triggers_and_recovers_after_calibration():
    plate = np.tile(np.array([40, 40, 200, 200], dtype=np.uint8), (120, 40))  # textured plate, 160x120
    p = Presence(still_frames=5)
    assert set(feed(p, plate, 3)) == {"empty"}
    shifted = np.roll(plate, 2, axis=1)  # camera knocked sideways: every column now differs
    out = feed(p, shifted, 40)
    assert set(out[:29]) == {"settling"}  # could still be a hand passing over the plate
    assert set(out[29:]) == {"shifted"} and p.region is None
    p.calibrate(shifted)
    assert set(feed(p, shifted, 5)) == {"empty"}


def test_view_blocked_then_cleared_resumes_normally():
    p = Presence(still_frames=5)
    feed(p, EMPTY, 3)
    assert set(feed(p, np.full_like(EMPTY, 250), 10)) == {"settling"}  # a hand passing, not a moved camera
    assert feed(p, with_object(), 20).count("ready") == 1


class FakeCamera:
    frame = None
    since = -1e9  # connected long ago: no warm-up

    def latest(self):
        return None if self.frame is None else self.frame.copy()  # a real camera returns a new array per read


def test_loop_object_left_on_plate_gives_one_cycle(settings):
    async def go():
        async def notify(_):
            pass
        store = EventStore(settings.db_path)
        runner = CycleRunner(settings, SimActuators(settings), store, notify)
        cam = FakeCamera()
        calls = []

        def classify(frames):
            calls.append(len(frames))
            return [("metal", 0.9)] * len(frames), 12.5

        loop = VisionLoop(cam, classify, runner, frames_per_decision=5)
        loop.presence = Presence(still_frames=3)
        task = asyncio.create_task(loop.run())
        cam.frame = np.stack([EMPTY] * 3, axis=-1)
        await asyncio.sleep(0.6)
        cam.frame = np.stack([with_object()] * 3, axis=-1)
        await asyncio.sleep(3)  # object stays: must not be sorted twice
        task.cancel()
        [ev] = store.list()
        assert calls == [5] and ev["final"] == "metal" and ev["inference_ms"] == 12.5
    asyncio.run(go())


def test_no_trigger_while_runner_busy_then_trigger_when_free():
    p = Presence(still_frames=5)
    feed(p, EMPTY, 3)
    assert "ready" not in feed(p, with_object(), 20, can_trigger=False)
    assert feed(p, with_object(), 5, can_trigger=True).count("ready") == 1


def test_crop_keeps_the_plate_and_rejects_boxes_outside_the_image():
    import pytest

    from app.settings import load_settings
    from app.vision import crop
    frame = np.zeros((480, 640, 3), np.uint8)
    assert crop(frame, (0.18, 0.15, 0.65, 0.72)).shape == (346, 416, 3)
    s = load_settings()
    with pytest.raises(ValueError):
        s.model_validate({**s.model_dump(), "camera_crop": (0.5, 0, 0.6, 1)})

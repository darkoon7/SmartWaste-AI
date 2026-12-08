import asyncio

import pytest

from app.cycle import Busy, CycleRunner, State, decide
from app.db import EventStore
from app.settings import UNKNOWN, Category
from app.sim import SimActuators

FULL = ["OBJECT_DETECTED", "ANALYZING", "CLASSIFIED", "ROTATING", "TILTING", "RETURNING", "COMPLETED", "IDLE"]


def make(settings, fault=None):
    states = []

    async def notify(msg):
        states.append(msg["state"])

    store, act = EventStore(settings.db_path), SimActuators(settings)
    act.fault = fault
    return CycleRunner(settings, act, store, notify), act, store, states


def run_cycle(settings, frames, fault=None):
    async def go():
        runner, act, store, states = make(settings, fault)
        runner.start(frames)
        await runner._task
        return runner, act, store, states
    return asyncio.run(go())


# --- decision ---

def test_decide_majority():
    assert decide([("metal", 0.9)] * 3, 0.6, 3) == ("metal", 0.9, "metal")


def test_decide_low_confidence_is_unknown_not_other():
    assert decide([("plastic", 0.4)] * 5, 0.6, 3)[2] == UNKNOWN


def test_decide_contradictory_frames_is_unknown():
    frames = [("plastic", 0.9)] * 3 + [("metal", 0.9)] * 3
    assert decide(frames, 0.6, 3)[2] == UNKNOWN


def test_decide_unrecognised_label_is_unknown():
    assert decide([("glass", 0.99)] * 5, 0.6, 3)[2] == UNKNOWN


def test_decide_not_enough_agreeing_frames():
    assert decide([("metal", 0.9)] * 2, 0.6, 3)[2] == UNKNOWN


# --- full cycle ---

@pytest.mark.parametrize("category", list(Category))
def test_each_category_reaches_its_bin_and_returns_home(settings, category):
    runner, act, store, states = run_cycle(settings, [(category.value, 0.9)] * 3)
    pose, home = settings.bins[category], settings.home
    assert act.log == [("rotation", pose.rotation), ("tilt", pose.tilt),
                       ("tilt", home.tilt), ("rotation", home.rotation)]
    assert states == FULL
    assert runner.state is State.IDLE and runner.position == home.model_dump()
    [ev] = store.list()
    assert (ev["status"], ev["bin"], ev["final"], ev["mode"]) == ("sorted", category.value, category.value, "simulation")


def test_uncertain_never_moves(settings):
    runner, act, store, states = run_cycle(settings, [("plastic", 0.3)] * 3)
    assert act.log == []
    assert states == ["OBJECT_DETECTED", "ANALYZING", "UNCERTAIN", "IDLE"]
    [ev] = store.list()
    assert (ev["status"], ev["final"], ev["predicted"], ev["bin"]) == ("uncertain", UNKNOWN, "plastic", None)


@pytest.mark.parametrize("fault,msg", [("nack", "rejected"), ("timeout", "timeout")])
def test_hardware_fault_stops_in_error_then_manual_reset(settings, fault, msg):
    async def go():
        runner, act, store, states = make(settings, fault)
        runner.start([("metal", 0.9)] * 3)
        await runner._task
        assert runner.state is State.ERROR and act.log == []  # no further move after the fault
        [ev] = store.list()
        assert ev["status"] == "error" and msg in ev["error"]
        with pytest.raises(Busy):
            runner.start([("metal", 0.9)] * 3)  # blocked until manual reset
        await runner.reset()
        assert runner.state is State.IDLE and act.pos == settings.home.model_dump()
    asyncio.run(go())


def test_second_trigger_rejected_one_event_only(settings):
    async def go():
        runner, act, store, _ = make(settings)
        runner.start([("paper_cardboard", 0.9)] * 3)
        with pytest.raises(Busy):
            runner.start([("paper_cardboard", 0.9)] * 3)
        await runner._task
        assert len(store.list()) == 1
    asyncio.run(go())


def test_events_persist_and_stats(settings):
    run_cycle(settings, [("metal", 0.8)] * 3)
    run_cycle(settings, [("metal", 0.3)] * 3)
    store = EventStore(settings.db_path)  # fresh connection = restart
    st = store.stats("simulation")
    assert st["total"] == 2 and st["by_status"] == {"sorted": 1, "uncertain": 1}
    assert st["sorted_by_bin"] == {"metal": 1} and st["avg_confidence"] == 0.8
    assert store.stats("hardware")["total"] == 0

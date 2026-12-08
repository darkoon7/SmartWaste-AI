import time

import pytest
from fastapi.testclient import TestClient

from app.main import create_app


def wait_idle(client, timeout=5):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if client.get("/api/state").json()["state"] == "IDLE":
            return
        time.sleep(0.02)
    raise AssertionError("not back to IDLE")


@pytest.fixture
def client(settings):
    with TestClient(create_app(settings.model_copy(update={"result_hold_s": 0.3}))) as c:
        yield c


def test_drop_cycle_events_stats(client):
    assert client.get("/api/health").json()["mode"] == "simulation"
    assert client.post("/api/simulate/drop", json={"category": "plastic"}).status_code == 202
    assert client.post("/api/simulate/drop", json={"category": "plastic"}).status_code == 409
    wait_idle(client)
    [ev] = client.get("/api/events").json()
    assert ev["status"] == "sorted" and ev["bin"] == "plastic"
    assert client.get("/api/stats").json()["sorted_by_bin"] == {"plastic": 1}


def test_csv_export_and_config(client):
    client.post("/api/simulate/drop", json={"category": "metal"})
    wait_idle(client)
    r = client.get("/api/events.csv?mode=simulation")
    lines = r.text.strip().splitlines()
    assert r.headers["content-type"].startswith("text/csv") and len(lines) == 2
    assert lines[0].startswith("id,ts,mode") and ",metal," in lines[1]
    cfg = client.get("/api/config").json()
    assert set(cfg["bins"]) == {"plastic", "paper_cardboard", "metal", "other"} and cfg["home"]["tilt"] == 90


def test_websocket_streams_states(client):
    with client.websocket_connect("/ws") as ws:
        assert ws.receive_json()["state"] == "IDLE"
        client.post("/api/simulate/drop", json={"category": "metal"})
        seen = [ws.receive_json()["state"] for _ in range(8)]
    assert seen[-2:] == ["COMPLETED", "IDLE"] and "TILTING" in seen


def test_fault_then_reset(client):
    client.post("/api/simulate/fault", json={"fault": "nack"})
    client.post("/api/simulate/drop", json={"category": "other"})
    time.sleep(0.1)
    assert client.get("/api/state").json()["state"] == "ERROR"
    assert client.post("/api/reset").json()["state"] == "IDLE"


@pytest.mark.parametrize("body", [{}, {"category": "metal", "frames": [["metal", 0.9]]},
                                  {"frames": [["metal", 1.5]]}, {"frames": []}])
def test_invalid_drop_rejected(client, body):
    assert client.post("/api/simulate/drop", json=body).status_code == 422


def test_hardware_mode_refused_until_implemented(settings):
    with pytest.raises(RuntimeError):
        create_app(settings.model_copy(update={"mode": "hardware"}))


def test_ui_html_is_revalidated_assets_are_not(client):
    from app.main import FRONTEND
    if not (FRONTEND / "index.html").exists():
        pytest.skip("frontend not built")
    assert client.get("/").headers["cache-control"] == "no-cache"
    asset = next((FRONTEND / "assets").glob("*.js")).name
    assert "cache-control" not in client.get(f"/assets/{asset}").headers


def test_camera_env_override_leaves_config_file_alone(monkeypatch):
    from app.settings import CONFIG_FILE, load_settings
    before = CONFIG_FILE.read_bytes()
    monkeypatch.setenv("SMARTWASTE_CAMERA", "0")
    assert load_settings().camera == "0"
    monkeypatch.delenv("SMARTWASTE_CAMERA")
    assert load_settings().camera != "0"
    assert CONFIG_FILE.read_bytes() == before

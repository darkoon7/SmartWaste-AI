"""Hardware mode against a fake ESP32 that follows the firmware's /servo protocol and interlocks."""
import asyncio
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.hardware import HttpActuators
from app.main import create_app
from app.settings import Settings

HOMING = [("tilt", 90), ("rotation", 0)]


class FakeEsp32:
    """Same rules as firmware/esp32_cam/esp32_cam.ino: no known position after boot, rotation only
    with a level plate, no tilt towards a bin while the rotation is unknown."""

    def __init__(self):
        self.log: list[tuple[str, float]] = []
        self.pos: dict[str, float | None] = {"rotation": None, "tilt": None}
        self.reply: bytes | None = None  # raw reply override
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                url = urlparse(self.path)
                if url.path != "/servo":
                    self.send_error(404)
                    return
                q = {k: v[0] for k, v in parse_qs(url.query).items()}
                body = fake.reply or json.dumps(fake.move(q)).encode()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_port}"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def move(self, q: dict) -> dict:
        axis, angle = q["axis"], float(q["angle"])
        self.log.append((axis, angle))
        tilt, rot = self.pos["tilt"], self.pos["rotation"]
        if axis == "rotation" and (tilt is None or abs(tilt - 90) > 10):
            return {"id": q["id"], "ok": False, "error": "plate not level: level the tilt before rotating"}
        if axis == "tilt" and rot is None and abs(angle - 90) > 10:
            return {"id": q["id"], "ok": False, "error": "rotation unknown since boot: reset (home) first"}
        self.pos[axis] = angle
        return {"id": q["id"], "ok": True}


@pytest.fixture
def esp():
    fake = FakeEsp32()
    yield fake
    fake.server.shutdown()
    fake.server.server_close()


def wait_for(cond, timeout=5):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        if cond():
            return
        time.sleep(0.02)
    raise AssertionError("condition not reached")


def hardware_client(settings, url):
    app = create_app(settings.model_copy(update={"mode": "hardware", "actuators_url": url}))
    return app, TestClient(app)


def state(client):
    return client.get("/api/state").json()


def test_hardware_mode_needs_actuators_url(settings):
    with pytest.raises(ValidationError, match="actuators_url"):
        Settings.model_validate({**settings.model_dump(), "mode": "hardware", "actuators_url": None})


def test_adapter_posts_command_and_returns_ack(esp):
    ack = asyncio.run(HttpActuators(esp.url + "/", 2).command("abc123", "tilt", 90))
    assert ack == {"id": "abc123", "ok": True} and esp.log == [("tilt", 90)]


def test_adapter_turns_bad_reply_and_dead_board_into_nack(esp):
    esp.reply = b"not json"
    ack = asyncio.run(HttpActuators(esp.url, 2).command("x1", "tilt", 90))
    assert ack["id"] == "x1" and ack["ok"] is False
    esp.server.shutdown()
    esp.server.server_close()
    ack = asyncio.run(HttpActuators(esp.url, 0.5).command("x2", "tilt", 90))
    assert ack["id"] == "x2" and ack["ok"] is False and "unreachable" in ack["error"]


def test_homes_at_startup_then_sorts_through_the_esp32(settings, esp):
    app, client = hardware_client(settings, esp.url)
    with client:
        wait_for(lambda: esp.log == HOMING and state(client)["state"] == "IDLE")
        assert client.get("/api/health").json()["mode"] == "hardware"
        assert client.post("/api/simulate/drop", json={"category": "plastic"}).status_code == 409
        assert client.post("/api/simulate/fault", json={"fault": "nack"}).status_code == 409
        client.portal.call(app.state.runner.start, [("plastic", 0.9)] * 3)
        wait_for(lambda: client.get("/api/events").json() and state(client)["state"] == "IDLE")
        [ev] = client.get("/api/events").json()
    assert esp.log[2:] == [("rotation", 135), ("tilt", 135), ("tilt", 90), ("rotation", 0)]
    assert (ev["mode"], ev["status"], ev["confirmation"]) == ("hardware", "sorted", "command_ack")


def test_board_reboot_refusal_stops_in_error_without_retry(settings, esp):
    app, client = hardware_client(settings, esp.url)
    with client:
        wait_for(lambda: esp.log == HOMING and state(client)["state"] == "IDLE")
        esp.pos = {"rotation": None, "tilt": None}  # the board rebooted: it holds no position
        client.portal.call(app.state.runner.start, [("metal", 0.9)] * 3)
        wait_for(lambda: state(client)["state"] == "ERROR")
        assert "plate not level" in state(client)["error"]
        time.sleep(0.2)
        assert esp.log[2:] == [("rotation", 45)]  # refused once, never retried, no tilt
        assert client.post("/api/reset").json()["state"] == "IDLE"
    assert esp.log[3:] == HOMING


def test_unreachable_board_at_startup_waits_in_error(settings):
    _, client = hardware_client(settings, "http://127.0.0.1:9")
    with client:
        wait_for(lambda: state(client)["state"] == "ERROR")

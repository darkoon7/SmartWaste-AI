"""ESP32-CAM servo adapter: one HTTP POST per move, answered once the firmware has finished the move.

The ack means "command executed and timed", not "position measured": MG90S servos give no feedback.
"""
import asyncio
import json
import urllib.parse
import urllib.request


class HttpActuators:
    def __init__(self, base_url: str, timeout_s: float):
        self.base_url, self.timeout_s = base_url.rstrip("/"), timeout_s

    def _post(self, cmd_id: str, axis: str, angle: float) -> dict:
        query = urllib.parse.urlencode({"id": cmd_id, "axis": axis, "angle": f"{angle:g}"})
        req = urllib.request.Request(f"{self.base_url}/servo?{query}", method="POST")
        with urllib.request.urlopen(req, timeout=self.timeout_s) as r:
            return json.load(r)

    async def command(self, cmd_id: str, axis: str, angle: float) -> dict:
        try:
            ack = await asyncio.to_thread(self._post, cmd_id, axis, angle)
        except (OSError, ValueError) as e:  # board unreachable, HTTP error, socket timeout, not JSON
            return {"id": cmd_id, "ok": False, "error": f"ESP32 unreachable or bad reply: {e}"}
        if not isinstance(ack, dict):
            return {"id": cmd_id, "ok": False, "error": "ESP32 reply is not a JSON object"}
        return ack

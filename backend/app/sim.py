"""Virtual servos for SIMULATION mode. Never used in hardware mode."""
import asyncio

from .settings import Settings


class SimActuators:
    def __init__(self, settings: Settings):
        self.speed = settings.sim_speed_deg_s
        self.pos = settings.home.model_dump()
        self.fault: str | None = None  # "timeout" or "nack", consumed by the next command
        self.log: list[tuple[str, float]] = []

    async def command(self, cmd_id: str, axis: str, angle: float) -> dict:
        fault, self.fault = self.fault, None
        if fault == "timeout":
            await asyncio.sleep(3600)  # never acknowledges
        if fault == "nack":
            return {"id": cmd_id, "ok": False, "error": "simulated stall"}
        await asyncio.sleep(abs(angle - self.pos[axis]) / self.speed)
        self.pos[axis] = angle
        self.log.append((axis, angle))
        return {"id": cmd_id, "ok": True}

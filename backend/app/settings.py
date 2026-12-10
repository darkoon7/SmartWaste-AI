"""Configuration. Calibration (home pose, bin poses) lives in config/settings.json."""
import json
import os
from enum import Enum
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field, model_validator

ROOT = Path(__file__).resolve().parents[2]
CONFIG_FILE = ROOT / "config" / "settings.json"


class Category(str, Enum):
    PLASTIC = "plastic"
    PAPER = "paper_cardboard"
    METAL = "metal"
    OTHER = "other"


# Not a bin: a doubtful prediction never moves the plate and is never mapped to OTHER.
UNKNOWN = "unknown"


class Pose(BaseModel):
    rotation: float
    tilt: float


class Settings(BaseModel):
    mode: Literal["simulation", "hardware"] = "simulation"
    db_path: Path = Path("data/smartwaste.db")
    confidence_threshold: float = Field(0.6, ge=0, le=1)
    min_agreeing_frames: int = Field(3, ge=1)
    command_timeout_s: float = Field(5, gt=0)
    tilt_hold_s: float = Field(0.8, ge=0)
    result_hold_s: float = Field(2.5, ge=0)
    sim_speed_deg_s: float = Field(120, gt=0)
    angle_min: float = 0
    angle_max: float = 180
    # ESP32-CAM base URL for servo commands (POST <url>/servo), required in hardware mode.
    actuators_url: str | None = None
    camera: str | None = None  # None: no camera; "0": PC webcam; "http://<esp32-ip>/stream": ESP32-CAM
    # Part of the image kept, as x, y, width, height in 0..1: frame the plate, drop the floor around it.
    camera_crop: tuple[float, float, float, float] | None = None
    model_path: Path = Path("ai/models/smartwaste-cls.pt")
    frames_per_decision: int = Field(5, ge=1)
    home: Pose
    bins: dict[Category, Pose]

    @model_validator(mode="after")
    def _check(self):
        if self.frames_per_decision < self.min_agreeing_frames:
            raise ValueError("frames_per_decision must be >= min_agreeing_frames")
        if self.mode == "hardware" and not (self.actuators_url or "").startswith(("http://", "https://")):
            raise ValueError("hardware mode needs actuators_url, e.g. http://smartwaste-cam.local")
        if not self.model_path.is_absolute():
            self.model_path = ROOT / self.model_path
        missing = set(Category) - self.bins.keys()
        if missing:
            raise ValueError(f"bins missing: {sorted(c.value for c in missing)}")
        for pose in (self.home, *self.bins.values()):
            for angle in (pose.rotation, pose.tilt):
                if not self.angle_min <= angle <= self.angle_max:
                    raise ValueError(f"angle {angle} outside [{self.angle_min}, {self.angle_max}]")
        if self.camera_crop:
            x, y, w, h = self.camera_crop
            if not (0 <= x and 0 <= y and w > 0 and h > 0 and x + w <= 1 and y + h <= 1):
                raise ValueError("camera_crop must be x, y, width, height inside 0..1")
        if not self.db_path.is_absolute():
            self.db_path = ROOT / self.db_path
        return self


def load_settings(path: Path = CONFIG_FILE) -> Settings:
    data = json.loads(path.read_text(encoding="utf-8-sig"))  # Notepad may add a BOM
    # Local camera override (e.g. "0" for the PC webcam while the ESP32-CAM is away), so the shared config stays unchanged.
    if camera := os.environ.get("SMARTWASTE_CAMERA"):
        data["camera"] = camera
        data["camera_crop"] = None  # the crop frames the ESP32-CAM mount, not another camera
    return Settings.model_validate(data)

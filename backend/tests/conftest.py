import pytest

from app.settings import load_settings


@pytest.fixture
def settings(tmp_path):
    """Shipped calibration, fast motion, temp database, no camera (tests never open a real device)."""
    return load_settings().model_copy(update=dict(
        mode="simulation",  # whatever config/settings.json says: tests never drive the real board
        db_path=tmp_path / "test.db", tilt_hold_s=0, result_hold_s=0, camera=None,
        sim_speed_deg_s=1e6, command_timeout_s=0.2))

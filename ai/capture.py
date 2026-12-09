"""Photograph real waste on the real plate -> ai/datasets/own/<class>/<object>_<n>.jpg

Keys: 1 plastic | 2 paper_cardboard | 3 metal | 4 other | 0 unknown (never trained, used to tune
the UNKNOWN threshold) | n next object | q quit.
Put the object inside the white frame: only that zone (camera_crop in config/settings.json) is saved.
A photo too close to one already taken is refused (it would be dropped as a duplicate).
Press n each time you change object: all photos of one object stay in the same split (no leakage).
Usage: .venv\\Scripts\\python.exe ai\\capture.py [--camera 0 | --camera http://smartwaste-cam.local:81/stream] [--out ai\\datasets\\realtest]
--out ai\\datasets\\realtest: held-out real photos, never trained on (evaluate: train.py --eval <weights> --test ai\\datasets\\realtest).
Stop the server first: the ESP32-CAM serves one stream client at a time.
"""
import argparse
import sys
import time
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(ROOT / "ai"))
from app.settings import load_settings  # noqa: E402
from prepare_dataset import NEAR_DUP_BITS  # noqa: E402
from app.vision import Camera, crop  # same reader as the backend (OpenCV stalls on the ESP32 stream)  # noqa: E402

OWN = ROOT / "ai" / "datasets" / "own"
KEYS = {ord("1"): "plastic", ord("2"): "paper_cardboard", ord("3"): "metal", ord("4"): "other", ord("0"): "unknown"}



def dhash(img: np.ndarray) -> np.ndarray:
    """256-bit dHash like prepare_dataset, which keeps only one of near-identical photos."""
    g = cv2.resize(cv2.cvtColor(img, cv2.COLOR_BGR2GRAY), (17, 16), interpolation=cv2.INTER_AREA).astype(np.int16)
    return np.packbits(g[:, 1:] > g[:, :-1])


def is_near(h: np.ndarray, seen: list[np.ndarray]) -> bool:
    return any(int(np.unpackbits(h ^ k).sum()) <= NEAR_DUP_BITS for k in seen)


# Distinct photos already taken, per class: a near-duplicate would be dropped later, so it is refused now.
ap = argparse.ArgumentParser()
ap.add_argument("--camera", default="0")
ap.add_argument("--out", type=Path, default=OWN, help="where photos go (default: training photos)")
args = ap.parse_args()
source, OUT = args.camera, args.out

distinct: dict[str, list[np.ndarray]] = {c: [] for c in KEYS.values()}
for p in sorted([*OWN.glob("*/*.jpg"), *OUT.glob("*/*.jpg")]):  # test photos must differ from training ones too
    h = dhash(cv2.imread(str(p)))
    if p.parent.name in distinct and not is_near(h, sum(distinct.values(), [])):
        distinct[p.parent.name].append(h)

settings = load_settings()
# The white frame is the plate zone the backend analyses (camera_crop): photos are cut to it so training matches.
box = settings.camera_crop if source == settings.camera else None
cam = Camera(source)

obj, shots, last, last_cls = str(time.time_ns() // 1_000_000), 0, "", ""
while True:
    frame = cam.latest()
    if frame is None:
        time.sleep(0.1)  # connecting or Wi-Fi hiccup: the reader reconnects by itself
        continue
    view = frame.copy()
    if box:
        fh, fw = frame.shape[:2]
        x, y, bw, bh = box
        cv2.rectangle(view, (round(x * fw), round(y * fh)), (round((x + bw) * fw), round((y + bh) * fh)), (255, 255, 255), 2)
    cv2.putText(view, f"object {obj}  shots {shots}  {last}", (10, 25), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 0), 2)
    cv2.putText(view, "1 plastic 2 paper 3 metal 4 other 0 unknown | n next | q quit", (10, 50),
                cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
    totals = "distinct: " + "  ".join(f"{c} {len(hs)}" for c, hs in distinct.items())
    cv2.putText(view, totals, (10, 75), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 0), 1)
    cv2.imshow("SmartWaste capture", view)
    key = cv2.waitKey(1) & 0xFF
    if key in KEYS:
        cls, photo = KEYS[key], crop(frame, box) if box else frame
        h = dhash(photo)
        if is_near(h, sum(distinct.values(), [])):
            last = "TOO SIMILAR, not saved: move or change the object"
            continue
        if cls != last_cls:  # another bin means another object
            obj, shots = str(time.time_ns() // 1_000_000), 0
        shots, last_cls = shots + 1, cls
        dest = OUT / cls / f"{obj}_{shots:03d}.jpg"
        dest.parent.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(dest), photo)
        distinct[cls].append(h)
        last = f"saved {cls}"
    elif key == ord("n"):
        obj, shots, last = str(time.time_ns() // 1_000_000), 0, "new object"
    elif key == ord("q"):
        break
cam.stop()
cv2.destroyAllWindows()

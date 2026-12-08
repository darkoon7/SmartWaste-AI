"""Photograph real waste on the real plate -> ai/datasets/own/<class>/<object>_<n>.jpg

Keys: 1 plastic | 2 paper_cardboard | 3 metal | 4 other | 0 unknown (never trained, used to tune
the UNKNOWN threshold) | n next object | q quit.
Press n each time you change object: all photos of one object stay in the same split (no leakage).
Usage: .venv\\Scripts\\python.exe ai\\capture.py [--camera 0 | --camera http://<esp32-ip>/stream]
"""
import argparse
import time
from pathlib import Path

import cv2

OWN = Path(__file__).resolve().parent / "datasets" / "own"
KEYS = {ord("1"): "plastic", ord("2"): "paper_cardboard", ord("3"): "metal", ord("4"): "other", ord("0"): "unknown"}

ap = argparse.ArgumentParser()
ap.add_argument("--camera", default="0")
cam = ap.parse_args().camera
cap = cv2.VideoCapture(int(cam) if cam.isdigit() else cam)
if not cap.isOpened():
    raise SystemExit(f"cannot open camera {cam}")

obj, shots, last = str(time.time_ns() // 1_000_000), 0, ""
while True:
    ok, frame = cap.read()
    if not ok:
        raise SystemExit("camera read failed")
    view = frame.copy()
    cv2.putText(view, f"object {obj}  shots {shots}  {last}", (10, 25), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 0), 2)
    cv2.putText(view, "1 plastic 2 paper 3 metal 4 other 0 unknown | n next | q quit", (10, 50),
                cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
    cv2.imshow("SmartWaste capture", view)
    key = cv2.waitKey(1) & 0xFF
    if key in KEYS:
        shots += 1
        dest = OWN / KEYS[key] / f"{obj}_{shots:03d}.jpg"
        dest.parent.mkdir(parents=True, exist_ok=True)
        cv2.imwrite(str(dest), frame)
        last = f"saved {KEYS[key]}"
    elif key == ord("n"):
        obj, shots, last = str(time.time_ns() // 1_000_000), 0, "new object"
    elif key == ord("q"):
        break
cap.release()
cv2.destroyAllWindows()

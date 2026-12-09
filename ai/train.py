"""Train and evaluate the SmartWaste classifier (YOLO classification, CPU).

  .venv\\Scripts\\python.exe ai\\train.py                 # train, then evaluate on test
  .venv\\Scripts\\python.exe ai\\train.py --epochs 3      # quick smoke run
  .venv\\Scripts\\python.exe ai\\train.py --resume        # continue an interrupted run
  .venv\\Scripts\\python.exe ai\\train.py --from ai\\models\\smartwaste-cls.pt --epochs 6   # fine-tune the current model
  .venv\\Scripts\\python.exe ai\\train.py --eval ai\\models\\smartwaste-cls.pt

Evaluation uses only the test split (never seen in training or model selection) and reports
accuracy, per-class precision/recall/F1, confusion matrix, accuracy per source (own plate photos
vs public sets), inference time, and the confidence threshold trade-off used for UNKNOWN.
"""
import argparse
import json
import shutil
import time
from collections import defaultdict
from datetime import datetime
from pathlib import Path

import numpy as np
from ultralytics import YOLO

AI = Path(__file__).resolve().parent
DATA = AI / "datasets" / "smartwaste"
RUNS = AI / "runs"
MODELS = AI / "models"
EVAL = AI / "evaluation"
BASE_MODEL = "yolo26n-cls.pt"
IMGSZ = 224


def train(epochs: int, resume: bool, start: str = BASE_MODEL) -> Path:
    if resume:
        last = max(RUNS.glob("*/weights/last.pt"), key=lambda p: p.stat().st_mtime)
        model = YOLO(last)
        model.train(resume=True)
    else:
        model = YOLO(start)
        model.train(data=str(DATA), imgsz=IMGSZ, epochs=epochs, patience=8, batch=64, workers=4,
                    device="cpu", seed=42, deterministic=True, project=str(RUNS), name="smartwaste-cls", plots=True)
    best = Path(model.trainer.best)
    MODELS.mkdir(exist_ok=True)
    dest = MODELS / "smartwaste-cls.pt"
    shutil.copy2(best, dest)
    (MODELS / "smartwaste-cls.json").write_text(json.dumps({
        "version": f"{best.parent.parent.name}-{datetime.now():%Y%m%d-%H%M}", "base": str(start),
        "imgsz": IMGSZ, "trained_from": str(best)}, indent=2), encoding="utf-8")
    return dest


def evaluate(weights: Path, test_dir: Path = DATA / "test") -> dict:
    model = YOLO(weights)
    names = model.names  # index -> class
    idx = {v: k for k, v in names.items()}
    test = sorted(p for p in test_dir.glob("*/*.jpg") if p.parent.name in idx)  # "unknown" photos are not a class
    assert test, f"no test images in {test_dir}"
    y_true, y_pred, conf, source, ms = [], [], [], [], []
    for i in range(0, len(test), 64):
        for path, r in zip(test[i:i + 64], model.predict([str(p) for p in test[i:i + 64]], imgsz=IMGSZ,
                                                           device="cpu", verbose=False)):
            y_true.append(idx[path.parent.name])
            y_pred.append(int(r.probs.top1))
            conf.append(float(r.probs.top1conf))
            source.append(path.stem.rsplit("_", 1)[0])
    y_true, y_pred, conf = np.array(y_true), np.array(y_pred), np.array(conf)

    # single-image latency, as in production (one frame at a time)
    for p in test[:50]:
        t = time.perf_counter()
        model.predict(str(p), imgsz=IMGSZ, device="cpu", verbose=False)
        ms.append((time.perf_counter() - t) * 1000)

    n = len(names)
    cm = np.zeros((n, n), dtype=int)
    np.add.at(cm, (y_true, y_pred), 1)
    per_class = {}
    for k in range(n):
        tp = cm[k, k]
        p = tp / cm[:, k].sum() if cm[:, k].sum() else 0.0
        r = tp / cm[k].sum() if cm[k].sum() else 0.0
        per_class[names[k]] = {"precision": round(p, 4), "recall": round(r, 4),
                               "f1": round(2 * p * r / (p + r), 4) if p + r else 0.0, "support": int(cm[k].sum())}
    by_source = defaultdict(list)
    for s, ok in zip(source, y_true == y_pred):
        by_source[s].append(ok)
    thresholds = {f"{t:.2f}": {"coverage": round(float((conf >= t).mean()), 4),
                               "accuracy_on_covered": round(float((y_true == y_pred)[conf >= t].mean()), 4)
                               if (conf >= t).any() else None}
                  for t in (0.5, 0.6, 0.7, 0.8, 0.9)}

    ood = sorted((DATA / "ood").glob("*/*.jpg"))
    ood_conf = [float(r.probs.top1conf) for r in model.predict([str(p) for p in ood], imgsz=IMGSZ, device="cpu",
                                                               verbose=False)] if ood else []
    report = {
        "weights": str(weights), "evaluated": datetime.now().isoformat(timespec="seconds"),
        "test_images": len(test), "accuracy": round(float((y_true == y_pred).mean()), 4),
        "macro_f1": round(float(np.mean([c["f1"] for c in per_class.values()])), 4),
        "per_class": per_class,
        "confusion_matrix": {"labels": [names[k] for k in range(n)], "rows_true_cols_pred": cm.tolist()},
        "accuracy_by_source": {s: {"accuracy": round(float(np.mean(v)), 4), "n": len(v)} for s, v in sorted(by_source.items())},
        "threshold_tradeoff": thresholds,
        "ood_rejected_at": {f"{t:.2f}": round(float(np.mean(np.array(ood_conf) < t)), 4) for t in (0.5, 0.6, 0.7, 0.8, 0.9)}
        if ood_conf else "no ood images (capture some with key 0 in ai/capture.py)",
        "latency_ms_single_image": {"median": round(float(np.median(ms)), 1), "p95": round(float(np.percentile(ms, 95)), 1)},
    }
    EVAL.mkdir(exist_ok=True)
    out = EVAL / f"{weights.stem}-{datetime.now():%Y%m%d-%H%M}.json"
    out.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({k: report[k] for k in ("test_images", "accuracy", "macro_f1", "per_class",
                                             "latency_ms_single_image")}, indent=2))
    print(f"full report: {out}")
    return report


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--epochs", type=int, default=30)
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--eval", type=Path, help="only evaluate these weights")
    ap.add_argument("--from", dest="start", default=BASE_MODEL, help="weights to start from (fine-tuning)")
    ap.add_argument("--test", type=Path, default=DATA / "test", help="test folder <class>/*.jpg, e.g. ai/datasets/realtest")
    a = ap.parse_args()
    evaluate(a.eval if a.eval else train(a.epochs, a.resume, a.start), a.test)

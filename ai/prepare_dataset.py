"""Build the SmartWaste training set (YOLO classification layout).

Sources (downloaded once into the Hugging Face cache, outside the project):
  TrashBusters/combined                29,849 images, MIT as declared on its card
                                       (TrashNet, Household Waste, Garbage V2, TriCascade)
  NeoAivara/Waste_Classification_data  15,515 images, Apache-2.0 as declared (12-class garbage set)
  shahzaibvohra/realwaste               4,752 images, CC BY 4.0 (Single et al., Information 2023)
  viola77data/recycling-dataset         3,107 images, Apache-2.0 as declared (household items, 11 classes)
  omasteam/waste-garbage-management-dataset  19,762 images, MIT as declared (10-class garbage set)
  dmedhi/garbage-image-classification-detection  3,491 images, CC BY 4.0 as declared (one label per photo)
  ai/datasets/own/<class>/<object>_<n>.jpg  own photos of the real plate (ai/capture.py)

Pipeline: decode + validate -> resize (max side 320) -> exact and near-duplicate removal (dHash),
conflicting labels dropped -> map to 4 classes -> balance by round-robin over (source, original label)
-> group-aware stratified 80/10/10 split -> report.
Augmentation is not stored: YOLO applies it on the fly to train only, so val/test stay clean.

Output: ai/datasets/smartwaste/{train,val,test}/<class>/*.jpg, ood/ (own 'unknown' photos),
manifest.csv (every image, kept or rejected, with reason), report.json.
Usage: .venv\\Scripts\\python.exe ai\\prepare_dataset.py
"""
import csv
import io
import json
import random
import shutil
import tempfile
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from itertools import batched
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
from huggingface_hub import snapshot_download
from PIL import Image, ImageOps

AI = Path(__file__).resolve().parent
OUT = AI / "datasets" / "smartwaste"
OWN = AI / "datasets" / "own"
POOL = Path(tempfile.gettempdir()) / "smartwaste_pool"  # outside OneDrive: avoids syncing temp files
CLASSES = ("plastic", "paper_cardboard", "metal", "other")
MAX_SIDE, MIN_SIDE, NEAR_DUP_BITS, SEED = 320, 64, 12, 42  # NEAR_DUP_BITS out of a 256-bit dHash
# shortcut: own plate photos all go to train, repeated OWN_REPEAT times so a few dozen weigh against ~15k web
# images (YOLO augments each copy differently). Upgrade: with ~10 own objects per class, split them like the rest
# so the test set measures accuracy on the real plate.
OWN_REPEAT = 10
RECYCLABLE = {"cardboard": "paper_cardboard", "paper": "paper_cardboard", "plastic": "plastic", "metal": "metal"}
# Source harmonisation errors found in the label_mapping audit (report.json)
OVERRIDES = {"styrofoam_cups": "plastic", "styrofoam_food_containers": "plastic",  # polystyrene is plastic
             "y_medicine and medicine strip": "other"}  # blister packs: plastic + aluminium composite
GARBAGE12 = ["battery", "biological", "brown-glass", "cardboard", "clothes", "green-glass", "metal",
             "paper", "plastic", "shoes", "trash", "white-glass"]

# viola77data folder -> harmonised label. None: material ambiguous (paper or plastic), left out rather than guessed.
VIOLA = {"aluminium": "metal", "batteries": "battery", "cardboard": "cardboard", "glass": "glass",
         "hard plastic": "plastic", "paper": "paper", "paper towel": "trash",  # soiled, not recycled with paper
         "polystyrene": "plastic", "soft plastics": "plastic", "disposable plates": None, "takeaway cups": None}


def to_class(label: str, original: str = "") -> str:
    """Harmonised source label -> SmartWaste class. Glass, trash, organics, textiles... -> other."""
    return OVERRIDES.get(original.strip().lower()) or RECYCLABLE.get(label.strip().lower(), "other")


def parquet_rows(repo: str):
    root = Path(snapshot_download(repo, repo_type="dataset", allow_patterns="data/*.parquet"))
    for f in sorted(root.glob("data/*.parquet")):
        for batch in pq.ParquetFile(f).iter_batches(batch_size=256):
            yield from batch.to_pylist()


def iter_sources():
    """Yield (source, label, original_label, group, image bytes)."""
    for r in parquet_rows("TrashBusters/combined"):
        yield f"trashbusters/{r['source_dataset']}", r["label_name"], r["original_label"], None, r["image"]["bytes"]
    for r in parquet_rows("NeoAivara/Waste_Classification_data"):
        name = GARBAGE12[r["label"]]
        yield "garbage12", name, name, None, r["image"]["bytes"]
    root = Path(snapshot_download("shahzaibvohra/realwaste", repo_type="dataset", allow_patterns="*.jpg"))
    for p in sorted(root.glob("*.jpg")):
        name = p.stem.rsplit("_", 1)[0]
        yield "realwaste", name, name, None, p.read_bytes()
    root = Path(snapshot_download("viola77data/recycling-dataset", repo_type="dataset", allow_patterns="*/*.jpg"))
    for p in sorted(root.glob("*/*.jpg")):
        if VIOLA[p.parent.name]:
            yield "viola77", VIOLA[p.parent.name], p.parent.name, None, p.read_bytes()
    root = Path(snapshot_download("omasteam/waste-garbage-management-dataset", repo_type="dataset", allow_patterns="*/*"))
    for p in sorted(root.glob("*/*")):
        if p.suffix.lower() in (".jpg", ".jpeg", ".png"):
            yield "omasteam", p.parent.name, p.parent.name, None, p.read_bytes()
    for r in parquet_rows("dmedhi/garbage-image-classification-detection"):
        name = r["class_name"].lower()  # glass, paper, plastic, metal, cardboard, trash, garbage
        yield "dmedhi", name, name, None, r["image"]["bytes"]
    for p in sorted(OWN.glob("*/*.jpg")):
        yield "own", p.parent.name, p.parent.name, "own/" + p.stem.rsplit("_", 1)[0], p.read_bytes()


def process(idx: int, raw: bytes):
    """Decode, validate, resize, save to pool. Return ((dhash, w, h), None) or (None, reject reason)."""
    try:
        im = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
    except Exception:
        return None, "corrupt"
    if min(im.size) < MIN_SIDE:
        return None, "too_small"
    im.thumbnail((MAX_SIDE, MAX_SIDE))
    gray = im.convert("L")
    if np.asarray(gray).std() < 5:
        return None, "blank"
    g = np.asarray(gray.resize((17, 16), Image.Resampling.BILINEAR), dtype=np.int16)
    dhash = np.packbits(g[:, 1:] > g[:, :-1]).tobytes().hex()  # 256 bits
    im.save(POOL / f"{idx}.jpg", quality=90)
    return (dhash, *im.size), None


def dedupe(hashes: list[str]) -> list[int]:
    """Greedy: each image is compared with already kept images only (no transitive chaining,
    which merged distinct white-background bottles). Returns the kept index each image duplicates, or itself."""
    h = np.array([np.frombuffer(bytes.fromhex(x), dtype=np.uint64) for x in hashes])
    kept = np.empty((len(h), 4), dtype=np.uint64)
    kept_idx, n, owner = [], 0, []
    for i, row in enumerate(h):
        if n:
            dist = np.bitwise_count(kept[:n] ^ row).sum(axis=1)
            j = int(dist.argmin())
            if dist[j] <= NEAR_DUP_BITS:
                owner.append(kept_idx[j])
                continue
        kept[n], n = row, n + 1
        kept_idx.append(i)
        owner.append(i)
    return owner


def round_robin(items: list[dict], k: int, rng: random.Random) -> list[dict]:
    """Take k items cycling over (source, original label) buckets: maximises diversity per class."""
    buckets = defaultdict(list)
    for it in items:
        buckets[(it["source"], it["original"])].append(it)
    queues = [rng.sample(b, len(b)) for _, b in sorted(buckets.items())]
    out = []
    while len(out) < k and queues:
        for q in list(queues):
            if not q:
                queues.remove(q)
            elif len(out) < k:
                out.append(q.pop())
    return out


def main():
    rng = random.Random(SEED)
    shutil.rmtree(POOL, ignore_errors=True)
    POOL.mkdir(parents=True)
    items = []
    with ThreadPoolExecutor(8) as ex:
        for chunk in batched(iter_sources(), 512):
            base = len(items)
            for k, ((src, label, orig, group, raw), (res, reason)) in enumerate(
                    zip(chunk, ex.map(process, range(base, base + len(chunk)), (c[4] for c in chunk)))):
                cls = label if src == "own" else to_class(label, orig)
                it = {"idx": base + k, "source": src, "label": label, "original": orig, "cls": cls,
                      "group": group, "status": reason or "ok", "split": ""}
                if res:
                    it["dhash"], it["w"], it["h"] = res
                items.append(it)
            print(f"\r{len(items)} images read", end="", flush=True)
    print()

    ok = sorted((it for it in items if it["status"] == "ok"), key=lambda m: (m["source"] != "own", m["idx"]))
    clusters = defaultdict(list)  # kept image -> itself + its duplicates (own photos kept first)
    for it, owner in zip(ok, dedupe([it["dhash"] for it in ok])):
        clusters[owner].append(it)
    print(f"dedupe done: {len(clusters)} unique of {len(ok)}")
    for members in clusters.values():
        if len({m["cls"] for m in members}) > 1:
            for m in members:
                m["status"] = "label_conflict"
            continue
        for m in members[1:]:
            m["status"] = "duplicate"
        if members[0]["group"] is None:
            members[0]["group"] = f"img/{members[0]['idx']}"

    usable = [it for it in items if it["status"] == "ok"]
    for it in usable:
        if it["cls"] == "unknown":
            it["split"] = "ood"
    by_class = {c: [it for it in usable if it["cls"] == c] for c in CLASSES}
    bad = {it["cls"] for it in usable} - set(CLASSES) - {"unknown"}
    assert not bad, f"unexpected own class folders: {bad}"
    cap = min(len(v) for v in by_class.values())
    for c, members in by_class.items():
        own = [m for m in members if m["source"] == "own"]
        public = [m for m in members if m["source"] != "own"]
        chosen = own + round_robin(public, max(cap - len(own), 0), rng)
        chosen_ids = {m["idx"] for m in chosen}
        for m in members:
            if m["idx"] not in chosen_ids:
                m["status"] = "unused_balance"
        groups = defaultdict(list)
        for m in chosen:
            if m["source"] == "own":
                m["split"] = "train"
            else:
                groups[m["group"]].append(m)
        order = sorted(groups)
        rng.shuffle(order)
        done, total = 0, sum(len(v) for v in groups.values())
        for g in order:
            frac = done / total
            split = "train" if frac < 0.8 else "val" if frac < 0.9 else "test"
            for m in groups[g]:
                m["split"] = split
            done += len(groups[g])

    # self-check: no group (object or near-duplicate cluster) spans two splits
    spans = defaultdict(set)
    for it in items:
        if it["split"]:
            spans[it["group"]].add(it["split"])
    assert all(len(s) == 1 for s in spans.values()), "leak: a group spans several splits"

    shutil.rmtree(OUT, ignore_errors=True)
    for it in items:
        if it["status"] == "ok" and it["split"]:
            dest = OUT / it["split"] / it["cls"] / f"{it['source'].replace('/', '-')}_{it['idx']}.jpg"
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(POOL / f"{it['idx']}.jpg", dest)
            if it["source"] == "own" and it["split"] == "train":
                for k in range(1, OWN_REPEAT):
                    shutil.copy2(dest, dest.with_stem(f"{dest.stem}_r{k}"))
            it["path"] = dest.relative_to(OUT).as_posix()
    shutil.rmtree(POOL, ignore_errors=True)

    fields = ["idx", "source", "label", "original", "cls", "group", "status", "split", "path", "w", "h", "dhash"]
    with open(OUT / "manifest.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fields, extrasaction="ignore")
        w.writeheader()
        w.writerows(items)
    selected = [it for it in items if it["split"]]
    report = {
        "seed": SEED, "max_side": MAX_SIDE, "near_dup_bits": NEAR_DUP_BITS, "per_class_cap": cap, "own_repeat": OWN_REPEAT,
        "images_read": len(items),
        "status": dict(Counter(it["status"] for it in items)),
        "split_x_class": {s: dict(Counter(it["cls"] for it in selected if it["split"] == s))
                          for s in ("train", "val", "test", "ood")},
        "source_x_class": {f"{a} | {b}": n for (a, b), n in sorted(Counter((it["source"], it["cls"]) for it in selected).items())},
        "label_mapping": {f"{a} | {b} -> {c}": n for (a, b, c), n in sorted(
            Counter((it["source"], it["original"], it["cls"]) for it in items if it["status"] != "corrupt").items())},
    }
    (OUT / "report.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({k: report[k] for k in ("images_read", "status", "per_class_cap", "split_x_class")}, indent=2))


if __name__ == "__main__":
    main()

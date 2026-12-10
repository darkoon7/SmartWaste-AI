#!/usr/bin/env python3
"""Generate the drawings of the turn-and-tilt mechanism from dims.json.

Outputs, written next to this file:
  gabarit-1.svg .. gabarit-4.svg  cutting templates, true scale on A4 (print at 100 %)
  coupe.svg                       front and side views with the key heights
  breadboard.svg                  breadboard wiring, hole by hole
  decoupe-bois.svg                cutting plan of the moving parts on one 5 mm plywood sheet (reduced)

Run from anywhere:  python docs/materiel/fabrication/make_drawings.py
"""
import json
import math
from pathlib import Path
from xml.sax.saxutils import escape

HERE = Path(__file__).resolve().parent
D = json.loads((HERE / "dims.json").read_text(encoding="utf-8"))
T = D["t"]
INK, MUTED, MARK, MARKFILL, HOLEFILL, RED = "#1d2433", "#5b6170", "#2f6fd6", "#e6efff", "#d9d4c7", "#b8402f"
FIXED, TURN, TILT, DARK = "#dcd7cb", "#f1b867", "#8dcb9f", "#2a2d33"
FONT = "'Segoe UI', Arial, sans-serif"
DASH, AXIS_DASH, HIDDEN = "1.6 0.9", "4 1 0.8 1", "0.8 0.5"
PAGES = 4


def f(v):
    """Number for SVG coordinates."""
    return f"{v:.2f}".rstrip("0").rstrip(".")


def lab(v):
    """Number for a French label (decimal comma)."""
    return f(v).replace(".", ",")


class Page:
    """SVG canvas in millimetres."""

    def __init__(self, w, h):
        self.w, self.h, self.out = w, h, []

    def raw(self, s):
        self.out.append(s)

    @staticmethod
    def _style(fill, stroke, sw, dash, extra=""):
        d = f' stroke-dasharray="{dash}"' if dash else ""
        return f' fill="{fill}" stroke="{stroke}" stroke-width="{f(sw)}"{d}{extra}'

    def line(self, x1, y1, x2, y2, stroke=INK, sw=0.3, dash=None, extra=""):
        self.raw(f'<line x1="{f(x1)}" y1="{f(y1)}" x2="{f(x2)}" y2="{f(y2)}"{self._style("none", stroke, sw, dash, extra)}/>')

    def rect(self, x, y, w, h, fill="none", stroke=INK, sw=0.35, rx=0, dash=None):
        r = f' rx="{f(rx)}"' if rx else ""
        self.raw(f'<rect x="{f(x)}" y="{f(y)}" width="{f(w)}" height="{f(h)}"{r}{self._style(fill, stroke, sw, dash)}/>')

    def circle(self, cx, cy, r, fill="none", stroke=INK, sw=0.35, dash=None):
        self.raw(f'<circle cx="{f(cx)}" cy="{f(cy)}" r="{f(r)}"{self._style(fill, stroke, sw, dash)}/>')

    def path(self, d, fill="none", stroke=INK, sw=0.35, dash=None):
        self.raw(f'<path d="{d}"{self._style(fill, stroke, sw, dash, " stroke-linejoin=\"round\" stroke-linecap=\"round\"")}/>')

    def poly(self, pts, fill="none", stroke=INK, sw=0.35, dash=None):
        self.path("M" + " L".join(f"{f(x)},{f(y)}" for x, y in pts) + " Z", fill, stroke, sw, dash)

    def polyline(self, pts, stroke=INK, sw=0.35, dash=None):
        self.path("M" + " L".join(f"{f(x)},{f(y)}" for x, y in pts), "none", stroke, sw, dash)

    def text(self, x, y, s, size=3.0, anchor="start", weight=400, fill=INK, rotate=None):
        r = f' transform="rotate({f(rotate)} {f(x)} {f(y)})"' if rotate is not None else ""
        self.raw(f'<text x="{f(x)}" y="{f(y)}" font-family="{FONT}" font-size="{f(size)}" font-weight="{weight}" '
                 f'fill="{fill}" text-anchor="{anchor}"{r}>{escape(s)}</text>')

    def save(self, name, title):
        defs = ('<defs><marker id="ar" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="7" markerHeight="7" '
                f'orient="auto-start-reverse"><path d="M0,1.8 L10,5 L0,8.2 z" fill="{MUTED}"/></marker></defs>')
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{f(self.w)}mm" height="{f(self.h)}mm" '
               f'viewBox="0 0 {f(self.w)} {f(self.h)}"><title>{escape(title)}</title>{defs}'
               f'<rect width="{f(self.w)}" height="{f(self.h)}" fill="#fff"/>{"".join(self.out)}</svg>\n')
        (HERE / name).write_text(svg, encoding="utf-8")


# ---------- drawing helpers ----------
def hdim(p, x1, x2, y, label, ext=None, size=2.5):
    """Horizontal dimension line at height y; ext = y of the measured edge (draws extension lines)."""
    if ext is not None:
        k = -1.2 if y < ext else 1.2
        for x in (x1, x2):
            p.line(x, ext + (0.8 if y > ext else -0.8), x, y + k, stroke=MUTED, sw=0.15)
    p.line(x1, y, x2, y, stroke=MUTED, sw=0.2, extra=' marker-start="url(#ar)" marker-end="url(#ar)"')
    p.text((x1 + x2) / 2, y - 0.9, label, size=size, anchor="middle", fill=MUTED, weight=600)


def vdim(p, y1, y2, x, label, ext=None, size=2.5):
    """Vertical dimension line at abscissa x; ext = x of the measured edge."""
    if ext is not None:
        k = -1.2 if x < ext else 1.2
        for y in (y1, y2):
            p.line(ext + (0.8 if x > ext else -0.8), y, x + k, y, stroke=MUTED, sw=0.15)
    p.line(x, y1, x, y2, stroke=MUTED, sw=0.2, extra=' marker-start="url(#ar)" marker-end="url(#ar)"')
    p.text(x - 0.9, (y1 + y2) / 2, label, size=size, anchor="middle", fill=MUTED, weight=600, rotate=-90)


def hole(p, cx, cy, r):
    p.circle(cx, cy, r, fill=HOLEFILL, sw=0.35)
    k = r + 1.6
    p.line(cx - k, cy, cx + k, cy, sw=0.15)
    p.line(cx, cy - k, cx, cy + k, sw=0.15)


def centre_lines(p, x0, y0, x1, y1, cx, cy):
    p.line(x0 - 3, cy, x1 + 3, cy, stroke=RED, sw=0.18, dash=AXIS_DASH)
    p.line(cx, y0 - 3, cx, y1 + 3, stroke=RED, sw=0.18, dash=AXIS_DASH)


def mark_rect(p, x, y, w, h):
    p.rect(x, y, w, h, fill=MARKFILL, stroke=MARK, sw=0.3, dash=DASH)


def badge(p, x, y, n, r=3.2):
    p.circle(x, y, r, fill=INK, stroke="none", sw=0)
    p.text(x, y + r * 0.36, str(n), size=r * 1.05, anchor="middle", weight=700, fill="#fff")


def title(p, x, y, n, name, qty, note="", lines=()):
    badge(p, x + 3.2, y - 1.1, n)
    p.text(x + 8, y, name, size=3.6, weight=700)
    p.text(x + 8, y + 4.2, f"{qty}   plaque {T} mm" + (f"   {note}" if note else ""), size=2.5, fill=MUTED)
    for i, s in enumerate(lines):
        p.text(x + 8, y + 8 + i * 3.5, s, size=2.5, fill=MUTED)


def ruler(p, x, y, cm=10):
    p.text(x, y - 3.2, "Règle de contrôle : mesure-la avec une vraie règle", size=2.4, fill=MUTED)
    p.line(x, y, x + cm * 10, y, sw=0.25)
    for i in range(cm * 10 + 1):
        k = 3 if i % 10 == 0 else (2 if i % 5 == 0 else 1.1)
        p.line(x + i, y, x + i, y + k, sw=0.15 if i % 10 else 0.25)
        if i % 10 == 0:
            p.text(x + i, y + 6, f"{i // 10}", size=2.4, anchor="middle")
    p.text(x + cm * 10 + 2, y + 6, "cm", size=2.4)


def scale_bar(p, x, y):
    """Vertical 5 cm check bar, top at y."""
    p.line(x, y, x, y + 50, sw=0.35)
    for yy in (y, y + 50):
        p.line(x - 2, yy, x + 2, yy, sw=0.35)
    p.text(x - 1.6, y + 25, "contrôle : 5 cm", size=2.3, anchor="middle", fill=MUTED, rotate=-90)


def header(p, n, name):
    p.text(12, 13, f"Gabarit {n}/{PAGES}  ·  {name}", size=5, weight=700)
    p.text(12, 18.5, "Imprime à 100 % (« Taille réelle », jamais « Ajuster »). Colle la feuille sur la plaque, "
                     "découpe sur les traits noirs.", size=2.6, fill=MUTED)
    p.line(12, 21, p.w - 12, 21, stroke="#c9ccd2", sw=0.25)
    p.text(p.w - 12, 290, "SmartWaste AI · mécanisme tourner-pencher", size=2.2, anchor="end", fill=MUTED)


def legend(p, x, y):
    p.text(x, y, "Légende", size=3, weight=700)
    rows = [("cut", "Trait de coupe"), ("hole", "À évider (trou, fenêtre)"), ("mark", "Repère : une pièce se colle ici"),
            ("axis", "Axe, centre")]
    for i, (kind, txt) in enumerate(rows):
        yy = y + 5 + i * 5.2
        if kind == "cut":
            p.line(x, yy - 1, x + 9, yy - 1, sw=0.35)
        elif kind == "hole":
            p.rect(x, yy - 2.6, 9, 3.2, fill=HOLEFILL, sw=0.35)
        elif kind == "mark":
            mark_rect(p, x, yy - 2.6, 9, 3.2)
        else:
            p.line(x, yy - 1, x + 9, yy - 1, stroke=RED, sw=0.18, dash=AXIS_DASH)
        p.text(x + 11.5, yy, txt, size=2.6)


def arc_slot(cx, cy, r, h, a0, a1):
    """Outline of an arc slot (centre radius r, half width h) from angle a0 to a1, radians, page y down."""
    s = 1 if a1 > a0 else 0
    big = 1 if abs(a1 - a0) > math.pi else 0
    pt = lambda rad, a: f"{f(cx + rad * math.cos(a))},{f(cy + rad * math.sin(a))}"
    return (f"M{pt(r + h, a0)} A{f(r + h)},{f(r + h)} 0 {big} {s} {pt(r + h, a1)} "
            f"A{f(h)},{f(h)} 0 0 {s} {pt(r - h, a1)} "
            f"A{f(r - h)},{f(r - h)} 0 {big} {1 - s} {pt(r - h, a0)} "
            f"A{f(h)},{f(h)} 0 0 {s} {pt(r + h, a0)} Z")


# ---------- parts (page coordinates in mm; top views: +x right, +z down) ----------
def bar_part(p, ox, oy):
    B, CB, PO, G, ST = D["bar"], D["cable"], D["post"], D["gusset"], D["stop"]
    w, h = B["x"], B["z"]
    cx, cy = ox + w / 2, oy + h / 2
    p.rect(ox, oy, w, h, fill="#fff", rx=B["r"])
    zi, zo = PO["inner"], PO["inner"] + T
    for s in (1, -1):
        mark_rect(p, cx - PO["w"] / 2, cy + zi if s > 0 else cy - zo, PO["w"], T)
        for xs in (-1, 1):
            g0 = cy + zo if s > 0 else cy - zo - G["base"]
            mark_rect(p, cx + xs * G["at"] - T / 2, g0, T, G["base"])
    for xs in (-1, 1):
        x0 = cx + ST["x0"] if xs > 0 else cx - ST["x1"]
        mark_rect(p, x0, cy - ST["d"] / 2, ST["x1"] - ST["x0"], ST["d"])
    centre_lines(p, ox, oy, ox + w, oy + h, cx, cy)
    hole(p, cx, cy, B["hole"] / 2)
    hole(p, cx - CB["r"], cy, CB["hole"] / 2)
    p.text(cx, cy + zo + G["base"] - 4.5, "montant servo", size=2.3, anchor="middle", fill=MARK, weight=600)
    p.text(cx, cy - zo - G["base"] + 6.5, "montant pivot", size=2.3, anchor="middle", fill=MARK, weight=600)
    for xs in (-1, 1):
        p.text(cx + xs * (ST["x0"] + ST["x1"]) / 2, cy + ST["d"] / 2 + 3.6, "butée", size=2.1, anchor="middle", fill=MARK)
    p.text(cx, cy + 9.5, "Ø 6 : vis du palonnier", size=2.1, anchor="middle")
    p.text(cx - CB["r"], cy - 7.5, "Ø 10 : câble", size=2.1, anchor="middle")
    p.text(cx + 3, cy + 24, "équerres : à l'extérieur", size=2.0, anchor="middle", fill=MARK)
    hdim(p, ox, ox + w, oy - 6, lab(w), ext=oy)
    vdim(p, oy, oy + h, ox - 6, lab(h), ext=ox)
    hdim(p, cx - CB["r"], cx, cy + 16, lab(CB["r"]))
    vdim(p, cy - zi, cy + zi, ox + w + 7, f"{lab(2 * zi)} entre montants", ext=ox + w)
    hdim(p, cx + ST["x0"], cx + ST["x1"], cy - ST["d"] / 2 - 3, lab(ST["x1"] - ST["x0"]), size=2.2)
    hdim(p, cx, cx + ST["x0"], cy - ST["d"] / 2 - 9, lab(ST["x0"]), size=2.2)
    hdim(p, cx - PO["w"] / 2, cx + PO["w"] / 2, cy + zo + G["base"] + 5, lab(PO["w"]), ext=oy + h)


def platine_part(p, ox, oy):
    s, WIN, CB, P = D["column"]["size"], D["window"], D["cable"], D["plots"]
    cx, cy = ox + s / 2, oy + s / 2
    p.rect(ox, oy, s, s, fill="#fff")
    for sx in (-1, 1):
        for sz in (-1, 1):
            mark_rect(p, cx + sx * P["at"] - P["size"] / 2, cy + sz * P["at"] - P["size"] / 2, P["size"], P["size"])
    centre_lines(p, ox, oy, ox + s, oy + s, cx, cy)
    p.rect(cx - WIN["shaftFromEnd"], cy - WIN["W"] / 2, WIN["L"], WIN["W"], fill=HOLEFILL)
    r, h = CB["r"], CB["slotW"] / 2
    a0, a1 = math.radians(CB["slotFrom"]), math.radians(CB["slotTo"])
    p.path(arc_slot(cx, cy, r, h, a0, a1), fill=HOLEFILL)                       # A: angle up = turns CCW seen from above
    p.path(arc_slot(cx, cy, r, h, -a0, -a1), fill="none", sw=0.3, dash=DASH)     # B: mirror, for a servo that turns CW
    for letter, a in (("A", (a0 + a1) / 2), ("B", -(a0 + a1) / 2)):
        p.text(cx + r * math.cos(a), cy + r * math.sin(a) + 1.5, letter, size=4.2, anchor="middle", weight=700)
    p.line(cx - 1.6, cy, cx + 1.6, cy, sw=0.2)
    p.line(cx, cy - 1.6, cx, cy + 1.6, sw=0.2)
    p.text(cx + 5.5, cy - WIN["W"] / 2 - 1.2, "fenêtre servo", size=2.1)
    p.text(ox + 2, oy + s / 2 - 13, "plot", size=2.0, fill=MARK)
    p.text(ox - 2.5, cy, "côté mur B à encoche", size=2.3, anchor="middle", rotate=-90, weight=600)
    hdim(p, ox, ox + s, oy - 6, lab(s), ext=oy)
    vdim(p, oy, oy + s, ox - 8.5, lab(s), ext=ox)
    p.text(cx + 8.5, cy + 0.8, f"{lab(WIN['L'])} × {lab(WIN['W'])}", size=2.2, anchor="middle", weight=600)
    hdim(p, cx - WIN["shaftFromEnd"], cx, cy + 9.5, lab(WIN["shaftFromEnd"]), size=2.2)
    hdim(p, cx, cx + P["at"], oy + s + 5, lab(P["at"]), size=2.2)
    p.text(cx, oy + s + 10.5, f"Fentes : rayon {lab(r)}, largeur {lab(CB['slotW'])}. Découpe A OU B, pas les deux.",
           size=2.3, anchor="middle")


def post_part(p, ox, oy, servo):
    PO, WIN, CB, S = D["post"], D["window"], D["cable"], D["servo"]
    w, h, a = PO["w"], PO["h"], PO["axis"]
    cx, ybot = ox + w / 2, oy + h
    ya = ybot - a
    if servo:
        n2 = CB["notchW"] / 2
        p.poly([(ox, oy), (ox + w, oy), (ox + w, ybot), (cx + n2, ybot), (cx + n2, ybot - CB["notchH"]),
                (cx - n2, ybot - CB["notchH"]), (cx - n2, ybot), (ox, ybot)], fill="#fff")
        top = ya - WIN["shaftFromEnd"]
        p.rect(cx - WIN["W"] / 2, top, WIN["W"], WIN["L"], fill=HOLEFILL)
        body = S["L"] / 2 - S["shaftFromEnd"]          # servo body centre, below the shaft
        for k in (-1, 1):
            yy = ya + body + k * S["holeSpacing"] / 2
            p.circle(cx, yy, 0.6, fill=INK, stroke="none", sw=0)
            p.line(cx - 2, yy, cx + 2, yy, sw=0.15)
        p.text(cx + WIN["W"] / 2 + 1.2, ya + body + S["holeSpacing"] / 2 + 0.8, "vis", size=1.9)
        p.text(cx, ybot - CB["notchH"] - 1.5, f"encoche {lab(CB['notchW'])} × {lab(CB['notchH'])}", size=1.9, anchor="middle")
        vdim(p, top, top + WIN["L"], ox - 5, lab(WIN["L"]), ext=cx - WIN["W"] / 2, size=2.2)
        hdim(p, cx - WIN["W"] / 2, cx + WIN["W"] / 2, top + WIN["L"] + 6.5, lab(WIN["W"]), size=2.1)
        p.text(cx + WIN["W"] / 2 + 1.2, top + 2.5, "arbre", size=1.9, fill=RED)
    else:
        p.rect(ox, oy, w, h, fill="#fff")
        hole(p, cx, ya, PO["pivotHole"] / 2)
        p.text(cx, ya + 6.5, f"Ø {lab(PO['pivotHole'])}", size=2.2, anchor="middle")
    p.line(cx - 3, ya, cx + 3, ya, stroke=RED, sw=0.2)
    p.line(cx, ya - 3, cx, ya + 3, stroke=RED, sw=0.2)
    p.text(cx, oy + 4, "HAUT", size=2.3, anchor="middle", weight=700, fill=MUTED)
    p.text(ox + 2, ybot - 2.5, "BAS", size=2.3, weight=700, fill=MUTED)
    vdim(p, ya, ybot, ox + w + 4.5, f"axe {lab(a)}", ext=ox + w)
    hdim(p, ox, ox + w, ybot + 5, lab(w), ext=ybot)
    vdim(p, oy, ybot, ox + w + 11, lab(h), ext=ox + w)


def gussets_part(p, ox, oy):
    G = D["gusset"]
    for i in range(2):
        x = ox + i * (G["base"] + 5)
        p.rect(x, oy, G["base"], G["h"], fill="#fff")
        p.line(x + G["base"], oy, x, oy + G["h"], sw=0.35)
    hdim(p, ox, ox + G["base"], oy + G["h"] + 4.5, lab(G["base"]), ext=oy + G["h"], size=2.2)
    vdim(p, oy, oy + G["h"], ox - 4, lab(G["h"]), ext=ox, size=2.2)


def squares_part(p, ox, oy, n, w, h, per_row, gap=4):
    for i in range(n):
        p.rect(ox + (i % per_row) * (w + gap), oy + (i // per_row) * (h + gap), w, h, fill="#fff")


def floor_part(p, ox, oy):
    PL = D["plate"]
    w, h = PL["floorW"], PL["len"]
    p.rect(ox, oy, w, h, fill="#fff")
    cy = oy + h / 2
    p.line(ox - 3, cy, ox + w + 3, cy, stroke=RED, sw=0.18, dash=AXIS_DASH)
    p.text(ox + w / 2, cy - 1.5, "axe d'inclinaison (milieu)", size=2.3, anchor="middle", fill=RED)
    p.text(ox + w - 2, oy + 30, "côté rebord servo", size=2.3, anchor="middle", rotate=90, fill=MARK, weight=600)
    p.text(ox + 3.5, oy + 30, "côté rebord pivot", size=2.3, anchor="middle", rotate=90, fill=MARK, weight=600)
    hdim(p, ox, ox + w, oy - 6, lab(w), ext=oy)
    vdim(p, oy, oy + h, ox - 6, lab(h), ext=ox)


def wall_part(p, ox, oy, servo):
    PL = D["plate"]
    w, h = PL["wallH"], PL["len"]
    cy = oy + h / 2
    p.rect(ox, oy, w, h, fill="#fff")
    r = (PL["accessHole"] if servo else PL["pivotHole"]) / 2
    hole(p, ox + PL["axisUp"], cy, r)
    p.text(ox + 1.6, cy + 24, "BORD DU BAS : collé contre le fond", size=2.1, rotate=-90, anchor="middle", weight=600, fill=MUTED)
    p.text(ox + PL["axisUp"], cy + r + 4.2, f"Ø {lab(2 * r)}", size=2.3, anchor="middle")
    hdim(p, ox, ox + PL["axisUp"], cy - r - 4.5, lab(PL["axisUp"]), size=2.2)
    vdim(p, oy, cy, ox + w + 4, lab(h / 2), ext=ox + w, size=2.2)
    hdim(p, ox, ox + w, oy - 6, lab(w), ext=oy, size=2.2)


# ---------- the four template pages ----------
def page_bar():
    p = Page(210, 297)
    header(p, 1, "plateau tournant")
    title(p, 14, 30, 9, "Plateau tournant", "× 1", "coins arrondis R 10")
    bar_part(p, 22, 46)
    x0 = 140
    p.text(x0, 36, "Contrôle d'échelle", size=3.4, weight=700)
    p.rect(x0, 41, 50, 50, fill="#f4f6f9", sw=0.4)
    hdim(p, x0, x0 + 50, 96, "5 cm", ext=91, size=2.8)
    vdim(p, 41, 91, x0 + 55, "5 cm", ext=x0 + 50, size=2.8)
    p.text(x0 + 25, 64, "ce carré doit", size=2.6, anchor="middle")
    p.text(x0 + 25, 68, "mesurer 5 × 5 cm", size=2.6, anchor="middle", weight=700)
    p.text(x0, 106, "Sinon, réimprime : les trous", size=2.5)
    p.text(x0, 110, "ne tomberaient pas en face.", size=2.5)
    legend(p, x0, 124)
    notes = ["Pose le gabarit face imprimée", "vers toi : c'est la face du dessus.", "",
             "Pique les centres des trous avec", "une pointe de compas, puis perce", "ou découpe au cutter.", "",
             "Les repères bleus servent au", "montage : décalque-les au crayon", "avant de décoller le papier."]
    for i, s in enumerate(notes):
        p.text(x0, 158 + i * 4.3, s, size=2.6)
    ruler(p, 22, 252)
    p.save("gabarit-1.svg", "Gabarit 1/4 : plateau tournant")


def page_platine_posts():
    p = Page(210, 297)
    header(p, 2, "platine et montants")
    title(p, 14, 30, 4, "Platine", "× 1", "dessus de la colonne")
    platine_part(p, 24, 46)
    bx, by = 130, 38
    p.rect(bx, by, 68, 60, fill="#fff8e6", stroke="#e2b54a", sw=0.35, rx=1.5)
    lines = [("Quelle fente découper ?", 3.2, 700), ("", 2, 400),
             ("Fais d'abord le test A6 : commande", 2.6, 400), ("le servo de rotation de 0° à 90°", 2.6, 400),
             ("et regarde-le d'en haut.", 2.6, 400), ("", 2, 400),
             ("Il tourne dans le sens inverse des", 2.6, 400), ("aiguilles d'une montre : fente A.", 2.6, 700),
             ("Il tourne dans le sens des aiguilles", 2.6, 400), ("d'une montre : fente B.", 2.6, 700), ("", 2, 400),
             ("Découpe tout le reste ce soir ;", 2.6, 400), ("la fente, demain après le test.", 2.6, 400)]
    yy = by + 7
    for s, size, weight in lines:
        if s:
            p.text(bx + 4, yy, s, size=size, weight=weight)
        yy += 4.2 if s else 2.2
    title(p, 14, 154, 10, "Montant servo", "× 1")
    post_part(p, 24, 164, servo=True)
    title(p, 96, 154, 11, "Montant pivot", "× 1")
    post_part(p, 104, 164, servo=False)
    scale_bar(p, 186, 200)
    p.save("gabarit-2.svg", "Gabarit 2/4 : platine et montants")


def page_small_parts():
    p = Page(210, 297)
    header(p, 3, "petites pièces et colonne")
    PLT, ST = D["plots"], D["stop"]
    title(p, 14, 30, 12, "Équerres", "× 4", lines=("2 rectangles coupés", "en diagonale = 4 équerres"))
    gussets_part(p, 26, 50)
    title(p, 78, 30, 6, "Plots", "× 4", lines=("8 carrés de 15 × 15 :", "2 carrés collés = 1 plot"))
    squares_part(p, 86, 50, 8, PLT["size"], PLT["size"], per_row=2, gap=4)
    p.text(78, 129, "Hauteur : dessus du patin", size=2.4, fill=MUTED)
    p.text(78, 132.5, "= dessus du palonnier (B3).", size=2.4, fill=MUTED)
    title(p, 138, 30, 13, "Butées", "× 2", lines=("6 pièces de 30 × 17 :", "3 collées = 1 butée"))
    squares_part(p, 146, 50, 6, ST["d"], ST["h"], per_row=1, gap=3)
    hdim(p, 146, 146 + ST["d"], 47, lab(ST["d"]), ext=50, size=2.2)
    vdim(p, 50, 50 + ST["h"], 146 + ST["d"] + 4, lab(ST["h"]), ext=146 + ST["d"], size=2.2)
    # column: plain rectangles, drawn at 1:2
    c = D["column"]
    s, hg, nw, nh = c["size"], c["h"], c["notchW"], c["notchH"]
    k, y0 = 0.5, 182
    p.line(12, y0 - 7, 198, y0 - 7, stroke="#c9ccd2", sw=0.25)
    p.text(14, y0, "Colonne : 4 murs à tracer à la règle", size=3.6, weight=700)
    p.text(14, y0 + 4.5, "Plan à l'échelle 1:2, ce n'est pas un gabarit : reporte les cotes en vraie grandeur.", size=2.5, fill=MUTED)
    tx, ty = 30, y0 + 16
    p.text(tx + s * k / 2, ty - 3, "vue de dessus", size=2.3, anchor="middle", fill=MUTED)
    p.rect(tx, ty, s * k, T * k, fill=FIXED, sw=0.25)
    p.rect(tx, ty + (s - T) * k, s * k, T * k, fill=FIXED, sw=0.25)
    p.rect(tx, ty + T * k, T * k, (s - 2 * T) * k, fill="#c9b99a", sw=0.25)
    p.rect(tx + (s - T) * k, ty + T * k, T * k, (s - 2 * T) * k, fill=FIXED, sw=0.25)
    p.text(tx + s * k / 2, ty + T * k + 3.2, "A", size=2.6, anchor="middle", weight=700)
    p.text(tx + s * k / 2, ty + (s - T) * k - 1.4, "A", size=2.6, anchor="middle", weight=700)
    p.text(tx + (s - T) * k - 1.5, ty + s * k / 2 + 1, "B", size=2.6, anchor="end", weight=700)
    p.text(tx + T * k + 1.5, ty + s * k / 2 + 1, "B", size=2.6, weight=700)
    p.text(tx - 1.5, ty + s * k / 2, "encoche", size=2.2, anchor="middle", rotate=-90, fill=MARK, weight=600)
    hdim(p, tx, tx + s * k, ty + s * k + 5, lab(s), ext=ty + s * k, size=2.3)
    ax, ay = 92, y0 + 16
    p.rect(ax, ay, s * k, hg * k, fill="#fff")
    p.text(ax + s * k / 2, ay - 3, "2 · Mur A × 2", size=2.8, anchor="middle", weight=700)
    hdim(p, ax, ax + s * k, ay + hg * k + 5, lab(s), ext=ay + hg * k, size=2.3)
    vdim(p, ay, ay + hg * k, ax - 4, lab(hg), ext=ax, size=2.3)
    bx, bw = 150, (s - 2 * T) * k
    bc = bx + bw / 2
    p.poly([(bx, ay), (bx + bw, ay), (bx + bw, ay + hg * k), (bc + nw * k / 2, ay + hg * k),
            (bc + nw * k / 2, ay + (hg - nh) * k), (bc - nw * k / 2, ay + (hg - nh) * k), (bc - nw * k / 2, ay + hg * k),
            (bx, ay + hg * k)], fill="#fff")
    p.text(bc, ay - 3, "3 · Mur B × 2", size=2.8, anchor="middle", weight=700)
    p.text(bc, ay + (hg - nh) * k - 2, f"encoche {lab(nw)} × {lab(nh)}", size=2.1, anchor="middle")
    p.text(bc, ay + hg * k / 2, "l'encoche sur", size=2.2, anchor="middle", fill=MUTED)
    p.text(bc, ay + hg * k / 2 + 3.4, "un seul mur B", size=2.2, anchor="middle", fill=MUTED)
    hdim(p, bx, bx + bw, ay + hg * k + 5, lab(s - 2 * T), ext=ay + hg * k, size=2.3)
    vdim(p, ay, ay + hg * k, bx + bw + 4, lab(hg), ext=bx + bw, size=2.3)
    p.text(14, 284, f"1 · Socle : {lab(D['base']['size'])} × {lab(D['base']['size'])}. Colle la colonne au centre, "
                    "le mur B à encoche côté breadboard.", size=2.5)
    p.save("gabarit-3.svg", "Gabarit 3/4 : petites pièces et colonne")


def page_plate():
    p = Page(210, 297)
    header(p, 4, "plateau basculant")
    title(p, 14, 30, 16, "Fond", "× 1", "surface lisse vers le haut")
    floor_part(p, 24, 50)
    title(p, 122, 30, 17, "Rebord servo", "× 1")
    wall_part(p, 128, 50, servo=True)
    title(p, 162, 38, 18, "Rebord pivot", "× 1")
    wall_part(p, 166, 58, servo=False)
    PL = D["plate"]
    x0, yb = 24, 288                                   # section at 1:1, bottom edge at yb
    fw, wh = PL["floorW"], PL["wallH"]
    p.text(x0, 261, "Coupe du plateau assemblé (1:1)", size=2.6, weight=700)
    p.rect(x0, yb - wh, T, wh, fill=TILT, sw=0.3)
    p.rect(x0 + T, yb - T, fw, T, fill=TILT, sw=0.3)
    p.rect(x0 + T + fw, yb - wh, T, wh, fill=TILT, sw=0.3)
    for x in (x0 + T / 2, x0 + 1.5 * T + fw):
        p.circle(x, yb - PL["axisUp"], 0.9, fill=RED, stroke="none", sw=0)
    p.line(x0 - 3, yb - PL["axisUp"], x0 + fw + 2 * T + 3, yb - PL["axisUp"], stroke=RED, sw=0.18, dash=AXIS_DASH)
    p.text(x0 + T + fw / 2, yb - T - 1.5, "16 · fond", size=2.2, anchor="middle")
    p.text(x0 + T + 1, yb - wh + 3, "18 · rebord pivot", size=2.1)
    p.text(x0 + T + fw - 1, yb - wh + 3, "17 · rebord servo", size=2.1, anchor="end")
    vdim(p, yb - PL["axisUp"], yb, x0 + fw + 2 * T + 5, lab(PL["axisUp"]), ext=x0 + fw + 2 * T, size=2.2)
    notes = ["Les rebords se collent contre les chants", "du fond, bords du bas alignés.",
             "Les deux trous sont alors sur l'axe."]
    for i, s in enumerate(notes):
        p.text(138, 272 + i * 4, s, size=2.4)
    p.save("gabarit-4.svg", "Gabarit 4/4 : plateau basculant")


# ---------- assembled views with the key heights ----------
def section_page():
    s = 0.36
    S, PL, PO, P, G, ST, H = D["servo"], D["plate"], D["post"], D["plots"], D["gusset"], D["stop"], D["horn"]
    ch, hs = D["column"]["h"], D["column"]["size"] / 2
    platine_top = ch + T
    ears = platine_top + S["earT"]
    horn_base = ears + S["earToTop"] + S["boss"]
    bar_bot = horn_base + H["hub"]
    bar_top = bar_bot + T
    axis = bar_top + PO["axis"]
    pin, pout = PO["inner"], PO["inner"] + T
    fy = axis - PL["axisUp"]
    top = fy + PL["wallH"]
    em = axis - (S["L"] / 2 - S["shaftFromEnd"])            # middle of the tilt servo ears
    gy = 128
    p = Page(210, 150)

    def view(ox):
        return (lambda v: ox + v * s), (lambda v: gy - v * s)

    def box(X, Y, x0, x1, y0, y1, fill, dash=None, sw=0.25):
        p.rect(X(min(x0, x1)), Y(max(y0, y1)), abs(x1 - x0) * s, abs(y1 - y0) * s, fill=fill, sw=sw, dash=dash)

    # front view, seen from the tilt servo side: x to the right
    X, Y = view(78)
    p.text(X(0), 8, "Vue de face, côté servo d'inclinaison", size=3.2, anchor="middle", weight=700)
    box(X, Y, -70, 70, -8, 0, "#e8dcc4")
    box(X, Y, -hs, hs, 0, ch, FIXED)
    box(X, Y, -hs, hs, ch, platine_top, FIXED)
    box(X, Y, -S["shaftFromEnd"], S["L"] - S["shaftFromEnd"], ears - S["earT"] - S["earToBottom"], ears + S["earToTop"],
        DARK, dash=HIDDEN)
    for sx in (-1, 1):
        box(X, Y, sx * (P["at"] - P["size"] / 2), sx * (P["at"] + P["size"] / 2), platine_top, platine_top + P["h"], "#c5bdab")
        box(X, Y, sx * (P["at"] - P["glideD"] / 2), sx * (P["at"] + P["glideD"] / 2), platine_top + P["h"], bar_bot, "#fbfbfb")
    box(X, Y, -3.6, 3.6, horn_base, bar_bot, "#f6f6f4")
    box(X, Y, -50, 50, bar_bot, bar_top, TURN)
    for sx in (-1, 1):
        box(X, Y, sx * ST["x0"], sx * ST["x1"], bar_top, bar_top + ST["h"], TURN)
    box(X, Y, -PL["len"] / 2, PL["len"] / 2, fy, top, TILT)                      # behind the post
    box(X, Y, -PO["w"] / 2, PO["w"] / 2, bar_top, bar_top + PO["h"], TURN)
    box(X, Y, -S["W"] / 2, S["W"] / 2, em - S["earSpan"] / 2, em + S["earSpan"] / 2, "#4a4f58")
    box(X, Y, -S["W"] / 2, S["W"] / 2, axis - (S["L"] - S["shaftFromEnd"]), axis + S["shaftFromEnd"], DARK)
    p.line(X(-PL["len"] / 2 - 6), Y(axis), X(PL["len"] / 2 + 6), Y(axis), stroke=RED, sw=0.2, dash=AXIS_DASH)
    p.circle(X(0), Y(axis), 1.0, fill=RED, stroke="none", sw=0)
    p.line(X(0), Y(-4), X(0), Y(bar_top), stroke=RED, sw=0.2, dash=AXIS_DASH)
    xl = X(-PL["len"] / 2) - 5
    p.line(xl, Y(0), xl, Y(axis), sw=0.2)
    levels = [(0, "0  dessus du socle", -70), (platine_top, f"{lab(platine_top)}  dessus platine", -hs),
              (bar_top, f"{lab(bar_top)}  dessus plateau tournant", -50), (axis, f"{lab(axis)}  axe d'inclinaison", None)]
    for v, txt, edge in levels:
        p.line(xl - 1.2, Y(v), xl + 1.2, Y(v), sw=0.25)
        p.text(xl - 2, Y(v) + 0.8, txt, size=2.3, anchor="end", weight=700 if edge is None else 400,
               fill=RED if edge is None else INK)
        if edge is not None:
            p.line(xl + 1.2, Y(v), X(edge), Y(v), stroke=MUTED, sw=0.12, dash="0.6 0.6")
    hdim(p, X(-PL["len"] / 2), X(PL["len"] / 2), Y(top) - 4, f"{lab(PL['len'])} plateau basculant", ext=Y(top), size=2.3)
    hdim(p, X(-50), X(50), Y(-8) + 6, "100 plateau tournant", size=2.3)
    hdim(p, X(-hs), X(hs), Y(-8) + 12, f"{lab(2 * hs)} colonne", size=2.3)
    cxp = X(PL["len"] / 2) + 6
    callouts = [(17, "rebord servo", 92, (fy + top) / 2, (fy + top) / 2),
                (14, "servo inclinaison", S["W"] / 2, axis - 12, 248),
                (10, "montant servo", PO["w"] / 2, 215, 230),
                (13, "butée", ST["x1"], bar_top + 10, 212),
                (9, "plateau tournant", 50, bar_top - T / 2, 194),
                (7, "patin", P["at"] + P["glideD"] / 2, bar_bot - 1.5, 165),
                (6, "plot", P["at"] + P["size"] / 2, platine_top + 6, 148),
                (4, "platine", hs, platine_top - T / 2, 131),
                (5, "servo rotation", S["L"] - S["shaftFromEnd"], 145, 114),
                (2, "colonne", hs, 80, 70),
                (1, "socle", 70, -4, 8)]
    for n, name, tx, ty, by in callouts:
        p.line(X(tx), Y(ty), cxp - 2.4, Y(by), stroke=MUTED, sw=0.15)
        p.circle(X(tx), Y(ty), 0.5, fill=INK, stroke="none", sw=0)
        badge(p, cxp, Y(by), n, r=2.2)
        p.text(cxp + 3.2, Y(by) + 0.9, name, size=2.3)

    # side view, seen from the breadboard side (-x): z to the right, servo post on the right
    X, Y = view(178)
    p.text(X(0), 8, "Vue de côté (côté breadboard)", size=3.2, anchor="middle", weight=700)
    nw, nh = D["column"]["notchW"], D["column"]["notchH"]
    box(X, Y, -70, 70, -8, 0, "#e8dcc4")
    box(X, Y, -hs, hs, 0, ch, FIXED)
    box(X, Y, -nw / 2, nw / 2, 0, nh, "#fff")
    box(X, Y, -hs, hs, ch, platine_top, FIXED)
    box(X, Y, -S["W"] / 2, S["W"] / 2, ears - S["earT"] - S["earToBottom"], ears + S["earToTop"], DARK, dash=HIDDEN)
    for sz in (-1, 1):
        box(X, Y, sz * (P["at"] - P["size"] / 2), sz * (P["at"] + P["size"] / 2), platine_top, platine_top + P["h"], "#c5bdab")
        box(X, Y, sz * (P["at"] - P["glideD"] / 2), sz * (P["at"] + P["glideD"] / 2), platine_top + P["h"], bar_bot, "#fbfbfb")
    box(X, Y, -3.6, 3.6, horn_base, bar_bot, "#f6f6f4")
    box(X, Y, -D["bar"]["z"] / 2, D["bar"]["z"] / 2, bar_bot, bar_top, TURN)
    box(X, Y, -ST["d"] / 2, ST["d"] / 2, bar_top, bar_top + ST["h"], TURN)
    for sz in (-1, 1):
        a, b = sz * pout, sz * (pout + G["base"])
        p.poly([(X(a), Y(bar_top)), (X(b), Y(bar_top)), (X(a), Y(bar_top + G["h"]))], fill=TURN, sw=0.25)
    box(X, Y, pin, pout, bar_top, bar_top + PO["h"], TURN)
    box(X, Y, -pout, -pin, bar_top, bar_top + PO["h"], TURN)
    hw = PL["floorW"] / 2
    box(X, Y, -hw, hw, fy, fy + T, TILT)
    box(X, Y, hw, hw + T, fy, top, TILT)
    box(X, Y, -hw - T, -hw, fy, top, TILT)
    # tilt servo: ears on the outer face of the post, boss through the window, horn hub against the plate wall
    box(X, Y, pout, pout + S["earT"], em - S["earSpan"] / 2, em + S["earSpan"] / 2, "#4a4f58")
    box(X, Y, pout + S["earT"], pout + S["earT"] + S["earToBottom"], axis - (S["L"] - S["shaftFromEnd"]),
        axis + S["shaftFromEnd"], DARK)
    boss0 = pout - S["earToTop"] - S["boss"]
    box(X, Y, boss0, pout - S["earToTop"], axis - 2.4, axis + 2.4, DARK)
    box(X, Y, hw + T, boss0, axis - 3.6, axis + 3.6, "#f6f6f4")
    # pivot: bolt head inside the plate, nut on the wall, washer + two locked nuts outside the post
    steel = "#b9bec6"
    box(X, Y, -hw - 25, -hw, axis - 1.5, axis + 1.5, steel)
    box(X, Y, -hw, -hw + 2, axis - 2.8, axis + 2.8, steel)
    box(X, Y, -hw - T - 2.4, -hw - T, axis - 3, axis + 3, steel)
    box(X, Y, -pout - 0.5, -pout, axis - 3.5, axis + 3.5, steel)
    box(X, Y, -pout - 6.3, -pout - 1.5, axis - 3, axis + 3, steel)
    p.line(X(-pout - 12), Y(axis), X(pout + 24), Y(axis), stroke=RED, sw=0.2, dash=AXIS_DASH)
    # servo cables: dashed where hidden
    orange = "#e07b1a"
    route = [(pout + S["earT"] + 12, axis - (S["L"] - S["shaftFromEnd"])), (pout + 3, em - 20), (pout + 2, bar_top + 8),
             (pin - 3, bar_top + 3), (0, bar_top + 3), (0, platine_top - 8), (0, nh / 2)]
    p.polyline([(X(z), Y(y)) for z, y in route], stroke=orange, sw=0.45, dash="1.2 0.7")
    p.polyline([(X(2), Y(ears - S["earT"] - S["earToBottom"])), (X(3), Y(40)), (X(1.5), Y(nh / 2))],
               stroke=orange, sw=0.45, dash="1.2 0.7")
    p.text(X(5), Y(118), "câbles : trou Ø 10,", size=2.1)
    p.text(X(5), Y(110), "fente, puis encoche", size=2.1)
    p.text(X(0), Y(nh) - 1.5, "encoche", size=2.1, anchor="middle")
    hdim(p, X(-pin), X(pin), Y(axis + 36), f"{lab(2 * pin)} entre montants", ext=Y(bar_top + PO["h"]), size=2.2)
    hdim(p, X(-hw - T), X(hw + T), Y(axis + 25), f"{lab(PL['floorW'] + 2 * T)} plateau", ext=Y(top), size=2.2)
    vdim(p, Y(axis), Y(bar_top), X(-pout - 16), lab(PO["axis"]), ext=X(-pout), size=2.3)
    hdim(p, X(-D["bar"]["z"] / 2), X(D["bar"]["z"] / 2), Y(-8) + 6, f"{lab(D['bar']['z'])} plateau tournant", size=2.3)
    p.save("coupe.svg", "Vues cotées du mécanisme")


# ---------- breadboard, hole by hole ----------
WIRES = {"red": "#d7263d", "black": "#22252b", "brown": "#7a4a2a", "orange": "#f08a24", "green": "#2e9e5b",
         "violet": "#7b4bc4"}
# Columns used; the guide's wiring table repeats them: keep both in step.
BB = {"usb": 1, "c1": (3, 4), "esp": (8, 9), "c2": (10, 11), "tilt": (14, 15, 16), "rot": (20, 21, 22)}


def breadboard_page():
    B = D["breadboard"]
    k, pitch = 1.8, 2.54
    ox, oy = 40, 62
    p = Page(196, 222)
    x0 = (B["x"] - 29 * pitch) / 2
    hx = lambda col: ox + (x0 + (col - 1) * pitch) * k
    rails = {"p": 4.5, "n": 7.04, "n2": B["z"] - 7.04, "p2": B["z"] - 4.5}

    def ry(row):
        if row in rails:
            return oy + rails[row] * k
        i = "abcdefghij".index(row)
        return oy + (13.5 + i * pitch) * k if i < 5 else oy + (B["z"] - 13.5 - (9 - i) * pitch) * k

    # the board
    W = B["x"] * k
    p.rect(ox, oy, W, B["z"] * k, fill="#f7f7f4", sw=0.4, rx=1.5)
    p.rect(ox, oy + (B["z"] / 2 - 1.3) * k, W, 2.6 * k, fill="#e6e6e1", stroke="none", sw=0)
    p.line(ox + 4, oy + 2.4 * k, ox + W - 4, oy + 2.4 * k, stroke=WIRES["red"], sw=0.5)
    p.line(ox + 4, oy + 9.1 * k, ox + W - 4, oy + 9.1 * k, stroke="#2f6fd6", sw=0.5)
    p.line(ox + 4, oy + (B["z"] - 9.1) * k, ox + W - 4, oy + (B["z"] - 9.1) * k, stroke="#9db7e6", sw=0.4)
    p.line(ox + 4, oy + (B["z"] - 2.4) * k, ox + W - 4, oy + (B["z"] - 2.4) * k, stroke="#eba3ad", sw=0.4)
    p.text(ox + 1.4, ry("p") + 1.1, "+", size=3.2, weight=700, fill=WIRES["red"])
    p.text(ox + 1.4, ry("n") + 1.1, "−", size=3.2, weight=700, fill="#2f6fd6")
    p.text(ox + W - 3, ry("n2") - 5.2, "rails du bas : non utilisés", size=2.0, anchor="end", fill=MUTED)
    for col in range(1, 31):
        for r in "abcdefghij":
            p.rect(hx(col) - 0.55, ry(r) - 0.55, 1.1, 1.1, fill="#3a3a3a", stroke="none", sw=0)
        if col % 6:
            for r, c in (("p", "#3a3a3a"), ("n", "#3a3a3a"), ("n2", "#b9b9b9"), ("p2", "#b9b9b9")):
                p.rect(hx(col) - 0.55, ry(r) - 0.55, 1.1, 1.1, fill=c, stroke="none", sw=0)
        p.text(hx(col), ry("a") - 2.4, str(col), size=1.5, anchor="middle", fill=MUTED)
    for r in "abcdefghij":
        p.text(ox - 1.6, ry(r) + 0.7, r, size=2.0, anchor="end", fill=MUTED)

    def wire(points, color, start_dot=False, w=1.0):
        p.polyline(points, stroke="#00000030", sw=w + 0.5)
        p.polyline(points, stroke=WIRES[color], sw=w)
        for x, y in ([points[0]] if start_dot else []) + [points[-1]]:
            p.circle(x, y, 0.85, fill=WIRES[color], stroke="#111", sw=0.2)

    def tag(col, row):
        """Hole name on a white chip: rails show the column (red +, blue -), the main area shows row + column."""
        x, y = hx(col), ry(row)
        s = str(col) if row in "pn" else f"{row}{col}"
        w = len(s) * 1.05 + 0.8
        if row == "p":
            x0, y0, color = x - 1.0 - w, y - 3.0, WIRES["red"]
        elif row == "n":
            x0, y0, color = x - 1.0 - w, y + 0.9, "#2f6fd6"
        else:
            x0, y0, color = x + 1.1, y - 1.1, INK
        p.rect(x0, y0, w, 2.2, fill="#ffffff", stroke="none", sw=0, rx=0.4)
        p.text(x0 + w / 2, y0 + 1.7, s, size=1.8, anchor="middle", weight=700, fill=color)

    # power in: charger, cut USB cable, MTS-102 switch on the red wire
    p.rect(3, 4, 30, 11, fill="#eef0f3", sw=0.3, rx=1.5)
    p.text(18, 9, "Chargeur 5 V, 3 A", size=2.4, anchor="middle", weight=700)
    p.text(18, 12.8, "(prise murale)", size=2.0, anchor="middle", fill=MUTED)
    p.polyline([(8, 15), (8, 50)], stroke="#9aa0a8", sw=2.4)
    p.text(10.5, 21, "câble USB coupé", size=2.1, fill=MUTED)
    p.text(10.5, 24.2, "vert et blanc : coupés, isolés", size=1.8, fill=MUTED)
    p.rect(14, 37, 12, 9, fill="#30343b", stroke="none", sw=0, rx=1)
    p.rect(19.2, 32.5, 1.6, 4.5, fill="#c9ccd1", stroke="none", sw=0, rx=0.6)
    p.text(23, 34.5, "MTS-102", size=2.2, weight=700)
    for x, lug in ((15.5, "B"), (20, "C"), (24.5, "A")):
        p.rect(x - 0.8, 46, 1.6, 3, fill="#c9ccd1", stroke="none", sw=0)
        p.text(x, 44.6, lug, size=2.0, anchor="middle", weight=700, fill="#fff")
    wire([(9.2, 50), (9.2, 55), (20, 55), (20, 49)], "red")
    wire([(24.5, 49), (24.5, ry("p")), (hx(BB["usb"]), ry("p"))], "red")
    wire([(6.8, 50), (6.8, ry("n")), (hx(BB["usb"]), ry("n"))], "black")
    tag(BB["usb"], "p")
    tag(BB["usb"], "n")
    p.text(3, 80, "Soudé : rouge USB sur C,", size=2.0)
    p.text(3, 83.2, "demi-fil M-M sur A.", size=2.0)
    p.text(3, 86.4, "Noir USB : demi-fil M-M.", size=2.0)

    # capacitors across the top rails: + leg in the + rail, striped leg in the - rail one column right
    for (cp, cn), name, value in ((BB["c1"], "C1", "1000 µF"), (BB["c2"], "C2", "470 µF")):
        cx, cy = (hx(cp) + hx(cn)) / 2, oy - 11
        p.line(cx - 1.4, cy + 3.6, hx(cp), ry("p"), stroke="#8d939b", sw=0.45)
        p.line(cx + 1.4, cy + 3.6, hx(cn), ry("n"), stroke="#8d939b", sw=0.45)
        p.circle(cx, cy, 4.2, fill="#2c4a7a", sw=0.3)
        p.rect(cx + 2.1, cy - 3.3, 1.5, 6.6, fill="#d9dee8", stroke="none", sw=0)
        p.text(cx, cy - 5.6, f"{name} {value}", size=2.1, anchor="middle", weight=700)
        p.text(cx - 5.8, cy + 1.2, "+", size=3, anchor="middle", weight=700, fill=WIRES["red"])
        tag(cp, "p")
        tag(cn, "n")

    # servos: plug above the board, brown / red / orange straight down
    for key, name, ic in (("tilt", "Servo INCLINAISON", "IO13"), ("rot", "Servo ROTATION", "IO14")):
        cb, cr, cs = BB[key]
        p.rect(hx(cb) - 3, 18.5, hx(cs) - hx(cb) + 6, 7, fill="#22252b", stroke="none", sw=0, rx=0.8)
        p.text(hx(cr), 11.5, name, size=2.3, anchor="middle", weight=700)
        p.text(hx(cr), 15.2, f"(signal vers {ic})" + (" + rallonge M-F" if key == "tilt" else ""), size=1.9,
               anchor="middle", fill=MUTED)
        for c, color in ((cb, "brown"), (cr, "red"), (cs, "orange")):
            p.circle(hx(c), 22, 0.75, fill=WIRES[color], stroke="none", sw=0)
        wire([(hx(cb), 25.5), (hx(cb), ry("n"))], "brown")
        wire([(hx(cr), 25.5), (hx(cr), ry("p"))], "red")
        wire([(hx(cs), 25.5), (hx(cs), ry("a"))], "orange")
        tag(cb, "n")
        tag(cr, "p")
        tag(cs, "a")
        tag(cs, "c")

    # ESP32-CAM below the board (taken off the MB board), pins facing up
    ey = oy + B["z"] * k + 24
    pins = ["5V", "GND", "IO12", "IO13", "IO15", "IO14", "IO2", "IO4"]
    ex0 = hx(BB["esp"][0])
    pin_x = {n: ex0 + i * 6 for i, n in enumerate(pins)}
    p.rect(ex0 - 6, ey - 4, 7 * 6 + 12, 22, fill="#1f5f3a", stroke="none", sw=0, rx=1.5)
    for n, x in pin_x.items():
        p.rect(x - 1, ey - 1, 2, 2, fill="#e2c46a", stroke="none", sw=0)
        p.text(x, ey + 5.2, n, size=1.9, anchor="middle", fill="#fff", weight=700)
    p.text(ex0 + 21, ey + 11.5, "ESP32-CAM", size=2.6, anchor="middle", fill="#fff", weight=700)
    p.text(ex0 + 21, ey + 15.3, "sortie de la carte MB, broches vers le haut", size=1.8, anchor="middle", fill="#d6efe0")
    cp, cn = BB["esp"]
    s_tilt, s_rot = BB["tilt"][2], BB["rot"][2]
    wire([(hx(cp), ry("p")), (hx(cp), ey)], "red", start_dot=True)
    wire([(hx(cn), ry("n")), (hx(cn), ey - 10), (pin_x["GND"], ey - 10), (pin_x["GND"], ey)], "black", start_dot=True)
    wire([(hx(s_tilt), ry("c")), (hx(s_tilt), ey - 18), (pin_x["IO13"], ey - 18), (pin_x["IO13"], ey)], "green", start_dot=True)
    wire([(hx(s_rot), ry("c")), (hx(s_rot), ey - 14), (pin_x["IO14"], ey - 14), (pin_x["IO14"], ey)], "violet", start_dot=True)
    tag(cp, "p")
    tag(cn, "n")
    p.text(pin_x["IO12"], ey - 5.5, "rien", size=1.9, anchor="middle", fill=RED, weight=700)
    notes = ["IO12 : ne rien brancher (la carte ne démarrerait plus). IO13 = inclinaison, IO14 = rotation.",
             "Condensateurs : patte longue (+) dans le rail +, côté bande (−) dans le rail −. À l'envers, ils chauffent.",
             "Couleurs des fils Dupont libres : seuls les trous comptent. Rails : + = ligne rouge, − = ligne bleue."]
    for i, s in enumerate(notes):
        p.text(4, 210 + i * 4, s, size=2.2)
    p.save("breadboard.svg", "Breadboard : câblage trou par trou")


def wood_layout(edge=5, kerf=3):
    """Blanks of the moving parts on one plywood sheet, x along the grain. Returns (sheet w, sheet h, parts, cuts).
    parts: (n, label, x, y, w, h, kind); cuts: (number, x1, y1, x2, y2), straight saw cuts in cutting order."""
    B, PO, G, S, PL = D["bar"], D["post"], D["gusset"], D["stop"], D["plate"]
    e, k = edge, kerf
    parts = [(9, "Plateau tournant", e, e, B["z"], B["x"], "big")]
    xp = e + B["z"] + k
    parts += [(10, "Montant servo", xp, e, PO["h"], PO["w"], "big"), (11, "Montant pivot", xp, e + PO["w"] + k, PO["h"], PO["w"], "big")]
    y2 = e + B["x"] + k
    parts.append((16, "Fond", e, y2, PL["len"], PL["floorW"], "big"))
    xs = e + PL["len"] + k
    for i in range(2):
        parts.append((12, "", xs, y2 + i * (G["base"] + k), G["h"], G["base"], "gusset"))
    ys = y2 + 2 * (G["base"] + k)
    for j in range(2):
        for i in range(3):
            parts.append((13, "", xs + i * (S["d"] + k), ys + j * (S["h"] + k), S["d"], S["h"], "small"))
    y3 = y2 + PL["floorW"] + k
    parts += [(17, "Rebord servo", e, y3, PL["len"], PL["wallH"], "big"),
              (18, "Rebord pivot", e, y3 + PL["wallH"] + k, PL["len"], PL["wallH"], "big")]
    q = D["plots"]["size"]
    for j in range(2):
        for i in range(4):
            parts.append((6, "", xs + i * (q + k), y3 + j * (PL["wallH"] + k) + (PL["wallH"] - q) / 2, q, q, "spare"))
    w = 5 * math.ceil((max(x + pw for _, _, x, _, pw, _, kind in parts if kind != "spare") + e) / 5)  # round sheet to 5 mm
    h = 5 * math.ceil((y3 + 2 * PL["wallH"] + k + e) / 5)
    c = k / 2
    cuts = [(1, 0, y2 - c, w, y2 - c), (2, 0, y3 - c, w, y3 - c), (3, 0, y3 + PL["wallH"] + c, w, y3 + PL["wallH"] + c),
            (4, xp - c, 0, xp - c, y2 - c), (5, xs - c, y2 - c, xs - c, h),
            (6, xp + PO["h"] + c, 0, xp + PO["h"] + c, y2 - c), (7, xp - c, e + PO["w"] + c, xp + PO["h"] + c, e + PO["w"] + c)]
    return w, h, parts, cuts


def wood_page():
    """Cutting plan of the moving parts on one 5 mm plywood sheet, reduced (not a template)."""
    W, H, parts, cuts = wood_layout()
    boxes = [(x, y, x + w, y + h) for _, _, x, y, w, h, _ in parts]
    for i, a in enumerate(boxes):  # self-check: every blank on the sheet, none overlapping (kerf included)
        assert a[0] >= 0 and a[1] >= 0 and a[2] <= W and a[3] <= H, a
        for b in boxes[i + 1:]:
            assert a[2] + 2.9 <= b[0] or b[2] + 2.9 <= a[0] or a[3] + 2.9 <= b[1] or b[3] + 2.9 <= a[1], (a, b)
    s, ox, oy = 0.45, 14, 14
    p = Page(186, oy + H * s + 22)
    X = lambda x: ox + x * s
    Y = lambda y: oy + y * s
    p.rect(X(0), Y(0), W * s, H * s, fill="#f3e3c3", stroke=INK, sw=0.4)
    hdim(p, X(0), X(W), Y(0) - 5, f"{lab(W)} mm", ext=Y(0))
    vdim(p, Y(0), Y(H), X(0) - 5, f"{lab(H)} mm", ext=X(0))
    for n, name, x, y, w, h, kind in parts:
        spare = kind == "spare"
        p.rect(X(x), Y(y), w * s, h * s, fill="#fff" if not spare else "none", stroke=MUTED if spare else INK,
               sw=0.2 if spare else 0.35, dash=DASH if spare else None)
        cx, cy = X(x + w / 2), Y(y + h / 2)
        if kind == "gusset":
            p.line(X(x), Y(y + h), X(x + w), Y(y), sw=0.25)
        if kind == "big":
            badge(p, cx - len(name) * 0.62 - 3.2, cy - 2.2, n, r=2.3)
            p.text(cx + 1.2, cy - 1.3, name, size=2.6, anchor="middle", weight=700)
            p.text(cx, cy + 2.6, f"{lab(w)} × {lab(h)}", size=2.4, anchor="middle", fill=MUTED, weight=600)
    # group labels for the small blanks, outside the sheet on the right
    gx = X(W) + 2.5
    g = [p_ for p_ in parts if p_[6] == "gusset"]
    st = [p_ for p_ in parts if p_[6] == "small"]
    sp = [p_ for p_ in parts if p_[6] == "spare"]
    for (n, items, txt) in ((12, g, f"2 × {lab(g[0][4])} × {lab(g[0][5])}"), (13, st, f"6 × {lab(st[0][4])} × {lab(st[0][5])}"),
                            (6, sp, "8 × 15 × 15")):
        y0 = min(i[3] for i in items)
        y1 = max(i[3] + i[5] for i in items)
        ym = Y((y0 + y1) / 2)
        badge(p, gx + 2.3, ym - 1.6, n, r=2.3)
        p.text(gx + 5.5, ym - 0.8, txt, size=2.2, weight=600)
    p.text(gx + 5.5, Y((sp[0][3] + sp[-1][3] + sp[-1][5]) / 2) + 2.6, "plots, si tu veux", size=2.1, fill=MUTED)
    # saw cuts, numbered in cutting order
    for i, x1, y1, x2, y2 in cuts:
        p.line(X(x1), Y(y1), X(x2), Y(y2), stroke=RED, sw=0.3, dash="2 1")
        tx, ty = (X(x1) - 3.2, Y(y1) + 1.0) if y1 == y2 else (X(x1), Y(y1) - 2.4)
        if y1 == y2 and x1 > 0:
            tx = X(x1) + 3.2
        p.circle(tx, ty - 1.0, 2.0, fill="#fff", stroke=RED, sw=0.3)
        p.text(tx, ty, str(i), size=2.4, anchor="middle", weight=700, fill=RED)
    # grain arrow
    ya = Y(H) + 8
    p.line(X(0), ya, X(70), ya, stroke=INK, sw=0.35, extra=' marker-end="url(#ar)"')
    p.text(X(72), ya + 0.9, "fil du bois : les fibres du pli du dessus suivent la longueur de la plaque", size=2.4, fill=MUTED)
    p.text(X(0), ya + 7, "Plan réduit, ce n'est pas un gabarit : les cotes sont en mm. Traits rouges : coupes à la scie, dans l'ordre. "
                         f"3 mm entre les pièces pour le trait de scie.", size=2.3, fill=MUTED)
    p.save("decoupe-bois.svg", "Plan de découpe des pièces mobiles en contreplaqué 5 mm")
    assert W <= 310 and H <= 260, (W, H)  # the sheet size quoted in the guide


def main():
    page_bar()
    page_platine_posts()
    page_small_parts()
    page_plate()
    section_page()
    breadboard_page()
    wood_page()
    print("ok: gabarit-1..4.svg, coupe.svg, breadboard.svg, decoupe-bois.svg")


if __name__ == "__main__":
    main()

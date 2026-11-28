"""Answer-space geometry on scanned pages, found in the page image.

A scanned page has no drawn lines or boxes to read, only pixels. This finds long horizontal and
vertical strokes in the rendered page, then sorts them into table grids, closed boxes, and loose
lines, so scanned manuals get the same deterministic candidates as typed ones (ADR 0001).
"""

from __future__ import annotations

import itertools
from dataclasses import dataclass

import numpy as np
import pymupdf

DPI = 150
SCALE = 72 / DPI
DARK = 140  # gray level below which a pixel is ink, on white paper
WHITE_PAPER = 235
DARK_MAX = 190  # never count a pixel lighter than this as ink
INK_CONTRAST = 35  # ink is at least this much darker than the paper
MIN_RUN_PT = 36.0  # shortest stroke that counts as a line, in points
MAX_THICK_PX = 5
JOIN_PT = 3.0  # strokes this close are the same line
BRIDGE_PT = 8.0  # a break this short in a rule is still the same rule
GAP_PX = 2  # breaks in a scanned rule that are still the same rule
MIN_FILL = 0.85
THICKEN_PX = 2
DOT_GAP_PX = 8  # gaps in a dashed or dotted fill-in line
DOT_FILL = 0.3


@dataclass(frozen=True)
class Segment:
    """A straight stroke in PDF points: horizontal (y, a=x0, b=x1) or vertical (x, a=y0, b=y1)."""

    pos: float
    a: float
    b: float
    # A dashed or dotted line ("Length ........ cm"), which is less certain than a solid rule.
    dotted: bool = False


@dataclass(frozen=True)
class Grid:
    """Ruled cells: column edges ``xs`` and row edges ``ys``, in points, both sorted."""

    xs: tuple[float, ...]
    ys: tuple[float, ...]
    # Cells with no rule on their left in that row: they belong to the cell before them.
    merged: frozenset[tuple[int, int]] = frozenset()
    # How many of the four outer edges are ruled across most of their length. Old scans often
    # lose part of a table's border; a grid missing edges is less certain to be a table.
    framed_sides: int = 4

    @property
    def bbox(self) -> pymupdf.Rect:
        return pymupdf.Rect(self.xs[0], self.ys[0], self.xs[-1], self.ys[-1])

    def cell(self, row: int, col: int) -> pymupdf.Rect:
        """The cell starting at ``col``, widened over the merged cells after it."""
        end = col + 1
        while (row, end) in self.merged:
            end += 1
        return pymupdf.Rect(self.xs[col], self.ys[row], self.xs[end], self.ys[row + 1])


def ink(page: pymupdf.Page) -> np.ndarray:
    """The page's dark pixels at ``DPI``: True where there is ink."""
    return _ink(page)


def ink_fraction(mask: np.ndarray, rect: pymupdf.Rect) -> float:
    """Share of ``rect`` (in points) that is inked, in a mask from ``ink``."""
    x0, y0 = max(int(rect.x0 / SCALE), 0), max(int(rect.y0 / SCALE), 0)
    x1, y1 = min(int(rect.x1 / SCALE), mask.shape[1]), min(int(rect.y1 / SCALE), mask.shape[0])
    if x1 <= x0 or y1 <= y0:
        return 0.0
    return float(mask[y0:y1, x0:x1].mean())


def _px(v: float) -> int:
    return int(v / SCALE)


def line_visible(mask: np.ndarray, y: float, x0: float, x1: float) -> bool:
    """Whether a drawn line actually shows on the rendered page (not white, clipped away, or
    covered), judged by ink along most of its length."""
    band = mask[max(_px(y - 2), 0) : _px(y + 2) + 1, max(_px(x0), 0) : _px(x1)]
    if band.size == 0:
        return False
    return float(band.any(axis=0).mean()) >= 0.7


def side_at(mask: np.ndarray, x: float, y: float, inward: int, up: bool) -> float:
    """How far (in points) a stroke runs up or down from a line's end at ``x``, searching a
    little inward (``inward`` is +1 at a left end, -1 at a right end) for rounded corners."""
    xa, xb = (x - 2, x + 8) if inward > 0 else (x - 8, x + 2)
    cols = mask[:, max(_px(xa), 0) : max(_px(xb), 1)]
    if cols.size == 0:
        return 0.0
    step = -1 if up else 1
    row = _px(y) + step * _px(2)
    run = 0
    while 0 <= row < mask.shape[0] and cols[row].any():
        run += 1
        row += step
    return run * SCALE


def ink_pixels(mask: np.ndarray, rect: pymupdf.Rect) -> int:
    """Number of inked pixels inside ``rect`` (in points), in a mask from ``ink``."""
    x0, y0 = max(int(rect.x0 / SCALE), 0), max(int(rect.y0 / SCALE), 0)
    x1, y1 = min(int(rect.x1 / SCALE), mask.shape[1]), min(int(rect.y1 / SCALE), mask.shape[0])
    if x1 <= x0 or y1 <= y0:
        return 0
    return int(mask[y0:y1, x0:x1].sum())


def _ink(page: pymupdf.Page) -> np.ndarray:
    pix = page.get_pixmap(dpi=DPI, colorspace=pymupdf.csGRAY)
    gray = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width)
    return gray < _dark(gray)


def _dark(gray: np.ndarray) -> int:
    """Gray level below which a pixel is ink.

    On white paper that is a fixed mid-gray, so gray cell fills and anti-aliased edges are not
    ink. Old or yellowed paper scans darker and with less contrast, and faint hand-ruled lines on
    it are only a little darker than the paper, so there the cut follows the paper.
    """
    paper = int(np.median(gray))
    if paper >= WHITE_PAPER:
        return DARK
    return max(DARK, min(DARK_MAX, paper - INK_CONTRAST))


def _runs(
    mask: np.ndarray, min_len: int, max_gap: int = 0, min_fill: float = 1.0
) -> list[tuple[int, int, int]]:
    """Runs of True in each row of ``mask``, as (row, start, end), at least ``min_len`` long.

    Runs separated by gaps of up to ``max_gap`` pixels are joined (a scanned or straightened
    rule breaks into pieces), as long as the joined run stays at least ``min_fill`` inked.
    """
    out: list[tuple[int, int, int]] = []
    padded = np.pad(mask.astype(np.int8), ((0, 0), (1, 1)))
    edges = np.diff(padded, axis=1)
    for row in np.nonzero(edges.any(axis=1))[0]:
        starts = np.nonzero(edges[row] == 1)[0]
        ends = np.nonzero(edges[row] == -1)[0]
        joined: list[list[int]] = []  # [start, end, inked]
        for s, e in zip(starts, ends, strict=True):
            if joined and s - joined[-1][1] <= max_gap:
                joined[-1][1] = int(e)
                joined[-1][2] += int(e - s)
            else:
                joined.append([int(s), int(e), int(e - s)])
        for s, e, inked in joined:
            if e - s >= min_len and inked >= min_fill * (e - s):
                out.append((int(row), s, e))
    return out


def _merge(runs: list[tuple[int, int, int]], extra_thick: int = 0) -> list[Segment]:
    """Stack runs on adjacent rows into one stroke (a line drawn several pixels thick)."""
    runs.sort()
    groups: list[list[tuple[int, int, int]]] = []
    for r in runs:
        for g in groups:
            last = g[-1]
            if 0 < r[0] - last[0] <= 1 and min(r[2], last[2]) - max(r[1], last[1]) > 0:
                g.append(r)
                break
        else:
            groups.append([r])
    out: list[Segment] = []
    for g in groups:
        if len(g) > MAX_THICK_PX + extra_thick:
            continue  # a filled shape or dense text, not a rule
        pos = (g[0][0] + g[-1][0] + 1) / 2 * SCALE
        out.append(Segment(pos, min(r[1] for r in g) * SCALE, max(r[2] for r in g) * SCALE))
    return out


def _thicken(mask: np.ndarray, axis: int) -> np.ndarray:
    """Grow ink by one pixel across ``axis``, so a line that steps by a pixel stays one run."""
    out = mask.copy()
    if axis == 0:
        out[1:] |= mask[:-1]
        out[:-1] |= mask[1:]
    else:
        out[:, 1:] |= mask[:, :-1]
        out[:, :-1] |= mask[:, 1:]
    return out


def _dotted(ink: np.ndarray, solid: list[Segment]) -> list[Segment]:
    """Dashed or dotted fill-in lines ("Length of pendulum ............ cm").

    They are thin rows of evenly broken ink. A row through printed text is broken too, but text
    has ink just above and below the row; a leader has clear paper on both sides. Each broken
    run is cut down to its longest stretch with clear paper above and below, which also
    separates a leader from the label printed on the same line.
    """
    min_px = int(MIN_RUN_PT / SCALE)
    h = ink.shape[0]
    kept: list[tuple[int, int, int]] = []
    for row, s, e in _runs(ink, min_px, DOT_GAP_PX, DOT_FILL):
        if row < 8 or row + 8 > h:
            continue
        clear = ~ink[row - 8 : row - 2, s:e].any(axis=0) & ~ink[row + 3 : row + 9, s:e].any(axis=0)
        best = (0, 0)
        start = None
        for i, ok in enumerate([*clear.tolist(), False]):
            if ok and start is None:
                start = i
            elif not ok and start is not None:
                if i - start > best[1] - best[0]:
                    best = (start, i)
                start = None
        a, b = s + best[0], s + best[1]
        if b - a >= min_px and ink[row, a:b].mean() >= DOT_FILL:
            kept.append((row, a, b))
    out: list[Segment] = []
    for seg in _merge(kept):
        if any(_near(o.pos, seg.pos) and min(o.b, seg.b) - max(o.a, seg.a) > 0 for o in solid):
            continue  # a solid rule, already found
        out.append(Segment(seg.pos, seg.a, seg.b, dotted=True))
    return out


def page_segments(page: pymupdf.Page) -> tuple[list[Segment], list[Segment]]:
    """Horizontal and vertical strokes on the page, in points."""
    ink = _ink(page)
    min_px = int(MIN_RUN_PT / SCALE)
    horizontal = _merge(_runs(_thicken(ink, 0), min_px, GAP_PX, MIN_FILL), THICKEN_PX)
    horizontal += _dotted(ink, horizontal)
    vertical = _merge(  # box sides can be short
        _runs(_thicken(ink, 1).T, int(12 / SCALE), GAP_PX, MIN_FILL), THICKEN_PX
    )
    return horizontal, vertical


def _near(a: float, b: float, tol: float = JOIN_PT) -> bool:
    return abs(a - b) <= tol


def _join(segments: list[Segment], gap: float) -> list[Segment]:
    """Join pieces of one rule: same position, ends at most ``gap`` apart. Printed and
    hand-ruled tables on old scans break their rules at every crossing."""
    out: list[Segment] = []
    for seg in sorted(segments, key=lambda g: (round(g.pos / JOIN_PT), g.a)):
        last = out[-1] if out else None
        if last and _near(last.pos, seg.pos) and seg.a - last.b <= gap:
            out[-1] = Segment(
                (last.pos + seg.pos) / 2,
                last.a,
                max(last.b, seg.b),
                dotted=last.dotted and seg.dotted,
            )
        else:
            out.append(seg)
    return out


def _touch(h: Segment, v: Segment, tol: float = 4.0) -> bool:
    return h.a - tol <= v.pos <= h.b + tol and v.a - tol <= h.pos <= v.b + tol


def _framed(gh: list[Segment], gv: list[Segment], xs: list[float], ys: list[float]) -> bool:
    """A table has rules across most of its width at its top and bottom, and down most of its
    height at its left and right. Touching lines in a drawing almost never do.

    Old tables often rule only part of an edge, or print a border too faintly to see; the
    caller also requires text in the grid, which drawings lack.
    """
    return _frame_sides(gh, gv, xs, ys) >= 2


def _frame_sides(gh: list[Segment], gv: list[Segment], xs: list[float], ys: list[float]) -> int:
    width, height = xs[-1] - xs[0], ys[-1] - ys[0]

    def across(pos: float) -> bool:
        return any(_near(h.pos, pos, 4) and h.b - h.a >= 0.6 * width for h in gh)

    def down(pos: float) -> bool:
        return any(_near(v.pos, pos, 4) and v.b - v.a >= 0.6 * height for v in gv)

    return sum([across(ys[0]), across(ys[-1]), down(xs[0]), down(xs[-1])])


def _table_shaped(xs: list[float], ys: list[float]) -> bool:
    """A single box, or at least two rows and two columns of cells big enough to write in.
    (A ruler's tick marks make one row of narrow cells.)"""
    if len(xs) == 2 and len(ys) == 2:
        return True
    if len(xs) < 3 or len(ys) < 3:
        return False
    widths = sorted(b - a for a, b in itertools.pairwise(xs))
    heights = sorted(b - a for a, b in itertools.pairwise(ys))
    return widths[len(widths) // 2] >= 15 and heights[len(heights) // 2] >= 10


def find_grids(
    horizontal: list[Segment], vertical: list[Segment]
) -> tuple[list[Grid], list[Segment]]:
    """Group strokes into ruled grids (tables and boxes); return the grids and the loose
    horizontal strokes left over (answer lines).

    A grid is a set of horizontal and vertical rules that touch each other. Its cells come from
    every rule position; a cell whose left rule is missing in its row is merged into the cell
    before it (a header spanning several columns).
    """
    hs = _join(horizontal, BRIDGE_PT)
    vs = _join(vertical, BRIDGE_PT)
    n = len(hs)
    parent = list(range(n + len(vs)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i, h in enumerate(hs):
        for j, v in enumerate(vs):
            if _touch(h, v):
                parent[find(n + j)] = find(i)
    groups: dict[int, tuple[list[Segment], list[Segment]]] = {}
    for i, h in enumerate(hs):
        groups.setdefault(find(i), ([], []))[0].append(h)
    for j, v in enumerate(vs):
        groups.setdefault(find(n + j), ([], []))[1].append(v)

    grids: list[Grid] = []
    used: set[int] = set()
    for root, (gh, gv) in groups.items():
        if len(gh) < 2 or len(gv) < 2:
            continue
        ys = _dedupe(sorted(round(h.pos, 1) for h in gh))
        xs = _dedupe(sorted(round(v.pos, 1) for v in gv))
        if len(xs) < 2 or len(ys) < 2:
            continue
        if not _table_shaped(xs, ys) or not _framed(gh, gv, xs, ys):
            continue  # line art in a figure, not a table
        merged: set[tuple[int, int]] = set()
        for r in range(len(ys) - 1):
            mid = (ys[r] + ys[r + 1]) / 2
            for c in range(1, len(xs) - 1):
                ruled = any(_near(v.pos, xs[c], 4) and v.a - 2 <= mid <= v.b + 2 for v in gv)
                if not ruled:
                    merged.add((r, c))
        grids.append(Grid(tuple(xs), tuple(ys), frozenset(merged), _frame_sides(gh, gv, xs, ys)))
        used.add(root)
    loose = [h for i, h in enumerate(hs) if find(i) not in used]
    return grids, loose


def _dedupe(values: list[float]) -> list[float]:
    out: list[float] = []
    for v in values:
        if not out or v - out[-1] > JOIN_PT:
            out.append(v)
    return out


def is_scanned(page: pymupdf.Page) -> bool:
    """A page that is mostly one image and has (almost) no visible text.

    Scanner apps and library scans often add an invisible OCR text layer (text render mode 3)
    over the image. That text is not printed, and the page's lines and boxes are still only
    pixels, so such a page is read as a scan too.
    """
    visible = sum(len(span["chars"]) for span in page.get_texttrace() if span["type"] != 3)
    if visible >= 20:
        return False
    area = page.rect.width * page.rect.height
    covered = 0.0
    for info in page.get_image_info():
        r = pymupdf.Rect(info["bbox"]) & page.rect
        covered += r.width * r.height
    return covered >= 0.5 * area


def small_squares(page: pymupdf.Page, min_pt: float, max_pt: float) -> list[pymupdf.Rect]:
    """Printed checkboxes: small outlined squares with empty insides."""
    ink = _ink(page)
    lo, hi = int(min_pt / SCALE), int(max_pt / SCALE) + 1
    runs = [r for r in _runs(ink, lo) if r[2] - r[1] <= hi]
    found: list[pymupdf.Rect] = []
    for row, s, e in runs:
        width = e - s
        for row2, s2, e2 in runs:
            if not (width - 3 <= row2 - row <= width + 3):
                continue
            if abs(s2 - s) > 2 or abs(e2 - e) > 2:
                continue
            left = ink[row : row2 + 1, s : s + 3].any(axis=1).mean()
            right = ink[row : row2 + 1, e - 3 : e].any(axis=1).mean()
            inside = ink[row + 3 : row2 - 2, s + 3 : e - 3]
            if left >= 0.85 and right >= 0.85 and (inside.size == 0 or inside.mean() < 0.08):
                rect = pymupdf.Rect(s * SCALE, row * SCALE, e * SCALE, (row2 + 1) * SCALE)
                if not any(rect.intersects(f) for f in found):
                    found.append(rect)
    return found


def paper_level(page: pymupdf.Page) -> int:
    """The gray level of the page's paper (255 on a digital page)."""
    pix = page.get_pixmap(dpi=24, colorspace=pymupdf.csGRAY)
    return int(np.median(np.frombuffer(pix.samples, dtype=np.uint8)))


def is_shaded(page: pymupdf.Page, rect: pymupdf.Rect, paper: int = 255) -> bool:
    """An evenly gray-filled cell (the manual's way of saying "leave this blank").

    Shading is judged against the paper: on a digital page white is exactly white, so even a
    light tint counts; a scan's paper is grayer and uneven, so only a clearly darker fill does.
    """
    clip = pymupdf.Rect(rect.x0 + 3, rect.y0 + 3, rect.x1 - 3, rect.y1 - 3) & page.rect
    if clip.is_empty or clip.width < 4 or clip.height < 4:
        return False
    pix = page.get_pixmap(dpi=36, clip=clip, colorspace=pymupdf.csGRAY)
    gray = np.frombuffer(pix.samples, dtype=np.uint8)
    if gray.size == 0:
        return False
    lightest = 250 if paper >= 254 else paper - 30
    # Mostly mid-gray pixels: darker than the paper, and not dark ink.
    return bool(((gray > 60) & (gray < lightest)).mean() >= 0.8)


SKEW_MIN_DEG = 0.15  # below this a tilt moves a line end by under 1.5 pt
SKEW_MAX_DEG = 5.0


def estimate_skew(page: pymupdf.Page) -> float:
    """The tilt of a scanned page in degrees (positive: lines fall to the right on screen).

    Text lines and ruled lines are the page's horizontals; the angle that lines their ink up
    into the sharpest row profile is the tilt.
    """
    pix = page.get_pixmap(dpi=100, colorspace=pymupdf.csGRAY)
    gray = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width)
    ys, xs = np.nonzero(gray < _dark(gray))
    if ys.size < 500:
        return 0.0
    if ys.size > 400_000:
        pick = np.random.default_rng(0).choice(ys.size, 400_000, replace=False)
        ys, xs = ys[pick], xs[pick]
    xs_f = xs.astype(np.float64) - pix.width / 2
    ys_f = ys.astype(np.float64)

    def score(deg: float) -> float:
        shifted = np.round(ys_f - xs_f * np.tan(np.radians(deg))).astype(np.int64)
        shifted -= shifted.min()
        profile = np.bincount(shifted).astype(np.float64)
        return float((profile**2).sum())

    coarse = np.arange(-SKEW_MAX_DEG, SKEW_MAX_DEG + 1e-9, 0.1)
    best = max(coarse, key=score)
    fine = np.arange(best - 0.1, best + 0.1 + 1e-9, 0.01)
    angle = float(max(fine, key=score))
    return round(angle, 2) if abs(angle) >= SKEW_MIN_DEG else 0.0


def rotate_about_center(page_rect: pymupdf.Rect, point: pymupdf.Point, deg: float) -> pymupdf.Point:
    """Where ``point`` on the straightened page lies on the tilted original."""
    cx, cy = (page_rect.x0 + page_rect.x1) / 2, (page_rect.y0 + page_rect.y1) / 2
    t = np.radians(deg)
    dx, dy = point.x - cx, point.y - cy
    return pymupdf.Point(cx + dx * np.cos(t) - dy * np.sin(t), cy + dx * np.sin(t) + dy * np.cos(t))


def straighten(page: pymupdf.Page, deg: float) -> tuple[pymupdf.Document, pymupdf.Page]:
    """A copy of a scanned page rotated by ``-deg`` about its center, as an image-only page of
    the same size. Keep the returned document open while the page is used."""
    dpi = 300
    pix = page.get_pixmap(dpi=dpi, colorspace=pymupdf.csGRAY)
    h, w = pix.height, pix.width
    src = np.frombuffer(pix.samples, dtype=np.uint8).reshape(h, w)
    out = np.full((h, w), 255, dtype=np.uint8)
    t = np.radians(deg)
    cos, sin = np.cos(t), np.sin(t)
    cx, cy = w / 2, h / 2
    xs = np.arange(w, dtype=np.float32) - cx
    for y0 in range(0, h, 256):  # in bands, to keep memory small
        dy = np.arange(y0, min(y0 + 256, h), dtype=np.float32)[:, None] - cy
        sx = np.rint(cx + xs[None, :] * cos - dy * sin).astype(np.int64)
        sy = np.rint(cy + xs[None, :] * sin + dy * cos).astype(np.int64)
        ok = (sx >= 0) & (sx < w) & (sy >= 0) & (sy < h)
        band = out[y0 : y0 + dy.shape[0]]
        band[ok] = src[sy[ok], sx[ok]]
    straight = pymupdf.Pixmap(pymupdf.csGRAY, w, h, out.tobytes(), False)
    doc = pymupdf.open()
    new = doc.new_page(width=page.rect.width, height=page.rect.height)
    new.insert_image(new.rect, pixmap=straight)
    return doc, new

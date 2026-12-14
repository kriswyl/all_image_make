#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成三份工程概念图的 DXF 与 SVG（不依赖第三方 CAD 库）。"""

from __future__ import annotations

import html
import math
import os
from typing import Iterable, Sequence

OUT_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "artifacts",
    "cad_drawings",
)

SHEET_W = 1400
SHEET_H = 900

# name: (svg color, svg dash, dxf color index)
LAYERS = {
    "BORDER": ("#111827", None, 7),
    "OBJECT": ("#111827", None, 7),
    "HIDDEN": ("#9ca3af", "6,4", 8),
    "DIM": ("#2563eb", None, 5),
    "TEXT": ("#111827", None, 7),
    "CENTER": ("#dc2626", "10,4,2,4", 1),
    "WATER": ("#0284c7", None, 4),
    "EQUIP": ("#4b5563", None, 6),
    "NOTE": ("#b45309", None, 2),
}


def fnum(v: float) -> str:
    return f"{float(v):.3f}"


class Drawing:
    def __init__(self, code: str, title_en: str, title_zh: str) -> None:
        self.code = code
        self.title_en = title_en
        self.title_zh = title_zh
        self.entities: list[dict] = []

    def _add(self, kind: str, **kwargs) -> None:
        self.entities.append({"kind": kind, **kwargs})

    def line(self, x1: float, y1: float, x2: float, y2: float, layer: str = "OBJECT") -> None:
        self._add("line", x1=x1, y1=y1, x2=x2, y2=y2, layer=layer)

    def rect(self, x: float, y: float, w: float, h: float, layer: str = "OBJECT") -> None:
        self.polyline(
            [(x, y), (x + w, y), (x + w, y + h), (x, y + h)],
            layer=layer,
            close=True,
        )

    def polyline(self, points: Sequence[tuple[float, float]], layer: str = "OBJECT", close: bool = False) -> None:
        pts = [(float(x), float(y)) for x, y in points]
        if close and pts and pts[0] != pts[-1]:
            pts.append(pts[0])
        self._add("polyline", points=pts, layer=layer)

    def circle(self, cx: float, cy: float, r: float, layer: str = "OBJECT") -> None:
        self._add("circle", cx=cx, cy=cy, r=r, layer=layer)

    def arc(self, cx: float, cy: float, r: float, a1: float, a2: float, layer: str = "OBJECT", steps: int = 64) -> None:
        start = float(a1)
        end = float(a2)
        while end < start:
            end += 360.0
        pts = []
        for i in range(steps + 1):
            ang = math.radians(start + (end - start) * i / steps)
            pts.append((cx + r * math.cos(ang), cy + r * math.sin(ang)))
        self._add("arc", cx=cx, cy=cy, r=r, a1=start, a2=end, points=pts, layer=layer)

    def text(
        self,
        x: float,
        y: float,
        en: str,
        zh: str | None = None,
        h: float = 12.0,
        layer: str = "TEXT",
        anchor: str = "start",
    ) -> None:
        self._add(
            "text",
            x=x,
            y=y,
            en=str(en),
            zh=str(zh) if zh is not None else str(en),
            h=float(h),
            layer=layer,
            anchor=anchor,
        )

    def arrow_head(self, x: float, y: float, angle: float, size: float = 10.0, layer: str = "DIM") -> None:
        for a in (angle + 2.60, angle - 2.60):
            self.line(x, y, x + size * math.cos(a), y + size * math.sin(a), layer)

    def arrow(self, x1: float, y1: float, x2: float, y2: float, layer: str = "DIM", size: float = 10.0) -> None:
        self.line(x1, y1, x2, y2, layer)
        self.arrow_head(x2, y2, math.atan2(y2 - y1, x2 - x1), size, layer)

    def dim_h(self, x1: float, x2: float, y: float, en: str, zh: str | None = None) -> None:
        self.line(x1, y - 9, x1, y + 9, "DIM")
        self.line(x2, y - 9, x2, y + 9, "DIM")
        self.line(x1, y, x2, y, "DIM")
        self.arrow_head(x1, y, 0.0, 9, "DIM")
        self.arrow_head(x2, y, math.pi, 9, "DIM")
        self.text((x1 + x2) / 2, y + 11, en, zh, 10, "DIM", "middle")

    def dim_v(self, x: float, y1: float, y2: float, en: str, zh: str | None = None) -> None:
        self.line(x - 9, y1, x + 9, y1, "DIM")
        self.line(x - 9, y2, x + 9, y2, "DIM")
        self.line(x, y1, x, y2, "DIM")
        self.arrow_head(x, y1, math.pi / 2, 9, "DIM")
        self.arrow_head(x, y2, -math.pi / 2, 9, "DIM")
        self.text(x + 12, (y1 + y2) / 2, en, zh, 10, "DIM")

    # ---------- export ----------
    def _dxf_pairs(self) -> list[str]:
        out: list[str] = []

        def a(code: int | str, value: object) -> None:
            out.append(str(code))
            out.append(str(value))

        a(0, "SECTION")
        a(2, "HEADER")
        a(9, "$ACADVER")
        a(1, "AC1009")
        a(9, "$INSUNITS")
        a(70, 4)
        a(0, "ENDSEC")

        a(0, "SECTION")
        a(2, "TABLES")
        a(0, "TABLE")
        a(2, "LAYER")
        a(70, len(LAYERS))
        for name, (_, _, color) in LAYERS.items():
            a(0, "LAYER")
            a(2, name)
            a(70, 0)
            a(62, color)
            a(6, "CONTINUOUS")
        a(0, "ENDTAB")
        a(0, "ENDSEC")

        a(0, "SECTION")
        a(2, "ENTITIES")
        for e in self.entities:
            kind = e["kind"]
            layer = e.get("layer", "OBJECT")
            if kind == "line":
                a(0, "LINE")
                a(8, layer)
                a(10, fnum(e["x1"])); a(20, fnum(e["y1"])); a(30, 0)
                a(11, fnum(e["x2"])); a(21, fnum(e["y2"])); a(31, 0)
            elif kind == "polyline":
                pts = e["points"]
                for p1, p2 in zip(pts, pts[1:]):
                    a(0, "LINE")
                    a(8, layer)
                    a(10, fnum(p1[0])); a(20, fnum(p1[1])); a(30, 0)
                    a(11, fnum(p2[0])); a(21, fnum(p2[1])); a(31, 0)
            elif kind == "circle":
                a(0, "CIRCLE")
                a(8, layer)
                a(10, fnum(e["cx"])); a(20, fnum(e["cy"])); a(30, 0)
                a(40, fnum(e["r"]))
            elif kind == "arc":
                a(0, "ARC")
                a(8, layer)
                a(10, fnum(e["cx"])); a(20, fnum(e["cy"])); a(30, 0)
                a(40, fnum(e["r"]))
                a(50, fnum(e["a1"])); a(51, fnum(e["a2"]))
            elif kind == "text":
                a(0, "TEXT")
                a(8, layer)
                a(10, fnum(e["x"])); a(20, fnum(e["y"])); a(30, 0)
                a(40, fnum(e["h"]))
                a(1, e["en"])
                a(50, 0)
                anchor = e.get("anchor", "start")
                if anchor != "start":
                    a(72, 1 if anchor == "middle" else 2)
                    a(11, fnum(e["x"])); a(21, fnum(e["y"])); a(31, 0)
                a(73, 0)
        a(0, "ENDSEC")
        a(0, "EOF")
        return out

    def save_dxf(self, path: str) -> None:
        with open(path, "w", encoding="ascii", newline="\n") as fh:
            fh.write("\n".join(self._dxf_pairs()) + "\n")

    def save_svg(self, path: str) -> None:
        parts: list[str] = [
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {SHEET_W} {SHEET_H}" '
            f'width="{SHEET_W}" height="{SHEET_H}">',
            '<rect width="100%" height="100%" fill="#ffffff"/>',
            '<g font-family="Microsoft YaHei, SimHei, Noto Sans SC, sans-serif">',
        ]
        for e in self.entities:
            layer = e.get("layer", "OBJECT")
            color, dash, _ = LAYERS.get(layer, LAYERS["OBJECT"])
            sw = 1.7 if layer == "BORDER" else 1.25 if layer == "OBJECT" else 1.0
            dash_attr = f' stroke-dasharray="{dash}"' if dash else ""
            sy = lambda y: SHEET_H - y

            if e["kind"] in ("line", "polyline", "arc"):
                if e["kind"] == "line":
                    pts = [(e["x1"], e["y1"]), (e["x2"], e["y2"])]
                else:
                    pts = e["points"]
                point_str = " ".join(f"{fnum(x)},{fnum(sy(y))}" for x, y in pts)
                parts.append(
                    f'<polyline points="{point_str}" fill="none" stroke="{color}" '
                    f'stroke-width="{sw}"{dash_attr} stroke-linejoin="round" stroke-linecap="round"/>'
                )
            elif e["kind"] == "circle":
                parts.append(
                    f'<circle cx="{fnum(e["cx"])}" cy="{fnum(sy(e["cy"]))}" r="{fnum(e["r"])}" '
                    f'fill="none" stroke="{color}" stroke-width="{sw}"{dash_attr}/>'
                )
            elif e["kind"] == "text":
                anchor = e.get("anchor", "start")
                anchor_map = {"start": "start", "middle": "middle", "end": "end"}
                parts.append(
                    f'<text x="{fnum(e["x"])}" y="{fnum(sy(e["y"]))}" fill="{color}" '
                    f'font-size="{fnum(e["h"] * 1.25)}" font-weight="500" '
                    f'text-anchor="{anchor_map.get(anchor, "start")}" '
                    f'dominant-baseline="middle">{html.escape(e["zh"])}</text>'
                )
        parts.append("</g>")
        parts.append("</svg>")
        with open(path, "w", encoding="utf-8", newline="\n") as fh:
            fh.write("\n".join(parts) + "\n")


def base_sheet(d: Drawing, subtitle_en: str, subtitle_zh: str) -> None:
    d.rect(20, 20, SHEET_W - 40, SHEET_H - 40, "BORDER")
    d.text(35, 862, "CONCEPT SCHEMATIC - NOT FOR CONSTRUCTION", "概念示意 - 非施工图", 12, "NOTE")
    d.line(20, 842, SHEET_W - 20, 842, "BORDER")

    d.text(60, 812, d.title_en, d.title_zh, 19, "TEXT")
    d.text(60, 786, subtitle_en, subtitle_zh, 11, "NOTE")

    # title block, bottom right
    d.rect(980, 20, 400, 80, "BORDER")
    d.line(980, 60, 1380, 60, "BORDER")
    d.line(1180, 20, 1180, 100, "BORDER")
    d.text(995, 81, d.code, d.code, 16, "TEXT")
    d.text(995, 47, d.title_en, d.title_zh, 12, "TEXT")
    d.text(1195, 80, "SCALE: SCHEMATIC", "比例：示意", 10, "NOTE")
    d.text(1195, 47, "CONCEPT ONLY / NOT FOR CONSTRUCTION", "仅供概念交流 / 非施工图", 10, "NOTE")
    d.text(1195, 30, "DATE 2026-12-11", "日期 2026-12-11", 9, "TEXT")


def grid_lines(d: Drawing) -> None:
    for x in range(100, 1380, 100):
        d.line(x, 100, x, 820, "HIDDEN")
    for y in range(120, 821, 100):
        d.line(40, y, 960, y, "HIDDEN")


# ------------------------- 1. Wastewater -------------------------
def draw_wastewater() -> Drawing:
    d = Drawing("WW-001", "WASTEWATER TREATMENT PLANT", "污水处理工程概念图")
    base_sheet(d, "Assumed capacity Q = 1000 m3/d | units: mm", "假设规模 Q=1000 m³/d | 单位：mm")
    grid_lines(d)

    d.text(70, 760, "PROCESS FLOW PLAN", "工艺流程平面图", 14, "TEXT")
    cy = 470

    # influent
    d.arrow(55, cy, 100, cy, "WATER", 12)
    d.text(55, 500, "INFLUENT", "进水", 11, "WATER")

    # screen
    d.rect(100, 420, 80, 100, "EQUIP")
    for x in range(112, 172, 12):
        d.line(x, 430, x, 510, "EQUIP")
    d.text(140, 540, "SCREEN", "格栅间", 11, "TEXT", "middle")

    # grit chamber
    d.rect(220, 420, 100, 100, "EQUIP")
    d.line(230, 495, 310, 495, "WATER")
    d.text(270, 540, "GRIT CHAMBER", "沉砂池", 11, "TEXT", "middle")

    # equalization tank
    d.rect(360, 400, 160, 140, "OBJECT")
    d.line(370, 500, 510, 500, "WATER")
    d.text(440, 560, "EQUALIZATION", "调节池", 12, "TEXT", "middle")
    d.text(440, 430, "V=500 m3", "有效容积 500 m³", 9, "NOTE", "middle")

    # aeration basin
    d.rect(560, 390, 200, 160, "OBJECT")
    d.line(570, 500, 750, 500, "WATER")
    for x in range(585, 746, 30):
        d.circle(x, 420, 4, "EQUIP")
    d.text(660, 570, "AERATION BASIN", "生化池 / 曝气池", 12, "TEXT", "middle")
    d.text(660, 415, "DO 2-4 mg/L", "溶解氧 2-4 mg/L", 9, "NOTE", "middle")

    # secondary clarifier
    d.circle(860, 470, 76, "OBJECT")
    d.circle(860, 470, 56, "HIDDEN")
    d.circle(860, 470, 10, "EQUIP")
    for a in range(0, 360, 45):
        rad = math.radians(a)
        d.line(860 + 12 * math.cos(rad), 470 + 12 * math.sin(rad),
               860 + 54 * math.cos(rad), 470 + 54 * math.sin(rad), "HIDDEN")
    d.text(860, 570, "SECONDARY CLARIFIER", "二沉池", 12, "TEXT", "middle")
    d.text(860, 378, "D=15 m", "直径 15 m", 9, "NOTE", "middle")

    # disinfection
    d.rect(980, 420, 120, 100, "OBJECT")
    d.line(990, 495, 1090, 495, "WATER")
    d.text(1040, 540, "DISINFECTION", "消毒池", 11, "TEXT", "middle")

    # effluent
    d.arrow(1100, cy, 1240, cy, "WATER", 12)
    d.text(1245, 500, "EFFLUENT", "出水", 11, "WATER")

    # process arrows
    for x1, x2 in [(180, 220), (320, 360), (520, 560), (760, 784), (936, 980)]:
        d.arrow(x1, cy, x2, cy, "DIM", 9)

    # sludge line
    d.arrow(860, 394, 860, 300, "NOTE", 10)
    d.text(885, 350, "SLUDGE", "剩余污泥", 10, "NOTE")
    d.circle(860, 250, 48, "EQUIP")
    d.circle(860, 250, 32, "HIDDEN")
    d.text(860, 318, "SLUDGE THICKENER", "污泥浓缩池", 11, "TEXT", "middle")
    d.arrow(908, 250, 980, 250, "NOTE", 10)
    d.rect(980, 205, 140, 90, "EQUIP")
    d.text(1050, 315, "DEWATERING ROOM", "脱水机房", 11, "TEXT", "middle")

    # blower / dosing room
    d.rect(560, 180, 160, 100, "EQUIP")
    d.text(640, 300, "BLOWER & DOSING", "鼓风机房 / 加药间", 11, "TEXT", "middle")
    d.arrow(640, 280, 640, 390, "EQUIP", 10)

    # section A-A
    d.text(80, 285, "SECTION A-A", "剖面 A-A", 13, "TEXT")
    d.rect(100, 110, 380, 130, "OBJECT")
    d.rect(112, 122, 356, 106, "HIDDEN")
    d.line(112, 190, 468, 190, "WATER")
    d.text(290, 205, "DESIGN WATER LEVEL", "设计水位", 9, "WATER", "middle")
    d.text(290, 150, "TANK SECTION", "池体剖面", 10, "TEXT", "middle")
    d.dim_h(100, 480, 88, "3800", "池宽 3800")

    # overall dimensions
    d.dim_h(100, 1240, 680, "TOTAL L = 11400", "总长 11400")
    d.dim_v(1300, 390, 550, "B = 1600", "宽 1600")
    d.text(70, 720, "FLOW: SCREEN > GRIT > EQ > BIO > CLARIFIER > DISINFECTION",
           "流程：格栅 → 沉砂 → 调节 → 生化 → 沉淀 → 消毒", 10, "NOTE")
    return d


# ------------------------- 2. Bridge -------------------------
def draw_bridge() -> Drawing:
    d = Drawing("BR-001", "BRIDGE GENERAL ARRANGEMENT", "桥梁工程概念图")
    base_sheet(d, "3 x 30 m continuous box girder | conceptual layout", "3×30 m 连续箱梁 | 概念总体布置")
    grid_lines(d)

    d.text(70, 760, "ELEVATION", "立面图", 14, "TEXT")

    # abutments and piers
    d.rect(80, 420, 50, 200, "EQUIP")
    d.rect(1270, 420, 50, 200, "EQUIP")
    for px in (300, 600, 900):
        d.rect(px - 22, 420, 44, 170, "EQUIP")
        d.rect(px - 42, 390, 84, 30, "OBJECT")
        d.circle(px, 596, 5, "CENTER")

    # deck and girder
    d.line(80, 620, 1320, 620, "OBJECT")
    d.line(80, 578, 1320, 578, "OBJECT")
    d.line(80, 620, 80, 578, "OBJECT")
    d.line(1320, 620, 1320, 578, "OBJECT")
    for x in range(80, 1321, 40):
        d.line(x, 620, x, 640, "EQUIP")
    d.line(80, 640, 1320, 640, "EQUIP")

    # water and bed
    d.line(80, 455, 1320, 455, "WATER")
    d.line(80, 430, 1320, 430, "HIDDEN")
    d.text(100, 468, "DESIGN WATER LEVEL", "设计水位", 9, "WATER")

    # span dimensions
    for x1, x2 in [(130, 300), (300, 600), (600, 900), (900, 1270)]:
        d.dim_h(x1, x2, 672, "30000", "跨径 30000")
    d.dim_h(80, 1320, 710, "TOTAL L = 90000", "桥长 90000")
    d.dim_v(1350, 578, 640, "H = 1800", "梁高 1800")
    d.text(90, 748, "A0", "桥台 A0", 10, "TEXT")
    d.text(290, 748, "P1", "桥墩 P1", 10, "TEXT")
    d.text(590, 748, "P2", "桥墩 P2", 10, "TEXT")
    d.text(890, 748, "P3", "桥墩 P3", 10, "TEXT")
    d.text(1265, 748, "A3", "桥台 A3", 10, "TEXT")

    # plan view
    d.text(70, 820, "PLAN VIEW", "平面图", 13, "TEXT")
    d.rect(80, 745, 1240, 70, "OBJECT")
    d.rect(80, 745, 1240, 12, "EQUIP")
    d.rect(80, 803, 1240, 12, "EQUIP")
    d.line(80, 780, 1320, 780, "CENTER")
    for x in range(180, 1300, 200):
        d.line(x, 758, x, 801, "HIDDEN")
    d.text(700, 830, "BRIDGE WIDTH 12000 (2 LANES + SIDEWALKS)",
           "桥宽 12000（双向车道 + 人行道）", 10, "NOTE", "middle")
    d.dim_v(1350, 745, 815, "B = 12000", "桥宽 12000")

    # box girder section
    d.text(120, 350, "BOX GIRDER SECTION", "箱梁横断面", 13, "TEXT")
    outer = [(100, 300), (140, 300), (165, 180), (435, 180), (460, 300), (500, 300),
             (500, 330), (100, 330)]
    inner = [(180, 290), (205, 205), (395, 205), (420, 290)]
    d.polyline(outer, "OBJECT", True)
    d.polyline(inner, "HIDDEN", True)
    d.line(100, 330, 500, 330, "OBJECT")
    d.text(300, 342, "DECK", "桥面板", 10, "TEXT", "middle")
    d.text(300, 245, "BOX VOID", "箱室", 10, "HIDDEN", "middle")
    d.text(300, 165, "BOTTOM SLAB", "底板", 10, "TEXT", "middle")
    d.dim_v(70, 180, 330, "H = 1800", "梁高 1800")
    d.dim_h(100, 500, 145, "B = 12000", "桥宽 12000")
    d.text(120, 115, "Load: Highway Class I (concept assumption)",
           "设计荷载：公路-I级（概念假设）", 10, "NOTE")
    return d


# ------------------------- 3. Tunnel -------------------------
def draw_tunnel() -> Drawing:
    d = Drawing("TN-001", "TUNNED ENGINEERING SCHEMATIC", "隧道工程概念图")
    base_sheet(d, "L = 1200 m | horseshoe lining | conceptual only", "隧道长 1200 m | 马蹄形衬砌 | 概念示意")
    grid_lines(d)

    d.text(70, 760, "LONGITUDINAL PROFILE", "纵断面图", 14, "TEXT")

    # ground line and tunnel axis
    d.polyline([(60, 700), (220, 692), (520, 672), (900, 650), (1340, 636)], "HIDDEN")
    d.line(80, 580, 1320, 540, "CENTER")
    d.polyline([(80, 610), (1320, 570)], "OBJECT")
    d.polyline([(80, 550), (1320, 510)], "OBJECT")
    d.line(80, 560, 1320, 520, "WATER")

    # portals
    for x, y in [(80, 580), (1320, 540)]:
        d.arc(x, y, 40, 0, 180, "OBJECT")
        d.line(x - 40, y, x - 40, y - 55, "OBJECT")
        d.line(x + 40, y, x + 40, y - 55, "OBJECT")
        d.line(x - 50, y - 55, x + 50, y - 55, "EQUIP")

    # rock mass bands
    for x, label_en, label_zh in [
        (300, "ROCK III", "III 级围岩"),
        (650, "ROCK IV", "IV 级围岩"),
        (1000, "ROCK III", "III 级围岩"),
    ]:
        d.line(x, 610, x, 700, "HIDDEN")
        d.text(x + 8, 660, label_en, label_zh, 10, "NOTE")

    # ventilation arrows
    d.arrow(360, 600, 520, 594, "DIM", 9)
    d.arrow(760, 586, 920, 580, "DIM", 9)
    d.text(410, 620, "VENT FLOW", "通风方向", 9, "NOTE")

    d.dim_h(80, 1320, 740, "L = 1200000", "洞长 1200000")
    d.text(700, 715, "SLOPE i = 2%", "纵坡 i = 2%", 10, "NOTE", "middle")
    d.text(95, 520, "PORTAL", "洞口", 10, "TEXT")
    d.text(1250, 480, "PORTAL", "洞口", 10, "TEXT")
    d.text(100, 600, "PRIMARY LINING", "初期支护", 9, "NOTE")
    d.text(100, 575, "SECONDARY LINING", "二次衬砌", 9, "NOTE")

    # cross section
    d.text(120, 430, "TUNNEL CROSS SECTION", "隧道横断面", 13, "TEXT")
    # outer horseshoe
    d.arc(340, 270, 175, 0, 180, "OBJECT")
    d.line(165, 270, 165, 185, "OBJECT")
    d.line(515, 270, 515, 185, "OBJECT")
    d.line(165, 185, 245, 185, "OBJECT")
    d.line(435, 185, 515, 185, "OBJECT")
    d.arc(340, 185, 95, 180, 360, "OBJECT")
    # inner horseshoe
    d.arc(340, 270, 152, 0, 180, "HIDDEN")
    d.line(188, 270, 188, 195, "HIDDEN")
    d.line(492, 270, 492, 195, "HIDDEN")
    d.line(188, 195, 250, 195, "HIDDEN")
    d.line(430, 195, 492, 195, "HIDDEN")
    d.arc(340, 195, 72, 180, 360, "HIDDEN")

    # road, ditches, cable troughs, duct
    d.line(235, 185, 445, 185, "OBJECT")
    d.rect(175, 185, 28, 18, "WATER")
    d.rect(497, 185, 28, 18, "WATER")
    d.rect(205, 205, 22, 14, "EQUIP")
    d.rect(473, 205, 22, 14, "EQUIP")
    d.circle(340, 395, 24, "EQUIP")
    d.text(340, 428, "VENT DUCT", "通风风管", 9, "NOTE", "middle")
    d.text(340, 155, "INVERT", "仰拱", 10, "TEXT", "middle")
    d.text(188, 230, "SIDE DITCH", "侧沟", 9, "WATER")
    d.text(216, 225, "CABLE", "电缆沟", 8, "NOTE")
    d.dim_h(165, 515, 115, "W = 10500", "净宽 10500")
    d.dim_v(90, 95, 445, "H = 7200", "净高 7200")
    d.text(120, 95, "Lining t = 350 mm (concept assumption)",
           "衬砌厚度 350 mm（概念假设）", 10, "NOTE")
    return d


def write_index(files: Iterable[tuple[str, str, str]]) -> None:
    cards = []
    for svg, title, desc in files:
        cards.append(
            f'<section class="card"><h2>{html.escape(title)}</h2>'
            f'<p>{html.escape(desc)}</p>'
            f'<object data="{html.escape(svg)}" type="image/svg+xml" width="100%" height="520">'
            f'<img src="{html.escape(svg)}" alt="{html.escape(title)}"/></object>'
            f'<p><a href="{html.escape(svg)}">打开 SVG</a> · '
            f'<a href="{html.escape(svg.replace(".svg", ".dxf"))}">下载 DXF</a></p></section>'
        )
    doc = f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>工程概念图交付预览</title>
<style>
body{{margin:0;background:#f5f7fa;color:#111827;font-family:"Microsoft YaHei",SimHei,Arial,sans-serif}}
header{{padding:24px 32px;background:#fff;border-bottom:1px solid #e5e7eb}}
h1{{margin:0 0 8px;font-size:24px}}
.hint{{color:#b45309;font-size:14px}}
main{{padding:24px 32px;max-width:1500px;margin:0 auto}}
.card{{background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:18px;margin-bottom:24px;box-shadow:0 1px 3px rgba(0,0,0,.04)}}
.card h2{{margin:0 0 6px;font-size:18px}}
.card p{{margin:0 0 12px;color:#4b5563;font-size:14px}}
a{{color:#2563eb;text-decoration:none}}
object{{border:1px solid #e5e7eb;border-radius:6px;background:#fff}}
</style>
</head>
<body>
<header>
  <h1>工程概念图交付 · 污水处理 / 桥梁 / 隧道</h1>
  <div class="hint">概念示意，非施工图；不得直接用于施工、报审或安全验算。</div>
</header>
<main>
{''.join(cards)}
</main>
</body>
</html>
"""
    with open(os.path.join(OUT_DIR, "index.html"), "w", encoding="utf-8", newline="\n") as fh:
        fh.write(doc)


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    jobs = [
        ("wastewater_concept.dxf", "wastewater_concept.svg", "污水处理概念图", draw_wastewater()),
        ("bridge_concept.dxf", "bridge_concept.svg", "桥梁概念图", draw_bridge()),
        ("tunnel_concept.dxf", "tunnel_concept.svg", "隧道概念图", draw_tunnel()),
    ]
    previews = []
    for dxf_name, svg_name, title, drawing in jobs:
        dxf_path = os.path.join(OUT_DIR, dxf_name)
        svg_path = os.path.join(OUT_DIR, svg_name)
        drawing.save_dxf(dxf_path)
        drawing.save_svg(svg_path)
        previews.append((svg_name, title, f"{drawing.title_en} · {len(drawing.entities)} entities"))
        print(f"OK {dxf_path} ({len(drawing.entities)} entities)")
    write_index(previews)
    print(f"OK {os.path.join(OUT_DIR, 'index.html')}")


if __name__ == "__main__":
    main()

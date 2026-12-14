#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""生成复杂版工程图：污水、桥梁、隧道各两张详细图（DXF + SVG）。"""

from __future__ import annotations

import html
import math
import os
from typing import Sequence

from generate_engineering_cad import (
    Drawing,
    OUT_DIR,
    SHEET_H,
    SHEET_W,
    base_sheet,
    grid_lines,
)


def frange(start: float, stop: float, step: float):
    v = float(start)
    while v <= stop:
        yield v
        v += step


def sheet(d: Drawing, subtitle_en: str, subtitle_zh: str, sheet_no: str) -> None:
    base_sheet(d, subtitle_en, subtitle_zh)
    d.text(1355, 862, sheet_no, sheet_no, 11, "NOTE", "end")
    d.text(35, 826, "CONCEPT DETAIL - PARAMETERS ARE ASSUMPTIONS",
           "详细概念图 - 参数均为假设值", 9, "NOTE")


def hatch(d: Drawing, x: float, y: float, w: float, h: float, step: float = 10.0, layer: str = "HIDDEN") -> None:
    for yy in frange(y + step, y + h - step / 2, step):
        d.line(x + 4, yy, x + w - 4, yy, layer)


def level(d: Drawing, x: float, y: float, en: str, zh: str) -> None:
    d.polyline([(x - 9, y - 7), (x + 9, y - 7), (x, y + 5)], "DIM", True)
    d.line(x, y + 5, x, y + 22, "DIM")
    d.text(x + 12, y + 17, en, zh, 9, "DIM")


def valve(d: Drawing, x: float, y: float, layer: str = "EQUIP") -> None:
    d.polyline([(x - 11, y + 8), (x - 11, y - 8), (x, y)], layer, True)
    d.polyline([(x + 11, y + 8), (x + 11, y - 8), (x, y)], layer, True)


def pump(d: Drawing, x: float, y: float, label_en: str = "PUMP", label_zh: str = "水泵", layer: str = "EQUIP") -> None:
    d.circle(x, y, 12, layer)
    d.polyline([(x - 5, y - 6), (x + 7, y), (x - 5, y + 6)], layer, True)
    d.text(x, y - 24, label_en, label_zh, 8, "TEXT", "middle")


def axis_bubble(d: Drawing, x: float, y: float, label: str) -> None:
    d.circle(x, y, 13, "BORDER")
    d.text(x, y, label, label, 10, "TEXT", "middle")


def north_arrow(d: Drawing, x: float, y: float) -> None:
    d.polyline([(x, y + 26), (x - 9, y - 10), (x, y - 2), (x + 9, y - 10)], "OBJECT", True)
    d.text(x, y + 36, "N", "北", 11, "TEXT", "middle")


def scale_bar(d: Drawing, x: float, y: float) -> None:
    for i in range(4):
        d.rect(x + i * 30, y, 30, 8, "BORDER")
        if i % 2 == 0:
            hatch(d, x + i * 30, y, 30, 8, 4, "BORDER")
    d.text(x, y - 14, "0    5    10m", "0    5    10 m", 8, "TEXT")


def callout(d: Drawing, x: float, y: float, n: int, tx: float, ty: float) -> None:
    d.circle(x, y, 11, "DIM")
    d.text(x, y, str(n), str(n), 9, "DIM", "middle")
    d.line(x + 11, y, tx, ty, "DIM")


def table(
    d: Drawing,
    x: float,
    y_top: float,
    col_w: Sequence[float],
    headers: Sequence[tuple[str, str]],
    rows: Sequence[Sequence[tuple[str, str]]],
    row_h: float = 18.0,
    head_h: float = 20.0,
) -> None:
    total_w = sum(col_w)
    total_h = head_h + row_h * len(rows)
    d.rect(x, y_top - total_h, total_w, total_h, "BORDER")
    cx = x
    for w in col_w:
        cx += w
        d.line(cx, y_top - total_h, cx, y_top, "BORDER")
    d.line(x, y_top - head_h, x + total_w, y_top - head_h, "BORDER")
    for i in range(1, len(rows)):
        yy = y_top - head_h - i * row_h
        d.line(x, yy, x + total_w, yy, "HIDDEN")

    px = x
    for w, (en, zh) in zip(col_w, headers):
        d.text(px + w / 2, y_top - head_h / 2, en, zh, 9, "TEXT", "middle")
        px += w

    for r, row in enumerate(rows):
        px = x
        ty = y_top - head_h - (r + 0.5) * row_h
        for w, cell in zip(col_w, row):
            d.text(px + w / 2, ty, cell[0], cell[1], 8, "TEXT", "middle")
            px += w


def legend(d: Drawing, x: float, y_top: float, items: Sequence[tuple[str, str, str]]) -> None:
    d.rect(x, y_top - 18 * len(items) - 12, 190, 18 * len(items) + 12, "BORDER")
    d.text(x + 8, y_top - 12, "LEGEND", "图例", 10, "TEXT")
    for i, (layer, en, zh) in enumerate(items):
        yy = y_top - 28 - i * 18
        d.line(x + 8, yy, x + 42, yy, layer)
        d.text(x + 50, yy, en, zh, 8, "TEXT")


def pipe(d: Drawing, pts: Sequence[tuple[float, float]], label_en: str, label_zh: str, layer: str = "WATER") -> None:
    d.polyline(pts, layer)
    for p1, p2 in zip(pts, pts[1:]):
        mx, my = (p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2
        ang = math.atan2(p2[1] - p1[1], p2[0] - p1[0])
        d.arrow_head(mx, my, ang, 8, layer)
    d.text(pts[0][0] + 8, pts[0][1] + 10, label_en, label_zh, 8, layer)


# ================= WW-101 =================
def draw_ww101() -> Drawing:
    d = Drawing("WW-101", "WWTP GENERAL LAYOUT & PIPING", "污水处理厂总平面与管线图")
    sheet(d, "Q=1000 m3/d | units: mm | all elevations conceptual",
          "规模 1000 m³/d | 单位 mm | 标高为概念值", "SHEET 1/2")
    grid_lines(d)

    # site boundary and roads
    d.rect(55, 150, 1285, 610, "HIDDEN")
    d.text(70, 745, "SITE BOUNDARY", "厂区红线", 9, "NOTE")
    d.line(55, 520, 1340, 520, "EQUIP")
    d.line(55, 536, 1340, 536, "HIDDEN")
    d.text(70, 548, "SITE ROAD 4m", "厂区道路 4 m", 9, "NOTE")

    # axes
    for i, x in enumerate([90, 290, 490, 690, 890, 1090, 1290], 1):
        d.line(x, 160, x, 750, "CENTER")
        axis_bubble(d, x, 758, str(i))
    for j, y in enumerate([210, 340, 470, 600, 730], 1):
        d.line(60, y, 1335, y, "CENTER")
        axis_bubble(d, 48, y, chr(64 + j))

    # units
    d.rect(80, 600, 120, 85, "EQUIP")      # influent pump
    pump(d, 140, 640, "P-01", "进水泵 P-01")
    d.text(140, 702, "INFLUENT PUMP STATION", "进水泵房", 10, "TEXT", "middle")

    d.rect(240, 600, 160, 85, "EQUIP")     # screen/grit
    for x in frange(255, 390, 14):
        d.line(x, 610, x, 675, "EQUIP")
    d.text(320, 702, "SCREEN & GRIT", "格栅沉砂池", 10, "TEXT", "middle")

    d.rect(440, 580, 200, 130, "OBJECT")   # equalization
    hatch(d, 448, 588, 184, 114, 14, "HIDDEN")
    d.line(448, 660, 632, 660, "WATER")
    pump(d, 620, 610, "P-02", "提升泵 P-02")
    d.text(540, 726, "EQUALIZATION TANK", "调节池", 11, "TEXT", "middle")
    level(d, 470, 660, "WL 12.50", "水位 12.50")

    d.rect(680, 570, 270, 150, "OBJECT")   # biological
    for x in (770, 860):
        d.line(x, 578, x, 712, "HIDDEN")
    for x in frange(705, 935, 26):
        d.circle(x, 596, 4, "EQUIP")
    d.text(815, 736, "A2/O BIOLOGICAL BASIN", "A²/O 生化池", 11, "TEXT", "middle")
    d.text(725, 690, "ANAEROBIC", "厌氧区", 9, "NOTE", "middle")
    d.text(815, 690, "ANOXIC", "缺氧区", 9, "NOTE", "middle")
    d.text(905, 690, "AEROBIC", "好氧区", 9, "NOTE", "middle")
    level(d, 700, 665, "WL 12.20", "水位 12.20")

    d.circle(1100, 640, 70, "OBJECT")
    d.circle(1100, 640, 50, "HIDDEN")
    d.circle(1100, 640, 10, "EQUIP")
    d.text(1100, 730, "SECONDARY CLARIFIER", "二沉池", 11, "TEXT", "middle")

    d.rect(1230, 590, 95, 110, "OBJECT")
    d.text(1277, 716, "DISINFECTION", "消毒池", 10, "TEXT", "middle")

    # sludge train
    d.circle(1100, 400, 48, "EQUIP")
    d.circle(1100, 400, 32, "HIDDEN")
    d.text(1100, 466, "SLUDGE THICKENER", "污泥浓缩池", 10, "TEXT", "middle")
    d.rect(1210, 350, 115, 90, "EQUIP")
    d.text(1267, 456, "DEWATERING", "脱水机房", 10, "TEXT", "middle")
    d.rect(1210, 230, 115, 70, "EQUIP")
    d.text(1267, 316, "CAKE STORAGE", "泥饼暂存间", 9, "TEXT", "middle")

    # support buildings
    d.rect(680, 300, 160, 90, "EQUIP")
    d.text(760, 406, "BLOWER ROOM", "鼓风机房", 10, "TEXT", "middle")
    d.rect(880, 300, 130, 90, "EQUIP")
    d.text(945, 406, "DOSING ROOM", "加药间", 10, "TEXT", "middle")
    d.rect(440, 300, 150, 90, "EQUIP")
    d.text(515, 406, "CONTROL ROOM", "控制室", 10, "TEXT", "middle")

    # piping
    pipe(d, [(200, 642), (240, 642)], "DN300 IN", "DN300 进水")
    pipe(d, [(400, 642), (440, 642)], "DN300", "DN300")
    pipe(d, [(640, 642), (680, 642)], "DN350", "DN350")
    pipe(d, [(950, 642), (1030, 642)], "DN400", "DN400")
    pipe(d, [(1170, 642), (1230, 642)], "DN400", "DN400")
    pipe(d, [(1325, 642), (1340, 642)], "DN400 OUT", "DN400 出水")
    pipe(d, [(1100, 570), (1100, 448)], "DN200 RAS", "DN200 回流污泥")
    pipe(d, [(1148, 400), (1210, 395)], "DN150", "DN150 污泥")
    pipe(d, [(1210, 300), (1210, 300)], "CAKE", "泥饼")
    for vx, vy in [(420, 642), (660, 642), (1000, 642), (1245, 395)]:
        valve(d, vx, vy)
    for px, py in [(450, 640), (705, 640), (1170, 640)]:
        d.circle(px, py, 6, "EQUIP")

    # dimensions and annotations
    d.dim_h(80, 1325, 770, "TOTAL 12450", "总长 12450")
    d.dim_h(80, 400, 565, "3200", "3200")
    d.dim_h(440, 950, 550, "5100", "5100")
    d.dim_v(1345, 590, 700, "1100", "1100")
    north_arrow(d, 1300, 700)
    scale_bar(d, 70, 180)

    legend(d, 70, 330, [
        ("WATER", "PROCESS PIPE", "工艺水管"),
        ("NOTE", "SLUDGE PIPE", "污泥管"),
        ("CENTER", "AXIS", "轴线"),
        ("HIDDEN", "BUILDING / WALL", "建筑 / 池壁"),
    ])

    table(
        d, 70, 300, [110, 90, 90, 100],
        [("NO.", "编号"), ("EQUIPMENT", "设备"), ("QTY", "数量"), ("NOTE", "备注")],
        [
            [("P-01", "P-01"), ("INFLUENT PUMP", "进水泵"), ("3", "3 台"), ("2+1", "2用1备")],
            [("P-02", "P-02"), ("LIFT PUMP", "提升泵"), ("3", "3 台"), ("2+1", "2用1备")],
            [("B-01", "B-01"), ("BLOWER", "鼓风机"), ("3", "3 台"), ("2+1", "2用1备")],
            [("D-01", "D-01"), ("DOSING", "加药装置"), ("2", "2 套"), ("PAC/NaClO", "PAC/次氯酸钠")],
        ],
    )
    return d


# ================= WW-102 =================
def draw_ww102() -> Drawing:
    d = Drawing("WW-102", "WWTP STRUCTURAL SECTIONS & PARAMETERS", "污水厂单体剖面与工艺参数")
    sheet(d, "Sections A-A / B-B / C-C | conceptual dimensions", "A-A / B-B / C-C 剖面 | 概念尺寸", "SHEET 2/2")
    grid_lines(d)

    # A-A equalization
    d.text(70, 750, "A-A  EQUALIZATION TANK SECTION", "A-A 调节池剖面", 12, "TEXT")
    d.rect(80, 500, 330, 190, "OBJECT")
    d.rect(96, 516, 298, 158, "HIDDEN")
    hatch(d, 80, 500, 330, 16, 8)
    d.line(96, 632, 394, 632, "WATER")
    level(d, 110, 632, "WL 12.50", "水位 12.50")
    level(d, 110, 516, "BOT 10.80", "池底 10.80")
    pump(d, 360, 548, "P-02", "提升泵")
    d.line(96, 600, 130, 600, "WATER")
    d.line(360, 600, 394, 600, "WATER")
    for yy in frange(540, 620, 16):
        d.line(130, yy, 150, yy, "EQUIP")
    d.text(245, 545, "LADDER", "检修爬梯", 9, "NOTE", "middle")
    d.dim_h(80, 410, 478, "3300", "池宽 3300")
    d.dim_v(60, 500, 690, "H=1900", "池深 1900")
    callout(d, 300, 620, 1, 350, 660)

    # B-B biological
    d.text(470, 750, "B-B  A2/O BASIN SECTION", "B-B A²/O 生化池剖面", 12, "TEXT")
    d.rect(470, 500, 420, 190, "OBJECT")
    for x in (610, 750):
        d.line(x, 510, x, 680, "HIDDEN")
    d.line(486, 640, 874, 640, "WATER")
    for x in frange(495, 870, 24):
        d.circle(x, 524, 4, "EQUIP")
    d.text(540, 690, "ANAEROBIC", "厌氧区", 9, "NOTE", "middle")
    d.text(680, 690, "ANOXIC", "缺氧区", 9, "NOTE", "middle")
    d.text(820, 690, "AEROBIC", "好氧区", 9, "NOTE", "middle")
    pump(d, 610, 560, "MIXER", "搅拌器")
    pump(d, 750, 560, "MIXER", "搅拌器")
    pipe(d, [(874, 620), (910, 620), (910, 540), (886, 540)], "RAS", "污泥回流")
    level(d, 490, 640, "WL 12.20", "水位 12.20")
    d.dim_h(470, 890, 478, "4200", "池宽 4200")
    d.dim_v(920, 500, 690, "H=1900", "有效水深 1900")
    callout(d, 800, 524, 2, 850, 560)

    # C-C clarifier
    d.text(940, 750, "C-C  CLARIFIER SECTION", "C-C 二沉池剖面", 12, "TEXT")
    d.arc(1130, 600, 150, 0, 180, "OBJECT")
    d.line(980, 600, 980, 520, "OBJECT")
    d.line(1280, 600, 1280, 520, "OBJECT")
    d.arc(1130, 520, 150, 180, 360, "HIDDEN")
    d.line(980, 520, 1280, 520, "OBJECT")
    d.line(985, 620, 1275, 620, "WATER")
    d.polyline([(1000, 560), (1130, 535), (1260, 560)], "EQUIP")
    d.polyline([(1130, 535), (1130, 505)], "EQUIP")
    d.rect(1110, 490, 40, 15, "EQUIP")
    for x in (1030, 1230):
        d.rect(x - 18, 628, 36, 10, "EQUIP")
    d.text(1130, 690, "SCRAPER & WEIR", "刮泥机与出水堰", 10, "TEXT", "middle")
    d.text(1130, 470, "SLUDGE HOPPER", "污泥斗", 9, "NOTE", "middle")
    level(d, 995, 620, "WL 12.10", "水位 12.10")
    d.dim_h(980, 1280, 452, "D=3000", "直径 3000")
    d.dim_v(1310, 490, 750, "H=2600", "总深 2600")

    # parameter table
    table(
        d, 70, 420, [95, 100, 95, 95, 95, 100],
        [("UNIT", "构筑物"), ("Q m3/d", "流量"), ("HRT h", "停留时间"), ("LOAD", "负荷"), ("WL m", "水位"), ("NOTE", "备注")],
        [
            [("EQUALIZATION", "调节池"), ("1000", "1000"), ("6.0", "6.0"), ("-", "-"), ("12.50", "12.50"), ("V=250m3", "V=250m³")],
            [("A2/O", "生化池"), ("1000", "1000"), ("12.0", "12.0"), ("0.15 kgBOD/kgMLSS", "0.15"), ("12.20", "12.20"), ("MLSS 3500", "MLSS 3500")],
            [("CLARIFIER", "二沉池"), ("1000", "1000"), ("2.5", "2.5"), ("0.8 m/h", "0.8 m/h"), ("12.10", "12.10"), ("SOR", "表面负荷")],
            [("DISINFECTION", "消毒池"), ("1000", "1000"), ("0.5", "0.5"), ("NaClO", "次氯酸钠"), ("11.90", "11.90"), ("CT>=30", "CT≥30")],
        ],
        row_h=20,
    )
    d.text(70, 250, "NOTES: 1) Levels are conceptual. 2) Confirm with hydraulic calculation. 3) All dimensions in mm.",
           "说明：1) 标高为概念值；2) 需经水力计算复核；3) 尺寸单位 mm。", 10, "NOTE")
    return d


# ================= BR-101 =================
def draw_br101() -> Drawing:
    d = Drawing("BR-101", "BRIDGE GENERAL ARRANGEMENT & PLAN", "桥梁总体布置与桥位平面图")
    sheet(d, "3x30m continuous box girder | width 12m | conceptual",
          "3×30 m 连续箱梁 | 桥宽 12 m | 概念设计", "SHEET 1/2")
    grid_lines(d)

    d.text(70, 752, "BRIDGE ELEVATION", "桥梁立面图", 13, "TEXT")

    # approach embankments / abutments
    d.polyline([(60, 560), (140, 620), (140, 660), (60, 660)], "OBJECT", True)
    d.polyline([(1260, 660), (1260, 620), (1340, 560), (1340, 660)], "OBJECT", True)
    d.rect(140, 420, 50, 240, "EQUIP")
    d.rect(1260, 420, 50, 240, "EQUIP")
    d.line(140, 420, 1260, 420, "HIDDEN")  # pile cap line? optional

    # girders and deck
    d.line(140, 660, 1260, 660, "OBJECT")
    d.line(140, 615, 1260, 615, "OBJECT")
    d.line(140, 660, 140, 615, "OBJECT")
    d.line(1260, 660, 1260, 615, "OBJECT")
    for x in frange(150, 1260, 35):
        d.line(x, 660, x, 676, "EQUIP")
    d.line(140, 676, 1260, 676, "EQUIP")
    # expansion joints
    for x in (140, 1260):
        d.line(x - 4, 660, x + 4, 676, "CENTER")

    # piers + piles
    for pi, px in enumerate((420, 700, 980), 1):
        d.rect(px - 25, 420, 50, 195, "EQUIP")
        d.rect(px - 55, 385, 110, 35, "OBJECT")
        for dx in (-35, 0, 35):
            d.line(px + dx, 385, px + dx, 300, "OBJECT")
        d.circle(px, 620, 6, "CENTER")
        d.text(px, 720, f"P{pi}", f"墩 P{pi}", 10, "TEXT", "middle")

    # water / scour
    d.line(60, 470, 1340, 470, "WATER")
    d.line(60, 440, 1340, 440, "HIDDEN")
    d.text(70, 485, "DESIGN WATER LEVEL", "设计水位", 9, "WATER")
    d.text(70, 455, "SCOUR LINE", "冲刷线", 9, "NOTE")

    # dimensions
    for x1, x2 in [(190, 420), (420, 700), (700, 980), (980, 1230)]:
        d.dim_h(x1, x2, 705, "30000", "跨径 30000")
    d.dim_h(140, 1260, 740, "TOTAL 90000", "桥长 90000")
    d.dim_v(1300, 615, 676, "H=1800", "梁高 1800")
    level(d, 170, 676, "DECK +8.60", "桥面 +8.60")
    level(d, 170, 470, "WL +2.40", "水位 +2.40")

    # plan
    d.text(70, 820, "BRIDGE DECK PLAN", "桥面平面图", 12, "TEXT")
    d.rect(80, 770, 1240, 40, "OBJECT")
    for y in (780, 800):
        d.line(80, y, 1320, y, "HIDDEN")
    d.line(80, 790, 1320, 790, "CENTER")
    for x in frange(120, 1300, 60):
        d.line(x, 772, x, 808, "HIDDEN")
    for x in (140, 420, 700, 980, 1260):
        d.line(x - 5, 770, x + 5, 810, "CENTER")
    d.text(700, 825, "WIDTH 12000 = 2 x 3750 LANE + 2 x 1500 SIDEWALK + 2 x 750 BARRIER",
           "桥宽 12000 = 2×3750 车道 + 2×1500 人行道 + 2×750 护栏", 9, "NOTE", "middle")
    d.dim_v(1345, 770, 810, "B=12000", "桥宽 12000")

    # alignment inset
    d.text(70, 230, "ALIGNMENT INSET", "桥位路线示意", 10, "TEXT")
    d.polyline([(80, 180), (180, 180), (260, 210), (360, 210), (430, 175)], "CENTER")
    d.circle(260, 210, 4, "OBJECT")
    d.text(270, 225, "R=500m", "R=500 m", 9, "NOTE")
    north_arrow(d, 470, 200)
    scale_bar(d, 80, 130)

    legend(d, 70, 330, [
        ("OBJECT", "GIRDER / DECK", "主梁 / 桥面"),
        ("EQUIP", "SUBSTRUCTURE", "下部结构"),
        ("WATER", "WATER LEVEL", "水位"),
        ("CENTER", "AXIS / JOINT", "轴线 / 伸缩缝"),
    ])

    table(
        d, 600, 350, [130, 120, 110, 110],
        [("ITEM", "项目"), ("SPEC", "规格"), ("QTY", "数量"), ("UNIT", "单位")],
        [
            [("MAIN GIRDER", "主梁"), ("PC BOX 1.8m", "PC 箱梁 1.8m"), ("90", "90"), ("m", "m")],
            [("PIER", "桥墩"), ("DOUBLE COLUMN", "双柱墩"), ("3", "3"), ("group", "组")],
            [("PILE", "桩基"), ("D1.2m", "D1.2 m"), ("36", "36"), ("pcs", "根")],
            [("BEARING", "支座"), ("POT", "盆式支座"), ("16", "16"), ("pcs", "个")],
        ],
    )
    return d


# ================= BR-102 =================
def draw_br102() -> Drawing:
    d = Drawing("BR-102", "BRIDGE STRUCTURAL DETAILS", "桥梁构造与配筋示意图")
    sheet(d, "Box girder / pier / bearing / joint details | conceptual",
          "箱梁 / 桥墩 / 支座 / 伸缩缝构造示意", "SHEET 2/2")
    grid_lines(d)

    # box girder section
    d.text(70, 752, "BOX GIRDER SECTION WITH REBAR", "箱梁横断面配筋示意", 12, "TEXT")
    outer = [(80, 470), (120, 470), (145, 330), (455, 330), (480, 470), (520, 470),
             (520, 510), (80, 510)]
    inner = [(170, 450), (195, 365), (405, 365), (430, 450)]
    d.polyline(outer, "OBJECT", True)
    d.polyline(inner, "HIDDEN", True)
    hatch(d, 80, 470, 440, 40, 8, "HIDDEN")
    for off in (8, 16):
        d.polyline([(88 + off, 502 - off), (512 - off, 502 - off)], "CENTER")
        d.polyline([(152 + off, 338 + off), (448 - off, 338 + off)], "CENTER")
    for x in frange(100, 500, 18):
        d.line(x, 500, x + 10, 470, "CENTER")
    d.polyline([(180, 450), (205, 365), (395, 365), (420, 450)], "CENTER", True)
    d.text(300, 528, "DECK 12m / 2% CROSS SLOPE", "桥面宽 12 m / 2% 横坡", 10, "TEXT", "middle")
    d.text(300, 400, "SINGLE CELL", "单箱单室", 10, "HIDDEN", "middle")
    d.dim_v(55, 330, 510, "H=1800", "梁高 1800")
    d.dim_h(80, 520, 305, "B=12000", "桥宽 12000")
    callout(d, 300, 500, 1, 350, 560)
    callout(d, 470, 400, 2, 520, 450)

    # pier section
    d.text(70, 280, "PIER & PILE CAP", "桥墩与承台构造", 11, "TEXT")
    d.rect(180, 100, 80, 150, "EQUIP")
    d.rect(140, 60, 160, 40, "OBJECT")
    for dx in (30, 80, 130):
        d.line(140 + dx, 60, 140 + dx, 10, "OBJECT")
    d.dim_h(140, 300, 45, "4000", "承台宽 4000")
    d.text(220, 265, "DOUBLE COLUMN PIER", "双柱墩", 9, "TEXT", "middle")
    callout(d, 220, 180, 3, 280, 240)

    # bearing detail
    d.text(560, 280, "POT BEARING DETAIL", "盆式支座构造", 11, "TEXT")
    d.rect(600, 150, 130, 20, "OBJECT")
    d.circle(665, 140, 14, "EQUIP")
    d.rect(600, 105, 130, 20, "OBJECT")
    for x in (610, 720):
        d.line(x, 170, x, 190, "EQUIP")
        d.line(x, 105, x, 85, "EQUIP")
    d.text(665, 205, "FIXED / SLIDING TYPE", "固定 / 滑动支座", 9, "NOTE", "middle")
    d.dim_v(760, 105, 170, "H=650", "支座高 650")

    # expansion joint
    d.text(900, 280, "EXPANSION JOINT", "伸缩缝构造", 11, "TEXT")
    d.rect(920, 150, 120, 30, "OBJECT")
    d.rect(1050, 150, 120, 30, "OBJECT")
    for x in frange(1040, 1050, 5):
        d.line(x, 150, x - 8, 180, "DIM")
    d.text(1045, 200, "E=80mm", "伸缩量 80 mm", 9, "NOTE", "middle")

    # rebar schedule
    table(
        d, 560, 740, [120, 100, 90, 90, 90],
        [("BAR", "钢筋编号"), ("DIA", "直径"), ("SPACING", "间距"), ("QTY", "数量"), ("NOTE", "备注")],
        [
            [("N1", "N1"), ("D25", "D25"), ("150", "150"), ("88", "88"), ("TOP", "顶板")],
            [("N2", "N2"), ("D22", "D22"), ("150", "150"), ("76", "76"), ("BOTTOM", "底板")],
            [("N3", "N3"), ("D20", "D20"), ("200", "200"), ("54", "54"), ("WEB", "腹板")],
            [("S1", "S1"), ("D12", "D12"), ("100", "100"), ("210", "210"), ("STIRRUP", "箍筋")],
        ],
    )
    d.text(70, 80, "NOTES: Reinforcement is schematic only; final design needs structural calculation.",
           "说明：配筋仅为示意，最终需经结构计算确定。", 10, "NOTE")
    return d


# ================= TN-101 =================
def draw_tn101() -> Drawing:
    d = Drawing("TN-101", "TUNNEL LONGITUDINAL & SUPPORT", "隧道纵断面与支护参数图")
    sheet(d, "L=1200m | i=2% | rock class III/IV | conceptual",
          "洞长 1200 m | 纵坡 2% | III/IV 级围岩 | 概念", "SHEET 1/2")
    grid_lines(d)

    d.text(70, 752, "LONGITUDINAL PROFILE", "纵断面图", 13, "TEXT")

    # ground and tunnel lines
    ground = [(60, 700), (220, 690), (430, 675), (650, 660), (880, 645), (1120, 632), (1340, 620)]
    d.polyline(ground, "HIDDEN")
    d.polyline([(80, 600), (1320, 552)], "CENTER")
    d.polyline([(80, 630), (1320, 582)], "OBJECT")
    d.polyline([(80, 570), (1320, 522)], "OBJECT")
    d.line(80, 580, 1320, 532, "WATER")
    d.line(60, 675, 1340, 600, "HIDDEN")

    # portals
    for x, y in [(80, 600), (1320, 552)]:
        d.arc(x, y, 42, 0, 180, "OBJECT")
        d.line(x - 42, y, x - 42, y - 60, "OBJECT")
        d.line(x + 42, y, x + 42, y - 60, "OBJECT")
        d.line(x - 55, y - 60, x + 55, y - 60, "EQUIP")

    # rock classes and fault
    for x1, x2, en, zh in [
        (120, 430, "ROCK III", "III 级围岩"),
        (430, 780, "ROCK IV", "IV 级围岩"),
        (780, 1100, "ROCK III", "III 级围岩"),
        (1100, 1290, "ROCK IV", "IV 级围岩"),
    ]:
        d.text((x1 + x2) / 2, 690, en, zh, 10, "NOTE", "middle")
        d.line(x1, 640, x1, 700, "HIDDEN")
    d.polyline([(880, 645), (900, 600), (920, 645)], "CENTER")
    d.text(900, 665, "FAULT F1", "断层 F1", 9, "CENTER", "middle")

    # groundwater and drainage
    d.polyline([(60, 665), (300, 655), (620, 640), (960, 620), (1340, 605)], "WATER")
    d.text(70, 675, "GROUNDWATER", "地下水位", 9, "WATER")
    for x in frange(180, 1300, 120):
        d.line(x, 580 - (x - 80) * 48 / 1240, x, 552 - (x - 80) * 48 / 1240, "WATER")

    # boreholes
    for x in (250, 620, 1020):
        d.line(x, 700, x, 560, "CENTER")
        for yy in frange(570, 695, 12):
            d.circle(x, yy, 3, "CENTER")
        d.text(x + 8, 705, f"BH{x//100}", f"钻孔 BH{x//100}", 8, "NOTE")

    # ventilation arrows and shafts
    d.arrow(320, 615, 470, 608, "DIM", 10)
    d.arrow(760, 595, 910, 588, "DIM", 10)
    d.arrow(1040, 575, 1190, 568, "DIM", 10)
    d.text(340, 635, "VENTILATION", "通风方向", 9, "NOTE")
    d.rect(640, 700, 40, 30, "EQUIP")
    d.text(660, 740, "SHAFT 1", "风井 1", 9, "TEXT", "middle")

    d.dim_h(80, 1320, 770, "L = 1200000", "洞长 1200000")
    d.text(700, 735, "SLOPE i = 2%", "纵坡 i=2%", 10, "NOTE", "middle")
    level(d, 120, 630, "PORTAL +52.0", "洞口 +52.0")
    level(d, 1250, 582, "EXIT +28.0", "出口 +28.0")

    legend(d, 70, 340, [
        ("OBJECT", "LINING", "衬砌轮廓"),
        ("WATER", "GROUNDWATER", "地下水 / 排水"),
        ("CENTER", "AXIS / BOREHOLE", "轴线 / 钻孔"),
        ("HIDDEN", "GROUND LINE", "地面线"),
    ])

    table(
        d, 560, 430, [100, 100, 100, 100, 110],
        [("ROCK", "围岩级别"), ("SUPPORT", "支护"), ("LINING mm", "二衬 mm"), ("SPACE m", "间距 m"), ("NOTE", "备注")],
        [
            [("III", "III"), ("BOLT+SHOTCRETE", "锚喷"), ("350", "350"), ("1.2", "1.2"), ("STANDARD", "标准")],
            [("IV", "IV"), ("BOLT+MESH", "锚网喷"), ("400", "400"), ("0.8", "0.8"), ("REINFORCED", "加强")],
            [("FAULT", "断层"), ("PIPE ROOF", "管棚"), ("450", "450"), ("0.6", "0.6"), ("SPECIAL", "特殊")],
        ],
    )
    return d


# ================= TN-102 =================
def draw_tn102() -> Drawing:
    d = Drawing("TN-102", "TUNNEL SECTION & WATERPROOFING", "隧道横断面与防排水详图")
    sheet(d, "Horseshoe lining | 10500 x 7200 clear | conceptual",
          "马蹄形衬砌 | 净空 10500×7200 | 概念", "SHEET 2/2")
    grid_lines(d)

    d.text(70, 752, "TUNNEL CROSS SECTION", "隧道横断面图", 13, "TEXT")

    # lining rings
    d.arc(400, 470, 200, 0, 180, "OBJECT")
    d.line(200, 470, 200, 360, "OBJECT")
    d.line(600, 470, 600, 360, "OBJECT")
    d.line(200, 360, 280, 360, "OBJECT")
    d.line(520, 360, 600, 360, "OBJECT")
    d.arc(400, 360, 120, 180, 360, "OBJECT")

    d.arc(400, 470, 178, 0, 180, "HIDDEN")
    d.line(222, 470, 222, 375, "HIDDEN")
    d.line(578, 470, 578, 375, "HIDDEN")
    d.line(222, 375, 285, 375, "HIDDEN")
    d.line(515, 375, 578, 375, "HIDDEN")
    d.arc(400, 375, 100, 180, 360, "HIDDEN")

    d.arc(400, 470, 168, 0, 180, "CENTER")
    d.line(232, 470, 232, 382, "CENTER")
    d.line(568, 470, 568, 382, "CENTER")
    d.arc(400, 382, 92, 180, 360, "CENTER")

    # pavement layers
    d.rect(270, 360, 260, 14, "OBJECT")
    d.rect(270, 346, 260, 14, "HIDDEN")
    d.text(400, 367, "PAVEMENT", "路面结构", 9, "TEXT", "middle")

    # ditches / cable / central drain
    d.rect(205, 360, 35, 24, "WATER")
    d.rect(560, 360, 35, 24, "WATER")
    d.rect(245, 390, 24, 16, "EQUIP")
    d.rect(531, 390, 24, 16, "EQUIP")
    d.rect(388, 320, 24, 26, "WATER")
    d.text(222, 398, "SIDE DITCH", "侧沟", 8, "WATER", "middle")
    d.text(543, 420, "CABLE TROUGH", "电缆沟", 8, "NOTE", "middle")

    # ventilation / lighting / fire
    d.circle(400, 620, 28, "EQUIP")
    d.text(400, 660, "VENT DUCT", "通风风管", 9, "NOTE", "middle")
    for x in (300, 500):
        d.circle(x, 590, 7, "EQUIP")
        d.line(x, 597, x, 610, "EQUIP")
    d.text(300, 615, "LIGHT", "照明", 8, "NOTE", "middle")
    d.rect(540, 520, 30, 45, "EQUIP")
    d.text(570, 545, "FIRE BOX", "消防箱", 8, "NOTE")
    d.circle(260, 520, 10, "EQUIP")
    d.text(245, 545, "CAMERA", "监控", 8, "NOTE")

    # waterproof layer detail markers
    callout(d, 400, 670, 1, 470, 710)
    callout(d, 580, 430, 2, 640, 480)
    d.text(470, 710, "WATERPROOF MEMBRANE", "防水板", 9, "NOTE")
    d.text(640, 480, "DRAINAGE LAYER", "排水层", 9, "NOTE")

    d.dim_h(200, 600, 295, "W=10500", "净宽 10500")
    d.dim_v(150, 240, 670, "H=7200", "净高 7200")
    d.text(70, 250, "LINING t350-450mm (concept)", "衬砌厚度 350-450 mm（概念）", 10, "NOTE")

    # construction sequence
    d.text(70, 210, "CONSTRUCTION SEQUENCE", "开挖支护顺序", 11, "TEXT")
    for i, xx in enumerate((80, 260, 440, 620), 1):
        d.rect(xx, 100, 150, 80, "BORDER")
        d.text(xx + 75, 165, f"STEP {i}", f"步骤 {i}", 9, "TEXT", "middle")
        if i == 1:
            d.arc(xx + 75, 130, 45, 0, 180, "OBJECT")
        elif i == 2:
            d.arc(xx + 75, 130, 45, 0, 180, "OBJECT")
            d.line(xx + 25, 130, xx + 25, 100, "OBJECT")
            d.line(xx + 125, 130, xx + 125, 100, "OBJECT")
        elif i == 3:
            d.arc(xx + 75, 130, 45, 0, 180, "OBJECT")
            d.arc(xx + 75, 100, 45, 180, 360, "HIDDEN")
        else:
            d.arc(xx + 75, 130, 45, 0, 180, "OBJECT")
            d.arc(xx + 75, 100, 45, 180, 360, "OBJECT")
        d.text(xx + 75, 110, ["EXCAVATE", "BOLT/SHOT", "INVERT", "LINING"][i - 1],
               ["开挖", "锚喷", "仰拱", "二衬"][i - 1], 8, "NOTE", "middle")

    table(
        d, 800, 320, [120, 120, 120, 120],
        [("ITEM", "项目"), ("SPEC", "规格"), ("QTY", "数量"), ("UNIT", "单位")],
        [
            [("SECONDARY LINING", "二衬"), ("C35 P8", "C35 P8"), ("1200", "1200"), ("m3", "m³")],
            [("WATERPROOF", "防水板"), ("1.5mm", "1.5 mm"), ("9800", "9800"), ("m2", "m²")],
            [("DRAIN PIPE", "排水管"), ("DN100", "DN100"), ("2400", "2400"), ("m", "m")],
            [("CABLE TROUGH", "电缆沟"), ("RC", "钢筋混凝土"), ("2400", "2400"), ("m", "m")],
        ],
    )
    return d


def write_detailed_index(jobs) -> None:
    cards = []
    for dxf_name, svg_name, title, desc, drawing in jobs:
        cards.append(
            f'<section class="card"><h2>{html.escape(title)} · {html.escape(drawing.code)}</h2>'
            f'<p>{html.escape(desc)} | {len(drawing.entities)} entities</p>'
            f'<object data="{html.escape(svg_name)}" type="image/svg+xml" width="100%" height="520">'
            f'<img src="{html.escape(svg_name)}" alt="{html.escape(title)}"/></object>'
            f'<p><a href="{html.escape(svg_name)}">SVG</a> · '
            f'<a href="{html.escape(dxf_name)}">DXF</a></p></section>'
        )
    doc = f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>复杂版工程图预览</title>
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
  <h1>复杂版工程图 · 污水 / 桥梁 / 隧道</h1>
  <div class="hint">详细概念图，非施工图；参数均为假设值，不得用于施工或报审。</div>
</header>
<main>
{''.join(cards)}
</main>
</body>
</html>
"""
    with open(os.path.join(OUT_DIR, "index_detailed.html"), "w", encoding="utf-8", newline="\n") as fh:
        fh.write(doc)


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    jobs = [
        ("ww101_detailed.dxf", "ww101_detailed.svg", "污水厂总平面与管线", "工艺构筑物、管线、阀门、设备表", draw_ww101()),
        ("ww102_detailed.dxf", "ww102_detailed.svg", "污水厂单体剖面", "调节池、生化池、二沉池剖面与参数表", draw_ww102()),
        ("br101_detailed.dxf", "br101_detailed.svg", "桥梁总体布置", "立面、桥面平面、路线、工程数量表", draw_br101()),
        ("br102_detailed.dxf", "br102_detailed.svg", "桥梁构造配筋", "箱梁、桥墩、支座、伸缩缝、钢筋表", draw_br102()),
        ("tn101_detailed.dxf", "tn101_detailed.svg", "隧道纵断面支护", "纵断面、围岩、地下水、 borehole、支护参数", draw_tn101()),
        ("tn102_detailed.dxf", "tn102_detailed.svg", "隧道横断面防排水", "衬砌、防排水、通风照明、施工顺序、工程量", draw_tn102()),
    ]
    for dxf_name, svg_name, _title, _desc, drawing in jobs:
        drawing.save_dxf(os.path.join(OUT_DIR, dxf_name))
        drawing.save_svg(os.path.join(OUT_DIR, svg_name))
        print(f"OK {dxf_name} {svg_name} entities={len(drawing.entities)}")
    write_detailed_index(jobs)
    print(f"OK index_detailed.html")


if __name__ == "__main__":
    main()

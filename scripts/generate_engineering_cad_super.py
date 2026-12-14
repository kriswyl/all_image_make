#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""超级复杂版工程图集：污水 / 桥梁 / 隧道，各 4 张，共 12 张 DXF + SVG。"""

from __future__ import annotations

import html
import math
import os

import generate_engineering_cad as B
from generate_engineering_cad import Drawing, OUT_DIR, LAYERS
from generate_engineering_cad_detailed import (
    frange, hatch, level, valve, pump, axis_bubble, north_arrow,
    scale_bar, callout, table, legend, pipe,
)

# 放大图幅；Drawing.save_svg 在调用时读取该模块的全局值
B.SHEET_W = 1800
B.SHEET_H = 1200
W, H = 1800, 1200


def super_base(d: Drawing, subtitle_en: str, subtitle_zh: str, sheet_no: str) -> None:
    d.rect(25, 25, W - 50, H - 50, "BORDER")
    d.line(25, 1095, W - 25, 1095, "BORDER")
    d.text(60, 1150, d.title_en, d.title_zh, 24, "TEXT")
    d.text(60, 1120, subtitle_en, subtitle_zh, 12, "NOTE")
    d.text(60, 1072, "SUPER DETAIL - CONCEPT ONLY - NOT FOR CONSTRUCTION",
           "超级详细概念图 - 非施工图", 11, "NOTE")
    d.text(1745, 1150, sheet_no, sheet_no, 13, "NOTE", "end")

    x, y, w, h = 1335, 25, 440, 120
    d.rect(x, y, w, h, "BORDER")
    d.line(x, y + 75, x + w, y + 75, "BORDER")
    d.line(x + 255, y, x + 255, y + 75, "BORDER")
    d.line(x + 255, y + 38, x + w, y + 38, "BORDER")
    d.text(x + 12, y + 96, d.code, d.code, 19, "TEXT")
    d.text(x + 12, y + 48, d.title_en, d.title_zh, 13, "TEXT")
    d.text(x + 268, y + 96, "SCALE: SCHEMATIC", "比例：示意", 11, "NOTE")
    d.text(x + 268, y + 52, "REV A / 2026-12-11", "版本 A / 2026-12-11", 10, "TEXT")
    d.text(x + 268, y + 12, "NOT FOR CONSTRUCTION", "非施工图", 11, "NOTE")


def grid(d: Drawing) -> None:
    for x in range(100, W, 100):
        d.line(x, 150, x, 1060, "HIDDEN")
    for y in range(200, 1060, 100):
        d.line(50, y, 1750, y, "HIDDEN")


def inst(d: Drawing, x: float, y: float, tag: str, en: str, zh: str) -> None:
    d.circle(x, y, 16, "DIM")
    d.text(x, y + 4, tag, tag, 8, "DIM", "middle")
    d.line(x, y - 16, x, y - 30, "DIM")
    d.text(x, y - 40, en, zh, 7, "NOTE", "middle")


def motor(d: Drawing, x: float, y: float, tag: str, layer: str = "EQUIP") -> None:
    d.circle(x, y, 13, layer)
    d.text(x, y, "M", "M", 11, "TEXT", "middle")
    d.text(x, y - 26, tag, tag, 8, "TEXT", "middle")


def transformer(d: Drawing, x: float, y: float, tag: str) -> None:
    d.circle(x - 7, y, 12, "EQUIP")
    d.circle(x + 7, y, 12, "EQUIP")
    d.text(x, y - 30, tag, tag, 8, "TEXT", "middle")


def bar_chart(d: Drawing, x: float, y_top: float, w: float, row_h: float,
              labels: list[tuple[str, str]], bars: list[tuple[int, int]]) -> None:
    n = len(labels)
    d.rect(x, y_top - n * row_h, w, n * row_h, "BORDER")
    for i in range(1, n):
        yy = y_top - i * row_h
        d.line(x, yy, x + w, yy, "HIDDEN")
    d.line(x + 150, y_top - n * row_h, x + 150, y_top, "BORDER")
    for i, ((en, zh), (s, e)) in enumerate(zip(labels, bars)):
        ty = y_top - (i + 0.5) * row_h
        d.text(x + 8, ty, en, zh, 8, "TEXT")
        d.rect(x + 150 + s * 20, ty - 5, (e - s) * 20, 10, "DIM")
        hatch(d, x + 150 + s * 20, ty - 5, (e - s) * 20, 10, 3, "DIM")


def tree(d: Drawing, x: float, y: float) -> None:
    d.circle(x, y, 7, "HIDDEN")
    d.line(x - 5, y - 5, x + 5, y + 5, "HIDDEN")
    d.line(x - 5, y + 5, x + 5, y - 5, "HIDDEN")


# ================= WW-201 =================
def draw_ww201() -> Drawing:
    d = Drawing("WW-201", "WWTP SITE LAYOUT & UTILITY NETWORK", "污水厂总平面与管网综合图")
    super_base(d, "Q=1000 m3/d | site 8500 m2 | units mm", "规模 1000 m³/d | 占地 8500 m² | 单位 mm", "SHEET 1/4")
    grid(d)

    # boundary, fence, trees
    d.rect(60, 150, 1680, 900, "HIDDEN")
    for x in frange(60, 1740, 40):
        d.line(x, 150, x, 158, "EQUIP")
        d.line(x, 1042, x, 1050, "EQUIP")
    for y in frange(150, 1050, 40):
        d.line(60, y, 68, y, "EQUIP")
        d.line(1732, y, 1740, y, "EQUIP")
    for x in frange(100, 1700, 80):
        tree(d, x, 170)
        tree(d, x, 1030)

    # roads
    d.line(60, 560, 1740, 560, "EQUIP")
    d.line(60, 600, 1740, 600, "EQUIP")
    d.line(880, 150, 880, 1050, "EQUIP")
    d.line(920, 150, 920, 1050, "EQUIP")
    d.line(60, 580, 1740, 580, "CENTER")
    d.line(900, 150, 900, 1050, "CENTER")
    d.text(80, 610, "MAIN ROAD 4m", "主道路 4 m", 9, "NOTE")
    d.text(930, 170, "SERVICE ROAD 3m", "服务道路 3 m", 9, "NOTE")

    # axes
    for i, x in enumerate([80, 280, 480, 680, 880, 1080, 1280, 1480, 1680], 1):
        d.line(x, 160, x, 1040, "CENTER")
        axis_bubble(d, x, 1065, str(i))
    for j, y in enumerate([220, 380, 540, 700, 860, 1020], 1):
        d.line(70, y, 1730, y, "CENTER")
        axis_bubble(d, 48, y, chr(64 + j))

    # process units
    units = [
        (80, 820, 160, 110, "INFLUENT PUMP", "进水泵房"),
        (280, 820, 130, 110, "SCREEN", "格栅间"),
        (450, 820, 150, 110, "GRIT CHAMBER", "沉砂池"),
        (640, 780, 240, 170, "EQUALIZATION", "调节池"),
        (940, 760, 360, 200, "A2/O BASIN", "A²/O 生化池"),
        (1560, 780, 140, 150, "DISINFECTION", "消毒池"),
        (1700, 820, 40, 110, "OUTFALL", "出水口"),
    ]
    for x, y, w, h, en, zh in units:
        d.rect(x, y, w, h, "OBJECT")
        d.text(x + w / 2, y + h + 16, en, zh, 10, "TEXT", "middle")
    for x in frange(300, 405, 12):
        d.line(x, 830, x, 920, "EQUIP")
    for x in frange(665, 875, 26):
        d.circle(x, 798, 4, "EQUIP")
    for x in (1040, 1160):
        d.line(x, 770, x, 950, "HIDDEN")

    # clarifiers
    for cx, cy in [(1360, 900), (1360, 700)]:
        d.circle(cx, cy, 72, "OBJECT")
        d.circle(cx, cy, 52, "HIDDEN")
        d.circle(cx, cy, 10, "EQUIP")
        for a in range(0, 360, 30):
            r = math.radians(a)
            d.line(cx + 12 * math.cos(r), cy + 12 * math.sin(r),
                   cx + 50 * math.cos(r), cy + 50 * math.sin(r), "HIDDEN")
    d.text(1360, 990, "CLARIFIER 1&2", "二沉池 1、2", 10, "TEXT", "middle")

    # sludge train
    d.circle(1360, 420, 58, "EQUIP")
    d.circle(1360, 420, 40, "HIDDEN")
    d.text(1360, 496, "THICKENER", "污泥浓缩池", 10, "TEXT", "middle")
    for x, y, w, h, en, zh in [
        (1520, 360, 180, 110, "DEWATERING", "脱水机房"),
        (1520, 220, 180, 90, "CAKE STORAGE", "泥饼暂存间"),
        (940, 360, 180, 110, "BLOWER ROOM", "鼓风机房"),
        (1140, 360, 160, 110, "DOSING ROOM", "加药间"),
        (640, 360, 190, 110, "CONTROL ROOM", "中控室"),
        (440, 360, 160, 110, "WORKSHOP", "机修间"),
        (280, 360, 130, 110, "CHEMICAL STORE", "药剂库"),
    ]:
        d.rect(x, y, w, h, "EQUIP")
        d.text(x + w / 2, y + h + 16, en, zh, 9, "TEXT", "middle")

    # process pipes
    pipe(d, [(240, 875), (280, 875)], "DN300", "DN300")
    pipe(d, [(410, 875), (450, 875)], "DN300", "DN300")
    pipe(d, [(600, 875), (640, 875)], "DN350", "DN350")
    pipe(d, [(880, 875), (940, 875)], "DN400", "DN400")
    pipe(d, [(1300, 900), (1360, 900)], "DN400", "DN400")
    pipe(d, [(1430, 900), (1560, 900)], "DN400", "DN400")
    pipe(d, [(1700, 875), (1740, 875)], "DN400 OUT", "DN400 出水")
    pipe(d, [(1360, 828), (1360, 478)], "DN200 RAS", "DN200 回流污泥")
    pipe(d, [(1418, 420), (1520, 415)], "DN150", "DN150 污泥")
    pipe(d, [(1520, 360), (1520, 310)], "CAKE", "泥饼")
    pipe(d, [(1140, 415), (1200, 760)], "DN50", "DN50 加药")
    pipe(d, [(940, 415), (1000, 760)], "AIR", "曝气")
    for vx, vy in [(420, 875), (620, 875), (900, 875), (1320, 900), (1500, 415), (1180, 600)]:
        valve(d, vx, vy)
    for mx, my in [(660, 875), (930, 875), (1290, 900), (1560, 900), (1360, 700)]:
        d.circle(mx, my, 7, "EQUIP")

    # storm drainage and hydrants
    pipe(d, [(70, 640), (1730, 640)], "DN500 STORM", "DN500 雨水", "HIDDEN")
    for hx in frange(120, 1700, 220):
        d.circle(hx, 620, 6, "CENTER")
        d.text(hx, 638, "FH", "消火栓", 7, "NOTE", "middle")

    north_arrow(d, 1660, 990)
    scale_bar(d, 80, 200)

    table(
        d, 60, 320, [90, 190, 80, 80, 110],
        [("TAG", "位号"), ("EQUIPMENT", "设备名称"), ("QTY", "数量"), ("POWER kW", "功率 kW"), ("NOTE", "备注")],
        [
            [("P-01A/C", "P-01A/C"), ("INFLUENT PUMP", "进水泵"), ("3", "3"), ("11", "11"), ("2+1", "2用1备")],
            [("P-02A/C", "P-02A/C"), ("LIFT PUMP", "提升泵"), ("3", "3"), ("15", "15"), ("2+1", "2用1备")],
            [("B-01A/C", "B-01A/C"), ("BLOWER", "鼓风机"), ("3", "3"), ("30", "30"), ("2+1", "2用1备")],
            [("S-01", "S-01"), ("SCREEN", "格栅"), ("2", "2"), ("1.5", "1.5"), ("1+1", "1用1备")],
            [("G-01", "G-01"), ("GRIT SEPARATOR", "砂水分离器"), ("1", "1"), ("2.2", "2.2"), ("-", "-")],
            [("D-01", "D-01"), ("DOSING UNIT", "加药装置"), ("2", "2"), ("1.1", "1.1"), ("PAC/NaClO", "PAC/次氯酸钠")],
            [("DF-01", "DF-01"), ("DEWATERING", "脱水机"), ("1", "1"), ("7.5", "7.5"), ("-", "-")],
        ],
        row_h=17,
    )
    legend(d, 680, 320, [
        ("WATER", "PROCESS PIPE", "工艺水管"),
        ("NOTE", "SLUDGE PIPE", "污泥管"),
        ("HIDDEN", "STORM DRAIN", "雨水管"),
        ("CENTER", "AXIS / ROAD CL", "轴线 / 道路中心线"),
        ("EQUIP", "BUILDING", "建筑物"),
    ])
    d.text(680, 200, "Plant area 8500 m2 | Greenery ratio 18% | Earthwork ~4200 m3",
           "占地 8500 m² | 绿化率 18% | 土方约 4200 m³", 10, "NOTE")
    return d


# ================= WW-202 =================
def draw_ww202() -> Drawing:
    d = Drawing("WW-202", "PROCESS FLOW & INSTRUMENTATION DIAGRAM", "污水处理工艺与仪表流程图 P&ID")
    super_base(d, "PFD / P&ID | two parallel trains | conceptual tags",
               "工艺与仪表流程 | 两组并列系列 | 位号概念", "SHEET 2/4")
    grid(d)

    d.text(60, 1040, "MAIN WATER LINE", "主工艺水线", 13, "TEXT")

    # units along main line
    d.rect(70, 900, 130, 80, "EQUIP"); d.text(135, 995, "INFLUENT", "进水井", 10, "TEXT", "middle")
    pump(d, 250, 940, "P-01A")
    pump(d, 320, 940, "P-01B")
    d.rect(390, 900, 120, 80, "EQUIP"); d.text(450, 995, "S-01 SCREEN", "S-01 格栅", 10, "TEXT", "middle")
    for x in frange(405, 500, 14): d.line(x, 910, x, 970, "EQUIP")
    d.rect(550, 900, 140, 80, "EQUIP"); d.text(620, 995, "G-01 GRIT", "G-01 沉砂", 10, "TEXT", "middle")
    d.rect(740, 880, 200, 120, "OBJECT"); d.text(840, 1015, "TK-101 EQ", "TK-101 调节池", 10, "TEXT", "middle")
    level(d, 760, 960, "LIT-101", "液位 LIT-101")
    pump(d, 1000, 940, "P-02A")
    pump(d, 1070, 940, "P-02B")
    d.rect(1140, 880, 260, 120, "OBJECT"); d.text(1270, 1015, "R-201 A2/O", "R-201 生化池", 10, "TEXT", "middle")
    for x in (1220, 1300): d.line(x, 890, x, 990, "HIDDEN")
    for x in frange(1160, 1380, 26): d.circle(x, 900, 3, "EQUIP")
    d.circle(1510, 940, 60, "OBJECT"); d.text(1510, 1015, "CL-301", "CL-301 二沉池", 10, "TEXT", "middle")
    d.circle(1660, 940, 45, "OBJECT"); d.text(1660, 1000, "D-401", "D-401 消毒池", 10, "TEXT", "middle")
    d.arrow(1705, 940, 1750, 940, "WATER", 12)

    pipe(d, [(200, 940), (250, 940)], "DN300", "DN300")
    pipe(d, [(370, 940), (390, 940)], "DN300", "DN300")
    pipe(d, [(510, 940), (550, 940)], "DN300", "DN300")
    pipe(d, [(690, 940), (740, 940)], "DN350", "DN350")
    pipe(d, [(940, 940), (1000, 940)], "DN350", "DN350")
    pipe(d, [(1120, 940), (1140, 940)], "DN400", "DN400")
    pipe(d, [(1400, 940), (1450, 940)], "DN400", "DN400")
    pipe(d, [(1570, 940), (1615, 940)], "DN400", "DN400")
    for vx in (380, 730, 1110, 1440, 1590): valve(d, vx, 940)

    # instruments
    inst(d, 450, 1030, "FIT-101", "FLOW", "流量")
    d.line(450, 1014, 450, 950, "HIDDEN")
    inst(d, 840, 780, "LIT-201", "LEVEL", "液位")
    d.line(840, 796, 840, 880, "HIDDEN")
    inst(d, 1260, 780, "DO-201", "DO", "溶解氧")
    d.line(1260, 796, 1260, 880, "HIDDEN")
    inst(d, 1340, 780, "ORP-201", "ORP", "氧化还原")
    d.line(1340, 796, 1340, 880, "HIDDEN")
    inst(d, 1560, 780, "TSS-301", "TURBIDITY", "浊度")
    d.line(1560, 796, 1560, 900, "HIDDEN")
    inst(d, 1690, 780, "CL-401", "RESIDUAL CL", "余氯")
    d.line(1690, 796, 1690, 895, "HIDDEN")

    # chemical dosing
    d.rect(1180, 600, 160, 90, "EQUIP"); d.text(1260, 705, "PAC TANK", "PAC 药箱", 9, "TEXT", "middle")
    pump(d, 1280, 650, "P-03A")
    pipe(d, [(1340, 650), (1400, 650), (1400, 880)], "DN25 PAC", "DN25 PAC", "NOTE")
    d.rect(1400, 600, 160, 90, "EQUIP"); d.text(1480, 705, "NaClO TANK", "次氯酸钠箱", 9, "TEXT", "middle")
    pump(d, 1500, 650, "P-04A")
    pipe(d, [(1560, 650), (1660, 650), (1660, 895)], "DN25 NaClO", "DN25 NaClO", "NOTE")

    # sludge line
    pipe(d, [(1510, 880), (1510, 760)], "DN200 RAS", "DN200 回流污泥", "NOTE")
    pipe(d, [(1450, 760), (1240, 760), (1240, 880)], "DN200 RAS", "DN200 回流污泥", "NOTE")
    pipe(d, [(1510, 760), (1360, 760), (1360, 600)], "DN150 WAS", "DN150 剩余污泥", "NOTE")
    d.circle(1360, 550, 55, "EQUIP"); d.text(1360, 620, "TK-501 THICKENER", "TK-501 浓缩池", 9, "TEXT", "middle")
    pipe(d, [(1360, 495), (1360, 440)], "DN150", "DN150", "NOTE")
    d.rect(1250, 360, 220, 80, "EQUIP"); d.text(1360, 455, "DF-601 DEWATERING", "DF-601 脱水机", 9, "TEXT", "middle")
    pipe(d, [(1470, 400), (1620, 400)], "CAKE", "泥饼", "NOTE")

    # control panel and signal lines
    d.rect(760, 430, 260, 110, "BORDER")
    d.text(890, 520, "MCC / PLC PANEL", "MCC / PLC 控制柜", 11, "TEXT", "middle")
    d.text(890, 490, "AI 12 / AO 6 / DI 24 / DO 18", "AI12 / AO6 / DI24 / DO18", 9, "NOTE", "middle")
    for sx in (450, 840, 1260, 1340, 1560, 1690):
        d.line(sx, 780 if sx != 450 else 1014, 890, 540, "CENTER")

    table(
        d, 60, 330, [120, 180, 100, 100, 120],
        [("TAG", "位号"), ("DESCRIPTION", "描述"), ("RANGE", "量程"), ("SIGNAL", "信号"), ("LOCATION", "位置")],
        [
            [("FIT-101", "FIT-101"), ("INFLUENT FLOW", "进水流量"), ("0-120 m3/h", "0-120"), ("4-20mA", "4-20mA"), ("CH-01", "CH-01")],
            [("LIT-101", "LIT-101"), ("EQ LEVEL", "调节池液位"), ("0-4 m", "0-4 m"), ("4-20mA", "4-20mA"), ("TK-101", "TK-101")],
            [("DO-201", "DO-201"), ("DO", "溶解氧"), ("0-8 mg/L", "0-8"), ("4-20mA", "4-20mA"), ("R-201", "R-201")],
            [("ORP-201", "ORP-201"), ("ORP", "氧化还原电位"), ("-500~500mV", "±500mV"), ("4-20mA", "4-20mA"), ("R-201", "R-201")],
            [("TSS-301", "TSS-301"), ("TSS", "悬浮物"), ("0-200 mg/L", "0-200"), ("4-20mA", "4-20mA"), ("CL-301", "CL-301")],
            [("CL-401", "CL-401"), ("RESIDUAL CL", "余氯"), ("0-5 mg/L", "0-5"), ("4-20mA", "4-20mA"), ("D-401", "D-401")],
        ],
        row_h=18,
    )
    legend(d, 720, 330, [
        ("WATER", "PROCESS FLOW", "工艺水"),
        ("NOTE", "SLUDGE / CHEM", "污泥 / 药剂"),
        ("CENTER", "SIGNAL", "信号线"),
        ("HIDDEN", "INSTRUMENT LINK", "仪表连接"),
    ])
    return d


# ================= WW-203 =================
def draw_ww203() -> Drawing:
    d = Drawing("WW-203", "BASIN SECTIONS & REINFORCEMENT", "污水构筑物剖面与配筋图")
    super_base(d, "Structural sections A/B/C/D | reinforcement schematic",
               "结构剖面 A/B/C/D | 配筋示意", "SHEET 3/4")
    grid(d)

    # A EQ tank
    d.text(60, 1040, "SECTION A-A  EQUALIZATION", "A-A 调节池剖面", 12, "TEXT")
    d.rect(70, 760, 380, 230, "OBJECT")
    d.rect(88, 778, 344, 194, "HIDDEN")
    hatch(d, 70, 760, 380, 18, 9)
    d.line(88, 920, 432, 920, "WATER")
    level(d, 105, 920, "WL 12.50", "水位 12.50")
    for yy in frange(790, 960, 22):
        d.line(78, yy, 82, yy, "CENTER")
        d.line(438, yy, 442, yy, "CENTER")
    pump(d, 410, 810, "P-02", "提升泵")
    d.line(88, 860, 130, 860, "WATER")
    for yy in frange(800, 900, 16): d.line(130, yy, 150, yy, "EQUIP")
    d.text(260, 820, "LADDER", "爬梯", 9, "NOTE", "middle")
    d.dim_h(70, 450, 740, "3800", "池宽 3800")
    d.dim_v(50, 760, 990, "H=2300", "池深 2300")
    callout(d, 300, 920, 1, 360, 970)

    # B biological
    d.text(500, 1040, "SECTION B-B  A2/O BASIN", "B-B 生化池剖面", 12, "TEXT")
    d.rect(500, 760, 470, 230, "OBJECT")
    for x in (655, 810): d.line(x, 770, x, 980, "HIDDEN")
    d.line(518, 925, 952, 925, "WATER")
    for x in frange(520, 950, 26): d.circle(x, 782, 4, "EQUIP")
    for yy in frange(780, 970, 22):
        d.line(508, yy, 512, yy, "CENTER")
        d.line(958, yy, 962, yy, "CENTER")
    pump(d, 640, 810, "M-01", "搅拌机")
    pump(d, 800, 810, "M-02", "搅拌机")
    d.text(578, 950, "ANAEROBIC", "厌氧", 9, "NOTE", "middle")
    d.text(732, 950, "ANOXIC", "缺氧", 9, "NOTE", "middle")
    d.text(880, 950, "AEROBIC", "好氧", 9, "NOTE", "middle")
    pipe(d, [(970, 850), (1010, 850), (1010, 790), (940, 790)], "RAS", "污泥回流", "NOTE")
    d.dim_h(500, 970, 740, "4700", "池宽 4700")
    d.dim_v(1000, 760, 990, "H=2300", "水深 2300")

    # C clarifier
    d.text(1030, 1040, "SECTION C-C  CLARIFIER", "C-C 二沉池剖面", 12, "TEXT")
    d.arc(1230, 910, 165, 0, 180, "OBJECT")
    d.line(1065, 910, 1065, 800, "OBJECT")
    d.line(1395, 910, 1395, 800, "OBJECT")
    d.arc(1230, 800, 165, 180, 360, "HIDDEN")
    d.line(1065, 800, 1395, 800, "OBJECT")
    d.line(1075, 930, 1385, 930, "WATER")
    d.polyline([(1080, 860), (1230, 830), (1380, 860)], "EQUIP")
    d.polyline([(1230, 830), (1230, 790)], "EQUIP")
    d.rect(1205, 770, 50, 20, "EQUIP")
    for x in (1120, 1340): d.rect(x - 22, 938, 44, 12, "EQUIP")
    for yy in frange(810, 940, 20):
        d.line(1060, yy, 1066, yy, "CENTER")
        d.line(1394, yy, 1400, yy, "CENTER")
    d.text(1230, 1000, "SCRAPER / WEIR", "刮泥机 / 出水堰", 10, "TEXT", "middle")
    d.dim_h(1065, 1395, 750, "D=3300", "直径 3300")

    # D disinfection
    d.text(1450, 1040, "SECTION D-D  DISINFECTION", "D-D 消毒池剖面", 12, "TEXT")
    d.rect(1450, 760, 300, 230, "OBJECT")
    d.rect(1468, 778, 264, 194, "HIDDEN")
    for x in (1540, 1630): d.line(x, 778, x, 960, "HIDDEN")
    d.line(1468, 920, 1732, 920, "WATER")
    d.text(1590, 840, "CONTACT TANK", "接触池", 9, "NOTE", "middle")
    pipe(d, [(1730, 900), (1760, 900), (1760, 820)], "NaClO", "次氯酸钠", "NOTE")

    table(
        d, 60, 700, [100, 110, 90, 90, 110, 120],
        [("BAR", "钢筋"), ("DIA", "直径"), ("SPACE", "间距"), ("QTY", "数量"), ("MEMBER", "构件"), ("NOTE", "备注")],
        [
            [("N1", "N1"), ("D25", "D25"), ("150", "150"), ("96", "96"), ("EQ WALL", "调节池壁"), ("T&B", "双向")],
            [("N2", "N2"), ("D22", "D22"), ("150", "150"), ("88", "88"), ("EQ SLAB", "调节池底板"), ("T&B", "双向")],
            [("N3", "N3"), ("D20", "D20"), ("200", "200"), ("120", "120"), ("A2/O WALL", "生化池壁"), ("-", "-")],
            [("N4", "N4"), ("D18", "D18"), ("200", "200"), ("150", "150"), ("A2/O SLAB", "生化池底"), ("-", "-")],
            [("N5", "N5"), ("D16", "D16"), ("150", "150"), ("80", "80"), ("CLARIFIER", "二沉池"), ("RING", "环向")],
            [("S1", "S1"), ("D12", "D12"), ("100", "100"), ("420", "420"), ("ALL", "通用"), ("STIRRUP", "箍筋")],
        ],
        row_h=18,
    )
    d.text(60, 560, "General notes: 1) Cover 35mm; 2) Waterstop at construction joints; 3) Rebar schematic only.",
           "总说明：1) 保护层 35 mm；2) 施工缝设止水带；3) 配筋仅示意。", 10, "NOTE")
    return d


# ================= WW-204 =================
def draw_ww204() -> Drawing:
    d = Drawing("WW-204", "ELECTRICAL INSTRUMENT & QUANTITIES", "污水厂电气仪表与工程数量表")
    super_base(d, "MCC / cable / instrument index / BOQ | conceptual",
               "MCC / 电缆 / 仪表索引 / 工程量 | 概念", "SHEET 4/4")
    grid(d)

    # electrical room layout
    d.text(60, 1040, "MCC ROOM LAYOUT", "MCC 配电间布置", 12, "TEXT")
    d.rect(70, 800, 520, 200, "OBJECT")
    d.rect(90, 820, 120, 160, "EQUIP"); d.text(150, 995, "MCC-1", "MCC-1", 9, "TEXT", "middle")
    d.rect(230, 820, 120, 160, "EQUIP"); d.text(290, 995, "MCC-2", "MCC-2", 9, "TEXT", "middle")
    d.rect(370, 820, 120, 160, "EQUIP"); d.text(430, 995, "PLC", "PLC 柜", 9, "TEXT", "middle")
    d.rect(510, 820, 60, 160, "EQUIP"); d.text(540, 995, "UPS", "UPS", 9, "TEXT", "middle")
    for x in frange(110, 560, 30): d.line(x, 890, x + 20, 910, "CENTER")
    d.text(330, 780, "CABLE TRENCH 400x300", "电缆沟 400×300", 9, "NOTE", "middle")

    # single line diagram
    d.text(650, 1040, "SINGLE LINE DIAGRAM", "电气单线图", 12, "TEXT")
    transformer(d, 720, 950, "TR-1 400kVA")
    d.line(720, 938, 720, 900, "EQUIP")
    d.rect(670, 860, 100, 40, "EQUIP"); d.text(720, 880, "MCC-1", "MCC-1", 9, "TEXT", "middle")
    for i, (mx, tag) in enumerate([(640, "P-01A"), (700, "P-01B"), (760, "P-02A"), (820, "P-02B")]):
        d.line(720, 860, mx, 820, "EQUIP")
        motor(d, mx, 800, tag)
    d.rect(900, 860, 100, 40, "EQUIP"); d.text(950, 880, "MCC-2", "MCC-2", 9, "TEXT", "middle")
    d.line(770, 880, 900, 880, "EQUIP")
    for i, (mx, tag) in enumerate([(920, "B-01A"), (980, "B-01B"), (1040, "DF-01")]):
        d.line(950, 860, mx, 820, "EQUIP")
        motor(d, mx, 800, tag)
    transformer(d, 1180, 950, "TR-2 250kVA")
    d.line(1180, 938, 1180, 900, "EQUIP")
    d.rect(1130, 860, 100, 40, "EQUIP"); d.text(1180, 880, "PLC/UPS", "PLC/UPS", 9, "TEXT", "middle")
    for mx in (1130, 1180, 1230):
        d.line(1180, 860, mx, 820, "CENTER")
        inst(d, mx, 790, "I/O", "FIELD", "现场仪表")

    # cable trays
    d.text(60, 740, "CABLE TRAY ROUTE", "电缆桥架路由", 12, "TEXT")
    for i, off in enumerate((0, 12, 24)):
        d.polyline([(80, 700 - off), (500, 700 - off), (700, 640 - off), (1200, 640 - off), (1500, 560 - off)], "EQUIP")
    for x in frange(120, 1480, 90):
        d.line(x, 730 - (x - 80) * 0.08, x, 620 - (x - 80) * 0.08, "HIDDEN")
    d.text(800, 680, "600x100 TRAY", "600×100 桥架", 9, "NOTE")

    table(
        d, 60, 540, [110, 150, 110, 110, 100, 100],
        [("CABLE", "电缆编号"), ("FROM-TO", "起点-终点"), ("TYPE", "型号"), ("LENGTH m", "长度 m"), ("SIZE", "规格"), ("NOTE", "备注")],
        [
            [("C-01", "C-01"), ("TR-1-MCC1", "TR-1-MCC1"), ("YJV", "YJV"), ("35", "35"), ("3x95+1x50", "3×95+1×50"), ("-", "-")],
            [("C-02", "C-02"), ("MCC1-P01A", "MCC1-P01A"), ("YJV", "YJV"), ("42", "42"), ("3x16+1x10", "3×16+1×10"), ("VFD", "变频")],
            [("C-03", "C-03"), ("MCC2-B01A", "MCC2-B01A"), ("YJV", "YJV"), ("55", "55"), ("3x35+1x16", "3×35+1×16"), ("VFD", "变频")],
            [("C-04", "C-04"), ("PLC-FIT101", "PLC-FIT101"), ("KVVP", "KVVP"), ("80", "80"), ("4x1.5", "4×1.5"), ("AI", "AI")],
            [("C-05", "C-05"), ("PLC-DO201", "PLC-DO201"), ("KVVP", "KVVP"), ("65", "65"), ("4x1.5", "4×1.5"), ("AI", "AI")],
            [("C-06", "C-06"), ("UPS-PLC", "UPS-PLC"), ("YJV", "YJV"), ("12", "12"), ("3x6", "3×6"), ("-", "-")],
        ],
        row_h=18,
    )
    table(
        d, 720, 540, [120, 160, 90, 90, 90],
        [("ITEM", "项目"), ("SPEC", "规格"), ("QTY", "数量"), ("UNIT", "单位"), ("NOTE", "备注")],
        [
            [("EXCAVATION", "土方开挖"), ("-", "-"), ("4200", "4200"), ("m3", "m³"), ("-", "-")],
            [("CONCRETE", "混凝土"), ("C30 P8", "C30 P8"), ("860", "860"), ("m3", "m³"), ("-", "-")],
            [("REBAR", "钢筋"), ("HPB/HRB", "HPB/HRB"), ("96", "96"), ("t", "t"), ("-", "-")],
            [("PIPE DN400", "管道 DN400"), ("HDPE", "HDPE"), ("320", "320"), ("m", "m"), ("-", "-")],
            [("PIPE DN200", "管道 DN200"), ("HDPE", "HDPE"), ("180", "180"), ("m", "m"), ("-", "-")],
            [("CABLE", "电缆"), ("YJV/KVVP", "YJV/KVVP"), ("2600", "2600"), ("m", "m"), ("-", "-")],
        ],
        row_h=18,
    )
    d.text(60, 400, "Instrument I/O summary: AI 12, AO 6, DI 24, DO 18, Total 60 points.",
           "仪表 I/O 汇总：AI 12、AO 6、DI 24、DO 18，共 60 点。", 10, "NOTE")
    return d


# ================= BR-201 =================
def draw_br201() -> Drawing:
    d = Drawing("BR-201", "BRIDGE SITE & GENERAL ARRANGEMENT", "桥位与桥梁总体布置图")
    super_base(d, "4x30m PC box girder | L=120m | B=12m",
               "4×30 m PC 箱梁 | 桥长 120 m | 桥宽 12 m", "SHEET 1/4")
    grid(d)

    # site plan with contours
    d.text(60, 1040, "BRIDGE SITE PLAN", "桥位平面图", 13, "TEXT")
    for i, off in enumerate((0, 40, 80, 120, 160, 200)):
        pts = [(60 + j * 60, 930 - off + 20 * math.sin(j * 0.45 + i * 0.3)) for j in range(29)]
        d.polyline(pts, "HIDDEN")
    d.polyline([(60, 780), (300, 770), (600, 760), (900, 750), (1200, 740), (1740, 730)], "WATER")
    d.polyline([(60, 700), (300, 690), (600, 680), (900, 670), (1200, 660), (1740, 650)], "WATER")
    d.text(80, 790, "RIVER", "河流", 10, "WATER")
    d.polyline([(70, 900), (260, 900), (400, 870), (620, 850), (900, 848), (1200, 860), (1500, 900), (1740, 900)], "CENTER")
    for x in (450, 750, 1050, 1350):
        d.rect(x - 25, 835, 50, 30, "OBJECT")
    d.rect(390, 855, 60, 40, "EQUIP")
    d.rect(1410, 855, 60, 40, "EQUIP")
    north_arrow(d, 1660, 1000)
    scale_bar(d, 80, 700)
    for bx in (250, 600, 950, 1300):
        d.line(bx, 930, bx, 790, "CENTER")
        for yy in frange(800, 920, 14): d.circle(bx, yy, 3, "CENTER")
        d.text(bx + 8, 940, f"BH-{bx//100}", f"钻孔 BH-{bx//100}", 8, "NOTE")

    # elevation
    d.text(60, 650, "BRIDGE ELEVATION", "桥梁立面图", 13, "TEXT")
    d.polyline([(40, 500), (160, 570), (160, 600), (40, 600)], "OBJECT", True)
    d.polyline([(1640, 600), (1640, 570), (1760, 500), (1760, 600)], "OBJECT", True)
    d.rect(160, 400, 55, 200, "EQUIP")
    d.rect(1585, 400, 55, 200, "EQUIP")
    d.line(160, 600, 1640, 600, "OBJECT")
    d.line(160, 548, 1640, 548, "OBJECT")
    d.line(160, 600, 160, 548, "OBJECT")
    d.line(1640, 600, 1640, 548, "OBJECT")
    for x in frange(170, 1640, 35): d.line(x, 600, x, 618, "EQUIP")
    d.line(160, 618, 1640, 618, "EQUIP")
    for pi, px in enumerate((470, 780, 1090, 1400), 1):
        d.rect(px - 25, 400, 50, 148, "EQUIP")
        d.rect(px - 60, 365, 120, 35, "OBJECT")
        for dx in (-40, 0, 40): d.line(px + dx, 365, px + dx, 280, "OBJECT")
        d.circle(px, 560, 6, "CENTER")
        d.text(px, 640, f"P{pi}", f"墩 P{pi}", 10, "TEXT", "middle")
    d.line(40, 450, 1760, 450, "WATER")
    d.line(40, 420, 1760, 420, "HIDDEN")
    d.text(60, 465, "WL +2.40", "设计水位 +2.40", 9, "WATER")
    d.text(60, 430, "SCOUR +1.80", "冲刷线 +1.80", 9, "NOTE")
    d.dim_h(215, 470, 660, "30000", "跨径 30000")
    d.dim_h(470, 780, 660, "30000", "跨径 30000")
    d.dim_h(780, 1090, 660, "30000", "跨径 30000")
    d.dim_h(1090, 1400, 660, "30000", "跨径 30000")
    d.dim_h(1400, 1585, 660, "30000", "跨径 30000")
    d.dim_h(160, 1640, 700, "TOTAL 120000", "桥长 120000")
    level(d, 190, 618, "DECK +8.60", "桥面 +8.60")

    # geotechnical strip
    d.text(60, 360, "GEOTECHNICAL PROFILE", "地质剖面", 11, "TEXT")
    d.rect(60, 200, 1500, 120, "HIDDEN")
    for yy, en, zh, step in [(300, "SILT", "粉质黏土", 8), (270, "SAND", "砂层", 6), (240, "CLAY", "黏土", 10), (210, "WEATHERED ROCK", "强风化岩", 12)]:
        d.line(60, yy, 1560, yy, "HIDDEN")
        for x in frange(70, 1550, step * 4): d.line(x, yy - 8, x + step, yy, "HIDDEN")
        d.text(80, yy - 12, en, zh, 8, "NOTE")

    table(
        d, 1100, 370, [130, 120, 100, 100],
        [("ITEM", "项目"), ("SPEC", "规格"), ("QTY", "数量"), ("UNIT", "单位")],
        [
            [("GIRDER", "主梁"), ("4x30m BOX", "4×30 m 箱梁"), ("120", "120"), ("m", "m")],
            [("PIER", "桥墩"), ("DOUBLE COLUMN", "双柱墩"), ("4", "4"), ("group", "组")],
            [("PILE", "桩基"), ("D1.2m", "D1.2 m"), ("60", "60"), ("pcs", "根")],
            [("BEARING", "支座"), ("POT", "盆式支座"), ("20", "20"), ("pcs", "个")],
            [("JOINT", "伸缩缝"), ("E80", "E80"), ("5", "5"), ("set", "道")],
        ],
        row_h=17,
    )
    return d


# ================= BR-202 =================
def draw_br202() -> Drawing:
    d = Drawing("BR-202", "SUPERSTRUCTURE REINFORCEMENT & TENDONS", "桥梁上部结构配筋与预应力图")
    super_base(d, "Box girder reinforcement, tendon profile, diaphragms",
               "箱梁配筋、钢束线形与横隔板", "SHEET 2/4")
    grid(d)

    # longitudinal section
    d.text(60, 1040, "LONGITUDINAL SECTION", "主梁纵断面", 12, "TEXT")
    d.rect(60, 900, 1500, 100, "OBJECT")
    for x in (435, 810, 1185): d.line(x, 900, x, 1000, "HIDDEN")
    for x in (160, 1460): d.rect(x - 20, 890, 40, 120, "EQUIP")
    for i, px in enumerate((435, 810, 1185), 1):
        d.rect(px - 20, 880, 40, 120, "EQUIP")
        d.text(px, 1015, f"P{i}", f"墩 P{i}", 9, "TEXT", "middle")
    # tendon profiles
    for k in range(4):
        pts = []
        for j in range(0, 76):
            x = 60 + j * 20
            y = 940 + 28 * math.sin(j * 0.16 + k * 0.7) + k * 5
            pts.append((x, min(990, max(910, y))))
        d.polyline(pts, "CENTER")
    for x in frange(100, 1500, 50): d.line(x, 900, x + 12, 1000, "HIDDEN")
    d.dim_h(60, 1560, 870, "L=120000", "梁长 120000")
    d.text(60, 1030, "TENDON T1-T4", "钢束 T1-T4", 9, "NOTE")

    # cross section with reinforcement
    d.text(60, 830, "BOX GIRDER CROSS SECTION", "箱梁横断面", 12, "TEXT")
    outer = [(80, 560), (130, 560), (160, 420), (540, 420), (570, 560), (620, 560),
             (620, 600), (80, 600)]
    inner = [(190, 540), (215, 455), (485, 455), (510, 540)]
    d.polyline(outer, "OBJECT", True)
    d.polyline(inner, "HIDDEN", True)
    hatch(d, 80, 560, 540, 40, 8, "HIDDEN")
    # rebar layers
    for off in (8, 16, 24):
        d.polyline([(88 + off, 592 - off), (612 - off, 592 - off)], "CENTER")
        d.polyline([(168 + off, 428 + off), (532 - off, 428 + off)], "CENTER")
    for x in frange(100, 610, 18):
        d.line(x, 592, x + 12, 560, "CENTER")
        d.line(x, 600, x + 12, 568, "CENTER")
    # tendon ducts
    for x in frange(150, 560, 55): d.circle(x, 580, 6, "EQUIP")
    d.text(350, 625, "DECK 2% CROSS SLOPE", "桥面 2% 横坡", 9, "TEXT", "middle")
    d.text(350, 490, "SINGLE CELL BOX", "单箱单室", 9, "HIDDEN", "middle")
    d.dim_v(55, 420, 600, "H=1800", "梁高 1800")
    d.dim_h(80, 620, 395, "B=12000", "桥宽 12000")
    callout(d, 350, 592, 1, 420, 660)
    callout(d, 570, 500, 2, 650, 550)

    # diaphragm detail
    d.text(700, 830, "DIAPHRAGM AT PIER", "墩顶横隔板", 12, "TEXT")
    d.rect(720, 560, 360, 200, "OBJECT")
    d.rect(740, 580, 320, 160, "HIDDEN")
    for yy in frange(590, 730, 18): d.line(745, yy, 835, yy, "CENTER")
    for yy in frange(590, 730, 18): d.line(965, yy, 1055, yy, "CENTER")
    d.rect(880, 580, 40, 160, "EQUIP")
    d.text(900, 780, "SOLID DIAPHRAGM", "实体横隔板", 9, "TEXT", "middle")

    table(
        d, 700, 520, [120, 100, 100, 100, 120],
        [("TENDON", "钢束"), ("STRANDS", "钢绞线束"), ("LENGTH m", "长度 m"), ("FORCE kN", "张拉力 kN"), ("NOTE", "备注")],
        [
            [("T1", "T1"), ("19", "19"), ("78", "78"), ("3710", "3710"), ("LONG", "通长")],
            [("T2", "T2"), ("15", "15"), ("62", "62"), ("2930", "2930"), ("LONG", "通长")],
            [("T3", "T3"), ("12", "12"), ("45", "45"), ("2340", "2340"), ("SUPPORT", "支点")],
            [("T4", "T4"), ("9", "9"), ("32", "32"), ("1760", "1760"), ("SUPPORT", "支点")],
        ],
        row_h=18,
    )
    table(
        d, 60, 360, [110, 110, 100, 100, 120],
        [("BAR", "钢筋"), ("DIA", "直径"), ("SPACE", "间距"), ("QTY", "数量"), ("LOCATION", "位置")],
        [
            [("N1", "N1"), ("D25", "D25"), ("150", "150"), ("180", "180"), ("TOP", "顶板")],
            [("N2", "N2"), ("D22", "D22"), ("150", "150"), ("160", "160"), ("BOTTOM", "底板")],
            [("N3", "N3"), ("D20", "D20"), ("200", "200"), ("120", "120"), ("WEB", "腹板")],
            [("S1", "S1"), ("D12", "D12"), ("100", "100"), ("420", "420"), ("STIRRUP", "箍筋")],
        ],
        row_h=18,
    )
    return d


# ================= BR-203 =================
def draw_br203() -> Drawing:
    d = Drawing("BR-203", "SUBSTRUCTURE FOUNDATION & BEARINGS", "桥梁下部结构基础与支座图")
    super_base(d, "Pier, abutment, pile cap, bearing, joint, scour protection",
               "桥墩、桥台、承台、支座、伸缩缝、防冲刷", "SHEET 3/4")
    grid(d)

    # pier elevation
    d.text(60, 1040, "PIER ELEVATION & SECTION", "桥墩立面与剖面", 12, "TEXT")
    d.rect(120, 620, 100, 300, "EQUIP")
    d.rect(80, 570, 180, 50, "OBJECT")
    for dx in (35, 90, 145): d.line(80 + dx, 570, 80 + dx, 420, "OBJECT")
    d.rect(250, 620, 100, 300, "HIDDEN")
    hatch(d, 250, 620, 100, 300, 14, "HIDDEN")
    for yy in frange(640, 900, 20):
        d.line(115, yy, 125, yy, "CENTER")
        d.line(225, yy, 235, yy, "CENTER")
    d.text(170, 950, "PIER P2", "桥墩 P2", 10, "TEXT", "middle")
    d.dim_h(80, 260, 550, "4000", "承台宽 4000")
    d.dim_v(60, 420, 920, "H=5000", "墩高 5000")

    # pile layout
    d.text(450, 1040, "PILE CAP LAYOUT", "承台桩位平面", 12, "TEXT")
    d.rect(500, 760, 260, 180, "OBJECT")
    for px in (540, 630, 720):
        for py in (800, 900):
            d.circle(px, py, 14, "EQUIP")
            d.circle(px, py, 8, "HIDDEN")
    d.text(630, 730, "6 x D1.2m PILES", "6×D1.2 m 桩", 9, "TEXT", "middle")
    d.dim_h(500, 760, 745, "4000", "承台 4000")

    # abutment
    d.text(820, 1040, "ABUTMENT SECTION", "桥台构造", 12, "TEXT")
    d.polyline([(850, 620), (900, 900), (950, 900), (950, 620)], "OBJECT", True)
    d.polyline([(950, 900), (1030, 860), (1080, 860), (1080, 620)], "HIDDEN", True)
    for yy in frange(650, 890, 18): d.line(880, yy, 940, yy, "HIDDEN")
    d.text(960, 930, "WING WALL", "耳墙", 9, "NOTE")
    d.text(890, 660, "BACKFILL", "台背填土", 9, "NOTE")

    # bearing detail
    d.text(1150, 1040, "POT BEARING", "盆式支座", 12, "TEXT")
    d.rect(1180, 820, 180, 24, "OBJECT")
    d.circle(1270, 805, 24, "EQUIP")
    d.circle(1270, 805, 12, "HIDDEN")
    d.rect(1180, 770, 180, 24, "OBJECT")
    for x in (1190, 1350):
        d.line(x, 844, x, 866, "EQUIP")
        d.line(x, 770, x, 746, "EQUIP")
    d.text(1270, 880, "GPZ(II) 3.5MN", "GPZ(II) 3.5 MN", 9, "TEXT", "middle")
    d.dim_v(1390, 770, 844, "H=740", "支座高 740")

    # expansion joint
    d.text(1150, 700, "EXPANSION JOINT E80", "伸缩缝 E80", 12, "TEXT")
    d.rect(1180, 600, 150, 40, "OBJECT")
    d.rect(1340, 600, 150, 40, "OBJECT")
    for x in frange(1325, 1340, 3): d.line(x, 600, x - 12, 640, "DIM")
    d.text(1340, 660, "E=80mm", "伸缩量 80 mm", 9, "NOTE", "middle")

    # scour protection
    d.text(60, 520, "SCOUR PROTECTION", "冲刷防护", 12, "TEXT")
    d.rect(80, 300, 400, 160, "HIDDEN")
    for x in frange(90, 470, 18):
        for y in frange(310, 450, 18):
            d.circle(x + (y % 36) / 3, y, 4, "NOTE")
    d.text(280, 475, "RIPRAP D=300-500", "抛石 D=300~500", 9, "NOTE", "middle")

    table(
        d, 560, 520, [130, 130, 100, 100, 100],
        [("ITEM", "项目"), ("SPEC", "规格"), ("QTY", "数量"), ("UNIT", "单位"), ("NOTE", "备注")],
        [
            [("PIER COLUMN", "墩柱"), ("1.5x1.5m", "1.5×1.5 m"), ("8", "8"), ("pcs", "根"), ("-", "-")],
            [("PILE CAP", "承台"), ("6.0x4.0x2.0", "6×4×2 m"), ("4", "4"), ("pcs", "个"), ("-", "-")],
            [("BORED PILE", "钻孔桩"), ("D1.2m", "D1.2 m"), ("60", "60"), ("pcs", "根"), ("-", "-")],
            [("BEARING", "支座"), ("GPZ 3.5MN", "GPZ 3.5 MN"), ("20", "20"), ("pcs", "个"), ("-", "-")],
            [("RIPRAP", "抛石"), ("D300-500", "D300~500"), ("480", "480"), ("m3", "m³"), ("-", "-")],
        ],
        row_h=18,
    )
    return d


# ================= BR-204 =================
def draw_br204() -> Drawing:
    d = Drawing("BR-204", "CONSTRUCTION SEQUENCE & TEMPORARY WORKS", "桥梁施工步骤与临时工程图")
    super_base(d, "8-step sequence | falsework | schedule | site layout",
               "8 步施工流程 | 支架 | 进度计划 | 场地布置", "SHEET 4/4")
    grid(d)

    d.text(60, 1040, "CONSTRUCTION SEQUENCE", "施工步骤", 12, "TEXT")
    steps = [
        ("1 SITE CLEAR", "场地清理"), ("2 PILE", "桩基施工"), ("3 CAP", "承台施工"),
        ("4 PIER", "墩柱施工"), ("5 FALSEWORK", "支架搭设"), ("6 CAST", "现浇箱梁"),
        ("7 STRESS", "预应力张拉"), ("8 DECK", "桥面系"),
    ]
    for i, ((en, zh), (sx, sy)) in enumerate(zip(steps, [(60, 900), (280, 900), (500, 900), (720, 900),
                                                          (940, 900), (1160, 900), (1380, 900), (60, 680)])):
        d.rect(sx, sy, 190, 140, "BORDER")
        d.text(sx + 95, sy + 120, f"STEP {i+1}", f"步骤 {i+1}", 10, "TEXT", "middle")
        if i == 0:
            d.rect(sx + 30, sy + 40, 130, 50, "HIDDEN")
        elif i == 1:
            for x in frange(sx + 40, sx + 160, 25): d.line(x, sy + 30, x, sy + 90, "OBJECT")
        elif i == 2:
            d.rect(sx + 30, sy + 30, 130, 60, "OBJECT")
        elif i == 3:
            d.rect(sx + 75, sy + 20, 40, 90, "EQUIP")
        elif i == 4:
            for x in frange(sx + 25, sx + 170, 20): d.line(x, sy + 20, x, sy + 95, "EQUIP")
            d.line(sx + 20, sy + 95, sx + 175, sy + 95, "EQUIP")
        elif i == 5:
            d.rect(sx + 20, sy + 80, 150, 22, "OBJECT")
            hatch(d, sx + 20, sy + 80, 150, 22, 5, "HIDDEN")
        elif i == 6:
            for x in frange(sx + 30, sx + 160, 20): d.circle(x, sy + 80, 5, "CENTER")
        else:
            d.rect(sx + 20, sy + 75, 150, 12, "OBJECT")
            for x in frange(sx + 30, sx + 165, 15): d.line(x, sy + 87, x, sy + 95, "EQUIP")
        d.text(sx + 95, sy + 20, en, zh, 8, "NOTE", "middle")

    # schedule
    d.text(60, 620, "CONSTRUCTION SCHEDULE (MONTHS)", "施工进度计划（月）", 12, "TEXT")
    bar_chart(
        d, 60, 580, 1200, 20,
        [(f"TASK {i+1}", f"任务 {i+1}") for i in range(8)],
        [(0, 2), (1, 4), (3, 5), (5, 7), (7, 9), (9, 12), (12, 14), (14, 16)],
    )
    for m in range(17):
        d.line(210 + m * 20, 580, 210 + m * 20, 420, "HIDDEN")
        d.text(210 + m * 20, 410, str(m), str(m), 7, "TEXT", "middle")

    # temporary site layout
    d.text(1320, 620, "TEMPORARY SITE", "临时场地", 12, "TEXT")
    d.rect(1320, 300, 420, 280, "HIDDEN")
    for x, y, w, h, en, zh in [
        (1340, 500, 120, 60, "OFFICE", "项目部"),
        (1480, 500, 120, 60, "LAB", "试验室"),
        (1340, 400, 160, 70, "BATCHING", "拌和站"),
        (1520, 400, 120, 70, "STOCKYARD", "堆料场"),
        (1340, 320, 300, 50, "ACCESS ROAD", "施工便道"),
    ]:
        d.rect(x, y, w, h, "EQUIP")
        d.text(x + w / 2, y + h / 2, en, zh, 8, "TEXT", "middle")
    d.circle(1650, 520, 18, "EQUIP")
    d.text(1650, 550, "CRANE", "塔吊", 8, "NOTE", "middle")

    d.text(60, 360, "Temporary works: 2 falsework spans, 1 batching plant, 2 cranes, 1 access road.",
           "临时工程：2 跨支架、1 座拌和站、2 台吊车、1 条施工便道。", 10, "NOTE")
    return d


# ================= TN-201 =================
def draw_tn201() -> Drawing:
    d = Drawing("TN-201", "TUNNEL GEOLOGICAL PROFILE & SUPPORT", "隧道地质纵断面与支护体系图")
    super_base(d, "L=1200m | i=2% | III/IV rock | fault F1 | groundwater",
               "洞长 1200 m | 纵坡 2% | III/IV 级围岩 | 断层 F1 | 地下水", "SHEET 1/4")
    grid(d)

    d.text(60, 1040, "GEOLOGICAL LONGITUDINAL PROFILE", "地质纵断面图", 13, "TEXT")
    ground = [(60, 920), (220, 910), (420, 895), (640, 880), (860, 865), (1080, 850), (1300, 835), (1740, 820)]
    d.polyline(ground, "HIDDEN")
    d.polyline([(80, 800), (1720, 720)], "CENTER")
    d.polyline([(80, 830), (1720, 750)], "OBJECT")
    d.polyline([(80, 770), (1720, 690)], "OBJECT")
    d.polyline([(60, 885), (300, 875), (600, 860), (900, 845), (1200, 830), (1740, 815)], "WATER")

    # rock bands
    bands = [(100, 420, "III", "III 级"), (420, 760, "IV", "IV 级"),
             (760, 1080, "III", "III 级"), (1080, 1320, "IV", "IV 级"), (1320, 1700, "III", "III 级")]
    for i, (x1, x2, en, zh) in enumerate(bands):
        d.rect(x1, 700, x2 - x1, 180, "HIDDEN")
        for x in frange(x1 + 10, x2, 12 + i * 3):
            d.line(x, 710, x + 6, 720, "HIDDEN")
        d.text((x1 + x2) / 2, 890, f"ROCK {en}", f"围岩 {zh}", 10, "NOTE", "middle")

    # fault
    d.polyline([(860, 875), (885, 740), (910, 870)], "CENTER")
    d.text(890, 900, "FAULT F1", "断层 F1", 9, "CENTER", "middle")

    # boreholes with logs
    for bx in (220, 520, 820, 1120, 1420):
        d.line(bx, 920, bx, 680, "CENTER")
        for yy in frange(690, 910, 12):
            d.circle(bx, yy, 3, "CENTER")
        d.text(bx + 8, 930, f"BH-{bx//100}", f"钻孔 BH-{bx//100}", 8, "NOTE")
        for yy, en, zh in [(760, "SAND", "砂"), (810, "CLAY", "黏土"), (860, "ROCK", "岩")]:
            d.line(bx + 12, yy, bx + 55, yy, "HIDDEN")
            d.text(bx + 60, yy, en, zh, 7, "NOTE")

    # portals / shaft
    for x, y in [(80, 800), (1720, 720)]:
        d.arc(x, y, 48, 0, 180, "OBJECT")
        d.line(x - 48, y, x - 48, y - 70, "OBJECT")
        d.line(x + 48, y, x + 48, y - 70, "OBJECT")
        d.text(x, y + 70, "PORTAL", "洞口", 9, "TEXT", "middle")
    d.rect(900, 920, 50, 35, "EQUIP")
    d.text(925, 965, "SHAFT 1", "风井 1", 9, "TEXT", "middle")

    # support classes
    for i, (x1, x2, en, zh) in enumerate(bands):
        cls = "II" if en == "III" else "III"
        d.rect(x1 + 10, 640, x2 - x1 - 20, 30, "DIM")
        d.text((x1 + x2) / 2, 655, f"SUPPORT {cls}", f"支护 {cls} 级", 8, "DIM", "middle")
    # monitoring sections
    for mx in (300, 650, 1000, 1350):
        d.line(mx, 830, mx, 640, "CENTER")
        d.circle(mx, 620, 10, "DIM")
        d.text(mx, 600, "MON", "监测", 7, "NOTE", "middle")

    d.dim_h(80, 1720, 990, "L = 1200000", "洞长 1200000")
    d.text(900, 1015, "i = 2%", "纵坡 i=2%", 10, "NOTE", "middle")
    level(d, 120, 830, "PORTAL +52.0", "洞口 +52.0")
    level(d, 1680, 750, "EXIT +28.0", "出口 +28.0")

    table(
        d, 60, 580, [110, 120, 120, 110, 130],
        [("ROCK", "围岩"), ("BOLT", "锚杆"), ("SHOTCRETE", "喷砼"), ("LINING", "二衬"), ("SPACE", "间距")],
        [
            [("III", "III"), ("L=3.5m D22", "L=3.5 m D22"), ("15cm", "15 cm"), ("35cm", "35 cm"), ("1.2m", "1.2 m")],
            [("IV", "IV"), ("L=4.0m D25", "L=4.0 m D25"), ("20cm", "20 cm"), ("40cm", "40 cm"), ("0.8m", "0.8 m")],
            [("FAULT", "断层"), ("PIPE ROOF", "管棚"), ("25cm", "25 cm"), ("45cm", "45 cm"), ("0.6m", "0.6 m")],
            [("PORTAL", "洞口"), ("L=6.0m", "L=6.0 m"), ("25cm", "25 cm"), ("50cm", "50 cm"), ("0.6m", "0.6 m")],
        ],
        row_h=19,
    )
    legend(d, 800, 580, [
        ("OBJECT", "LINING", "衬砌轮廓"),
        ("WATER", "GROUNDWATER", "地下水"),
        ("CENTER", "AXIS / FAULT", "轴线 / 断层"),
        ("HIDDEN", "GROUND", "地层"),
        ("DIM", "SUPPORT ZONE", "支护分区"),
    ])
    return d


# ================= TN-202 =================
def draw_tn202() -> Drawing:
    d = Drawing("TN-202", "TUNNEL LINING REINFORCEMENT DETAIL", "隧道衬砌配筋与横断面详图")
    super_base(d, "Primary / secondary lining, waterproof, drainage, utilities",
               "初期支护 / 二衬 / 防水 / 排水 / 洞内设施", "SHEET 2/4")
    grid(d)

    d.text(60, 1040, "TUNNEL CROSS SECTION", "隧道横断面", 13, "TEXT")
    cx, cy = 520, 760
    d.arc(cx, cy, 250, 0, 180, "HIDDEN")          # excavation
    d.arc(cx, cy, 232, 0, 180, "OBJECT")          # primary
    d.arc(cx, cy, 215, 0, 180, "CENTER")          # waterproof
    d.arc(cx, cy, 200, 0, 180, "OBJECT")          # secondary
    for x1, x2, layer in [(270, 270, "HIDDEN"), (288, 288, "OBJECT"), (305, 305, "CENTER"), (320, 320, "OBJECT")]:
        d.line(x1, cy, x1, 620, layer)
        d.line(2 * cx - x1, cy, 2 * cx - x1, 620, layer)
    d.line(270, 620, 350, 620, "HIDDEN")
    d.line(770, 620, 690, 620, "HIDDEN")
    d.arc(cx, 620, 170, 180, 360, "HIDDEN")
    d.arc(cx, 620, 152, 180, 360, "OBJECT")
    d.arc(cx, 620, 138, 180, 360, "CENTER")
    d.arc(cx, 620, 122, 180, 360, "OBJECT")

    # reinforcement grids
    for r in (206, 210, 214):
        d.arc(cx, cy, r, 5, 175, "CENTER")
    for a in range(10, 171, 10):
        rad = math.radians(a)
        d.line(cx + 202 * math.cos(rad), cy + 202 * math.sin(rad),
               cx + 216 * math.cos(rad), cy + 216 * math.sin(rad), "CENTER")

    # pavement and drains
    d.rect(350, 620, 340, 16, "OBJECT")
    d.rect(350, 604, 340, 16, "HIDDEN")
    d.rect(280, 620, 40, 28, "WATER")
    d.rect(720, 620, 40, 28, "WATER")
    d.rect(330, 650, 26, 18, "EQUIP")
    d.rect(684, 650, 26, 18, "EQUIP")
    d.rect(508, 560, 24, 30, "WATER")
    d.text(300, 665, "SIDE DITCH", "侧沟", 8, "WATER", "middle")
    d.text(740, 665, "CABLE", "电缆沟", 8, "NOTE", "middle")

    # utilities
    d.circle(cx, 980, 32, "EQUIP")
    d.text(cx, 1020, "VENT DUCT", "通风风管", 9, "NOTE", "middle")
    for lx in (410, 630):
        d.circle(lx, 940, 7, "EQUIP")
        d.line(lx, 947, lx, 960, "EQUIP")
    d.text(410, 970, "LIGHT", "照明", 8, "NOTE", "middle")
    d.rect(700, 840, 34, 48, "EQUIP")
    d.text(740, 865, "FIRE BOX", "消防箱", 8, "NOTE")
    d.circle(340, 840, 11, "EQUIP")
    d.text(320, 868, "CAMERA", "监控", 8, "NOTE")
    d.rect(370, 830, 40, 25, "EQUIP")
    d.text(390, 810, "PHONE", "应急电话", 7, "NOTE", "middle")

    callout(d, 520, 990, 1, 620, 1050)
    callout(d, 730, 780, 2, 820, 840)
    d.text(620, 1050, "WATERPROOF MEMBRANE", "防水板", 9, "NOTE")
    d.text(820, 840, "DRAINAGE LAYER", "排水层", 9, "NOTE")

    d.dim_h(270, 770, 540, "W=10500", "净宽 10500")
    d.dim_v(210, 498, 1010, "H=7200", "净高 7200")
    d.text(60, 520, "Lining: primary 20cm + secondary 40cm, waterproof 1.5mm.",
           "衬砌：初期支护 20 cm + 二衬 40 cm，防水板 1.5 mm。", 10, "NOTE")

    # enlarged lining detail
    d.text(900, 1040, "LINING REINFORCEMENT DETAIL", "衬砌配筋大样", 12, "TEXT")
    d.rect(920, 760, 300, 220, "OBJECT")
    d.rect(940, 780, 260, 180, "HIDDEN")
    for yy in frange(790, 950, 14): d.line(945, yy, 1035, yy, "CENTER")
    for xx in frange(950, 1190, 14): d.line(xx, 790, xx, 950, "CENTER")
    d.rect(1050, 780, 12, 180, "WATER")
    d.text(1080, 900, "WATERSTOP", "止水带", 8, "WATER")
    d.text(1070, 740, "SECTION DETAIL 1:10", "大样 1:10", 9, "NOTE", "middle")

    table(
        d, 900, 700, [120, 100, 100, 100, 120],
        [("BAR", "钢筋"), ("DIA", "直径"), ("SPACE", "间距"), ("QTY", "数量"), ("LOCATION", "部位")],
        [
            [("N1", "N1"), ("D22", "D22"), ("150", "150"), ("420", "420"), ("SECONDARY", "二衬")],
            [("N2", "N2"), ("D20", "D20"), ("200", "200"), ("380", "380"), ("INVERT", "仰拱")],
            [("N3", "N3"), ("D16", "D16"), ("200", "200"), ("260", "260"), ("PRIMARY", "初支")],
            [("S1", "S1"), ("D12", "D12"), ("100", "100"), ("520", "520"), ("STIRRUP", "箍筋")],
        ],
        row_h=18,
    )
    return d


# ================= TN-203 =================
def draw_tn203() -> Drawing:
    d = Drawing("TN-203", "WATERPROOF VENTILATION FIRE & MONITORING", "隧道防排水通风消防与监控系统图")
    super_base(d, "Waterproof / drainage / ventilation / fire / CCTV / lighting",
               "防水 / 排水 / 通风 / 消防 / 监控 / 照明", "SHEET 3/4")
    grid(d)

    # waterproof system
    d.text(60, 1040, "WATERPROOF & DRAINAGE SYSTEM", "防排水系统", 12, "TEXT")
    d.rect(70, 820, 360, 180, "OBJECT")
    d.rect(90, 840, 320, 140, "HIDDEN")
    for yy in frange(850, 970, 16): d.line(95, yy, 405, yy, "CENTER")
    d.rect(100, 840, 20, 140, "WATER")
    d.rect(380, 840, 20, 140, "WATER")
    d.line(120, 850, 380, 850, "WATER")
    d.text(250, 1015, "WATERPROOF MEMBRANE + DRAINAGE LAYER", "防水板 + 排水层", 9, "TEXT", "middle")
    inst(d, 420, 900, "LIT-01", "SUMP LEVEL", "集水坑液位")

    # drainage network
    d.text(500, 1040, "DRAINAGE NETWORK", "排水网络", 12, "TEXT")
    pipe(d, [(520, 940), (700, 940), (820, 900), (1000, 900)], "DN150", "DN150", "WATER")
    pipe(d, [(520, 860), (700, 860), (820, 900)], "DN150", "DN150", "WATER")
    d.rect(1000, 860, 80, 80, "WATER")
    d.text(1040, 955, "SUMP", "集水坑", 9, "TEXT", "middle")
    pump(d, 1040, 900, "P-D1", "排水泵")
    pipe(d, [(1080, 900), (1180, 900), (1180, 800)], "DN150 OUT", "DN150 排出", "WATER")

    # ventilation
    d.text(1250, 1040, "VENTILATION SYSTEM", "通风系统", 12, "TEXT")
    d.rect(1280, 850, 120, 120, "EQUIP")
    d.circle(1340, 910, 35, "EQUIP")
    d.text(1340, 985, "JET FAN", "射流风机", 9, "TEXT", "middle")
    for x in (1440, 1540, 1640):
        d.circle(x, 910, 22, "EQUIP")
        d.arrow(x - 30, 910, x + 30, 910, "DIM", 8)
    d.rect(1280, 700, 120, 80, "EQUIP")
    d.text(1340, 795, "VENT SHAFT", "风井", 9, "TEXT", "middle")

    # fire / monitoring / lighting
    d.text(60, 760, "FIRE & SAFETY LAYOUT", "消防安全布置", 12, "TEXT")
    d.line(70, 680, 1180, 680, "OBJECT")
    for i, x in enumerate(frange(120, 1150, 160), 1):
        d.rect(x, 690, 34, 46, "EQUIP")
        d.text(x + 17, 750, f"FB{i}", f"消防箱{i}", 8, "NOTE", "middle")
        d.circle(x + 60, 715, 8, "EQUIP")
        d.text(x + 60, 740, "EXT", "灭火器", 7, "NOTE", "middle")
        d.circle(x + 110, 715, 6, "CENTER")
        d.text(x + 110, 740, "CAM", "摄像", 7, "NOTE", "middle")
        d.circle(x + 140, 715, 6, "EQUIP")
        d.text(x + 140, 740, "PH", "电话", 7, "NOTE", "middle")
    for x in frange(100, 1150, 90):
        d.circle(x, 640, 6, "EQUIP")
        d.line(x, 646, x, 660, "EQUIP")
    d.text(600, 610, "LIGHTING 60W LED @ 9m", "照明 60W LED @9 m", 9, "NOTE", "middle")

    # system diagram
    d.text(1250, 660, "SYSTEM BLOCK DIAGRAM", "系统框图", 12, "TEXT")
    blocks = [
        (1280, 540, "PLC", "PLC"), (1450, 540, "SCADA", "监控中心"),
        (1280, 420, "PUMP", "排水泵"), (1450, 420, "FAN", "风机"),
        (1280, 300, "FIRE", "消防"), (1450, 300, "CCTV", "视频"),
    ]
    for x, y, en, zh in blocks:
        d.rect(x, y, 130, 60, "EQUIP")
        d.text(x + 65, y + 30, en, zh, 9, "TEXT", "middle")
    for x, y in [(1345, 570), (1515, 570), (1345, 450), (1515, 450)]:
        d.line(1345, 600, x, y, "CENTER")
    d.line(1345, 540, 1515, 570, "CENTER")
    d.line(1345, 420, 1515, 450, "CENTER")

    table(
        d, 60, 560, [120, 150, 100, 100, 110],
        [("TAG", "位号"), ("EQUIPMENT", "设备"), ("QTY", "数量"), ("POWER", "功率"), ("NOTE", "备注")],
        [
            [("P-D1", "P-D1"), ("SUMP PUMP", "集水坑泵"), ("4", "4"), ("5.5kW", "5.5 kW"), ("2+2", "2用2备")],
            [("JF-01", "JF-01"), ("JET FAN", "射流风机"), ("12", "12"), ("7.5kW", "7.5 kW"), ("-", "-")],
            [("FB", "FB"), ("FIRE BOX", "消防箱"), ("24", "24"), ("-", "-"), ("-", "-")],
            [("CAM", "CAM"), ("CCTV", "摄像机"), ("18", "18"), ("12W", "12 W"), ("-", "-")],
            [("LGT", "LGT"), ("LED LIGHT", "LED 灯"), ("130", "130"), ("60W", "60 W"), ("-", "-")],
            [("PH", "PH"), ("PHONE", "应急电话"), ("12", "12"), ("-", "-"), ("-", "-")],
        ],
        row_h=18,
    )
    return d


# ================= TN-204 =================
def draw_tn204() -> Drawing:
    d = Drawing("TN-204", "EXCAVATION METHOD & CONSTRUCTION PROGRAM", "隧道开挖工法与施工进度图")
    super_base(d, "Drill & blast | 6-step method | cycle chart | program",
               "钻爆开挖 | 6 步工法 | 循环图表 | 施工进度", "SHEET 4/4")
    grid(d)

    # blast pattern
    d.text(60, 1040, "BLAST HOLE PATTERN", "钻爆炮孔布置", 12, "TEXT")
    d.arc(280, 880, 160, 0, 180, "HIDDEN")
    d.line(120, 880, 120, 780, "HIDDEN")
    d.line(440, 880, 440, 780, "HIDDEN")
    d.arc(280, 780, 160, 180, 360, "HIDDEN")
    holes = []
    for ring, r in enumerate((40, 80, 120)):
        n = 8 + ring * 6
        for i in range(n):
            a = 2 * math.pi * i / n
            holes.append((280 + r * math.cos(a), 830 + r * math.sin(a)))
    for hx, hy in holes: d.circle(hx, hy, 5, "CENTER")
    for cx0, cy0 in [(250, 830), (310, 830), (280, 860)]:
        d.circle(cx0, cy0, 9, "OBJECT")
    d.text(280, 1010, "CUT HOLES + STOPING HOLES", "掏槽孔 + 崩落孔", 9, "TEXT", "middle")
    d.text(280, 740, "BLAST DESIGN SCHEMATIC", "钻爆设计示意", 9, "NOTE", "middle")

    # excavation sequence
    d.text(520, 1040, "EXCAVATION SEQUENCE", "开挖步骤", 12, "TEXT")
    seq = [
        ("1 UPPER", "上台阶"), ("2 LOWER", "下台阶"), ("3 INVERT", "仰拱"),
        ("4 PRIMARY", "初支"), ("5 WATERPROOF", "防水"), ("6 LINING", "二衬"),
    ]
    for i, ((en, zh), (sx, sy)) in enumerate(zip(seq, [(520, 880), (740, 880), (960, 880), (1180, 880), (1400, 880), (520, 660)])):
        d.rect(sx, sy, 180, 130, "BORDER")
        d.text(sx + 90, sy + 110, en, zh, 9, "TEXT", "middle")
        if i == 0:
            d.arc(sx + 90, sy + 60, 55, 0, 180, "OBJECT")
        elif i == 1:
            d.arc(sx + 90, sy + 60, 55, 0, 180, "HIDDEN")
            d.rect(sx + 30, sy + 20, 120, 40, "OBJECT")
        elif i == 2:
            d.arc(sx + 90, sy + 60, 55, 180, 360, "OBJECT")
        elif i == 3:
            for rr in (55, 60): d.arc(sx + 90, sy + 60, rr, 0, 180, "CENTER")
        elif i == 4:
            d.arc(sx + 90, sy + 60, 52, 0, 180, "WATER")
            d.text(sx + 90, sy + 25, "MEMBRANE", "防水板", 8, "NOTE", "middle")
        else:
            for rr in (45, 50): d.arc(sx + 90, sy + 60, rr, 0, 180, "OBJECT")
        d.text(sx + 90, sy + 15, f"STEP {i+1}", f"步骤 {i+1}", 8, "NOTE", "middle")

    # cycle chart
    d.text(60, 600, "CYCLE TIME CHART (HOURS)", "循环作业时间图（小时）", 12, "TEXT")
    bar_chart(
        d, 60, 560, 900, 18,
        [("DRILL", "钻孔"), ("BLAST", "爆破"), ("VENT", "通风"), ("MUCK", "出渣"),
         ("SCALE", "排险"), ("BOLT", "锚杆"), ("SHOTCRETE", "喷砼"), ("CLEAN", "清理")],
        [(0, 2), (2, 3), (3, 4), (4, 7), (7, 8), (8, 10), (10, 12), (12, 13)],
    )
    for h in range(14):
        d.line(210 + h * 48, 560, 210 + h * 48, 416, "HIDDEN")
        d.text(210 + h * 48, 405, str(h), str(h), 7, "TEXT", "middle")

    # program
    d.text(1020, 600, "CONSTRUCTION PROGRAM", "施工进度计划", 12, "TEXT")
    bar_chart(
        d, 1020, 560, 700, 20,
        [("PORTAL", "洞口"), ("EXCAVATE", "开挖"), ("SUPPORT", "支护"),
         ("INVERT", "仰拱"), ("WATERPROOF", "防水"), ("LINING", "二衬"), ("UTILITY", "附属")],
        [(0, 2), (1, 14), (2, 15), (8, 16), (14, 17), (16, 19), (19, 20)],
    )

    table(
        d, 1020, 380, [130, 120, 100, 100],
        [("ITEM", "项目"), ("SPEC", "规格"), ("QTY", "数量"), ("UNIT", "单位")],
        [
            [("EXCAVATION", "开挖"), ("1200m", "1200 m"), ("126000", "126000"), ("m3", "m³")],
            [("BOLT", "锚杆"), ("D22 L3.5", "D22 L3.5"), ("9600", "9600"), ("pcs", "根")],
            [("SHOTCRETE", "喷砼"), ("C25", "C25"), ("4200", "4200"), ("m3", "m³")],
            [("LINING", "二衬"), ("C35 P8", "C35 P8"), ("12000", "12000"), ("m3", "m³")],
        ],
        row_h=18,
    )
    d.text(60, 380, "Average advance 60 m/month per face; total 20 months. Concept schedule only.",
           "单口月进尺 60 m；总工期 20 个月。进度仅为概念安排。", 10, "NOTE")
    return d


def write_super_index(jobs) -> None:
    cards = []
    for dxf_name, svg_name, title, desc, drawing in jobs:
        cards.append(
            f'<section class="card"><h2>{html.escape(title)} · {html.escape(drawing.code)}</h2>'
            f'<p>{html.escape(desc)} | {len(drawing.entities)} entities</p>'
            f'<object data="{html.escape(svg_name)}" type="image/svg+xml" width="100%" height="600">'
            f'<img src="{html.escape(svg_name)}" alt="{html.escape(title)}"/></object>'
            f'<p><a href="{html.escape(svg_name)}">SVG</a> · '
            f'<a href="{html.escape(dxf_name)}">DXF</a></p></section>'
        )
    doc = f"""<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>超级复杂版工程图集预览</title>
<style>
body{{margin:0;background:#f3f4f6;color:#111827;font-family:"Microsoft YaHei",SimHei,Arial,sans-serif}}
header{{padding:24px 32px;background:#fff;border-bottom:1px solid #e5e7eb}}
h1{{margin:0 0 8px;font-size:26px}}
.hint{{color:#b45309;font-size:14px}}
main{{padding:24px 32px;max-width:1900px;margin:0 auto}}
.card{{background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:18px;margin-bottom:24px;box-shadow:0 1px 3px rgba(0,0,0,.04)}}
.card h2{{margin:0 0 6px;font-size:18px}}
.card p{{margin:0 0 12px;color:#4b5563;font-size:14px}}
a{{color:#2563eb;text-decoration:none}}
object{{border:1px solid #e5e7eb;border-radius:6px;background:#fff}}
</style>
</head>
<body>
<header>
  <h1>超级复杂版工程图集 · 12 张</h1>
  <div class="hint">污水 / 桥梁 / 隧道各 4 张，图幅 1800×1200，参数均为假设值，非施工图。</div>
</header>
<main>
{''.join(cards)}
</main>
</body>
</html>
"""
    with open(os.path.join(OUT_DIR, "index_super.html"), "w", encoding="utf-8", newline="\n") as fh:
        fh.write(doc)


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    jobs = [
        ("ww201_super.dxf", "ww201_super.svg", "污水厂总平面与管网综合", "轴网/道路/管线/阀门/设备表/绿化", draw_ww201()),
        ("ww202_super.dxf", "ww202_super.svg", "污水工艺与仪表 P&ID", "主水线/加药/污泥/仪表/控制柜/信号", draw_ww202()),
        ("ww203_super.dxf", "ww203_super.svg", "污水构筑物剖面配筋", "四座单体剖面/配筋/标高/钢筋表", draw_ww203()),
        ("ww204_super.dxf", "ww204_super.svg", "污水电气仪表与工程量", "MCC/单线图/桥架/电缆表/BOQ", draw_ww204()),
        ("br201_super.dxf", "br201_super.svg", "桥位与总体布置", "桥位/地质/立面/桥面/数量表", draw_br201()),
        ("br202_super.dxf", "br202_super.svg", "上部结构配筋与预应力", "纵断面/钢束/横断面/横隔板/材料表", draw_br202()),
        ("br203_super.dxf", "br203_super.svg", "下部结构基础与支座", "桥墩/承台/桩位/桥台/支座/伸缩缝", draw_br203()),
        ("br204_super.dxf", "br204_super.svg", "桥梁施工与临时工程", "8步施工/进度横道图/场地布置", draw_br204()),
        ("tn201_super.dxf", "tn201_super.svg", "隧道地质纵断面支护", "围岩/断层/地下水/钻孔/支护参数", draw_tn201()),
        ("tn202_super.dxf", "tn202_super.svg", "隧道衬砌配筋详图", "横断面/防水/排水/设施/配筋大样", draw_tn202()),
        ("tn203_super.dxf", "tn203_super.svg", "隧道防排水通风消防监控", "排水/通风/消防/照明/系统框图", draw_tn203()),
        ("tn204_super.dxf", "tn204_super.svg", "隧道开挖工法与进度", "钻爆/6步工法/循环图/进度/工程量", draw_tn204()),
    ]
    for dxf_name, svg_name, _title, _desc, drawing in jobs:
        drawing.save_dxf(os.path.join(OUT_DIR, dxf_name))
        drawing.save_svg(os.path.join(OUT_DIR, svg_name))
        print(f"OK {dxf_name} {svg_name} entities={len(drawing.entities)}")
    write_super_index(jobs)
    print("OK index_super.html")


if __name__ == "__main__":
    main()

import { describe, expect, it } from "vitest";
import { clampScale, edgeClass, edgePath, fitBoardImageSize, nodesBounds, rectsIntersect } from "../src/client/board/board-geometry";
import type { BoardNode } from "../src/shared/board";
import { findImageResultPlacement, imageResultPhotoStack, placeResultNode } from "../src/shared/board-image-results";

describe("画布几何计算", () => {
  it("图片节点在现有占位内保持原始的横竖比例", () => {
    const bounds = { width: 320, height: 320 };
    expect(fitBoardImageSize(bounds, { width: 1920, height: 1080 })).toEqual({ width: 320, height: 180 });
    expect(fitBoardImageSize(bounds, { width: 1080, height: 1920 })).toEqual({ width: 180, height: 320 });
    expect(fitBoardImageSize(bounds, { width: 1024, height: 1024 })).toEqual(bounds);
  });

  it("限制缩放并保持合法值", () => {
    expect(clampScale(0.001)).toBe(0.05);
    expect(clampScale(5)).toBe(3);
    expect(clampScale(0.7)).toBe(0.7);
  });

  it("计算包含负坐标的节点范围和相交关系", () => {
    const nodes = [{ x: -100, y: 30, width: 50, height: 40 }, { x: 20, y: -40, width: 80, height: 60 }] as BoardNode[];
    expect(nodesBounds([])).toBeNull();
    expect(nodesBounds(nodes)).toEqual({ x: -100, y: -40, width: 200, height: 110 });
    expect(rectsIntersect(nodes[0]!, nodes[1]!)).toBe(false);
    expect(rectsIntersect(nodes[0]!, { x: -90, y: 35, width: 10, height: 10 })).toBe(true);
  });

  it("旋转照片的边界参与展开和新结果的碰撞检测", () => {
    const anchor = { x: 0, y: 0, width: 200, height: 120 };
    const stack = imageResultPhotoStack(anchor, 3);
    expect(stack.poses.map(({ angle, scale }) => [angle, scale])).toEqual([[8, .95], [-7, .94], [3, .91]]);
    expect(stack.poses[0]?.x).toBe(27);
    expect(stack.poses[0]?.y).toBe(-12);
    expect(stack.bounds.x).toBeLessThan(0);
    expect(stack.bounds.x + stack.bounds.width).toBeGreaterThan(anchor.width);

    const obstacle = { x: -28, y: 24, width: 12, height: 20 };
    expect(findImageResultPlacement(anchor, 4, "grid", [obstacle])?.corner).toBe("se");
    expect(findImageResultPlacement(anchor, 4, "grid", [obstacle], "se", stack.bounds)).toBeUndefined();

    const primary = { ...anchor, id: "photo", type: "image", assetId: "a", imageResultGroup: { memberIds: ["second"], expanded: false } } as BoardNode;
    const second = { ...anchor, x: 800, id: "second", type: "image", assetId: "b" } as BoardNode;
    expect(placeResultNode([primary], { width: 50, height: 50 }, 225, 0)).toEqual({ x: 225, y: 0 });
    expect(placeResultNode([primary, second], { width: 50, height: 50 }, 225, 0).y).toBeGreaterThan(0);
  });

  it("仅排除控制点包围盒完全离屏的曲线，保留跨屏、反向弯曲及命中范围", () => {
    const area = { x: 0, y: 0, width: 800, height: 600 };
    const left = { x: -2000, y: 200, width: 100, height: 80 };
    const right = { ...left, x: 2000 };
    expect(edgePath(left, right, area)).toBe(edgePath(left, right));
    expect(edgePath(left, { ...left, x: -1200 }, area)).toBe("");
    expect(edgePath({ ...left, x: -120 }, left, area)).not.toBe("");
    expect(edgePath({ ...left, y: -48 }, { ...right, y: -48 }, area)).not.toBe("");
    expect(edgePath({ ...left, y: -50 }, { ...right, y: -50 }, area)).toBe("");
  });

  it("连线从起点右侧连接到终点左侧，保留角色样式", () => {
    const source = { x: 10, y: 20, width: 100, height: 80 } as BoardNode;
    const target = { x: 220, y: 40, width: 100, height: 80 } as BoardNode;
    expect(edgePath(source, target)).toMatch(/^M 110 60 C .* 220 80$/);
    expect(edgeClass({ id: "e", source: "a", target: "b", kind: "input", role: "first-frame" })).toBe("is-first");
    expect(edgeClass({ id: "e", source: "a", target: "b", kind: "result" })).toBe("is-result");
  });
});

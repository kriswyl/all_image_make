import type { BoardDoc, BoardNode, ImageBoardNode } from "./board.js";

type ResultGroup = NonNullable<ImageBoardNode["imageResultGroup"]>;
export type ImageResultLayout = NonNullable<ResultGroup["layout"]>;
type Corner = NonNullable<ResultGroup["corner"]>;
export type ImageResultPlacement = { layout: ImageResultLayout; corner: Corner; slots: NodeRect[] };

/** Designating a cover never changes what a node ID or edge refers to. */
export function promoteBoardImageResult(doc: BoardDoc, ownerId: string, imageId: string): BoardDoc {
  const owner = doc.nodes.find((node) => node.id === ownerId);
  const image = doc.nodes.find((node) => node.id === imageId);
  const group = owner?.type === "image" ? owner.imageResultGroup : undefined;
  if (!group || (imageId !== ownerId && !group.memberIds.includes(imageId))
    || image?.type !== "image" || image.status !== "succeeded" || !image.assetId
    || (group.primaryId ?? ownerId) === imageId) return doc;
  return {
    ...doc,
    nodes: doc.nodes.map((node) => node.id === ownerId && node.type === "image"
      ? { ...node, imageResultGroup: { ...group, primaryId: imageId } } : node),
  };
}

export function setBoardImageResultsExpanded(
  doc: BoardDoc, ownerId: string, expanded: boolean, placement?: ImageResultPlacement,
): BoardDoc {
  const owner = doc.nodes.find((node) => node.id === ownerId);
  const group = owner?.type === "image" ? owner.imageResultGroup : undefined;
  if (!group || (expanded && !placement) || (group.expanded === expanded && !placement)) return doc;
  const slots = new Map(group.memberIds.map((id, index) => [id, placement?.slots[index + 1]]));
  return {
    ...doc,
    nodes: doc.nodes.map((node) => {
      if (node.id === ownerId && node.type === "image") {
        return { ...node, imageResultGroup: { ...group, expanded,
          ...(placement && { layout: placement.layout, corner: placement.corner }) } };
      }
      const slot = slots.get(node.id);
      return slot ? { ...node, x: Math.round(slot.x), y: Math.round(slot.y) } : node;
    }),
  };
}

export function removeImageResultMembers(nodes: BoardNode[], deleted: Set<string>): BoardNode[] {
  const groups = new Map<string, Pick<ImageBoardNode, "imageResultGroup" | "x" | "y" | "width" | "height">>();
  for (const owner of nodes) {
    if (owner.type !== "image" || !owner.imageResultGroup) continue;
    const group = owner.imageResultGroup;
    if (!deleted.has(owner.id) && !group.memberIds.some((id) => deleted.has(id))) continue;
    const remaining = [owner.id, ...group.memberIds].filter((id) => !deleted.has(id));
    const nextOwner = remaining[0];
    if (!nextOwner) continue;
    const primaryId = remaining.includes(group.primaryId ?? owner.id) ? group.primaryId : undefined;
    groups.set(nextOwner, {
      x: owner.x, y: owner.y, width: owner.width, height: owner.height,
      imageResultGroup: remaining.length > 1 ? { ...group, primaryId, memberIds: remaining.slice(1) } : undefined,
    });
  }
  return nodes.filter((node) => !deleted.has(node.id)).map((node) => {
    const patch = groups.get(node.id);
    return patch && node.type === "image" ? { ...node, ...patch } : node;
  });
}

export interface NodeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type PhotoPose = { x: number; y: number; angle: number; scale: number };

const PHOTO_LAYERS = [
  { x: .135, y: -.10, angle: 8, scale: .95 },
  { x: -.115, y: .10, angle: -7, scale: .94 },
  { x: .125, y: .13, angle: 3, scale: .91 },
] as const;

export function imageResultPhotoStack(anchor: NodeRect, count: number) {
  const poses = PHOTO_LAYERS.slice(0, count).map((pose) => ({ ...pose, x: anchor.width * pose.x, y: anchor.height * pose.y }));
  const bounds = imageResultBounds([anchor, ...poses.map((pose) => {
    const angle = pose.angle * Math.PI / 180;
    const sine = Math.abs(Math.sin(angle));
    const cosine = Math.abs(Math.cos(angle));
    const width = (anchor.width * cosine + anchor.height * sine) * pose.scale;
    const height = (anchor.width * sine + anchor.height * cosine) * pose.scale;
    return { x: anchor.x + pose.x + (anchor.width - width) / 2, y: anchor.y + pose.y + (anchor.height - height) / 2, width, height };
  })]);
  return { poses, bounds };
}

function overlaps(a: NodeRect, b: NodeRect, gap = 24): boolean {
  return a.x < b.x + b.width + gap
    && a.x + a.width + gap > b.x
    && a.y < b.y + b.height + gap
    && a.y + a.height + gap > b.y;
}

export const IMAGE_RESULT_GAP = 14;
export function imageResultHeaderHeight(width: number): number {
  return width < 268 ? 50 : 34;
}
const CORNERS: Corner[] = ["se", "sw", "ne", "nw"];

export function defaultImageResultLayout(count: number): ImageResultLayout {
  return count > 2 ? "grid" : "row";
}

export function imageResultSlots(anchor: NodeRect, count: number, layout: ImageResultLayout, corner: Corner): NodeRect[] {
  const columns = layout === "grid" ? Math.ceil(Math.sqrt(count)) : layout === "row" ? count : 1;
  const horizontal = corner.endsWith("e") ? 1 : -1;
  const vertical = corner.startsWith("s") ? 1 : -1;
  return Array.from({ length: count }, (_, index) => ({
    ...anchor,
    x: anchor.x + horizontal * (index % columns) * (anchor.width + IMAGE_RESULT_GAP),
    y: anchor.y + vertical * Math.floor(index / columns) * (anchor.height + IMAGE_RESULT_GAP),
  }));
}

export function imageResultBounds(slots: NodeRect[]): NodeRect {
  const x = Math.min(...slots.map((slot) => slot.x));
  const y = Math.min(...slots.map((slot) => slot.y));
  return { x, y,
    width: Math.max(...slots.map((slot) => slot.x + slot.width)) - x,
    height: Math.max(...slots.map((slot) => slot.y + slot.height)) - y };
}

export function findImageResultPlacement(
  anchor: NodeRect, count: number, layout: ImageResultLayout, obstacles: NodeRect[], preferred?: Corner, startingBounds?: NodeRect,
): ImageResultPlacement | undefined {
  const corners = preferred ? [preferred, ...CORNERS.filter((corner) => corner !== preferred)] : CORNERS;
  for (const corner of corners) {
    const slots = imageResultSlots(anchor, count, layout, corner);
    const bounds = imageResultBounds(slots);
    // Check the whole footprint, including the area swept by sliding cards and the shared header.
    const header = imageResultHeaderHeight(bounds.width);
    const footprint = { ...bounds, width: Math.max(144, bounds.width), y: bounds.y - header, height: bounds.height + header };
    const swept = startingBounds ? imageResultBounds([footprint, startingBounds]) : footprint;
    if (!obstacles.some((node) => overlaps(swept, node, 6))) return { layout, corner, slots };
  }
  return undefined;
}

/**
 * 给生成结果找一个不压住已有节点的位置。
 *
 * 以前的算法固定放在配置节点右侧 120px，模板里每行都这么放时，下一行的
 * 文本 / 配置节点正好在落点上，于是新图直接盖住旧卡片。这里从「当前内容最右侧」
 * 开始向右下扫描，直到整块矩形与所有节点都不相交。
 */
export function placeResultNode(
  nodes: BoardNode[],
  size: { width: number; height: number },
  preferredX: number,
  preferredY: number,
): { x: number; y: number } {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const occupied = nodes.map((node): NodeRect => {
    if (node.type !== "image" || !node.imageResultGroup || node.imageResultGroup.expanded) return node;
    const ready = [node.id, ...node.imageResultGroup.memberIds].filter((id) => {
      const item = byId.get(id);
      return id !== (node.imageResultGroup?.primaryId ?? node.id) && item?.type === "image" && Boolean(item.assetId);
    }).length;
    return imageResultPhotoStack(node, ready).bounds;
  });
  // 先试配置节点右侧；被占就往下找，一列排满再往右挪一列。
  // 这样结果通常还在原节点附近，又不会盖住下一行的文本 / 配置卡。
  for (let column = 0; column < 12; column += 1) {
    const x = Math.round(preferredX + column * (size.width + 120));
    for (let row = 0; row < 40; row += 1) {
      const y = Math.round(preferredY + row * (size.height + 48));
      const candidate = { x, y, ...size };
      if (!occupied.some((node) => overlaps(candidate, node))) return { x, y };
    }
  }
  const maxRight = occupied.length ? Math.max(...occupied.map((node) => node.x + node.width)) : 0;
  return { x: Math.round(maxRight + 160), y: Math.round(preferredY) };
}

/** 整批占用同一个区域，避免一张被障碍挤走后打散网格。 */
export function placeImageResultGrid(
  nodes: BoardNode[],
  source: NodeRect,
  count: number,
  card: { width: number; height: number },
) {
  if (count < 1) return [];
  const columns = count > 2 ? 2 : 1;
  const rows = Math.ceil(count / columns);
  const gap = 42;
  const origin = placeResultNode(nodes, {
    width: columns * card.width + (columns - 1) * gap,
    height: rows * card.height + (rows - 1) * gap,
  }, source.x + source.width + 40, source.y);
  return Array.from({ length: count }, (_, index) => ({
    x: origin.x + index % columns * (card.width + gap),
    y: origin.y + Math.floor(index / columns) * (card.height + gap),
  }));
}


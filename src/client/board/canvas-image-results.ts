import type { BoardGroup, BoardNode, ImageBoardNode } from "../../shared/board";
import {
  defaultImageResultLayout, findImageResultPlacement, imageResultBounds, imageResultSlots, imageResultHeaderHeight, imageResultPhotoStack,
  type ImageResultLayout, type NodeRect, type PhotoPose,
} from "../../shared/board-image-results";
import { nodesBounds } from "./board-geometry";

export interface CanvasImageResultGroup {
  owner: ImageBoardNode;
  ids: string[];
  primaryId: string;
  expanded: boolean;
  layout: ImageResultLayout;
  bounds: NodeRect;
  cards: Map<string, NodeRect>;
  stack: Map<string, PhotoPose>;
  stackBounds: NodeRect;
}

export function photoTransform({ x, y, angle, scale }: PhotoPose): string {
  return `translate3d(${x}px, ${y}px, 0) rotate(${angle}deg) scale(${scale})`;
}

const HEADSPACE = 28;

export function imageResultObstacles(
  nodes: BoardNode[], groups: BoardGroup[], excluded: Set<string>, hidden: Set<string>,
): NodeRect[] {
  const visible = nodes.filter((node) => !excluded.has(node.id) && !hidden.has(node.id));
  const obstacles: NodeRect[] = visible.map((node) => node.type === "image" || node.type === "video"
    ? { ...node, y: node.y - HEADSPACE, height: node.height + HEADSPACE }
    : node);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  for (const group of groups) {
    if (!group.collapsed || group.nodeIds.every((id) => excluded.has(id))) continue;
    const bounds = nodesBounds(group.nodeIds.flatMap((id) => byId.get(id) ?? []));
    if (bounds) obstacles.push({ ...bounds, width: Math.max(240, Math.min(360, bounds.width)), height: 96 });
  }
  return obstacles;
}

export function canvasImageResults(nodes: BoardNode[], groups: BoardGroup[], hiddenByGroup: Set<string>) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const owners = new Map<string, string>();
  const batches: Array<{ owner: ImageBoardNode; ids: string[] }> = [];
  for (const node of nodes) {
    if (node.type !== "image" || !node.imageResultGroup) continue;
    const ids = [node.id];
    for (const id of node.imageResultGroup.memberIds) {
      const member = byId.get(id);
      if (id === node.id || member?.type !== "image" || member.imageResultGroup || owners.has(id)) continue;
      ids.push(id);
      owners.set(id, node.id);
    }
    if (ids.length === 1) continue;
    owners.set(node.id, node.id);
    batches.push({ owner: node, ids });
  }

  const hidden = new Set(hiddenByGroup);
  const obstacleHidden = new Set(hiddenByGroup);
  for (const { owner, ids } of batches) {
    if (!owner.imageResultGroup?.expanded || hiddenByGroup.has(owner.id)) {
      ids.slice(1).forEach((id) => obstacleHidden.add(id));
    }
  }

  const prepared = batches.map(({ owner, ids }) => {
    const group = owner.imageResultGroup!;
    const primaryId = group.primaryId && ids.includes(group.primaryId) && !hiddenByGroup.has(group.primaryId)
      ? group.primaryId : owner.id;
    const layout = group.layout ?? defaultImageResultLayout(ids.length);
    const ordered = [...ids];
    const featured = ids.indexOf(primaryId);
    [ordered[0], ordered[featured]] = [ordered[featured], ordered[0]];
    const anchor = { x: owner.x, y: owner.y, width: owner.width, height: owner.height };
    const layers = ordered.slice(1).filter((id) => {
      const node = byId.get(id);
      return !hiddenByGroup.has(id) && node?.type === "image" && Boolean(node.assetId);
    });
    const { poses, bounds: stackBounds } = imageResultPhotoStack(anchor, layers.length);
    const stack = new Map(poses.map((pose, index) => [layers[index]!, pose]));
    return { owner, ids, primaryId, layout, ordered, anchor, stack, stackBounds };
  });

  const results = new Map<string, CanvasImageResultGroup>();
  const cards = new Map<string, NodeRect>();
  // Only expanded groups without a saved corner need collision detection.
  // Their own stack is never in this list of collapsed groups.
  const foldedBounds = prepared.flatMap(({ owner, stackBounds }) =>
    !owner.imageResultGroup?.expanded && !hiddenByGroup.has(owner.id) ? [stackBounds] : []);
  for (const batch of prepared) {
    const { owner, ids, primaryId, layout, ordered, anchor, stack, stackBounds } = batch;
    const group = owner.imageResultGroup!;
    const slots = !group.expanded ? undefined : group.corner
      ? imageResultSlots(anchor, ids.length, layout, group.corner)
      : findImageResultPlacement(anchor, ids.length, layout,
        [...imageResultObstacles(nodes, groups, new Set(ids), obstacleHidden), ...foldedBounds],
        undefined, stackBounds)?.slots;
    const batchCards = new Map(ordered.map((id, index) => [id, slots?.[index] ?? anchor]));
    const expanded = Boolean(slots);
    for (const [id, rect] of batchCards) {
      cards.set(id, rect);
      if (hiddenByGroup.has(owner.id) || (!expanded && id !== primaryId)) hidden.add(id);
    }
    results.set(owner.id, { owner, ids, primaryId, expanded, layout, cards: batchCards, stack, stackBounds,
      bounds: slots ? imageResultBounds(slots) : stackBounds });
  }
  return { results, owners, cards, hidden };
}

export function imageResultFootprint(group: CanvasImageResultGroup): NodeRect {
  const { bounds } = group;
  if (!group.expanded) return { ...bounds, y: bounds.y - HEADSPACE, height: bounds.height + HEADSPACE };
  const header = imageResultHeaderHeight(bounds.width);
  return { ...bounds, width: Math.max(144, bounds.width), y: bounds.y - header, height: bounds.height + header };
}

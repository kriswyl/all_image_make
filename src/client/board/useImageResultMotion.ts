import { useLayoutEffect, useRef, type RefObject } from "react";
import type { NodeRect, PhotoPose } from "../../shared/board-image-results";
import { photoTransform, type CanvasImageResultGroup } from "./canvas-image-results";

const REST: PhotoPose = { x: 0, y: 0, angle: 0, scale: 1 };
const OPEN_MS = 300;
const CLOSE_MS = 260;

// Evaluate cubic-bezier(.22, 1, .36, 1) once per frame for both images and wires.
function easeOut(progress: number) {
  let low = 0;
  let high = 1;
  for (let step = 0; step < 14; step++) {
    const t = (low + high) / 2;
    const rest = 1 - t;
    const x = 3 * rest * rest * t * .22 + 3 * rest * t * t * .36 + t * t * t;
    if (x < progress) low = t;
    else high = t;
  }
  return 1 - (1 - (low + high) / 2) ** 3;
}

export function foldedPhotoPose(group: CanvasImageResultGroup, id: string): PhotoPose {
  return group.expanded ? REST : group.stack.get(id) ?? REST;
}

function visiblePose(group: CanvasImageResultGroup, id: string, rect: NodeRect): PhotoPose {
  const pose = foldedPhotoPose(group, id);
  return { ...pose, x: rect.x + pose.x, y: rect.y + pose.y };
}

type Motion = {
  element: HTMLElement;
  ownerId: string;
  start: number;
  duration: number;
  from: PhotoPose;
  to: PhotoPose;
  logicalFrom: NodeRect;
  target: NodeRect;
  pose: PhotoPose;
  logical: NodeRect;
  expanded: boolean;
};

export function useImageResultMotion(
  root: RefObject<HTMLDivElement | null>,
  boardId: string | undefined,
  groups: Map<string, CanvasImageResultGroup>,
  updateEdges: (positions: Map<string, NodeRect>, changed: Set<string>) => void,
) {
  const previous = useRef<{ boardId: string | undefined; groups: typeof groups } | null>(null);
  const running = useRef(new Map<string, Motion>());
  const updateEdgesRef = useRef(updateEdges);
  updateEdgesRef.current = updateEdges;

  useLayoutEffect(() => {
    const prior = previous.current;
    previous.current = { boardId, groups };
    const motions = running.current;
    const affected = new Set(motions.keys());
    const preference = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let frame = 0;

    const settle = (id: string, motion: Motion) => {
      const group = groups.get(motion.ownerId);
      motion.element.classList.remove("is-result-moving");
      motion.element.inert = motion.element.dataset.resultFolded === "true";
      motion.element.style.transform = group && !group.expanded ? photoTransform(foldedPhotoPose(group, id)) : "";
      motions.delete(id);
    };

    if (prior && prior.boardId === boardId && !preference?.matches) {
      const now = performance.now();
      let elements: Map<string | undefined, HTMLElement> | undefined;
      for (const [ownerId, group] of groups) {
        const before = prior.groups.get(ownerId);
        if (!before || before.expanded === group.expanded) continue;
        elements ??= new Map(Array.from(root.current?.querySelectorAll<HTMLElement>("[data-board-node-id]") ?? [],
          (element) => [element.dataset.boardNodeId, element]));
        for (const [id, target] of group.cards) {
          if (group.primaryId === id || before.primaryId === id) continue;
          const element = elements.get(id);
          const original = before.cards.get(id);
          if (!element || !original) continue;
          const current = motions.get(id);
          const from = current?.pose ?? visiblePose(before, id, original);
          const to = visiblePose(group, id, target);
          if (!current && from.x === to.x && from.y === to.y && from.angle === to.angle && from.scale === to.scale) continue;
          const logicalFrom = current?.logical ?? original;
          motions.set(id, { element, ownerId, start: now, duration: group.expanded ? OPEN_MS : CLOSE_MS,
            from, to, logicalFrom, target, pose: from, logical: logicalFrom, expanded: group.expanded });
          affected.add(id);
          element.classList.add("is-result-moving");
          element.inert = true;
        }
      }
    }
    for (const [id, motion] of motions) {
      const group = groups.get(motion.ownerId);
      const target = group?.cards.get(id);
      if (prior?.boardId !== boardId || preference?.matches || !motion.element.isConnected
        || group?.expanded !== motion.expanded || group?.primaryId === id
        || target?.x !== motion.target.x || target?.y !== motion.target.y
        || target.width !== motion.target.width || target.height !== motion.target.height) settle(id, motion);
    }

    const tick = (time: number) => {
      const positions = new Map<string, NodeRect>();
      for (const [id, motion] of motions) {
        const { from, to, target, logicalFrom } = motion;
        if (time - motion.start >= motion.duration || preference?.matches) {
          settle(id, motion);
          continue;
        }
        const progress = easeOut(Math.max(0, (time - motion.start) / motion.duration));
        motion.pose = {
          x: from.x + (to.x - from.x) * progress,
          y: from.y + (to.y - from.y) * progress,
          angle: from.angle + (to.angle - from.angle) * progress,
          scale: from.scale + (to.scale - from.scale) * progress,
        };
        motion.element.classList.add("is-result-moving");
        motion.element.style.transform = photoTransform({ ...motion.pose, x: motion.pose.x - target.x, y: motion.pose.y - target.y });
        motion.logical = { ...target, x: logicalFrom.x + (target.x - logicalFrom.x) * progress,
          y: logicalFrom.y + (target.y - logicalFrom.y) * progress };
        positions.set(id, motion.logical);
      }
      if (affected.size) updateEdgesRef.current(positions, affected);
      if (motions.size) frame = requestAnimationFrame(tick);
    };
    tick(performance.now());
    return () => cancelAnimationFrame(frame);
  }, [root, boardId, groups]);
}

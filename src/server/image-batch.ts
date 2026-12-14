import { AppError } from "./app-error.js";
import type { GenerationInput } from "../shared/types.js";
import type { ReferenceImageUpload, TaskRunner } from "./tasks.js";

/** Each result has its own task ID, retry input, and diagnostic history. */
export async function submitImageTasks(
  runner: Pick<TaskRunner, "create">,
  input: GenerationInput,
  references: ReferenceImageUpload[],
  count: number,
) {
  if (input.seedreamOptions?.layerDecomposition && count > 1) {
    throw new AppError("INVALID_INPUT", "图层分解每次提交一个任务，底图和图层按实际返回张数计费", 400);
  }
  const results = await Promise.allSettled(Array.from({ length: count }, () =>
    runner.create({ ...input, count: 1 }, references)));
  if (results.every(result => result.status === "rejected")) {
    throw results[0]?.reason ?? new Error("没有提交图片生成任务");
  }
  return results;
}

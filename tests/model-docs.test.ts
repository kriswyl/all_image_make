import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { renderModelDocs } from "../scripts/model-docs";

it("共享模型能力文档与代码一致，变更后运行 npm run models:docs", async () => {
  const path = "docs/model-capabilities.md";
  const marker = "<!-- generated:model-capabilities -->";
  const parts = readFileSync(path, "utf8").replaceAll("\r\n", "\n").split(marker);
  expect(parts, "请保留唯一的自动生成标记和上方的审阅记录").toHaveLength(2);
  const output = parts[0] + marker + "\n" + renderModelDocs();
  await expect(output).toMatchFileSnapshot("../" + path);
});

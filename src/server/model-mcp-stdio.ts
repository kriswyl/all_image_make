import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { ConfigurationRepository } from "./db-config.js";
import { modelMcp } from "./model-mcp.js";

const path = process.argv[2];
if (!path) throw new Error("请指定已有工作台 app.db 路径");
const db = new DatabaseSync(path, { readOnly: true });
try {
  const handle = modelMcp(new ConfigurationRepository(db));
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    const response = await handle(line);
    if (response) process.stdout.write(JSON.stringify(response) + "\n");
  }
} finally {
  db.close();
}

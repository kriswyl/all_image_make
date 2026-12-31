// Synthetic fixtures only. Never boot the desktop backend or open user data.
import { spawnSync } from "node:child_process";

const result = spawnSync(process.execPath, [
  "node_modules/vitest/vitest.mjs", "run", "--maxWorkers=1",
  "tests/desktop-performance.test.ts", "tests/task-feed.test.ts", "tests/polling-ui.test.ts",
  "tests/conversation-stream-ui.test.tsx", "tests/chat-delete-ui.test.tsx",
], { stdio: "inherit", env: { ...process.env, CC_PERF: "1" } });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;

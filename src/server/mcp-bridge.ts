import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";

const address = process.argv[2] ?? "";
function localToken(file: string) {
  try {
    const config = JSON.parse(readFileSync(file, "utf8"));
    if (config.address === address && /^[a-f0-9]{64}$/.test(config.token)) return config.token as string;
  } catch { /* The service was disabled or the credential rotated. */ }
  return undefined;
}
const token = process.argv[3] ? localToken(process.argv[3]) : process.env.CHATCANVAS_MCP_TOKEN;
if (!/^http:\/\/127\.0\.0\.1:\d{1,5}\/mcp$/.test(address) || !token) throw new Error("请重新复制本地 MCP 配置");

async function forward(line: string) {
  let id: unknown = null;
  try {
    id = JSON.parse(line).id;
    const response = await fetch(address, {
      method:"POST", redirect:"error", signal:AbortSignal.timeout(60000), body:line,
      headers:{ Authorization:"Bearer "+token, "Content-Type":"application/json", Accept:"application/json, text/event-stream" },
    });
    if (!response.ok) throw new Error();
    if (response.status !== 202) process.stdout.write(JSON.stringify(await response.json()) + "\n");
  } catch {
    if (id !== undefined) process.stdout.write(JSON.stringify({jsonrpc:"2.0",id,error:{code:-32000,
      message:"无法连接本地创作服务，请检查应用、授权和任务记录。请勿更换 requestId 重试。"}})+"\n");
  }
}
createInterface({input:process.stdin,crlfDelay:Infinity}).on("line",line=>void forward(line));

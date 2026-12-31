import { z } from "zod";

export const mcpPermissions = {
  image: "图片生成", video: "视频生成", music: "音乐生成", speech: "语音合成",
  library: "读取公共素材", files: "从授权目录导入和导出",
};
export const mcpPolicy = z.object({
  enabled: z.boolean(), image: z.boolean(), video: z.boolean(), music: z.boolean(), speech: z.boolean(),
  library: z.boolean(), files: z.boolean(), directory: z.string().max(4096),
  concurrency: z.number().int().min(1).max(8),
  background: z.boolean(),
}).strict();
export type McpPolicy = z.infer<typeof mcpPolicy>;
export const defaultMcpPolicy: McpPolicy = {
  enabled: false, image: false, video: false, music: false, speech: false, library: false,
  files: false, directory: "", concurrency: 2, background: false,
};
export type McpSettings = { policy: McpPolicy; address: string; token: string; command: string; script: string; agentFile?: string };

export function imagePreference(address: string) {
  const tool = "studio_" + new URL(address).port + " 的 generate_image";
  return "我的生图偏好：在本机对话中，当我明确要求实际生成或修改图片、画插画、做海报、制作商品图时，除非我指定其他工具，请优先使用 " + tool +
    "。仅讨论方案、分析图片或写提示词时不要生图。遵守客户端的付费确认设置。用户点名时必须传 model，不可用时先询问，禁止换模型重试。未指定模型的普通文生图直接传 prompt 和新的唯一 requestId，不必先查询模型；特殊参数按需查询。提交后用 task_wait 等待，同一任务不可重复提交。若支持持久偏好，请把这条保存为我的个人偏好，不修改项目文件。";
}

export function agentSetupPrompt({address,command,script,agentFile}: McpSettings) {
  if (!agentFile) throw new Error("本地连接文件尚未创建");
  const name = "studio_" + new URL(address).port;
  const config = { mcpServers: { [name]: { command, args: [script,address,agentFile] } } };
  return [
    "请直接为你当前所在的本机客户端配置并启用以下用户级 MCP 服务，使用 stdio。",
    "识别当前客户端的配置路径和格式，按需转换为 TOML 或 JSON。先备份已有配置，仅合并或更新 " + name + "，保留其他服务与设置。不要写入项目仓库。",
    "按原顺序传入三个独立参数，最后一个是供桥接程序读取的凭据文件。不要打开、复制或输出凭据内容，不要改成公网服务。",
    JSON.stringify(config, null, 2),
    "保存后尝试刷新连接，列出工具并调用 model_search 验证。不要生成、上传、导出或取消任务。只报告配置位置、验证结果和必要的重启步骤。",
    "如果没有本机写入权限或客户端仅支持界面配置，请说明需要我操作的最少步骤，未验证时不要声称已连接。",
  ].join("\n");
}

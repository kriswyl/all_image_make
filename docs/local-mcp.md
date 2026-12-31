# 本地多模态 MCP

桌面热重载版和打包版均支持。开发版使用 `npm run tauri:dev` 启动，首次升级需重启整个开发进程。开发版使用 Node.js 24 直接运行桥接脚本，不依赖 dist 构建产物。普通浏览器预览不提供设置入口，关闭后驻留托盘仅适用于打包版。

在桌面应用中打开「模型设置 → 本地 MCP」，开启服务并保存。先在语布配置所需模型渠道。默认仅开放模型查询、当前密钥的任务和素材查询及取消。需要生成时逐项勾选图片、视频、音乐、语音并保存。所有持有同一密钥的客户端共享权限，可直接消耗这些渠道的额度。生成没有逐次弹窗确认。并发上限默认 2，限制同时执行的 MCP 生成任务数，不限制累计费用。

## 发给 Agent 自动配置

服务开启并保存后，点击「复制给 Agent 的配置指令」，粘贴给同一台电脑上有权修改自身配置的可信 Agent。指令要求保留原有配置并只用 model_search 验证。仅支持界面配置的客户端需手动导入。指令包含本机路径，不含明文密钥。桥接凭据单独存放在应用数据目录下，关闭服务或重置密钥会删除该文件，之后需重新复制指令。请勿分享本机路径和凭据文件。

## 连接

- Codex 选择「Codex」并将生成的 TOML 合并进客户端配置文件。
- Cherry Studio 选择「Cherry Studio」，在 MCP 服务器中选择「添加 → 从 JSON 导入」，粘贴配置并启用。
- 豆包工作桌面端选择「豆包工作」，新建自定义连接器并选 STDIO。分别复制命令、参数（每行一个）和环境变量。若环境变量分为两栏，名称填 CHATCANVAS_MCP_TOKEN，值使用「仅密钥」。需客户端支持本地 STDIO 和环境变量，云端插件不能连接本机地址。
- WorkBuddy 选择「WorkBuddy」，在本机客户端的 MCP 配置中合并复制的 mcpServers 条目。保留其他已配置服务，保存后连接，调用 model_search 验证。使用 stdio 时请保持语布运行。
- Claude Desktop 选择「Claude Desktop / stdio」，将条目合并到现有 mcpServers。桥接进程复用桌面应用内置的 Node 和脚本，应用移动或换安装目录后重新复制。
- OpenCode 复制对应 JSON，其他客户端可选择「通用 HTTP」或自行指定地址和 Bearer 密钥。仅支持回环地址。HTTP 使用无状态 JSON 响应，通知返回 202，不提供 GET 事件流。
- 客户端需在本机运行。语布需要保持启动，可勾选关闭窗口后驻留托盘。退出应用会停止本地服务。外部模型请求、参考文件上传及结果下载仍需联网。
- 不要把配置提交到项目或发给他人。修改权限后刷新客户端工具列表。密钥存于本地渠道密钥文件。重置会撤销旧连接，原任务仍可在桌面端查看，新密钥不能直接查询旧任务。关闭服务不会自动取消已经提交的生成。

## 使用顺序

需要让已连接的 Agent 优先用语布画图时，在开启图片生成后点击「复制生图偏好」，发给对应的 Agent。跨会话保留取决于客户端是否支持个人偏好或记忆。更新已有连接后请刷新工具列表或重新连接。

1. 普通文生图可直接调用 generate_image，传入 prompt 和唯一 requestId。图片、视频、音乐和语音都可省略 model，此时按类型使用语布默认模型。未设置默认值时只有一个候选才会自动选择。多个候选且没有默认值，或默认值失效，均返回候选别名并停止提交。用户点名时必须传 model，禁止省略或改用其他模型重试。需要指定模型时可用 model_search 查询已启用模型。model_inspect 的 query 填返回的精确 alias。生成工具的 model 建议使用准确 alias，也接受唯一模型 ID。工作台参数随共享能力层更新。
2. 可选用 asset_search 搜索可访问的素材，或 asset_import 传入授权目录内相对路径，例如 {"path":"products/front.png"}。导入会复制到公共素材库。读取历史公共素材需单独授权，不开放会话私有素材。
3. 调用 generate_image、generate_video、generate_music 或 generate_speech。每次新任务创建唯一 requestId，因网络问题重试时沿用同一 ID 和参数。每次只提交一次任务。不要在结果未知时换 ID 重试。
4. 用 task_get 查询，或 task_wait 等待 1–25 秒。若返回非终态，继续等待同一个 taskId。task_list 列出当前密钥最近 100 条记录。task_cancel 仅取消本地任务，上游可能已经计费。
5. asset_get 返回本机路径及元数据，图片可附带预览。音视频由支持本地文件的客户端打开。asset_export 复制到授权目录根部，以素材 ID 命名，已有同名文件时拒绝覆盖。外部 Agent 仍受其自身的文件访问权限限制。

### 示例

视频生成先查模型，再把示例中的别名和素材 ID 换成实际值。首次可只做模型查询，避免产生费用。

```json
{
  "requestId": "project-a-shot-01-take-1",
  "model": "<model_search 返回的 Seedance 别名>",
  "prompt": "镜头缓慢推进",
  "parameters": { "seedanceVideoMode": "first-frame", "duration": 5 },
  "references": [{ "assetId": "<图片 UUID>", "role": "first_frame" }]
}
```

parameters 只接受对应模型的工作台参数。prompt、model 独立传入，素材通过 references 传入，不允许 rawParameters、直接 URL 或 Base64。角色按模式选用 reference_image、first_frame、last_frame、reference_video、reference_audio、mask。音乐翻唱等操作按模型使用已有 Clip ID。生成结果可在素材管理的生成记录中按 MCP 标识查找。

建议给 MCP 单独创建一个素材交换文件夹。文件授权允许导入该目录及子目录的媒体文件，支持 PNG、JPEG、WebP、MP4、MOV、MP3、WAV、M4A。文件内容仍需通过格式和大小检查。不要选择整个用户目录或应用数据目录。

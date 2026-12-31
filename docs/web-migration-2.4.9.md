# 语布 Web 迁移交接 · 创作首页、Agent 与共享模型能力

以桌面端《更新.md》评审为起点，对照 v2.4.9 的提交 08f885a。Web 已分叉，本文按行为交接。先核查 Web 已有实现，只补差异，保留 Web 的登录、租户、计费、存储、路由、任务调度和流式协议。不要整包合并发布提交。

在桌面仓库执行 `git diff 08f885a^ 08f885a -- src/shared src/server src/client tests` 查看实现。下文路径均相对桌面仓库。仅有本文时也可按验收场景独立实现。当前工作树中后续新增的本地 MCP 服务不在本次范围。

## 1. 先统一模型能力，再接各个入口

目标是让同一用户、渠道、模型、模式在工作台、画布、聊天和 Skill 中遵循同一组规则。入口可以只开放部分参数，但必须明确实际可传的子集。

| 职责 | 桌面代码 | Web 落地要点 |
| --- | --- | --- |
| 参数与能力 | src/shared/generation-schema.ts、creative-options.ts、creative-model.ts | 统一字段类型、可选值、默认值、范围、模式约束和素材限制。前端读取轻量选项，后端根据实际模型再次校验。 |
| 模式规则 | src/shared/video-modes.ts、suno.ts | 模型、模式、渠道上传条件分开表示。切换后复核旧值，避免通用默认值覆盖特定模型。 |
| 执行与复用 | src/server/agent-tools/{image,video,audio}.ts、routes/skills.ts、src/shared/skills.ts | 对话工具和技能共用参数规则，最终交给 Web 原有任务服务。图片 Skill 可固定质量、复杂度、分辨率、水印。旧技能缺字段仍可读，失效参数在执行前明确提示。 |
| 参数审阅 | docs/model-capabilities.md、scripts/model-docs.ts、tests/model-docs.test.ts、README.md | 从模型预设和共享定义生成可审阅的表格与完整参数。保留人工备注，禁止手改自动区。能力变更同提交更新文档，CI 做差异检查。桌面命令为 npm run models:docs 和 npm run models:check。 |

Web 如果前后端语言不同，可由后端输出版本化能力描述供 UI 消费。静态文档用于审核，运行时按当前账号可用配置过滤。不要将密钥、私有渠道地址或其他用户的模型暴露给模型或浏览器。

### 已确认需要保留的具体行为

- **万相 3.0**。wan3.0-video 和 prime 等匹配 wan3.0 的提示词、参考模式允许最多 5 段参考视频，总时长 ≤15 秒，单段 ≤100 MB。编辑、延长仍按单视频处理。不要把 5 段套到旧型号、其他模式或音频。该轮未扩展参考音频。
- **传输必须一起改**。桌面原先有只传第一段的路径。单段沿用原入口，多段走 reference-media。Web 可复用对象存储，按原顺序传递所有素材、角色和关联关系。前端选择与复用、服务端解析、任务落库、重试、适配器出站逐层检查。已知总时长超限在提交前拒绝，未知时长不能宣称已验证。检查实际出站数组，不能只测选择器。
- **Suno**。按本项目只保留 V6 的决定，撤掉非 suno_damobi_music 的旧版本选项。灵感和自定义使用共享可选项，翻唱、混音、歌单、取样、音效固定 chirp-hawk。保留历史任务数据。若 Web 在售型号不同，按 Web 实际目录确定适用范围。
- **画布分辨率**。下拉选项可能挂载到 body，父浮层把它误判成外部点击，在选中前关闭。识别属于当前触发器的列表及其选项，真正点外部才关闭。验证视频 1080p 与图片自定义尺寸，重开后值和出站参数一致。

追踪入口：src/client/VideoGenerateView.tsx、video/VideoComposer.tsx、board/BoardInspector.tsx、board/BoardComposerPopover.tsx、MusicGenerateView.tsx，src/server/video-mode-guard.ts、task-input-files.ts、capabilities.ts。

### 补充迁移 · Nano Banana 3 / 3-c（P0）

桌面版 v2.4.8 已接入，Web 分叉后需单独核查。以下为项目当前渠道协议，迁移时以 Web 渠道实际开放的型号为准。

- **模型识别**。在 Gemini 渠道模板注册 `gemini-nano-banana-3` 和 `gemini-nano-banana-3-c`。仅在 `gemini-content` 适配器且精确匹配这两个 ID 时启用专属参数。已有用户配置保留，聊天中的 banana3 通过已启用模型解析。
- **基础能力**。支持文生图、参考图编辑，最多 14 张参考图。输出尺寸 `imageSize` 可选 1K、2K、4K、8K。画幅 `aspectRatio` 可选 1:1、2:3、3:2、3:4、4:3、4:5、5:4、9:16、16:9、21:9、1:4、4:1、1:8、8:1。
- **请求映射**。沿用 `/v1beta/models/{model}:generateContent`。尺寸和画幅传入 `generationConfig.imageConfig`。专属选项统一收在 `bananaOptions`，由适配器转换。

| 选项 | 限制和上游行为 |
| --- | --- |
| transparent = true | imageConfig.background 设为 TRANSPARENT |
| googleSearch = true | 请求体顶层 tools 添加 `{ "googleSearch": {} }`，与聊天联网开关分开 |
| layers = split | 必须有参考图。提示词要求输出独立图层，保留 8K 可选，不传 imageConfig.task |
| layers = svg | 必须有参考图，仅 1K、2K。imageConfig.task 设为 SVG_LAYERING，generationConfig.responseModalities 为 TEXT、IMAGE |

Web 逐项核对工作台、画布、聊天生成与编辑、模型查询、Skill 和任务复用。切到普通 Gemini 后清除专属字段，后端拒绝不支持的 8K。按实际返回数量展示拆图结果，仅返回一张时不能宣称已拆成多张。

参考 src/shared/{banana-models,gemini-image,creative-options}.ts、src/server/{adapters,board-generation-media-node}.ts、src/server/agent-tools/image.ts。回归样例见 tests/adapters.test.ts、tests/chat-image-tool.test.ts。

## 2. 让 Agent 能查模型、接续创作

1. **发现工具**。根据用户文本、本轮附件、视频、已有图片和文档预加载对应工具组。缺能力时用 capability_search 动态补充，避免每轮塞入所有工具定义。
2. **承接短追问**。桌面原生创作模式对不超过 45 字且含“继续、再、换、改、竖屏、那个”等线索的追问，从最近一页历史回查成功的生图、改图、视频、音乐或语音工具，补载对应组。最近成功的任务计划只在相关时参考。断点恢复沿用原工具组。
3. **边界**。当前实现是工具组预加载和计划提示。完整继承上次模型、比例、主图、素材绑定和参数快照仍属增强项。Web 可按会话记录最近成功任务 ID，按需取回参数，当前明确指令优先，指代不清先澄清。不能因命中关键词自动执行付费任务。
4. **查询模型**。model_search 按 query 和 offset 分页，每页 40 条已启用创作模型。model_inspect 按搜索返回的 alias 给出详情。工作台查看 workbench.parameters，视频结合 modes、localMedia，音乐按 byMode，Agent 实际调用以 chat 工具签名为准。查询不产生生成费用。
5. **外部 MCP 可选**。桌面提供只读 stdio 查询，内部 Agent 直接用查询逻辑。Web 优先接入现有服务端工具体系，无需开放本地 app.db、文件系统或公网 MCP。

参考 src/server/agent-native-turn.ts、agent-native-tools.ts、chat-tools/{capability-search,model-query,registry}.ts、model-mcp.ts。

## 3. 忙碌时区分补充当前任务和排队下一条

| 用户意图 | 桌面行为 | Web 适配 |
| --- | --- | --- |
| “刚才那张改成竖版” | 支持补充的原生创作轮次把文字放入本轮控制器对应的队列，最多待取 5 条，Agent 在步骤之间读取并重新规划。 | 按用户、会话、运行 ID 校验。过期或不支持时提示，不把指令转交下一轮。已提交的上游任务不会被追溯修改。多实例需路由到执行实例或共享队列。 |
| “做完后再写文案” | 纯文本待发送队列，可编辑、暂停、继续、排序、移除。会话空闲逐条发送，恢复页面时暂停。 | 桌面用 sessionStorage，Web 加账号隔离和退出清理。停止、切换、异常后暂停，显式恢复。多标签页防重复提交，服务端用幂等键保护创建任务。 |

参考 src/client/ChatView.tsx、chat/{Composer,TurnQueue}.tsx、src/server/turn-instructions.ts、agent.ts、agent-native-turn.ts、routes/conversations.ts。补充和排队应有不同反馈，禁止静默改变用户意图。

## 4. 对话呈现与首页

- **步骤折叠**。连续至少两个成功的查询、阅读、计划等白名单步骤，且无素材、任务或异步结果时折叠为“已完成 N 个步骤”，有有效耗时再展示秒数。单步、失败、确认、执行中和生成产物独立显示。只改渲染，原消息和工具上下文仍保留。
- **思考动画**。发送后等待可见正文时持续显示动态品牌 Logo。空白、半截 JSON、只有工具参数的片段不显示为正文。普通文本和结构化回复分开解析。正文出现后保留已完成的推理面板并默认折叠。后台生成和等待确认有独立状态。
- **历史分页**。长会话先取最近消息，上翻按序号加载更早记录，合并去重并保留视口锚点。展示分页不应截断 Agent 所需上下文。重启仅恢复中断或有未完成消息的会话，避免重复执行已完成操作。
- **创作首页**。仅空闲、无消息、无流式内容时显示。冷白底、墨蓝山脊与朱红太阳、系统无衬线字体。输入框复用现有 Composer。四类快捷入口和两组共八张灵感封面，点击只填入提示词，用户确认发送。封面各自取景。短窗口优先保留输入和发送，逐级缩减装饰，长文和附件可在输入区内部滚动。Web 另测移动键盘、安全区和暗色模式。
- **页面加载**。画布、音乐、语音、视频按需加载。任务生命周期独立于页面挂载。

参考 src/client/chat/{rows.ts,MessageBubble.tsx,ThinkingPanel.tsx,CreationHome.tsx,creation-home.css}、src/client/public/inspiration-folio-8-v1.png、src/client/ChatView.tsx、src/server/agent-recovery.ts。移植首页时同步带上封面资源，按 Web 静态资源路径调整。

## 5. 分批验收

| 顺序 | 本地模拟验收，禁止调用付费上游 |
| --- | --- |
| 1 共享能力 | 同模型跨入口比对参数、默认值、实际请求体和重试结果。切换账号查不到别人的别名。改能力未更新文档时检查失败。 |
| 2a Banana 3 | 两个型号分别验证 14 张与超限、8K 透明背景和联网位置。无图拆分、4K 分层 SVG 拒绝。普通 Gemini 不携带专属字段。 |
| 2b 模型修正 | 万相 5×3 秒按顺序出站且复用仍有 5 段。6 段、15.001 秒拒绝。编辑不放宽。Suno 无旧版本选项。画布鼠标选择 1080p 成功。 |
| 3 Agent | 生图后说“改竖屏”可发现图片工具，切换话题不自动生图。补充指令不串轮，排队有序，断线重连不重复扣费。 |
| 4 对话 UI | 两个成功查询可展开，失败和产物始终可见。空白与协议片段仍有动效。上翻不跳动。首页两组卡片逐个核对，矮窗口加长文、多附件仍可发送。 |

可参考桌面 tests/creative-model.test.ts、model-docs.test.ts、video-reference-images.test.ts、board-image-parameters.test.tsx、thinking-panel-ui.test.tsx、chat-composer-drop.test.tsx。Web 还需独立补多租户、并发、队列、重连测试。

不直接迁移 Tauri 端口、单实例、进程守护、系统密钥文件、安装和更新配置。诊断保留期限可借鉴只清理已结束任务的过期诊断、保留任务与素材这一规则，调度方式按 Web 部署决定。

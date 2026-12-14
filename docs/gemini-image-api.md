# Gemini 生图（gemini-3.x image，Gemini Content 协议）接入 API



> - 模型 ID：`gemini-3.1-flash-image` / `gemini-3.1-flash-image-preview` / `gemini-3.1-flash-lite-image` /
>   `gemini-3-pro-image` / `gemini-3-pro-image-preview` / `gemini-nano-banana-2.1` / `gemini-nano-banana-2.1-preview` /
>   `gemini-nano-banana-3` / `gemini-nano-banana-3-c`
> - 适配器：`gemini-content`
> - 内置渠道：`tiantoken-gemini`「词元流墟-gemini生图」
> - Base URL：`https://api.tiantoken.com`
> - 鉴权：`Authorization: Bearer <key>`（env `TIANTOKEN_GEMINI_API_KEY`）；也支持
>   `authType: x-api-key` + 头名 `x-goog-api-key`（原生 Gemini 风格）
> - 同步接口：**没有异步轮询**

---

## 1. 接口一览

| 场景   | 方法     | 路径                                              | 编码                 |
| ---- | ------ | ----------------------------------------------- | ------------------ |
| 生成   | `POST` | `/v1beta/models/{model}:generateContent`        | `application/json` |
| 连接测试 | `GET`  | `/v1beta/models`                                | —                  |

`{model}` 必须 **URL 编码**（模型名里带点号和连字符，直接拼也能过，但不要省这一步）。
路径在 `src/shared/adapter-endpoints.ts:15`。

---

## 2. 请求头

| 头                 | 值                  | 说明                          |
| ----------------- | ------------------ | --------------------------- |
| `Accept`          | `application/json` | —                           |
| `Content-Type`    | `application/json` | —                           |
| `Authorization`   | `Bearer <key>`     | 预设渠道用这个；`x-api-key` 渠道改用 `x-goog-api-key` |

---

## 3. 请求体

```jsonc
{
  "contents": [{
    "role": "user",
    "parts": [
      { "inlineData": { "mimeType": "image/png", "data": "<裸 base64，不带 data: 前缀>" } },
      { "text": "把背景换成海边，保留人物" }
    ]
  }],
  "generationConfig": {
    "candidateCount": 1,
    "responseModalities": ["IMAGE"],
    "imageConfig": {
      "aspectRatio": "16:9",   // auto 时省略
      "imageSize": "2K"        // 常规 Gemini 1K / 2K / 4K；Nano Banana 3 另支持 8K
    }
  }
}
```

源码：`src/server/adapters.ts:671-680`（请求体）＋ `:157-179`（`geminiGenerationConfig()`）。

### 3.1 关键规则

1. **图在前、文在后**：参考图按顺序转成 `inlineData` part，`text` 放最后一个 part。
2. **裸 base64**：`inlineData.data` 不要带 `data:image/png;base64,` 前缀，前缀会让上游解析失败。
3. **`mimeType` 用原图真实类型**：上游对「声明类型与内容不符」有校验。
4. **`generationConfig` 整块由代码构造**：raw 里如果也写了 `generationConfig`，会先被摘出去、
   再把里面的 `imageConfig` 合进来 —— 想覆盖 `imageSize` / `aspectRatio` 请写 `generationConfig.imageConfig`。
5. raw 的其它字段（`safetySettings` 等）原样展开到 body 顶层。

### 3.2 参数表

| 字段                                  | 类型      | 取值 / 默认                          | 备注                                        |
| ----------------------------------- | ------- | -------------------------------- | ----------------------------------------- |
| `imageConfig.imageSize`             | string  | 常规 Gemini `1K` / `2K` / `4K`，默认 `2K`；Nano Banana 3 另支持 `8K` | 普通 8K 文生图只传 `imageSize: "8K"`，不是 `task: "UPSCALE"`；超分是另一任务 |
| `imageConfig.aspectRatio`           | string  | `1:1` `2:3` `3:2` `3:4` `4:3` `4:5` `5:4` `9:16` `16:9` `21:9` `1:4` `4:1` `1:8` `8:1` | Gemini 生图界面提供这些比例；`auto` 时字段省略 |
| `generationConfig.candidateCount`   | number  | = 生成数量                           | —                                         |
| `generationConfig.responseModalities` | string[] | `["IMAGE"]`（默认）/ `["TEXT","IMAGE"]` | 只要图时保持 `["IMAGE"]`                       |
| `generationConfig.seed`             | number  | 可选                               | 复现用                                       |
| `temperature` / `topP` / `topK` / `maxOutputTokens` | number | 可选                | 不填就不发（`compact()` 剔除）                     |
| `negativePrompt`                    | string  | 可选                               | **没有独立字段**：拼进 text（见 3.3）                |

**`imageSize` 的默认值从哪来**：请求方没写时，取设置里的 `geminiImageSize`，合法值就用它，
空/非法退回 `DEFAULT_IMAGE_SIZE = "2K"`（`src/server/tasks.ts:75-80`、`src/shared/types.ts:227-230`）。
这一层兜底是有意的 —— 以前漏传 `imageSize` 会被上游 400 挡住，而工作台、Agent、画布三条路都会漏。

### 3.3 负面提示词没有专用字段

Gemini 基础尺寸参数使用 `imageSize` 和 `aspectRatio`，Banana 3 专属参数见 §8。负面词会被：

1. 拼到正文末尾：`"<prompt>\n\nNegative prompt: <...>"`（`adapters.ts:672`）；
2. 同时在诊断里记进 `ignoredFields`（「负面提示词」）—— 意思是「这个渠道没有对应参数」，
   别看到这行就以为负面词丢了。

---

## 4. 参考图

| 项      | 规则                                                                     |
| ------ | ---------------------------------------------------------------------- |
| 张数上限   | Gemini Nano Banana 3 / 3-c，以及 Gemini 3.1 Flash Image / Flash Lite Image / 3 Pro Image / Nano Banana 2.1：**14 张**；其它模型默认 **8 张**（`-preview` 后缀按型号规则匹配） |
| 单张体积   | ≤ 20 MiB（`MAX_REFERENCE_IMAGE_BYTES`）                                     |
| 传法     | `inlineData` + 裸 base64，**一张一个 part**，排在最前面                              |
| 蒙版     | **不支持**                                                                |
| 压缩     | Agent / 画布路径发送前按 `{maxEdge: 2048, maxBytes: 20 MiB, quality: 92}` 重编码（`src/server/vision.ts:52`） |

额度实现在 `src/shared/image-reference-limits.ts:11-13`。

---

## 5. 响应解析

成功的响应形状：

```jsonc
{
  "candidates": [{
    "content": {
      "parts": [
        { "inlineData": { "mimeType": "image/png", "data": "<裸 base64>" } },
        { "text": "……（可能带一段说明）" }
      ]
    }
  }]
}
```

| 规则        | 说明                                                                   |
| --------- | -------------------------------------------------------------------- |
| 主路径       | 递归取 `candidates[].content.parts[].inlineData.data`（兼容 `inline_data`）    |
| 兜底        | 同一套候选提取器还认 `url` / `b64_json` / `image_url.url` / data URI / Markdown `![]()` |
| MIME 校正   | **落盘前按字节头二次校正**（`task-output-files.ts:194`）：Gemini 的 `inlineData` 经常把 JPEG 标成 `image/png`（base64 以 `/9j/` 开头） |
| 只要图       | `responseModalities` 必须是 `["IMAGE"]`；带了 `TEXT` 会多出文本 part（不影响出图，但会让解析多走一步） |

---

## 6. 完整调用流程（curl 示意）

```bash
BASE=https://api.tiantoken.com
KEY=<YOUR_API_KEY>
MODEL=gemini-3.1-flash-image

# 文生图
curl -s -X POST "$BASE/v1beta/models/$MODEL:generateContent" \
  -H "Authorization: Bearer $KEY" \
  -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{
    "contents": [{ "role": "user", "parts": [{ "text": "海边日落，胶片质感" }] }],
    "generationConfig": {
      "candidateCount": 1,
      "responseModalities": ["IMAGE"],
      "imageConfig": { "aspectRatio": "16:9", "imageSize": "2K" }
    }
  }'

# 图生图（参考图放 parts 最前面，裸 base64）
curl -s -X POST "$BASE/v1beta/models/$MODEL:generateContent" \
  -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "contents": [{ "role": "user", "parts": [
      { "inlineData": { "mimeType": "image/jpeg", "data": "<BASE64>" } },
      { "text": "把背景换成海边，保留人物" }
    ]}],
    "generationConfig": { "candidateCount": 1, "responseModalities": ["IMAGE"], "imageConfig": { "imageSize": "2K" } }
  }'
```

---

## 7. 出图与预期不一致 / 常见错误

| 症状                                    | 真正原因                                                       | 修法                                          |
| ------------------------------------- | ---------------------------------------------------------- | ------------------------------------------- |
| `imageSize` 被上游拒绝 | `imageSize` 档位对当前模型不可用 | 普通模型用 1K / 2K / 4K；Nano Banana 3 文生图可用 8K。分层 SVG 使用 `task: "SVG_LAYERING"`，文档示例为 1K / 2K |
| `400` 提到 aspectRatio                  | 选了模型不认的档位（如老模型的 21:9）                                      | 换 `16:9` / `1:1` 等常用档位                       |
| 参考图里的人物/风格完全没被用上                      | `inlineData.data` 带了 `data:` 前缀，或 MIME 写错（把 JPEG 标成 PNG）    | 传裸 base64 + 真实 MIME                         |
| 负面词没效果                                | Gemini 没有负面词字段，只能拼进正文                                       | 写进 prompt，别指望独立字段                            |
| 返回 200 但没有图 | `responseModalities` 未包含 `IMAGE` | 至少传 `["TEXT","IMAGE"]` 或 `["IMAGE"]`；分层和搜索可能同时返回文字 |
| 参考图超过 14 张报错                          | 额度按模型：14 / 8                                              | 减到额度内或换模型                                    |
| 落盘的图打不开 / 扩展名不对                       | 上游把 JPEG 标成 `image/png`                                     | 已按字节头校正；自己拼接口时要自己做这一步                        |
| 上游报「参考图格式与内容不匹配」                      | 声明的 `mimeType` 和真实字节不符                                     | 用 `detectImageMime` 那类字节头判断后再填             |
| 请求超时                                  | 生图默认超时 **5 分钟**（可配 10 秒–30 分钟）                              | 4K / 多图时调高 `timeoutSeconds`                  |

---

## 8. 限额与注意事项

- `imageSize` 常规档位为 **1K / 2K / 4K**，默认 **2K**；Nano Banana 3 / 3-c 生图另支持 **8K**。`8K` 是输出分辨率，不是 `UPSCALE`。
- Gemini 生图比例见 §3.2；界面共享 14 种比例档位。上游实际可用取决于具体型号和渠道。
- 参考图：Nano Banana 3 / 3-c、Gemini 3.1 Flash Image / Flash Lite Image / 3 Pro Image / Nano Banana 2.1 为 **14 张**，其它模型 **8 张**；单张输入 ≤20 MiB。不支持蒙版。
- Nano Banana 3 专属参数：透明背景、联网（顶层 `tools: [{"googleSearch":{}}]`）、图层拆分提示词和分层 SVG（`imageConfig.task: "SVG_LAYERING"`）。SVG 示例使用 1K / 2K；接口实测返回可包含独立 SVG 与 PNG 预览，也可能先有 `toolCall` / `toolResponse` parts。
- 生成产物与参考输入分别限额：普通图片结果最多 **30 MiB**；Nano Banana 3 / 3-c 的 **8K** 结果最多 **100 MiB**。参考图片仍按单张 ≤20 MiB 校验。

- 提示词上限 20000 字符，高级 JSON ≤64 KB。同步生成无可续查的上游任务 ID，重新提交可能再次计费。

## 9. 代码落点

| 文件                                       | 作用                                              |
| ---------------------------------------- | ----------------------------------------------- |
| `src/server/adapters.ts:671-680`         | `contents` / `parts` 组装、负面词拼接                    |
| `src/server/adapters.ts:157-179`         | `geminiGenerationConfig()`：`generationConfig` 与 `imageConfig` |
| `src/shared/adapter-endpoints.ts:15`     | 默认提交路径 `{model}:generateContent`                  |
| `src/shared/channel-fields.ts:58-59`     | 基础尺寸字段 `imageSize` / `aspectRatio`                   |
| `src/shared/image-reference-limits.ts:11-13` | 参考图额度 14 / 8                              |
| `src/server/tasks.ts:75-80`              | `resolveImageSize()`：`imageSize` 缺省兜到 2K         |
| `src/server/vision.ts`                   | 字节头识别真实 MIME、参考图重编码                              |
| `src/server/task-output-files.ts:194`    | 落盘前按字节头二次校正 MIME                                |

相关文档：`docs/gpt-image-api.md`（OpenAI Images 协议）、`docs/suno-music-api.md`、
`docs/wan3.0-video-api.md`、`docs/minimax-video-api.md`。

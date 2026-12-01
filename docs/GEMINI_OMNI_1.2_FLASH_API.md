# gemini-omni-1.2-flash 接口实测报告（词元流墟 / tokenmarket）

> 测试日期：2026-11-30
> 文档来源：https://tokenmarket.apifox.cn/540579871e0
> Base URL：`https://api.tiantoken.com`
> 测试 key：已脱敏（本文不记录完整 key）
> 真实消耗：**2 次视频生成任务**（用户确认的最小范围）

---

## 1. 结论速览

| 问题 | 结论 |
|---|---|
| 文生视频能否用？ | ✅ 可用，实测 3 秒 720p 成功 |
| 图生视频能否用？ | ✅ **可用**，文档没写，但实际字段 `images: []string` 生效 |
| 首尾帧（first/last frame）？ | ⚠️ **Google 官方支持**（3～10 秒），但词元流墟网关的相关字段均不存在，**该中转站不可用**；详见第 7 节 |
| 参考图多张？ | ⚠️ `images` 是数组，语法上支持多张，**未做真实多图测试** |
| 请求模型名 vs 返回模型名 | 请求 `gemini-omni-1.2-flash`，返回 `omni-1.2-svip`（网关内部映射） |
| 输出规格 | 3 秒 720p 实测：1280×720 / 24fps / H.264 + AAC 立体声 |
| 生成耗时 | 约 68～90 秒（3 秒视频） |

---

## 2. 接口定义

### 2.1 创建任务

```
POST https://api.tiantoken.com/v1/videos
```

Headers：

| Header | 值 | 说明 |
|---|---|---|
| `Authorization` | `Bearer <sk-token>` | 必填 |
| `New-Api-User` | `1` | 文档示例要求，建议带上 |
| `Content-Type` | `application/json` | 必填 |

#### 已确认的请求字段

| 字段 | 类型 | 必填 | 实测结论 |
|---|---|---|---|
| `model` | string | ✅ | 固定 `gemini-omni-1.2-flash`；网关层校验，缺失报 `Model name not specified` |
| `prompt` | string | ✅ | 缺失报 `{"code":"invalid_request","message":"prompt is required"}` |
| `seconds` | string | ❌ | 文档写 3～15 的整数字符串（如 `"3"`）；传数字会报 Go 类型错误，必须传字符串 |
| `resolution` | string | ❌ | 文档说固定 `"720p"`；类型未从错误信息确认，按文档传即可 |
| `aspect_ratio` | string | ❌ | `"16:9"` / `"9:16"`；文档称 3～10 秒支持两者，11～15 秒仅 9:16（**未实测边界**） |
| `images` | **[]string** | ❌ | **隐藏字段，本次实测确认生效**：公开可访问的 HTTP(S) 图片 URL 数组 |
| `size` | string | ❌ | 隐藏字段，文档明确说"无需填写"；已确认结构体存在，未实测作用 |

#### 探测到不存在的字段

以下字段传给网关时**不触发任何结构体类型错误**（请求因缺 prompt 被拒），说明适配器结构体里没有它们，或被直接忽略：

```
image, image_url, image_urls, first_frame_url, last_frame_url,
first_frame, last_frame, start_frame, end_frame,
video_url, video, reference_images, ref_images, reference_image, ref_image,
duration, duration_seconds, seed, storage, negative_prompt, system_prompt,
quality, style, fps, task, generation_config, labels, audio, sound,
watermark, enhance_prompt, camera_control, motion_strength, loop, n,
num_videos, output_format, aspectRatio, t2v, i2v, prompt_override,
image_size, frame_rate, sample_count, enable_audio, with_audio,
generate_audio, aspect, ratio, width, height, frame, frames, url, urls,
media, inputs, input, end_frame, motion, camera, motion_amplitude,
seed_value, webhook, callback, response_format, format, image_strength,
guidance_scale, steps, enhance, upscale
```

> 说明：字段枚举方式是利用 Go `json.Unmarshal` 的类型错误信息（`.Alias.<字段> of type ...`），**所有探测请求都故意缺少 `prompt`，不可能创建任务，不消耗生成额度**。
> 其中 `video_url`、`video`、`quality` 三个字段探测时遇到网关限流，未拿到确定结论，标注为"未确认"而非"不支持"。

### 2.2 查询任务

```
GET https://api.tiantoken.com/v1/videos/{task_id}
```

Headers：`Authorization: Bearer <sk-token>`、`New-Api-User: 1`

状态流转实测：`queued` → `in_progress` → `completed`（进度 0 → 30/20 → 100）。
不存在的任务返回 `{"code":"task_not_exist","message":"task_not_exist"}`（HTTP 400）。

---

## 3. 响应结构（实测）

### 3.1 创建响应

```json
{
  "aigc": {
    "Label": 1,
    "ContentProducer": "TokenBazaar",
    "ProduceID": "MS-20261130143245-d5d73cd6d69bfe",
    "ContentPropagator": "TokenBazaar",
    "PropagateID": "MS-20261130143245-d5d73cd6d69bfe",
    "ReservedCode1": "",
    "ReservedCode2": ""
  },
  "id": "task_HkaQvCUyRdRWAc4CnFG275QG18n6HYfa",
  "task_id": "task_HkaQvCUyRdRWAc4CnFG275QG18n6HYfa",
  "object": "video",
  "model": "omni-1.2-svip",
  "status": "queued",
  "progress": 0,
  "created_at": 1796020365
}
```

注意点：

- `aigc` 字段文档未写，是 AI 生成内容标识（Label=1，Producer=TokenBazaar），接入时建议保留。
- `model` 回显的是 `omni-1.2-svip`，与请求的 `gemini-omni-1.2-flash` 不同，不要用回显值做模型名校验。
- `id` == `task_id`。

### 3.2 完成响应

```json
{
  "aigc": { "...": "同上" },
  "id": "task_QZR3nBgOwxOKIQZQi63jR7iiswDTpe7I",
  "model": "omni-1.2-svip",
  "object": "video",
  "status": "completed",
  "progress": 100,
  "video_url": "https://xinchenkuajingai.top/custom/video-download/task_4dlbmNS507RC6F9nuWG71fje9djEeaur.mp4",
  "created_at": 1796020481,
  "completed_at": 1796020549,
  "download_url": "https://xinchenkuajingai.top/custom/video-download/task_4dlbmNS507RC6F9nuWG71fje9djEeaur.mp4"
}
```

注意点：

- `video_url` 和 `download_url` 是同一个地址，**两个都返回**。
- 下载链接里的 task id 与任务的 `id` **不同**（上游内部 ID），不要拿它去查任务。
- 下载链接首次请求可能返回 **503**（实测连续 3 次 503，稍后重试即 200），接入时务必做重试。

---

## 4. 实测记录（共 2 次生成）

| # | 模式 | 请求要点 | 任务 ID | 结果 |
|---|---|---|---|---|
| T1 | 文生视频 | prompt=纸飞机从桌面起飞，3 秒 / 720p / 16:9 | `task_HkaQvCUyRdRWAc4CnFG275QG18n6HYfa` | ✅ completed，约 90 秒 |
| T2 | 图生视频 | 同 prompt + `images:["https://fastly.picsum.photos/id/10/512/512.jpg?hmac=..."]`，3 秒 / 720p / 16:9 | `task_QZR3nBgOwxOKIQZQi63jR7iiswDTpe7I` | ✅ completed，68 秒 |

**画面验证**：

- T1 首帧：白色纸飞机停在木桌上，旁边蓝色玻璃 —— 与 prompt 一致。
- T2 首帧：森林与蓝色海景 —— 与输入图片高度一致，**证明 `images` 字段真实生效**，不是被忽略。
- 两段视频元数据均为：3.03 秒 / 1280×720 / 24fps / H.264 + AAC 48kHz 立体声；T1 约 1.8 MB，T2 约 3.2 MB。

**curl 示例（图生视频，已脱敏）**：

```bash
curl -sS -X POST 'https://api.tiantoken.com/v1/videos' \
  -H 'Authorization: Bearer <YOUR_SK_KEY>' \
  -H 'New-Api-User: 1' \
  -H 'Content-Type: application/json' \
  -d '{
    "model": "gemini-omni-1.2-flash",
    "prompt": "A slow cinematic dolly forward over a dense green forest toward a calm blue sea under a clear sky, matching the reference image.",
    "seconds": "3",
    "resolution": "720p",
    "aspect_ratio": "16:9",
    "images": ["https://example.com/your-image.jpg"]
  }'
```

---

## 5. 限制与注意事项

1. **图片必须公开可访问**：`images` 只接受公开 HTTP(S) URL。本站 `/api/upload` 图床接口实测 404，文档示例里的 `imageproxy.zhongzhuan.chat` 图片也 404；本次用 `picsum.photos` 公开图成功。
2. **网关限流**：高频探测时返回 `access_denied: The request has exceeded the access rate limit`，约 20 次/分钟阈值。接入时做指数退避。
3. **下载链接不稳定**：503 需重试。
4. **计费口径未知**：本站文档未给该模型的单价；按 3 秒 720p 跑了 2 次。不要假设失败任务免费或收费。
5. **未验证项**（如需接入再决定是否补测）：
   - `images` 传多张（2～10 张）时的参考图效果与互斥规则；
   - 11～15 秒是否真的只能 9:16；
   - `size` 字段的实际作用；
   - `resolution` 是否支持 360p / 1080p / 4k（各中转站实现可能不同）；
   - 失败任务的计费行为。

---

## 6. 接入 ChatCanvas 的建议（未实施）

- 在渠道配置中新增自定义 Base URL `https://api.tiantoken.com`，模型 ID 填 `gemini-omni-1.2-flash`，header 带 `New-Api-User: 1`。
- 当前项目的视频渠道适配器以 `/v1/videos` 创建 + `GET /v1/videos/{id}` 轮询为主，与该接口形态接近，但需确认现有适配器是否能透传 `images` 数组与 `seconds` 字符串类型。
- 轮询状态映射：`queued` / `in_progress` → 进行中；`completed` → 成功；取 `video_url` 或 `download_url`。
- 保留 `aigc` 字段用于合规标识。
- 本次只做了接口测试与文档整理，**未改动任何项目代码**。

---

## 7. Google 官方支持的能力（与词元流墟中转站对比）

> 来源：Google Cloud 官方模型页 `cloud.google.com/gemini-enterprise-agent-platform/models/gemini/omni-1-2-flash`
> 以及官方视频概览页 `docs.cloud.google.com/gemini-enterprise-agent-platform/models/video/overview`。
> 模型于 2026-11-05 GA，Google 官方支持的能力远多于词元流墟这一条 `/v1/videos` 接口。

### 7.1 官方任务类型（`generation_config.video_config.task`）

| task | 能力 | 时长 | 输入要求 | 词元流墟是否可用 |
|---|---|---|---|---|
| `text_to_video` | 文生视频（带同步音频） | 3～15 秒（默认 10 秒） | 文本 prompt | ✅ 实测通过（`images` 不传） |
| `image_to_video` | 单图首帧生视频 **或** 首尾帧插值 | 1 张图：3～15 秒；2 张图：3～10 秒 | 1～2 张图 + prompt | ⚠️ 单图走 `images` 实测通过；**首尾帧字段不存在，不可用** |
| `reference_to_video` | 参考图/参考视频引导（角色、物体、风格、运镜） | 3～15 秒 | 最多 6～10 张图 和/或 3 个参考视频（≤10s 输出）；11～15 秒时最多 1 个参考视频 | ⚠️ `images` 传多张理论可用（未实测）；**参考视频字段不存在** |
| `edit` | 视频编辑（保留未提及的画面和音频） | 3～15 秒 | 1 个输入视频（或 `--previous-interaction-id`）+ 最多 2 张参考图 + prompt | ❌ 无视频输入字段 |
| `extend` | 视频续写（用末尾 10 秒作上下文） | 每轮 3～10 秒（默认 10 秒） | 1 个输入视频 + 最多 2 张参考图 + prompt | ❌ 不支持 |
| `upscale` | 独立视频放大（360p→720p/1080p；720p→1080p/4k） | 保持输入时长（≤15 秒） | 1 个输入视频 + 目标分辨率 | ❌ 不支持 |

### 7.2 官方规格（Google 官方，非中转站）

| 项目 | 官方规格 |
|---|---|
| 输出分辨率 | 360p / 720p（默认）/ 1080p / 4k，24 fps |
| 宽高比 | 16:9（默认）/ 9:16 |
| 输出时长 | 生成与编辑 3～15 秒；首尾帧 3～10 秒；续写每轮 3～10 秒 |
| 每 prompt 视频数 | 最多 3 个 |
| 参考图片 | 最多 10 张（Gemini Enterprise / Vertex AI），Gemini API 最多 6 张；单张 20 MB（inline）/ 30 MB（GCS）；支持 PNG/JPEG/WebP/HEIC/HEIF |
| 参考视频 | 最多 3 个（≤10 秒输出）；11～15 秒时最多 1 个 |
| 音频 | **支持同步语音、音乐、音效**（官方明确支持 sound generation） |
| 输入视频 | 最长 15 秒（编辑/放大）；视频理解最长 10 分钟 |
| Token 限制 | 输入 131,072 / 输出 260,640（Vertex AI） |
| 可复现 | `generation_config.seed` 官方支持 |
| 计费追踪 | `labels` 自定义元数据标签官方支持 |
| 交付方式 | inline base64 / Files API URI / GCS `gcs_uri`（>4MB 或 >720p 推荐 URI） |
| 水印 | 嵌入不可见 SynthID（画面 + 音频） |
| API 形态 | **Interactions API**（`client.interactions.create`）；GenerateContent / Chat Completions API 均不支持 |
| 区域 | `global` |
| 不支持 | 独立音频输入输出、图片生成/编辑、System instructions、结构化输出、Function calling、Grounding、Tuning |

### 7.3 关键差异总结

- **官方能力面**：文生视频 / 首帧图生视频 / 首尾帧 / 参考图生视频 / 视频编辑 / 视频续写 / 视频放大，共 7 类，且带同步音频。
- **词元流墟实际暴露**：只有文生视频 + 图片数组生视频（`images`），无首尾帧、无视频输入、无 seed、无 1080p/4k、无续写/编辑/放大。
- 因此若项目要接入**完整**的官方能力，需要走 Google Interactions API（或支持这些能力的其它中转站接口），而不是当前这条 `/v1/videos`。
- 各中转站私有实现差异很大（如 hiapi.ai 的首尾帧用 `first_frame_url`/`last_frame_url` 字段、apimodels.app 也用同名字段），接入时务必按目标服务商文档实测，不要套用官方字段名。

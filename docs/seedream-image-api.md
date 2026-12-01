# 豆包生图（Seedream 5.5 / 5.0 Pro）接入 API



> - 模型 ID：`doubao-seedream-5-5` / `doubao-seedream-5-0-pro-260628`
>   （5-5 的回执里真实后端是 `doubao-seedream-5-5-261028`，只是别名，不用单独配）
> - 适配器：`seedream-image`
> - 内置渠道：`tiantoken-seedream`「词元流墟-豆包生图」
> - Base URL：`https://api.tiantoken.com`
> - 鉴权：`Authorization: Bearer <key>`（env `TIANTOKEN_SEEDREAM_API_KEY`）
> - 同步接口：**没有异步轮询**，一个请求等到图回来
> - 事实来源：`SEEDREAM_HANDOFF.md` 的 2026-11-20 实测（消耗 11 张图；400/502/504 不计费，
>   多条结论靠免费报错换来）＋ 代码复核

---

## 1. 接口一览

| 场景        | 方法     | 路径                             | 说明                         |
| --------- | ------ | ------------------------------ | -------------------------- |
| 生成（文生/图生） | `POST` | `/v1/images/generations`（JSON） | **唯一可用入口**                 |
| Ark 原生路径  | `POST` | `/api/v3/images/generations`   | 实测与 `/v1` **行为完全一致**，没有额外能力 |
| 连接测试      | `GET`  | `/v1/models`                   | —                          |

> ⚠️ **`/v1/images/edits` 会静默丢弃参考图。** 实测：multipart 传一张 4KB PNG，
> 返回 **HTTP 200 并出图**，但 `usage.input_images: 0`，画面是凭空生成的，和你上传的图毫无关系。
> 它不报错、不提示，直接当文生图跑 —— 这是这套接口里最难排查的坑。
> 所以豆包生图**必须**走 generations 的 `image` 字段，模型也单独用 `seedream-image` 适配器，
> 不要塞进 `openai-images` 渠道（那边「有参考图自动切 edits」的规则会踩中这个坑）。

---

## 2. 请求头

| 头                 | 值                  | 说明 |
| ----------------- | ------------------ | -- |
| `Authorization`   | `Bearer <key>`     | 渠道密钥 |
| `Accept`          | `application/json` | — |
| `Content-Type`    | `application/json` | JSON 请求（豆包生图没有表单形态） |

---

## 3. 请求体

```jsonc
{
  "model": "doubao-seedream-5-5",
  "prompt": "雨后的老城区街道，青石板反光",
  "size": "2048x2048",          // 或 "1K" / "1.5K" / "2K" 预设
  "image": "https://…/ref.png", // 单张传字符串，多张传数组；无参考图时整个字段去掉
  "watermark": false,           // ⚠️ 上游默认 true，会烧「AI生成」角标进图
  "response_format": "url"      // url / b64_json
}
```

源码：`src/server/adapters.ts:602-607`。

### 3.1 参数表

| 字段                | 类型             | 取值 / 默认                                          | 备注                                        |
| ----------------- | -------------- | ------------------------------------------------ | ----------------------------------------- |
| `model`           | string         | 见开头两个 ID                                         | 渠道模型列表外的会被本地拦掉                            |
| `prompt`          | string         | —                                                | 必填                                        |
| `size`            | string         | `宽x高`，或预设 `1K` / `1.5K` / `2K`                    | 见 §4；预设**不等于方图**                            |
| `image`           | string 或 string[] | 公网 URL 或 base64 data URI                       | 1 张 → 字符串；多张 → 数组；上限 **10**               |
| `watermark`       | boolean        | 应用默认 **`false`**；**上游默认 `true`**                  | 不传就带「AI生成」角标，产品级差异                        |
| `response_format` | string         | `url`（应用默认）/ `b64_json`                         | b64 响应可达 1.9 MB，落库与传输都更重                  |

### 3.2 不发、也不该指望的字段

| 字段                                | 真相                                        |
| --------------------------------- | ----------------------------------------- |
| `n`                               | 两个模型一次只出一张；应用侧 `count` 必须为 1，多图走拆单（§6）    |
| `negative_prompt`                 | 渠道字段表里没有这一项，界面上也不出现；传了没有官方语义              |
| `quality` / `output_format` / `seed` | 未验证；适配器不发                                |
| `sequential_image_generation`     | **两个模型都不支持**，400 `not supported by the current model` |
| `mask` / 蒙版                       | 不支持                                       |
| `raw` 高级 JSON                     | **这个适配器不展开 raw**：配了也不会进请求体；要加字段只能改代码（`adapters.ts:603-607` 只拼 5 个字段） |

---

## 4. 尺寸：不是白名单，是「面积区间 + 宽高比区间」

上游校验两条硬约束：

| 约束   | 范围                          |
| ---- | --------------------------- |
| 总像素  | **921,600 – 4,624,220**（约 960×960 起步） |
| 宽高比  | **1:16 – 16:1**              |

所以 `999x999` 能出（真出 999×999 PNG），`800x800`（640,000 像素）直接被拒：
`400 image area must be at least 921600 pixels`，`param: "size"`。应用侧在提交前就用同一套规则算，
不合法时给中文报错（`src/shared/seedream.ts` 的 `seedreamSize()`）。

**预设档位 × 画幅对照**（应用会挑好具体 `宽x高` 再发）

| 画幅    | 1K        | 1.5K        | 2K          |
| ----- | --------- | ----------- | ----------- |
| 1:1   | 1024×1024 | 1536×1536   | 2048×2048   |
| 4:3   | 1152×864  | 1792×1344   | 2368×1776   |
| 3:4   | 864×1152  | 1344×1792   | 1776×2368   |
| 16:9  | 1424×800  | 2048×1152   | 2816×1584   |
| 9:16  | 800×1424  | 1152×2048   | 1584×2816   |
| 3:2   | 1248×832  | 1872×1248   | 2496×1664   |
| 2:3   | 832×1248  | 1248×1872   | 1664×2496   |
| 21:9  | 1568×672  | 2352×1008   | 3136×1344   |

- 不选画幅、只给预设时，**预设字符串原样发出**：实测 `size: "1K"` 出的是 **1248×832**（3:2 那档），
  不是正方形 —— 做参数面板时别承诺「1K 就是方图」。
- 默认档：`SEEDREAM_DEFAULT_SIZE = "2K"`；给了画幅就按上表换算。

---

## 5. 参考图

| 项    | 规则                                                        |
| ---- | --------------------------------------------------------- |
| 传法   | `image` 字段：1 张传字符串，多张传数组（**不要**用表单的 `image[]` part） |
| 格式   | 公网 URL ✅、base64 data URI ✅（两种都返回 `usage.input_images: 1`） |
| 上限   | **10 张**（`SEEDREAM_REFERENCE_LIMIT`）                       |
| 压缩   | 大图建议先压到 2048 长边或改走公网 URL；小图（几十 KB）直传没问题         |

**怎么确认参考图真被吃了**：看回执 `usage.input_images`。应用把它写进任务诊断：

| 回执情况                | 诊断提示                          |
| ------------------- | ----------------------------- |
| `input_images = 0`  | 「上游报告未使用参考图（提交 N 张）」—— 多半是走错端点 |
| `input_images < 请求张数` | 「上游报告使用 X/N 张参考图」             |
| 没有 `usage`          | 「上游未提供参考图用量」                  |

（`src/server/seedream-result.ts`）

---

## 6. 一次只能出一张：多图靠「拆单」

- 上游不支持 `sequential_image_generation`，`n > 1` 也没被验证过；
- 应用侧 `count ≠ 1` 直接报 `IMAGE_BATCH_REQUIRED`「豆包生图每次请求只生成一张，请使用单图拆单批量入口」；
- 工作台要 N 张时走 `POST /api/generations/image-batch`，服务端拆成 N 个独立任务
  （各自的任务 ID、诊断、重试输入，互不影响；`src/server/image-batch.ts`）。

---

## 7. 响应解析

标准 OpenAI Images 形状：

```jsonc
{
  "model": "doubao-seedream-5-5-261028",
  "created": 1795170168,
  "data": [{ "url": "https://…/output.png" }],   // 或 { "b64_json": "…" }
  "usage": { "input_images": 1, "generated_images": 1, "output_tokens": 4096, "total_tokens": 4096 }
}
```

| 项        | 规则                                                              |
| -------- | --------------------------------------------------------------- |
| 图片地址     | `data[].url` 或 `data[].b64_json`；候选提取器也认 data URI 与 Markdown 图片链接 |
| 真实后端     | 顶层 `model` 回执（5-5 会映射成 `doubao-seedream-5-5-261028`），诊断里显示为「上游模型」 |
| 计费线索     | `usage.generated_images` / `output_tokens`（随尺寸变，3600–4096 量级）     |
| **URL 后缀不可信** | 5.0-pro 的 url 以 `.png` 结尾，实际字节是 **JPEG** → 落盘按文件头判断扩展名，否则「PNG 打不开」 |

---

## 8. 完整调用流程（curl 示意）

```bash
BASE=https://api.tiantoken.com
KEY=<YOUR_API_KEY>

# 1) 文生图（2K 方图）
curl -s -X POST "$BASE/v1/images/generations" \
  -H "Authorization: Bearer $KEY" \
  -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{"model":"doubao-seedream-5-5","prompt":"雨后的老城区街道","size":"2048x2048","watermark":false,"response_format":"url"}'

# 2) 图生图（单张参考图，base64）
curl -s -X POST "$BASE/v1/images/generations" \
  -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"doubao-seedream-5-5","prompt":"改成水彩风格","size":"2048x2048","watermark":false,"image":"data:image/png;base64,<BASE64>"}'

# 3) 多参考图（数组）
curl -s -X POST "$BASE/v1/images/generations" \
  -H "Authorization: Bearer $KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"doubao-seedream-5-0-pro-260628","prompt":"把两张图的人物放进同一个场景","size":"2K","watermark":false,"image":["https://…/a.png","https://…/b.png"]}'
```

---

## 9. 出图与预期不一致 / 常见错误

| 症状                                     | 真正原因                                                   | 修法                                        |
| -------------------------------------- | -------------------------------------------------------- | ----------------------------------------- |
| 传了参考图，成图完全无关                           | 走了 `/v1/images/edits`（multipart）→ 参考图被静默丢弃，`input_images: 0` | 用 `seedream-image` 适配器走 generations + `image` 字段 |
| 图上有「AI生成」角标                            | 没传 `watermark: false`，上游默认 `true`                          | 显式传 `false`（应用默认已关）                      |
| `400 image area must be at least 921600 pixels` | 尺寸太小（如 800×800）                                          | 面积 ≥ 921,600；用上表档位                        |
| `400` 提到 size 无效                       | 宽高比超出 1:16–16:1，或总像素超 4,624,220                          | 收窄比例或换档位                                  |
| 落盘是 PNG 却打不开                            | URL 后缀是 `.png`，真实字节是 JPEG                                 | 按文件头判断扩展名                                 |
| `400 not supported by the current model`（`sequential_image_generation`） | 两个模型都不支持「一次多图」                                          | 要 N 张就走 `/api/generations/image-batch` 拆单 |
| `404 Invalid URL`                       | 路径写成了 `/v1/images/generation`（单数）                          | 用 `/v1/images/generations`                 |
| 偶发 `502` / `504`                        | 网关瞬时故障（实测同一组合分开各测都成功）                                    | 先原样重试一次，再判断「不支持」                          |
| 选 `1K` 出来不是方图                           | 预设只定档位，比例由提示词/默认决定（`1K` 实测 1248×832）                     | 要方图就显式给 `1024x1024`                        |

---

## 10. 限额与注意事项

- 参考图 **10 张**；单次 **1 张**；尺寸面积 **921,600–4,624,220**，宽高比 **1:16–16:1**。
- 提示词上限 20000 字符（路由 zod）；**`raw` 高级 JSON 在豆包适配器里不生效**，别指望用它透传 `seed` 之类字段。
- **`watermark` 必须显式 `false`** —— 这是唯一会让成品带平台标的地方。
- 同步接口：没有任务 ID、没有轮询；失败重试前先看诊断里的「上游模型 / 参考图 X/Y / 生成张数」。
- 实测耗时：5-5 约 16–68 秒，5.0-pro 约 21–121 秒（1K 预设那次最慢）。默认超时 5 分钟够用。

---

## 11. 代码落点与探测脚本

| 文件                                      | 作用                                                        |
| --------------------------------------- | --------------------------------------------------------- |
| `src/server/adapters.ts:602-607`        | 豆包请求体（只有 5 个字段，没有 edits 分支）                              |
| `src/shared/seedream.ts`                | 模型 ID、尺寸换算（面积/比例校验）、`SEEDREAM_SIZE_HINT`                 |
| `src/server/tasks.ts:232-238`           | `count≠1` 拦成 `IMAGE_BATCH_REQUIRED`；尺寸与默认水印在落库前定稿             |
| `src/server/image-batch.ts`             | 拆单：N 次 `create({ count: 1 })`，`allSettled`                  |
| `src/server/seedream-result.ts`         | 回执元数据 + 「参考图未被使用」警告                                        |
| `src/shared/image-reference-limits.ts:5` | 参考图额度 10（含 `doubao-seedream-5-5-261028` 日期别名）               |
| `src/shared/provider-presets.ts:157-168` | 「词元流墟-豆包生图」预设、`TIANTOKEN_SEEDREAM_API_KEY`                |

探测脚本（`artifacts/`，未进 git）：

```bash
node artifacts/probe-seedream.mjs --model=doubao-seedream-5-5 --size=1024x1024 --watermark=false
node artifacts/probe-seedream.mjs --model=doubao-seedream-5-5 --ref=path/to.png --prompt="改成水彩"
node artifacts/probe-seedream-edits.mjs --model=doubao-seedream-5-0-pro-260628   # 复现 edits 丢图

# Git Bash 里传 --path=/api/... 会被 MSYS 改写，必须关掉路径转换
export MSYS2_ARG_CONV_EXCL='*'
```

相关文档：`docs/gpt-image-api.md`（OpenAI Images 协议）、`docs/gemini-image-api.md`、
`docs/suno-music-api.md`、`docs/wan3.0-video-api.md`、`docs/minimax-video-api.md`。

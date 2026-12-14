# 豆包生图（Seedream 5.0 Pro）接口更新实测 · 2026-12-08

> 文档来源：https://tokenmarket.apifox.cn/521970005e0
> 端点：`POST https://api.tiantoken.com/api/v3/images/generations`（与 `/v1/images/generations` 等价）
> 测试 key：已脱敏
> 真实消耗：**9 张图**（T1 + T2 + T3 + T5 各 1 张；T4 图层分解 5 张）。另有 1 次 400 失败请求（不计费）。
> 项目已有旧记录见 `SEEDREAM_HANDOFF.md`（2026-11-20），本文只记录**新增/变化**部分。

---

## 1. 这次更新的实际内容

文档新增了 5 个参数字段，网关已识别。实测结论：

| 参数 | 类型 | 零消耗探测 | 真实测试 | 结论 |
|---|---|---|---|---|
| `layer_decomposition` | bool | ✅ 网关认识；要求恰好 1 张输入图 | ✅ T4 | **真实生效**，返回 1 底图 + N 图层，每层带 bbox/name/description |
| `optimize_prompt_options.mode` | `standard`/`fast` | ✅ 非法值报 `must be one of: standard, fast` | ✅ T2/T3 | **生效**，fast 15 秒 vs standard 35 秒；`revised_prompt` 未返回 |
| `background` | **字符串** | ⚠️ 文档写对象 `{"mode":...}`，网关实际要求字符串 | ✅ T1 | **真实生效**，输入图必须带透明像素，输出 RGBA 保留透明 |
| `output_format` | `jpeg`/`png` | ✅ | ✅（随 T1/T2 测） | 生效 |
| `n` | uint | ✅ 网关认识 | ✅ T5 | **静默忽略**：传 `n:3` 仍只返回 1 张，按 1 张计费 |

**仍不支持（与 11-20 记录一致）：**
- `sequential_image_generation: auto` → 400 `not supported by the current model`
- `sequential_image_generation_options` → 400 `not supported by the current model`
- `tools: [{type:"seed_1_6_tools"}]` → 400 `not supported by the current model`（文档说仅 5.0 lite 支持）
- `seed` → 文档未列，网关接受但**未验证是否真生效**（本次没测）

**模型列表（`/v1/models`）**：仍只有 `doubao-seedream-5-5` 和 `doubao-seedream-5-0-pro-260628`，**没有新模型**。文档示例里的 `doubao-seedream-5-0-pro-260628` 就是现有模型。

---

## 2. 关键发现与坑

### 2.1 `background` 的文档与实现不一致

文档写的是对象：

```json
"background": {"mode": "transparent"}
```

实际网关要求是**字符串**：

```json
"background": "transparent"
```

传对象会返回模糊的 `One or more parameters specified in the request are not valid`。
传字符串才进入正确校验：`transparent background requires exactly one input image`。

### 2.2 透明背景要求输入图本身带透明像素

实测报错：

```
The parameter `image` specified in the request are not valid:
transparent background requires a PNG input with at least one transparent pixel.
```

用官方示例图（实心 PNG）直接 400。必须用本身就有 alpha=0 像素的 PNG 作输入。
本次用 PIL 生成 768×768 RGBA 测试图（alpha 范围 0–255），请求里转 base64 data URI 传入，成功。

### 2.3 图层分解真实输出结构

T4 用文档示例图 + `<bbox>` prompt，`layer_decomposition: true`，74 秒返回：

- `data` 共 **5 张**：`data[0]` 是底图（2048×2048，无 `s_index`/`name`），`data[1..4]` 是图层
- 图层字段：`s_index`、`name`（如「彩色金刚鹦鹉」）、`description`、`bounding_box.absolute`、`bounding_box.normalized`、`size`、`output_format`
- `usage.generated_images: 5`、`output_tokens: 80508`（普通单图是 4096）——**确实按 5 张计费**
- 图层 `size` 不一（如 1366×448、821×2032），是裁切后的独立 PNG

### 2.4 `n` 是静默忽略，不是报错

T5 传 `n: 3`，HTTP 200，但 `data` 只有 1 张、`usage.generated_images: 1`。
这和 `sequential_image_generation` 的明确 400 不同——**传了以为生效、实际没生效也不会报错**，是最容易误判的一类。

### 2.5 提示词优化耗时差异明显

| mode | 耗时 | revised_prompt |
|---|---|---|
| `fast` | 15 秒 | 未返回 |
| `standard` | 35 秒 | 未返回 |

两者都返回 1 张、`output_tokens: 4096`。`fast` 快一倍以上，适合草稿迭代。

---

## 3. 实测数据明细

| # | 测试 | 请求要点 | 耗时 | 结果 |
|---|---|---|---|---|
| T1 | 透明背景 | 5.8KB RGBA base64 输入图 + `background:"transparent"` + 1024×1024 png | 77 秒 | ✅ 1 张 1024×1024 RGBA，66.7 万透明像素 |
| T2 | 提示词优化 fast | `optimize_prompt_options.mode:"fast"` + 1024×1024 png | 15 秒 | ✅ 1 张 |
| T3 | 提示词优化 standard | 同上，`mode:"standard"` | 35 秒 | ✅ 1 张 |
| T4 | 图层分解 | 官方示例图 + `<bbox>` prompt + `layer_decomposition:true` + 2K | 74 秒 | ✅ 5 张（1 底图 + 4 图层），80508 tokens |
| T5 | `n=3` | `n:3` + 1024×1024 png | 29 秒 | ⚠️ HTTP 200 但只返回 1 张 |

另：首次透明背景测试用实心官方图 → 400（不计费）；响应已存 `artifacts/seedream-20261208/`。

---

## 4. 对项目接入的影响（尚未改代码）

项目当前 `src/shared/seedream.ts` 定义了：

```ts
export const SEEDREAM_MODELS = ["doubao-seedream-5-5", "doubao-seedream-5-0-pro-260628"];
export const SEEDREAM_SIZES = ["1K", "1.5K", "2K"];
export const SEEDREAM_DEFAULT_WATERMARK = false;
export const SEEDREAM_REFERENCE_LIMIT = 10;
```

本次结论对接入的影响：

1. **`background` 要按字符串传**，不是对象。如果 UI 要做「透明背景」开关，传 `"transparent"`。
2. **透明背景要求输入图带透明像素**——需要在前端校验或给出明确提示，否则用户会拿到 400。
3. **`layer_decomposition` 可以按 1 张输入图出多图层**，但计费按图层数算（`generated_images: 5`）。如果要做「图层分解」功能，价格提示要按多张算。
4. **`optimize_prompt_options.mode` 可以接**：`fast` 适合草稿、`standard` 适合终稿，耗时差一倍以上。
5. **`n` 不要接**：静默忽略，没有实际价值。
6. **`tools` / `sequential_image_generation` 不要接**：当前模型明确不支持。

本次只测试与记录，**未改动任何项目代码**。

---

## 5. 未验证

- `seed` 是否真的影响结果（文档未列，网关接受）
- `doubao-seedream-5-5` 是否同样支持这些新参数（本次只测 5.0-pro）
- 图层分解最多 16 图层时的计费与耗时
- 流式输出 `stream: true`（网关认识 bool 字段，但没实测）

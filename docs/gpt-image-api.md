# GPT 生图（gpt-image-2 系列，OpenAI Images 协议）接入 API

> - 模型 ID：`gpt-image-2` / `gpt-image-2.5-sunburst` / `gpt-image-2.5-flare` /
>   `gpt-image-2.6-flare` / `gpt-image-2.6-sunburst`；
>   另有 `-c` 系列（`gpt-image-2-c` … `gpt-image-2.6-sunburst-c`）走**独立密钥与计费**
> - 适配器：`openai-images`
> - 内置渠道：`tiantoken-gpt`「词元流墟-gpt生图」、`tiantoken-gpt-c`「词元流墟-gpt-c生图」
> - Base URL：`https://api.tiantoken.com`
> - 鉴权：`Authorization: Bearer <key>`（env `TIANTOKEN_GPT_API_KEY` / `TIANTOKEN_GPT_C_API_KEY`）
> - 同步接口：**没有异步轮询**，一个请求等到图回来

---

## 1. 接口一览

| 场景           | 方法     | 路径                       | 编码                    |
| ------------ | ------ | ------------------------ | --------------------- |
| 无参考图（文生图）    | `POST` | `/v1/images/generations` | `application/json`    |
| 有参考图（图生图/改图） | `POST` | `/v1/images/edits`       | `multipart/form-data` |
| 连接测试         | `GET`  | `/v1/models`             | —                     |

### 1.1 能不能用表单？四种组合只有两种是官方支持的

| 组合                        | 官方     | 本应用                                |
| ------------------------- | ------ | ---------------------------------- |
| `generations` + JSON      | ✅ 唯一支持 | ✅ 文生图（无参考图）走这条                     |
| `edits` + multipart       | ✅ 唯一支持 | ✅ 有参考图时自动切过来                       |
| `generations` + multipart | ❌ 不收   | 只有把 endpoint 改成自定义值时才可能这样发，通常被拒或忽略 |
| `edits` + JSON            | ❌ 不收   | 用 raw 逃生口可发（`image` 当字符串）          |

三条实用结论：

1. **纯文生（没有参考图）只能发 JSON**，表单打 `/v1/images/generations` 不是官方协议。
2. **带参考图必须走表单**：`image` / `image[]` / `mask` 是**文件 part**（二进制 + 文件名），
   不是 base64 字符串。这就是「为什么文生图是 JSON、图生图突然变表单」的原因 —— 只有表单能带文件。
3. **想让某个只认 base64 字符串的上游也吃参考图**：别改编码，改 raw ——
   在高级 JSON 里写 `{"image": "data:image/png;base64,…"}`，适配器检测到 raw 已有 `image`
   就不再生成文件 part，而是把它当**文本字段**发出去（`adapters.ts:630-636` 的逃生口）。
   多图就写 `image[]`，蒙版写 `mask`。

---

## 2. 请求头

| 头               | 值                  | 说明                                           |
| --------------- | ------------------ | -------------------------------------------- |
| `Authorization` | `Bearer <key>`     | 渠道密钥                                         |
| `Accept`        | `application/json` | —                                            |
| `Content-Type`  | `application/json` | **仅 JSON 请求**；multipart **不要设**，否则丢 boundary |

---

## 3. 请求体 · 无参考图（JSON）

```jsonc
{
  "model": "gpt-image-2",
  "prompt": "一只橘猫坐在窗台上，午后阳光",
  "size": "1024x1024",        // 或 "auto"，或自定义 "宽x高"
  "n": 1,                     // 生成数量
  "quality": "auto",          // auto / low / medium / high
  "output_format": "png",     // png / jpeg / webp / gif / svg
  "background": "auto",       // auto / opaque / transparent
  "moderation": "auto",       // auto / low
  "style": "auto",            // auto / vivid / natural
  "response_format": "auto",  // auto / url / b64_json
  "negative_prompt": "…",     // ⚠️ 仅非 gpt-image-* 模型才会发
  "...": "<raw 高级 JSON 最后展开，可覆盖任意字段>"
}
```

源码：`src/server/adapters.ts:756-763`（公共 else 分支）＋ `:74-88`（`openAiImageParameters()`）。

### 3.1 参数表

| 字段                  | 类型      | 取值                                                | 说明                                             |
| ------------------- | ------- | ------------------------------------------------- | ---------------------------------------------- |
| `model`             | string  | 见开头模型列表                                           | 渠道模型列表里没有的 ID 会被本地拦掉                           |
| `prompt`            | string  | —                                                 | 必填                                             |
| `size`              | string  | `auto` / `1024x1024` / `2048x2048` / `1280x720` … | 常用值见 §3.2；也允许手填 `宽x高`                          |
| `n`                 | number  | ≥1                                                | 一次生成几张                                         |
| `quality`           | string  | `auto` / `low` / `medium` / `high`                | 部分模型只认 `auto`/`high`                           |
| `output_format`     | string  | `png` / `jpeg` / `webp` / `gif` / `svg`           | GIF/SVG 只有 `gpt-image-2` 系列才可能支持（提示性判断，服务端不硬拦） |
| `frame_count`       | number  | 1–24，默认 **9**                                     | **仅 `output_format=gif` 时发**                   |
| `frame_duration_ms` | number  | 40–2000，默认 **200**                                | 仅 gif                                          |
| `background`        | string  | `auto` / `opaque` / `transparent`                 | —                                              |
| `moderation`        | string  | `auto` / `low`                                    | —                                              |
| `style`             | string  | `auto` / `vivid` / `natural`                      | 旧版 DALL·E 风格的字段，新模型多忽略                         |
| `response_format`   | string  | `auto` / `url` / `b64_json`                       | 拿不到 url 时用 `b64_json`                          |
| `stream`            | boolean | —                                                 | 一般只在 raw 里用                                    |

 

### 3.2 常用尺寸（建议值，不是硬规格）

| 分组  | 尺寸                                                         |
| --- | ---------------------------------------------------------- |
| 方形  | `1024x1024`、`2048x2048`                                    |
| 横向  | `1280x720`、`1536x1024`、`1600x1200`、`2048x1152`、`3840x2160` |
| 纵向  | `720x1280`、`1024x1536`、`1200x1600`、`1152x2048`、`2160x3840` |

上游实际接受哪些尺寸由模型与中转决定。

**GIF 像素预算**：GIF 用 sprite sheet 拼帧（9 帧按 3×3），边长为 `√n × max(width,height)`，
超过 **2304** 直接本地拒绝 —— 768×768 拼出 2304×2304（实测可用），1024×1024 拼出 3072×3072（实测被拒）。
（`src/shared/image-formats.ts` 的 `gifSheetFits()`）

---

## 4. 请求体 · 有参考图（multipart/form-data）

| form 字段                             | 编码                                                                  |
| ----------------------------------- | ------------------------------------------------------------------- |
| `model` / `prompt` / 各参数 / `...raw` | 字符串：string/number/boolean → `String(v)`；对象/数组 → `JSON.stringify(v)` |
| `image`（1 张）或 `image[]`（多张）         | **二进制文件 part**：`Blob(bytes, {type: 原始 MIME})` + 原始文件名，不是 base64 字符串 |
| `mask`（蒙版）                          | `Blob(bytes, {type:"image/png"})`，文件名强制 `.png`；**只有 1 张参考图时才生效**    |

源码：`src/server/adapters.ts:609-660`。

**蒙版（局部重绘）三条规则**

1. 只有「恰好 1 张参考图」时才允许带蒙版 —— OpenAI 的 mask 只作用于第一张图，
   多图配一张蒙版会让人误以为其余几张也被局部改了。
2. 带蒙版时 prompt 自动追加固定后缀：
   `" 只修改蒙版标记的区域；蒙版以外的画面保持完全不变……不要重新绘制整张图。"`
   这是**引导式**约束，不是像素级保证。

**参考图额度**

| 模型                                                                                     | 张数     |
| -------------------------------------------------------------------------------------- | ------ |
| `gpt-image-2` / `2.5-sunburst` / `2.5-flare` / `2.6-sunburst` / `2.6-flare`（含 `-c` 别名） | **16** |
| 蒙版操作                                                                                   | **1**  |

---

## 5. 响应解析

同步返回，可能长这样（多种形状都认）：

| 形状                                         | 处理                |
| ------------------------------------------ | ----------------- |
| `{ data: [{ b64_json }] }`                 | base64 直接落盘       |
| `{ data: [{ url }] }`                      | 下载 URL            |
| `{ data: [{ image_url: { url } }] }`       | 取内层 url           |
| data URI 字符串                               | 解出 base64         |
| 键名含 url / image / output / result 的 http 串 | 递归收集（深度 ≤8）       |
| Markdown `![](https://…)`                  | 抽链接（中转把图塞在文本里时救场） |
| `Content-Type: image/*`                    | 整包当图              |

同一响应里有多张就多张落盘；落盘时按字节头**二次校正真实 MIME**（`task-output-files.ts:194`），
不迷信上游声明的类型。

---

## 6. 完整调用流程（curl 示意）

```bash
BASE=https://api.tiantoken.com
KEY=<YOUR_API_KEY>

# 1) 文生图（JSON）
curl -s -X POST "$BASE/v1/images/generations" \
  -H "Authorization: Bearer $KEY" \
  -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -d '{"model":"gpt-image-2","prompt":"一只橘猫坐在窗台上","size":"1024x1024","n":1,"quality":"high"}'

# 2) 图生图（multipart，注意不要手写 Content-Type）
curl -s -X POST "$BASE/v1/images/edits" \
  -H "Authorization: Bearer $KEY" \
  -H "Accept: application/json" \
  -F "model=gpt-image-2" \
  -F "prompt=把背景换成海边" \
  -F "size=1024x1024" \
  -F "image=@./cat.png;type=image/png"

# 3) 局部重绘（1 张图 + 蒙版）
curl -s -X POST "$BASE/v1/images/edits" \
  -H "Authorization: Bearer $KEY" \
  -F "model=gpt-image-2" \
  -F "prompt=把这块区域换成木质桌面" \
  -F "image=@./room.png;type=image/png" \
  -F "mask=@./mask.png;type=image/png"
```

---

## 7. 出图与预期不一致 / 常见错误

| 症状                                                   | 真正原因                                                            | 修法                                    |
| ---------------------------------------------------- | --------------------------------------------------------------- | ------------------------------------- |
| 传了参考图，成图完全没参考                                        | endpoint 被改成自定义值 → 没走 `/v1/images/edits`，参考图落在 generations 上被忽略 | 清空渠道 endpoint 用默认值；或自己确认自定义路径就是 edits |
| 用 form-data 打 `/v1/images/generations` 报 400 / 参数像没传 | 官方 generations 只收 JSON，表单只在 edits 上合法                           | 文生改 JSON；带图请走 edits + 表单，别把两者混在一个路径上  |
| `negative_prompt` 没效果                                | gpt-image-* 模型不支持负面提示词，内置与 raw 都被过滤                             | 把排除项写进 prompt                         |
| 选 GIF / SVG 报错或返回静态图                                 | 只有 gpt-image-2 系列可能支持，最终由上游决定                                   | 换模型或改 png/jpeg                        |
| GIF 被本地拦下                                            | sprite sheet 边长 > 2304（如 1024×1024 × 9 帧 = 3072）                | 尺寸降到 768×768 以下或减少 `frame_count`      |
| 蒙版外也被改了                                              | mask 是**引导式**约束，不是像素级                                           | 提示词写清「只改蒙版内」，或改用支持像素级蒙版的渠道            |
| 多张参考图 + 蒙版，只有第一张被编辑                                  | mask 只作用于第一张                                                    | 拆成多次请求                                |
| 返回里没有 url，只有 base64                                  | `response_format` 为 `auto` / `b64_json`                         | 显式设 `url`，或直接消费 base64                |
| 尺寸/质量被上游忽略或报错                                        | 档位随模型而定（部分模型只认 `auto`/`high`）                                   | 先用 `auto` 跑通，再按模型试档位                  |
|                                                      |                                                                 |                                       |

---

## 8. 限额与注意事项

- 参考图：gpt-image-2 家族 **16** 张，其余 **8** 张，蒙版 **1** 张；单张 ≤20 MiB。
- 输出格式：`png` / `jpeg` / `webp` / `gif` / `svg`；GIF 帧数 1–24、帧间隔 40–2000 ms。

---

# Suno 音乐（suno_damobi_music）接入 API



> - 模型 ID：`suno_damobi_music`（只有这一个；版本是请求体里的 `mv` 字段，不是模型名）
> - 适配器：`suno-music`
> - 内置渠道：`tiantoken-suno`「词元流墟-音乐」
> - Base URL：`https://api.tiantoken.com`
> - 鉴权：`Authorization: Bearer <key>`（env `TIANTOKEN_SUNO_API_KEY`）
> - 事实来源：`SUNO_HANDOFF.md` 的 2026-10-21 实测（灵感模式一次真实冒烟，约 3 分钟出两首）
>   ＋ 代码复核。没标来源的为代码行为。

---

## 1. 接口一览

| 步骤   | 方法     | 路径                                       | 说明                          |
| ---- | ------ | ---------------------------------------- | --------------------------- |
| 提交任务 | `POST` | `/api/queue/makeAiMusic`                 | 7 种模式共用同一个提交入口              |
| 轮询任务 | `GET`  | `/api/midjourney/drawInfo4?id={taskId}`  | **路径在 midjourney 下，但确实是音乐任务** |

> ⚠️ 别按 new-api 的 `/suno/submit/music` 去接 —— 词元流墟用的是自己的队列接口。
> 轮询路径看着像 Midjourney，这是上游的历史包袱，不是写错了。

没有素材上传环节：音乐不接受参考图 / 参考音频，只吃文本（翻唱、混音吃的是**歌曲 ID**）。

---

## 2. 提交任务

### 2.1 请求头

| 头                 | 值                  | 说明             |
| ----------------- | ------------------ | -------------- |
| `Authorization`   | `Bearer <key>`     | 渠道密钥           |
| `Accept`          | `application/json` | —              |
| `Content-Type`    | `application/json` | —              |
| `New-Api-User`    | `1`                | 文档要求，补上不影响已验证模式 |

### 2.2 请求体（按 `musicMode` 分支）

灵感创作（默认，没有 `musicMode` 时就是它）：

```jsonc
{
  "gpt_description_prompt": "轻快的民谣，关于雨后的城市，温暖的人声",  // 上限 500 字
  "mv": "chirp-v3-5",
  "make_instrumental": false
}
```

自定义歌词：

```jsonc
{
  "prompt": "[Verse]\n雨落在窗台……",   // 歌词，上限 5000 字
  "tags": "独立民谣, 温暖原声, 中速",    // 曲风，必填，上限 1000
  "negative_tags": "重金属, 说唱",
  "mv": "chirp-v3-5",
  "title": "雨后的城",                 // 上限 80
  "make_instrumental": false
}
```

翻唱 / 混音 / 音效 / 歌单 / 取样：都带 `task` 字段，见 §3。

> 所有请求体都经过 `compact()` 去掉空值，并最后展开渠道里配置的**高级 JSON `raw`**
> （可以覆盖任何字段）。源码：`src/server/adapters.ts:464-600`。

### 2.3 字段说明

| 字段                          | 类型      | 取值 / 默认                                        | 备注                                      |
| --------------------------- | ------- | ---------------------------------------------- | --------------------------------------- |
| `musicMode`                 | string  | `inspiration`（默认）/ `custom` / `cover` / `mashup` / `sound` / `playlist` / `sample` | 决定整份请求体形状                    |
| `musicVersion` → `mv`       | string  | 见下方版本表                                          | **是字段不是模型**；不传按模式取默认                     |
| `make_instrumental`         | boolean | 默认 `false`                                      | 音效模式强制 `true`                            |
| `musicTitle` → `title`      | string  | ≤80 字                                          | zod 硬拦                                   |
| `musicTags` → `tags`        | string  | ≤1000 字                                        | `custom` 模式必填；音效模式退回用 prompt 当 tags      |
| `musicNegativeTags`         | string  | ≤1000 字                                        | 只出现在 custom / sound                     |
| `musicTargetDuration` → `duration` | number | `45` 或 `60`（秒）                            | 只有 damobi 模型、且只有 custom / inspiration 会发 |
| `musicStyleWeight` / `musicWeirdness` | number | `0`–`1`                                  | 写进 `metadata.control_sliders`，仅 custom     |
| `musicSoundConfigs`         | object  | `{ tempo:99, key:"C", loop:false }`           | tempo 20–300，仅 sound 模式                 |
| `musicCoverClipId` → `cover_clip_id` | string | 源曲 `custom_id`（≤100）                     | 翻唱必填                                     |
| `musicMashupClipIds` → `mashup_clip_ids` | string[] | 两首，且必须不同                                 | 混音必填                                     |

**`mv`（模型版本）取值**

| 场景        | 值                                                                                  |
| --------- | ---------------------------------------------------------------------------------- |
| damobi v6 | `chirp-hawk`（默认，标 v6）/ `chirp-hawk-wild`（v6-wild）/ `chirp-goose`（v6-mini）           |
| 老版本       | `chirp-v2-xxl-alpha` / `chirp-v3-0` / `chirp-v3-5` / `chirp-v4` / `chirp-auk` / `chirp-auk-turbo` / `chirp-bluejay` / `chirp-crow` / `chirp-fenix` |
| 模式默认（非 damobi） | 灵感·自定义 → `chirp-v3-5`；翻唱·歌单 → `chirp-v3-5-tau`；混音·音效·取样 → `chirp-crow` |

> damobi 模型传了 v6 名字才用 v6，否则一律落到 `chirp-hawk`；音效模式**永远**用 `chirp-hawk`
> （`src/server/adapters.ts:466-472`、`:186-196`）。

### 2.4 提交前校验（本地就拦，不会白跑一趟）

| 条件                        | 报错                         |
| ------------------------- | -------------------------- |
| `custom` 模式没填 tags        | 「自定义模式需要填写曲风（tags）」        |
| `cover` 模式没给源曲 ID         | 「翻唱模式需要选择一首源歌曲」           |
| `mashup` 不是两个不同的 ID       | 「混音模式需要选择两首不同的歌曲」         |
| 目标时长不是 45 / 60            | 「Suno 目标时长只能选 45 或 60 秒」   |

### 2.5 长度上限

| 字段                    | 上限      | 谁在拦                |
| --------------------- | ------- | ------------------ |
| 灵感描述 `gpt_description_prompt` | 500 字   | 上游                 |
| 歌词 `prompt`            | 5000 字  | 上游（应用侧 zod 只卡 20000） |
| `tags` / `negative_tags` | 1000 字  | 应用侧 zod            |
| `title`                | 80 字    | 应用侧 zod            |

---

## 3. 七种模式

| 模式             | `musicMode`   | 关键字段                                                                            | 说明                       |
| -------------- | ------------- | ------------------------------------------------------------------------------- | ------------------------ |
| 灵感创作（默认）       | `inspiration` | `gpt_description_prompt`、`mv`、`make_instrumental`                               | 只给一句描述，歌词由模型写            |
| 自定义歌词          | `custom`      | `prompt`、`tags`、`negative_tags`、`mv`、`title`                                    | 歌词自己写                    |
| 翻唱             | `cover`       | `task:"cover"`、`prompt`、`mv`、`cover_clip_id`、`metadata.create_mode:"custom"`     | 源曲必须是**本账号生成的歌**         |
| 混音             | `mashup`      | `task:"mashup_condition"`、`generation_type:"TEXT"`、`title`、`mv`、`prompt`、`mashup_clip_ids` | 两首不同的歌                   |
| 音效             | `sound`       | `task:"sound"`、`tags`、`negative_tags`、`prompt:""`、`make_instrumental:true`、`metadata.sound_configs` | `prompt` 必须为空字符串，不是省略   |
| 歌单风格           | `playlist`    | `task:"playlist_condition"`、`generation_type:"TEXT"`、`mv`、`prompt`               | —                        |
| 取样             | `sample`      | `task:"chop_sample_condition"`、`generation_type:"TEXT"`、`mv`、`prompt`            | 上游标记开发中                  |

**源曲 ID 从哪来（最容易错的一步）**

提交响应里的那两个 `data` 值**不是** `custom_id`。真正的 `custom_id` 在轮询结果的
`extend[].id` 里；本项目把每条音频 asset 的 `remote_clip_id` 存下来，工作台据此列出可选源曲。
用提交响应里的 id 去翻唱，会得到「找不到该歌曲」一类的失败。

---

## 4. 异步轮询（一次两首）

### 4.1 提交响应

```json
{ "code": 200, "data": [148787578, 148787581], "success": true, "message": "请求成功" }
```

`data` 是**两个任务 ID**（固定一次出两首）。本地只把第一个当成任务 ID 持久化，两个都记进
`remoteMeta.suno.remoteIds`，轮询时 `pollSunoBatch()` 逐个查（`expected=2`，收满或两首都有结论就退出，
实现见 `src/server/tasks.ts:747-833`）。

### 4.2 轮询请求

```
GET /api/midjourney/drawInfo4?id={taskId}
Authorization: Bearer <key>
New-Api-User: 1
```

### 4.3 状态与结果

| 项      | 规则                                                              |
| ------ | --------------------------------------------------------------- |
| 状态     | `data.status`：`1` 排队 / `2` 生成中 / `3` 成功 / `4` 失败                |
| 进度     | `data.progress`，0–100（本地 clamp 到 0–99）                             |
| 失败原因   | `data.errormsg`                                                  |
| 主歌曲    | `data.fileInfo`：`mp3Url`（**实际可能是 `.m4a`**）、`bigUrl`（封面）、`duration` |
| 两首曲目   | `data.extend`，**JSON 字符串**，解析后是数组；每首有 `status` / `title` / `audio_url` / `image_url` / `metadata.duration` / `metadata.prompt`（歌词） |

> ⚠️ 生成中时 `extend[].audio_url` 会返回 `https://studio-api.prod.suno.com/api/forbidden`。
> **不能当成品**：只有 `track.status === "complete"` 且 URL 不是这个 forbidden 地址，才算强候选。

成功样例（脱敏）：

```jsonc
{
  "status": 3,
  "progress": 100,
  "fileInfo": {
    "mp3Url": "http://cn2.m4a.bmnmny.cn/{id}.m4a",
    "bigUrl": "https://cdn2.suno.ai/image_{id}.jpeg",
    "duration": 183.52
  },
  "extend": "[{\"title\":\"…\",\"status\":\"complete\",\"audio_url\":\"…\",\"image_url\":\"…\",\"metadata\":{\"duration\":183.52}}, …]"
}
```

### 4.4 节奏与耗时

- 轮询：初始 `15s` → 运行中 `12s` → 接近完成 `6s`；窗口 **20 分钟**
  （`src/server/async-providers.ts:446-453`）。
- 实测：灵感模式约 **3 分钟**出两首。

### 4.5 落盘规则

| 产物   | 规则                                                                    |
| ---- | --------------------------------------------------------------------- |
| 音频   | 两首各存一条 asset，`mime_type` 取响应头（`audio/x-m4a` 存 `.m4a`），`duration` 取 `metadata.duration` |
| 标题   | `assets.title` 取 track 标题                                              |
| 歌词   | `assets.lyrics` 取 `metadata.prompt`；纯音乐的 `[Instrumental]` 不保存          |
| 封面   | **不作为第二条 asset**，下载后写进音频行的 `thumb_path`；历史里不会多出「用户没要的图」              |
| 下载   | 远端链接会过期，成功后必须立刻下载；封面 CDN 对**没有 User-Agent** 的请求回 403，需补 UA        |

---

## 5. 完整调用流程（curl 示意）

```bash
BASE=https://api.tiantoken.com
KEY=<YOUR_API_KEY>

# 1) 提交（灵感模式）
curl -s -X POST "$BASE/api/queue/makeAiMusic" \
  -H "Authorization: Bearer $KEY" \
  -H "Accept: application/json" \
  -H "Content-Type: application/json" \
  -H "New-Api-User: 1" \
  -d '{"gpt_description_prompt":"轻快的民谣，关于雨后的城市","mv":"chirp-v3-5","make_instrumental":false}'
# → { "code":200, "data":[148787578, 148787581], "success":true }

# 2) 轮询（注意路径在 midjourney 下）
curl -s "$BASE/api/midjourney/drawInfo4?id=148787578" \
  -H "Authorization: Bearer $KEY" \
  -H "New-Api-User: 1"
# → { "data": { "status":3, "progress":100, "fileInfo":{...}, "extend":"[...]" } }
```

---

## 6. 出歌与预期不一致 / 常见错误

| 症状                          | 真正原因                                                   | 修法                                              |
| --------------------------- | ------------------------------------------------------ | ----------------------------------------------- |
| 只出一首，任务却显示成功                 | 另一首未完成 / 下载失败 / 未返回成品；保存 ≥1 首时任务仍判成功，原因写在 `remoteMeta.suno.warning`（「本批已保存 1 首。另一首…」） | 按 warning 提示重跑或到诊断里看另一首的状态 |
| 只出一首，且报了「已暂停查询」              | 20 分钟窗口到了还有一首没出（`VIDEO_TIMEOUT` / 504）                    | 用「找回已生成的视频/任务」那类入口按原任务 ID 继续查，不用重新生成 |
| 一首都没保存，报 `REMOTE_TASK_FAILED`  | 两首都失败，或都没返回已完成的音频                                     | 看诊断里每个 ID 的失败原因                            |
| 下回来的是「打不开的 m4a」             | `fileInfo.mp3Url` 实际可能是 `.m4a`，扩展名要按响应的 content-type 定  | 按 MIME 落盘，不要硬编 `.mp3`                           |
| 播放器里是 403 的链接               | 拿到了 `extend[].audio_url` 的 `…/api/forbidden`           | 只认 `status === "complete"` 的 track                |
| 封面 403 / 没封面                | Suno 的 CDN 拒绝没有 User-Agent 的请求                         | 下载封面时带 `User-Agent: Mozilla/5.0`                 |
| 过一天再听就 404                 | 远端 URL 会过期                                              | 成功即下载，别只存链接                                     |
| 翻唱报「找不到歌曲」                 | 用了提交响应里的 ID 而不是 `custom_id`                             | 用轮询结果 `extend[].id`（本地是 `assets.remote_clip_id`） |
| 音效模式失败                     | `prompt` 被省略或填了内容                                       | `prompt` 必须是 `""`，描述放 `tags`                    |
| 传 `mv: chirp-hawk` 却被当老版本   | 模型不是 `suno_damobi_music`（非 damobi 会走 `sunoDefaultVersion`） | 确认模型 ID 是 `suno_damobi_music`                     |
| 时长设置没反应                    | `duration` 只支持 45 / 60，且只有 damobi + custom / inspiration 会发 | 换模式或改选 45/60                                     |

---

## 7. 限额与注意事项

- 一次固定**两首**，费用按两首算；联调优先用 `chirp-v3-5` 和短描述。
- 没有参考图 / 参考音频能力；翻唱、混音只能引用**本账号生成过**的歌。
- 音乐任务不进画布，也不能作为图片参考（预期行为，不是 bug）。
- 默认确认策略沿用 `auto_only`：用户明确要歌直接提交，自动续跑时先问。

---

## 8. 代码落点与测试

| 文件                                     | 作用                                                     |
| -------------------------------------- | ------------------------------------------------------ |
| `src/server/adapters.ts:464-600`       | 七种模式的请求体构造、`mv` 兜底、提交前校验                              |
| `src/server/adapters.ts:187-196`       | `sunoDefaultVersion()`：按模式给 `mv` 默认值                   |
| `src/server/async-providers.ts:446-453` | 轮询路径、状态映射、`sunoResults` 强候选过滤                          |
| `src/server/tasks.ts:747-833`          | `pollSunoBatch()`：两个 ID 的批量轮询、去重、部分成功、超时与保存                 |
| `src/server/routes/generations.ts:141-155` | 音乐字段 zod（title 80 / tags 1000 / tempo 20–300 / 权重 0–1 / 时长 45·60） |
| `src/shared/suno.ts`                   | 模型 ID、v6 版本表、目标时长、`SunoTaskMeta`                      |
| `src/shared/provider-presets.ts`       | 「词元流墟-音乐」预设、`TIANTOKEN_SUNO_API_KEY`                    |
| `src/client/MusicGenerateView.tsx`     | 音乐工作台（模式切换、源曲选择、播放器）                                  |

测试：`tests/suno-music.test.ts`（工作台全链路）、`tests/agent-music.test.ts`（对话 `generate_music`）、
`tests/async-providers.test.ts`（任务 ID / 状态 / 强候选）。

相关文档：`docs/wan3.0-video-api.md`、`docs/minimax-video-api.md`（同规格写法）。

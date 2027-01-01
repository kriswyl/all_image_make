# 共享模型能力与参数审阅表

## 审阅记录（手写保留）

在这里记录「模型 / 模式、期望值、依据、确认状态」。标记线以下由程序更新。修改审阅意见不会直接改变应用行为。

| 模型 / 模式 | 待核对内容 | 依据 | 状态 |
| --- | --- | --- | --- |
| wan3.0-video / 参考视频 | 已确认采用最多 5 段、总时长 ≤15 秒、单段 ≤100 MB。编辑与延长保留单段。 | [阿里云万相 3.0 指南](https://help.aliyun.com/zh/model-studio/wan3-video-generation-guide) | 已对齐参考视频；参考音频仍为 1 段，官方最多 5 段，暂不调整 |
| Suno | 只保留 v6 系列，不再列出旧版本。 | 项目确认 | 已调整 |

<!-- generated:model-capabilities -->

## 当前应用能力（自动生成）

来源为内置渠道预设和共享能力层。相同适配器下参数完全相同的型号合并展示。自定义模型和非预设 Suno 仅展示回退规则。未读取个人渠道、密钥或用户素材。

按型号搜索即可定位。表中 0 表示当前模式不接受，— 表示未声明或不适用。参数详情是应用的生成接口定义，实际可用范围还受模式、组合规则和入口限制。对话可传字段以 model_inspect 返回的 chat 工具签名为准。

## 图片

| 模型 | 参考图上限 | 尺寸或档位 | 质量 | 特殊能力 |
| --- | --- | --- | --- | --- |
| gpt-image-2、gpt-image-2-c | 16 | 1024x1024、2048x2048、1280x720、1536x1024、1600x1200、2048x1152、3840x2160、720x1280、1024x1536、1200x1600、1152x2048、2160x3840 | auto、low、medium、high | 蒙版重绘限 1 张原图 |
| gpt-image-2.5-sunburst、gpt-image-2.5-flare、gpt-image-2.6-flare、gpt-image-2.6-sunburst、gpt-image-2.5-sunburst-c、gpt-image-2.5-flare-c、gpt-image-2.6-flare-c、gpt-image-2.6-sunburst-c | 16 | 1024x1024、2048x2048、1280x720、1536x1024、1600x1200、2048x1152、3840x2160、720x1280、1024x1536、1200x1600、1152x2048、2160x3840 | auto、low、medium、high、xhigh、max | 蒙版重绘限 1 张原图、复杂度 low、medium、high |
| gemini-3.1-flash-image、gemini-3.1-flash-image-preview、gemini-3.1-flash-lite-image、gemini-3-pro-image-preview、gemini-3-pro-image、gemini-nano-banana-2.1、gemini-nano-banana-2.1-preview | 14 | 1K、2K、4K | — | — |
| gemini-nano-banana-3、gemini-nano-banana-3-c | 14 | 1K、2K、4K、8K | — | 分层 SVG 需参考图，限 1K、2K |
| doubao-seedream-5-5 | 10 | 1K、1.5K、2K | — | 分层限单图，支持分层张数与文字识别 |
| doubao-seedream-5-0-pro-260628 | 10 | 1K、1.5K、2K | — | 分层限单图，支持快速优化 |
| mj_imagine | 1 | — | — | — |
| openai-chat-image（自定义） | 8 | 1024x1024、2048x2048、1280x720、1536x1024、1600x1200、2048x1152、3840x2160、720x1280、1024x1536、1200x1600、1152x2048、2160x3840 | auto、low、medium、high | — |
| generic-json（自定义） | 8 | 1024x1024、2048x2048、1280x720、1536x1024、1600x1200、2048x1152、3840x2160、720x1280、1024x1536、1200x1600、1152x2048、2160x3840 | auto、low、medium、high | — |

- gemini-3.1-flash-image、gemini-3.1-flash-image-preview、gemini-3.1-flash-lite-image、gemini-3-pro-image-preview、gemini-3-pro-image、gemini-nano-banana-2.1、gemini-nano-banana-2.1-preview 可选比例 1:1、2:3、3:2、3:4、4:3、4:5、5:4、9:16、16:9、21:9、1:4、4:1、1:8、8:1。

- gemini-nano-banana-3、gemini-nano-banana-3-c 可选比例 1:1、2:3、3:2、3:4、4:3、4:5、5:4、9:16、16:9、21:9、1:4、4:1、1:8、8:1。

- doubao-seedream-5-5 可选比例 1:1、4:3、3:4、16:9、9:16、3:2、2:3、21:9。
  - 自定义尺寸总像素须为 921,600–4,624,220，宽高比须在 1:16–16:1 之间。默认 2K，水印关闭。

- doubao-seedream-5-0-pro-260628 可选比例 1:1、4:3、3:4、16:9、9:16、3:2、2:3、21:9。
  - 自定义尺寸总像素须为 921,600–4,624,220，宽高比须在 1:16–16:1 之间。默认 2K，水印关闭。

Midjourney 后续操作单独列出，mj_upscale、mj_variation、mj_reroll。

## 视频

本地视频需要渠道上传服务将文件转换为模型可读取的 URL。下表按已配置的情况展示，同时列出未配置时的差异。素材上限不能替代单项、总量和时长校验。

### wan3.0-video

- 时长 2–30 秒，支持智能时长 -1。默认 5 秒，720P。
- 比例 adaptive、21:9、16:9、4:3、1:1、3:4、9:16。对话模式 text-to-video、first-frame、first-last-frame、reference。
- 工作台入口 prompt、frames、video-edit、video-extend。未配置上传服务时 prompt、frames。

| 模式 | 图片上限 | 视频上限 | 参考视频总秒数上限 | 音频上限 | 合计上限 | 分辨率 | 输出音频 | 未配上传时本地视频上限 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 文生视频 (text-to-video) | 0 | 0 | — | 0 | — | 480P、720P、1080P | 可调 | 0 |
| 首帧生视频 (first-frame) | 1 | 0 | — | 0 | — | 480P、720P、1080P | 可调 | 0 |
| 首尾帧生视频 (first-last-frame) | 2 | 0 | — | 0 | — | 480P、720P、1080P | 可调 | 0 |
| 参考生视频 (reference) | 10 | 5 | 15 | 1 | — | 480P、720P、1080P | 可调 | 0 |
| 视频编辑 (video-edit) | 0 | 1 | — | 0 | — | 480P、720P、1080P | 可调 | 0 |
| 视频延长 (video-extend) | 0 | 1 | — | 0 | — | 480P、720P、1080P | 可调 | 0 |
| 参考文件生视频 (file-to-video) | 0 | 0 | — | 0 | — | 480P、720P、1080P | 可调 | 0 |

### happywan

- 时长 2–45 秒，支持智能时长 -1。默认 -1 秒，1080P。
- 比例 adaptive、21:9、16:9、4:3、1:1、3:4、9:16。对话模式 text-to-video、first-frame、first-last-frame、reference。
- 工作台入口 prompt、frames、video-edit、video-extend。未配置上传服务时 prompt、frames。

| 模式 | 图片上限 | 视频上限 | 参考视频总秒数上限 | 音频上限 | 合计上限 | 分辨率 | 输出音频 | 未配上传时本地视频上限 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 文生视频 (text-to-video) | 0 | 0 | — | 0 | — | 480P、720P、1080P | 可调 | 0 |
| 首帧生视频 (first-frame) | 1 | 0 | — | 0 | — | 480P、720P、1080P | 可调 | 0 |
| 首尾帧生视频 (first-last-frame) | 2 | 0 | — | 0 | — | 480P、720P、1080P | 可调 | 0 |
| 参考生视频 (reference) | 50 | 10 | 45 | 10 | 70 | 480P、720P、1080P | 可调 | 0 |
| 视频编辑 (video-edit) | 0 | 1 | — | 0 | — | 480P、720P、1080P | 可调 | 0 |
| 视频延长 (video-extend) | 0 | 1 | — | 0 | — | 480P、720P、1080P | 可调 | 0 |

### gemini-omni-1.2-flash

- 时长 3–15 秒。默认 10 秒，720p。
- 比例 16:9、9:16。对话模式 text-to-video、first-frame。
- 工作台入口 prompt、frames。未配置上传服务时 prompt、frames。

| 模式 | 图片上限 | 视频上限 | 参考视频总秒数上限 | 音频上限 | 合计上限 | 分辨率 | 输出音频 | 未配上传时本地视频上限 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 文生视频 (text-to-video) | 0 | 0 | — | 0 | — | 720p | 不可调 | 0 |
| 首帧生视频 (first-frame) | 1 | 0 | — | 0 | — | 720p | 不可调 | 0 |

### grok-imagine-video、grok-imagine-video-1.5-preview、grok-imagine-video-1.5

- 时长 1–15 秒。默认 8 秒，720p。
- 比例 16:9、9:16、1:1、4:3、3:4。对话模式 text-to-video、reference。
- 工作台入口 —。未配置上传服务时 —。

| 模式 | 图片上限 | 视频上限 | 参考视频总秒数上限 | 音频上限 | 合计上限 | 分辨率 | 输出音频 | 未配上传时本地视频上限 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 提示词生视频 (prompt) | 7 | 0 | — | 0 | — | 480p、720p、1080p | 不可调 | 0 |

### sd-2.5

- 时长 4–30 秒，支持智能时长 -1。默认 5 秒，720p。
- 比例 adaptive、16:9、9:16、1:1、4:3、3:4、21:9。对话模式 text-to-video、first-frame、first-last-frame、reference。
- 工作台入口 prompt、frames。未配置上传服务时 prompt、frames。

| 模式 | 图片上限 | 视频上限 | 参考视频总秒数上限 | 音频上限 | 合计上限 | 分辨率 | 输出音频 | 未配上传时本地视频上限 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 文生视频 (text-to-video) | 0 | 0 | — | 0 | 50 | 480p、720p、1080p | 可调 | 0 |
| 首帧生视频 (first-frame) | 1 | 0 | — | 0 | 50 | 480p、720p、1080p | 可调 | 0 |
| 首尾帧生视频 (first-last-frame) | 2 | 0 | — | 0 | 50 | 480p、720p、1080p | 可调 | 0 |
| 参考生视频 (reference) | 30 | 10 | — | 10 | 50 | 480p、720p、1080p | 可调 | 0 |

### sd-2.0、sd-2.0-fast、sd-2.0-mini

- 时长 4–30 秒，支持智能时长 -1。默认 5 秒，720p。
- 比例 adaptive、16:9、9:16、1:1、4:3、3:4、21:9。对话模式 text-to-video、first-frame、first-last-frame、reference。
- 工作台入口 prompt、frames。未配置上传服务时 prompt、frames。

| 模式 | 图片上限 | 视频上限 | 参考视频总秒数上限 | 音频上限 | 合计上限 | 分辨率 | 输出音频 | 未配上传时本地视频上限 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 文生视频 (text-to-video) | 0 | 0 | — | 0 | 15 | 480p、720p、1080p | 可调 | 0 |
| 首帧生视频 (first-frame) | 1 | 0 | — | 0 | 15 | 480p、720p、1080p | 可调 | 0 |
| 首尾帧生视频 (first-last-frame) | 2 | 0 | — | 0 | 15 | 480p、720p、1080p | 可调 | 0 |
| 参考生视频 (reference) | 9 | 3 | — | 3 | 15 | 480p、720p、1080p | 可调 | 0 |

### kling-3.0

- 时长 3–15 秒。默认 5 秒，720p。
- 比例 16:9、9:16、1:1。对话模式 text-to-video、first-frame、first-last-frame。
- 工作台入口 prompt、frames、motion-control。未配置上传服务时 prompt、frames。

| 模式 | 图片上限 | 视频上限 | 参考视频总秒数上限 | 音频上限 | 合计上限 | 分辨率 | 输出音频 | 未配上传时本地视频上限 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 文生视频 (text-to-video) | 0 | 0 | — | 0 | — | 720p、1080p、4k | 可调 | 0 |
| 首帧生视频 (first-frame) | 1 | 0 | — | 0 | — | 720p、1080p、4k | 可调 | 0 |
| 首尾帧生视频 (first-last-frame) | 2 | 0 | — | 0 | — | 720p、1080p、4k | 可调 | 0 |
| 运动控制 (motion-control) | 1 | 1 | — | 0 | — | 720p、1080p | 可调 | 0 |

### kling-3.0-turbo

- 时长 3–15 秒。默认 5 秒，720p。
- 比例 16:9、9:16、1:1。对话模式 text-to-video、first-frame、first-last-frame。
- 工作台入口 prompt、frames。未配置上传服务时 prompt、frames。

| 模式 | 图片上限 | 视频上限 | 参考视频总秒数上限 | 音频上限 | 合计上限 | 分辨率 | 输出音频 | 未配上传时本地视频上限 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 文生视频 (text-to-video) | 0 | 0 | — | 0 | — | 720p、1080p、4k | 可调 | 0 |
| 首帧生视频 (first-frame) | 1 | 0 | — | 0 | — | 720p、1080p、4k | 可调 | 0 |
| 首尾帧生视频 (first-last-frame) | 2 | 0 | — | 0 | — | 720p、1080p、4k | 可调 | 0 |

### kling-3.0-omni

- 时长 3–15 秒。默认 5 秒，720p。
- 比例 16:9、9:16、1:1。对话模式 text-to-video、first-frame、first-last-frame、reference。
- 工作台入口 prompt、frames。未配置上传服务时 prompt、frames。

| 模式 | 图片上限 | 视频上限 | 参考视频总秒数上限 | 音频上限 | 合计上限 | 分辨率 | 输出音频 | 未配上传时本地视频上限 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 文生视频 (text-to-video) | 0 | 0 | — | 0 | — | 720p、1080p、4k | 可调 | 0 |
| 首帧生视频 (first-frame) | 1 | 0 | — | 0 | — | 720p、1080p、4k | 可调 | 0 |
| 首尾帧生视频 (first-last-frame) | 2 | 0 | — | 0 | — | 720p、1080p、4k | 可调 | 0 |
| 参考生视频 (reference) | 4 | 0 | — | 0 | — | 720p、1080p、4k | 可调 | 0 |

### MiniMax-H3

- 时长 4–15 秒。默认 5 秒，768P。
- 比例 adaptive、21:9、16:9、4:3、1:1、3:4、9:16。对话模式 text-to-video、first-frame、first-last-frame、reference。
- 工作台入口 prompt、frames。未配置上传服务时 prompt、frames。

| 模式 | 图片上限 | 视频上限 | 参考视频总秒数上限 | 音频上限 | 合计上限 | 分辨率 | 输出音频 | 未配上传时本地视频上限 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 文生视频 (text-to-video) | 0 | 0 | — | 0 | — | 768P、2K | 原生 | 0 |
| 首帧生视频 (first-frame) | 1 | 0 | — | 0 | — | 768P、2K | 原生 | 0 |
| 首尾帧生视频 (first-last-frame) | 2 | 0 | — | 0 | — | 768P、2K | 原生 | 0 |
| 参考生视频 (reference) | 9 | 3 | — | 3 | 12 | 768P、2K | 原生 | 0 |

## 音乐与语音

### suno_damobi_music

| 模式 | 版本 | 默认版本 | 提示词上限 | 源歌曲数 | 目标秒数 | 风格控制 |
| --- | --- | --- | --- | --- | --- | --- |
| 灵感创作 | chirp-hawk、chirp-hawk-wild、chirp-goose | chirp-hawk | 500 | 0 | 45、60 | 否 |
| 自定义歌词 | chirp-hawk、chirp-hawk-wild、chirp-goose | chirp-hawk | 5000 | 0 | 45、60 | 是 |
| 翻唱 | chirp-hawk | chirp-hawk | 5000 | 1 | — | 否 |
| 混音 | chirp-hawk | chirp-hawk | 5000 | 2 | — | 否 |
| 音效 | chirp-hawk | chirp-hawk | 5000 | 0 | — | 否 |
| 歌单风格 | chirp-hawk | chirp-hawk | 5000 | 0 | — | 否 |
| 取样 | chirp-hawk | chirp-hawk | 5000 | 0 | — | 否 |

### gemini-3.8-flash-tts、gemini-3.8-flash-lite-tts、gemini-3.1-flash-tts-preview

- 默认音色 Kore。说话人 A、B
- 音色 Zephyr、Puck、Charon、Kore、Fenrir、Leda、Orus、Aoede、Callirrhoe、Autonoe、Enceladus、Iapetus、Umbriel、Algieba、Despina、Erinome、Algenib、Rasalgethi、Laomedeia、Achernar、Alnilam、Schedar、Gacrux、Pulcherrima、Achird、Zubenelgenubi、Vindemiatrix、Sadachbia、Sadaltager、Sulafat
- 语言 自动判断、中文（普通话）、English (US)、English (UK)、日本語、한국어、Français、Deutsch、Español

## 完整参数与组合规则

展开查看参数名、枚举、范围、默认值和素材角色。fields 中 param 表示独立参数，prompt 表示写入提示词。

<details>
<summary>openai-images · gpt-image-2、gpt-image-2-c</summary>

```json
{
  "fields": {
    "size": "param",
    "quality": "param",
    "style": "param",
    "background": "param",
    "outputFormat": "param",
    "moderation": "param",
    "negativePrompt": "param",
    "count": "param"
  },
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "referenceImages": {
      "maxItems": 16,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "base64": {
            "type": "string",
            "minLength": 4,
            "maxLength": 27962028,
            "pattern": "^[A-Za-z0-9+/]+={0,2}$"
          },
          "mimeType": {
            "type": "string",
            "enum": [
              "image/png",
              "image/jpeg",
              "image/webp"
            ]
          },
          "fileName": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "required": [
          "base64",
          "mimeType",
          "fileName"
        ]
      }
    },
    "maskImage": {
      "type": "object",
      "properties": {
        "base64": {
          "type": "string",
          "minLength": 4,
          "maxLength": 27962028,
          "pattern": "^[A-Za-z0-9+/]+={0,2}$"
        },
        "mimeType": {
          "type": "string",
          "const": "image/png"
        },
        "fileName": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        }
      },
      "required": [
        "base64",
        "mimeType",
        "fileName"
      ]
    },
    "negativePrompt": {
      "type": "string",
      "maxLength": 10000
    },
    "size": {
      "type": "string",
      "maxLength": 60
    },
    "count": {
      "type": "integer",
      "minimum": 1,
      "maximum": 8
    },
    "quality": {
      "type": "string",
      "maxLength": 60,
      "enum": [
        "auto",
        "low",
        "medium",
        "high"
      ]
    },
    "outputFormat": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp",
        "gif",
        "svg"
      ]
    },
    "frameCount": {
      "type": "integer",
      "minimum": 1,
      "maximum": 24
    },
    "frameDurationMs": {
      "type": "integer",
      "minimum": 40,
      "maximum": 2000
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ]
    },
    "moderation": {
      "type": "string",
      "enum": [
        "auto",
        "low"
      ]
    },
    "style": {
      "type": "string",
      "enum": [
        "auto",
        "vivid",
        "natural"
      ]
    },
    "responseFormat": {
      "type": "string",
      "enum": [
        "auto",
        "url",
        "b64_json"
      ]
    },
    "stream": {
      "type": "boolean"
    }
  },
  "maxImages": 16,
  "maskImages": 1,
  "sizePresets": [
    "1024x1024",
    "2048x2048",
    "1280x720",
    "1536x1024",
    "1600x1200",
    "2048x1152",
    "3840x2160",
    "720x1280",
    "1024x1536",
    "1200x1600",
    "1152x2048",
    "2160x3840"
  ],
  "qualities": [
    "auto",
    "low",
    "medium",
    "high"
  ]
}
```

</details>

<details>
<summary>openai-images · gpt-image-2.5-sunburst、gpt-image-2.5-flare、gpt-image-2.6-flare、gpt-image-2.6-sunburst、gpt-image-2.5-sunburst-c、gpt-image-2.5-flare-c、gpt-image-2.6-flare-c、gpt-image-2.6-sunburst-c</summary>

```json
{
  "fields": {
    "size": "param",
    "quality": "param",
    "style": "param",
    "background": "param",
    "outputFormat": "param",
    "moderation": "param",
    "negativePrompt": "param",
    "count": "param"
  },
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "referenceImages": {
      "maxItems": 16,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "base64": {
            "type": "string",
            "minLength": 4,
            "maxLength": 27962028,
            "pattern": "^[A-Za-z0-9+/]+={0,2}$"
          },
          "mimeType": {
            "type": "string",
            "enum": [
              "image/png",
              "image/jpeg",
              "image/webp"
            ]
          },
          "fileName": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "required": [
          "base64",
          "mimeType",
          "fileName"
        ]
      }
    },
    "maskImage": {
      "type": "object",
      "properties": {
        "base64": {
          "type": "string",
          "minLength": 4,
          "maxLength": 27962028,
          "pattern": "^[A-Za-z0-9+/]+={0,2}$"
        },
        "mimeType": {
          "type": "string",
          "const": "image/png"
        },
        "fileName": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200
        }
      },
      "required": [
        "base64",
        "mimeType",
        "fileName"
      ]
    },
    "negativePrompt": {
      "type": "string",
      "maxLength": 10000
    },
    "size": {
      "type": "string",
      "maxLength": 60
    },
    "count": {
      "type": "integer",
      "minimum": 1,
      "maximum": 8
    },
    "quality": {
      "type": "string",
      "maxLength": 60,
      "enum": [
        "auto",
        "low",
        "medium",
        "high",
        "xhigh",
        "max"
      ]
    },
    "complexity": {
      "anyOf": [
        {
          "type": "string",
          "enum": [
            "low",
            "medium",
            "high"
          ]
        },
        {
          "type": "null"
        }
      ]
    },
    "outputFormat": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp",
        "gif",
        "svg"
      ]
    },
    "frameCount": {
      "type": "integer",
      "minimum": 1,
      "maximum": 24
    },
    "frameDurationMs": {
      "type": "integer",
      "minimum": 40,
      "maximum": 2000
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ]
    },
    "moderation": {
      "type": "string",
      "enum": [
        "auto",
        "low"
      ]
    },
    "style": {
      "type": "string",
      "enum": [
        "auto",
        "vivid",
        "natural"
      ]
    },
    "responseFormat": {
      "type": "string",
      "enum": [
        "auto",
        "url",
        "b64_json"
      ]
    },
    "stream": {
      "type": "boolean"
    }
  },
  "maxImages": 16,
  "maskImages": 1,
  "sizePresets": [
    "1024x1024",
    "2048x2048",
    "1280x720",
    "1536x1024",
    "1600x1200",
    "2048x1152",
    "3840x2160",
    "720x1280",
    "1024x1536",
    "1200x1600",
    "1152x2048",
    "2160x3840"
  ],
  "qualities": [
    "auto",
    "low",
    "medium",
    "high",
    "xhigh",
    "max"
  ],
  "complexities": [
    "low",
    "medium",
    "high"
  ]
}
```

</details>

<details>
<summary>gemini-content · gemini-3.1-flash-image、gemini-3.1-flash-image-preview、gemini-3.1-flash-lite-image、gemini-3-pro-image-preview、gemini-3-pro-image、gemini-nano-banana-2.1、gemini-nano-banana-2.1-preview</summary>

```json
{
  "fields": {
    "imageSize": "param",
    "aspectRatio": "param"
  },
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "referenceImages": {
      "maxItems": 14,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "base64": {
            "type": "string",
            "minLength": 4,
            "maxLength": 27962028,
            "pattern": "^[A-Za-z0-9+/]+={0,2}$"
          },
          "mimeType": {
            "type": "string",
            "enum": [
              "image/png",
              "image/jpeg",
              "image/webp"
            ]
          },
          "fileName": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "required": [
          "base64",
          "mimeType",
          "fileName"
        ]
      }
    },
    "aspectRatio": {
      "type": "string",
      "maxLength": 20
    },
    "count": {
      "type": "integer",
      "minimum": 1,
      "maximum": 8
    },
    "imageSize": {
      "type": "string",
      "maxLength": 10,
      "enum": [
        "1K",
        "2K",
        "4K"
      ]
    },
    "temperature": {
      "type": "number",
      "minimum": 0,
      "maximum": 2
    },
    "topP": {
      "type": "number",
      "minimum": 0,
      "maximum": 1
    },
    "topK": {
      "type": "integer",
      "minimum": 1,
      "maximum": 100
    },
    "maxOutputTokens": {
      "type": "integer",
      "minimum": 1,
      "maximum": 32768
    },
    "responseModalities": {
      "maxItems": 2,
      "type": "array",
      "items": {
        "type": "string",
        "enum": [
          "TEXT",
          "IMAGE"
        ]
      }
    }
  },
  "maxImages": 14,
  "ratios": [
    "1:1",
    "2:3",
    "3:2",
    "3:4",
    "4:3",
    "4:5",
    "5:4",
    "9:16",
    "16:9",
    "21:9",
    "1:4",
    "4:1",
    "1:8",
    "8:1"
  ],
  "imageSizes": [
    "1K",
    "2K",
    "4K"
  ]
}
```

</details>

<details>
<summary>gemini-content · gemini-nano-banana-3、gemini-nano-banana-3-c</summary>

```json
{
  "fields": {
    "imageSize": "param",
    "aspectRatio": "param"
  },
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "referenceImages": {
      "maxItems": 14,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "base64": {
            "type": "string",
            "minLength": 4,
            "maxLength": 27962028,
            "pattern": "^[A-Za-z0-9+/]+={0,2}$"
          },
          "mimeType": {
            "type": "string",
            "enum": [
              "image/png",
              "image/jpeg",
              "image/webp"
            ]
          },
          "fileName": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "required": [
          "base64",
          "mimeType",
          "fileName"
        ]
      }
    },
    "aspectRatio": {
      "type": "string",
      "maxLength": 20
    },
    "count": {
      "type": "integer",
      "minimum": 1,
      "maximum": 8
    },
    "bananaOptions": {
      "type": "object",
      "properties": {
        "transparent": {
          "type": "boolean"
        },
        "layers": {
          "type": "string",
          "enum": [
            "split",
            "svg"
          ]
        },
        "googleSearch": {
          "type": "boolean"
        }
      },
      "additionalProperties": false
    },
    "imageSize": {
      "type": "string",
      "maxLength": 10,
      "enum": [
        "1K",
        "2K",
        "4K",
        "8K"
      ]
    },
    "temperature": {
      "type": "number",
      "minimum": 0,
      "maximum": 2
    },
    "topP": {
      "type": "number",
      "minimum": 0,
      "maximum": 1
    },
    "topK": {
      "type": "integer",
      "minimum": 1,
      "maximum": 100
    },
    "maxOutputTokens": {
      "type": "integer",
      "minimum": 1,
      "maximum": 32768
    },
    "responseModalities": {
      "maxItems": 2,
      "type": "array",
      "items": {
        "type": "string",
        "enum": [
          "TEXT",
          "IMAGE"
        ]
      }
    }
  },
  "maxImages": 14,
  "ratios": [
    "1:1",
    "2:3",
    "3:2",
    "3:4",
    "4:3",
    "4:5",
    "5:4",
    "9:16",
    "16:9",
    "21:9",
    "1:4",
    "4:1",
    "1:8",
    "8:1"
  ],
  "imageSizes": [
    "1K",
    "2K",
    "4K",
    "8K"
  ],
  "guidance": "bananaOptions.transparent 透明背景、googleSearch 搜索。需参考图的 layers：split 拆成多张独立图片（请明确要求独立输出，禁止拼贴），svg 分层 SVG（仅 1K/2K，不用 outputFormat）。拆层只提交一次，不用批量或 count，按实际返回张数报告，单张不算拆分成功。",
  "layers": {
    "requiresImage": true,
    "svgSizes": [
      "1K",
      "2K"
    ]
  }
}
```

</details>

<details>
<summary>seedream-image · doubao-seedream-5-5</summary>

```json
{
  "fields": {
    "size": "param",
    "imageSize": "param",
    "aspectRatio": "param",
    "watermark": "param"
  },
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "referenceImages": {
      "maxItems": 10,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "base64": {
            "type": "string",
            "minLength": 4,
            "maxLength": 27962028,
            "pattern": "^[A-Za-z0-9+/]+={0,2}$"
          },
          "mimeType": {
            "type": "string",
            "enum": [
              "image/png",
              "image/jpeg",
              "image/webp"
            ]
          },
          "fileName": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "required": [
          "base64",
          "mimeType",
          "fileName"
        ]
      }
    },
    "size": {
      "type": "string",
      "maxLength": 60
    },
    "aspectRatio": {
      "type": "string",
      "maxLength": 20
    },
    "count": {
      "type": "integer",
      "minimum": 1,
      "maximum": 8
    },
    "seedreamOptions": {
      "type": "object",
      "properties": {
        "promptOptimization": {
          "const": "standard"
        },
        "background": {
          "type": "string",
          "enum": [
            "transparent",
            "opaque"
          ]
        },
        "outputFormat": {
          "type": "string",
          "enum": [
            "png",
            "jpeg"
          ]
        },
        "layerDecomposition": {
          "type": "boolean"
        },
        "maxLayerImages": {
          "type": "integer",
          "minimum": 2,
          "maximum": 100
        },
        "textRecognition": {
          "type": "boolean"
        }
      },
      "additionalProperties": false
    },
    "imageSize": {
      "type": "string",
      "maxLength": 10
    },
    "watermark": {
      "type": "boolean"
    }
  },
  "maxImages": 10,
  "ratios": [
    "1:1",
    "4:3",
    "3:4",
    "16:9",
    "9:16",
    "3:2",
    "2:3",
    "21:9"
  ],
  "imageSizes": [
    "1K",
    "1.5K",
    "2K"
  ],
  "customSize": "自定义尺寸总像素须为 921,600–4,624,220，宽高比须在 1:16–16:1 之间",
  "defaults": {
    "imageSize": "2K",
    "watermark": false
  },
  "layerRules": {
    "references": 1,
    "background": false,
    "transparentRequiresPng": true,
    "supportsMaxLayerImagesAndTextRecognition": true,
    "supportsFastOptimization": false
  }
}
```

</details>

<details>
<summary>seedream-image · doubao-seedream-5-0-pro-260628</summary>

```json
{
  "fields": {
    "size": "param",
    "imageSize": "param",
    "aspectRatio": "param",
    "watermark": "param"
  },
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "referenceImages": {
      "maxItems": 10,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "base64": {
            "type": "string",
            "minLength": 4,
            "maxLength": 27962028,
            "pattern": "^[A-Za-z0-9+/]+={0,2}$"
          },
          "mimeType": {
            "type": "string",
            "enum": [
              "image/png",
              "image/jpeg",
              "image/webp"
            ]
          },
          "fileName": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "required": [
          "base64",
          "mimeType",
          "fileName"
        ]
      }
    },
    "size": {
      "type": "string",
      "maxLength": 60
    },
    "aspectRatio": {
      "type": "string",
      "maxLength": 20
    },
    "count": {
      "type": "integer",
      "minimum": 1,
      "maximum": 8
    },
    "seedreamOptions": {
      "type": "object",
      "properties": {
        "promptOptimization": {
          "type": "string",
          "enum": [
            "standard",
            "fast"
          ]
        },
        "background": {
          "type": "string",
          "enum": [
            "transparent",
            "opaque"
          ]
        },
        "outputFormat": {
          "type": "string",
          "enum": [
            "png",
            "jpeg"
          ]
        },
        "layerDecomposition": {
          "type": "boolean"
        }
      },
      "additionalProperties": false
    },
    "imageSize": {
      "type": "string",
      "maxLength": 10
    },
    "watermark": {
      "type": "boolean"
    }
  },
  "maxImages": 10,
  "ratios": [
    "1:1",
    "4:3",
    "3:4",
    "16:9",
    "9:16",
    "3:2",
    "2:3",
    "21:9"
  ],
  "imageSizes": [
    "1K",
    "1.5K",
    "2K"
  ],
  "customSize": "自定义尺寸总像素须为 921,600–4,624,220，宽高比须在 1:16–16:1 之间",
  "defaults": {
    "imageSize": "2K",
    "watermark": false
  },
  "layerRules": {
    "references": 1,
    "background": false,
    "transparentRequiresPng": true,
    "supportsMaxLayerImagesAndTextRecognition": false,
    "supportsFastOptimization": true
  }
}
```

</details>

<details>
<summary>midjourney · mj_imagine</summary>

```json
{
  "fields": {
    "aspectRatio": "prompt",
    "negativePrompt": "prompt"
  },
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "referenceImages": {
      "maxItems": 1,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "base64": {
            "type": "string",
            "minLength": 4,
            "maxLength": 27962028,
            "pattern": "^[A-Za-z0-9+/]+={0,2}$"
          },
          "mimeType": {
            "type": "string",
            "enum": [
              "image/png",
              "image/jpeg",
              "image/webp"
            ]
          },
          "fileName": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "required": [
          "base64",
          "mimeType",
          "fileName"
        ]
      }
    },
    "negativePrompt": {
      "type": "string",
      "maxLength": 10000
    },
    "aspectRatio": {
      "type": "string",
      "maxLength": 20
    },
    "count": {
      "type": "integer",
      "minimum": 1,
      "maximum": 8
    },
    "midjourneyVersion": {
      "type": "string",
      "maxLength": 20,
      "enum": [
        "9",
        "8.2",
        "7",
        "6.1",
        "6"
      ]
    }
  },
  "maxImages": 1,
  "guidance": "支持图生图、原生参数 --ar/--v/--no 和 U/V/R。V9 用 --v 9，先从四宫格用 U1–U4 选图，再用单图返回的 Upscale (Subtle) 请求 4K，不能直接指定 4K 尺寸。后续动作可能另计费。"
}
```

</details>

<details>
<summary>wan-video · wan3.0-video</summary>

```json
{
  "fields": {
    "ratio": "param",
    "duration": "param",
    "resolution": "param",
    "audio": "param",
    "seed": "param",
    "watermark": "param",
    "promptExtend": "param"
  },
  "capabilities": {
    "label": "通义万相",
    "maxReferenceImages": 10,
    "durations": {
      "min": 2,
      "max": 30,
      "fixed": null,
      "default": 5
    },
    "resolutions": [
      "480P",
      "720P",
      "1080P"
    ],
    "aspectRatios": [
      "adaptive",
      "21:9",
      "16:9",
      "4:3",
      "1:1",
      "3:4",
      "9:16"
    ],
    "ratioField": "ratio",
    "supportsPromptExtend": true,
    "supportsSeed": true,
    "supportsWatermark": true,
    "supportsAudio": true,
    "supportsSmartDuration": true
  },
  "defaults": {
    "duration": 5,
    "resolution": "720P",
    "audio": true
  },
  "chatModes": [
    "text-to-video",
    "first-frame",
    "first-last-frame",
    "reference"
  ],
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "seed": {
      "type": "integer",
      "minimum": 0,
      "maximum": 2147483647
    },
    "duration": {
      "anyOf": [
        {
          "type": "integer",
          "minimum": 2,
          "maximum": 30
        },
        {
          "const": -1
        }
      ]
    },
    "resolution": {
      "type": "string",
      "maxLength": 10
    },
    "ratio": {
      "type": "string",
      "maxLength": 10
    },
    "audio": {
      "type": "boolean"
    },
    "promptExtend": {
      "type": "boolean"
    },
    "watermark": {
      "type": "boolean"
    },
    "wanVideoMode": {
      "type": "string",
      "enum": [
        "text-to-video",
        "first-frame",
        "first-last-frame",
        "reference",
        "video-edit",
        "video-extend",
        "file-to-video"
      ]
    },
    "wanVideoMedia": {
      "maxItems": 20,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "type": {
            "type": "string",
            "enum": [
              "first_frame",
              "last_frame",
              "reference_image",
              "reference_video",
              "reference_audio",
              "file",
              "link"
            ]
          },
          "url": {
            "type": "string",
            "minLength": 1,
            "maxLength": 46137344
          }
        },
        "required": [
          "type",
          "url"
        ]
      }
    }
  },
  "localVideoUploadConfigured": true,
  "studioModes": [
    "prompt",
    "frames",
    "video-edit",
    "video-extend"
  ],
  "modes": [
    {
      "id": "text-to-video",
      "label": "文生视频",
      "hint": "仅凭提示词生成，不需要任何素材",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "first-frame",
      "label": "首帧生视频",
      "hint": "上传 1 张图作为视频第一帧",
      "imageSlots": [
        "first_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 1,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "first-last-frame",
      "label": "首尾帧生视频",
      "hint": "第 1 张为首帧，第 2 张为尾帧",
      "imageSlots": [
        "first_frame",
        "last_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 2,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "reference",
      "label": "参考生视频",
      "hint": "最多 10 张参考图，可搭配参考视频/音频；提示词里用 @ 引用素材",
      "imageSlots": [
        "reference_image"
      ],
      "imageRepeatable": true,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": true,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 5,
        "audios": 1,
        "maxVideoSeconds": 15
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 10,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "video-edit",
      "label": "视频编辑",
      "hint": "对一段视频做风格或内容改写，不支持设置时长",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": true,
      "acceptsReferenceAudio": false,
      "durationEditable": false,
      "available": true,
      "localMedia": {
        "videos": 1,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "video-extend",
      "label": "视频延长",
      "hint": "在原视频之后续接新内容，输入与输出总时长不超过 30 秒",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": true,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 1,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "file-to-video",
      "label": "参考文件生视频",
      "hint": "依据文档或网页内容生成，提示词改写会强制开启",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    }
  ]
}
```

未配置本地上传服务时，以下字段替换上方同名字段。

```json
{
  "localVideoUploadConfigured": false,
  "studioModes": [
    "prompt",
    "frames"
  ],
  "modes": [
    {
      "id": "text-to-video",
      "label": "文生视频",
      "hint": "仅凭提示词生成，不需要任何素材",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "first-frame",
      "label": "首帧生视频",
      "hint": "上传 1 张图作为视频第一帧",
      "imageSlots": [
        "first_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 1,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "first-last-frame",
      "label": "首尾帧生视频",
      "hint": "第 1 张为首帧，第 2 张为尾帧",
      "imageSlots": [
        "first_frame",
        "last_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 2,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "reference",
      "label": "参考生视频",
      "hint": "最多 10 张参考图，可搭配参考视频/音频；提示词里用 @ 引用素材",
      "imageSlots": [
        "reference_image"
      ],
      "imageRepeatable": true,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": true,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 1,
        "maxVideoSeconds": 15
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 10,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "video-edit",
      "label": "视频编辑",
      "hint": "对一段视频做风格或内容改写，不支持设置时长",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": true,
      "acceptsReferenceAudio": false,
      "durationEditable": false,
      "available": false,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "video-extend",
      "label": "视频延长",
      "hint": "在原视频之后续接新内容，输入与输出总时长不超过 30 秒",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": true,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": false,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "file-to-video",
      "label": "参考文件生视频",
      "hint": "依据文档或网页内容生成，提示词改写会强制开启",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    }
  ]
}
```

</details>

<details>
<summary>wan-video · happywan</summary>

```json
{
  "fields": {
    "ratio": "param",
    "duration": "param",
    "resolution": "param",
    "audio": "param",
    "watermark": "param"
  },
  "capabilities": {
    "label": "HappyWan",
    "maxReferenceImages": 50,
    "durations": {
      "min": 2,
      "max": 45,
      "fixed": null,
      "default": -1
    },
    "resolutions": [
      "480P",
      "720P",
      "1080P"
    ],
    "aspectRatios": [
      "adaptive",
      "21:9",
      "16:9",
      "4:3",
      "1:1",
      "3:4",
      "9:16"
    ],
    "ratioField": "ratio",
    "supportsPromptExtend": false,
    "supportsSeed": false,
    "supportsWatermark": true,
    "supportsAudio": true,
    "supportsSmartDuration": true,
    "defaultResolution": "1080P"
  },
  "defaults": {
    "duration": -1,
    "resolution": "1080P",
    "audio": true
  },
  "chatModes": [
    "text-to-video",
    "first-frame",
    "first-last-frame",
    "reference"
  ],
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "duration": {
      "anyOf": [
        {
          "type": "integer",
          "minimum": 2,
          "maximum": 45
        },
        {
          "const": -1
        }
      ]
    },
    "resolution": {
      "type": "string",
      "maxLength": 10
    },
    "ratio": {
      "type": "string",
      "maxLength": 10
    },
    "audio": {
      "type": "boolean"
    },
    "watermark": {
      "type": "boolean"
    },
    "wanOutputFormat": {
      "type": "string",
      "enum": [
        "mp4",
        "mov"
      ]
    },
    "wanReturnLastFrame": {
      "type": "boolean"
    },
    "wanVideoMode": {
      "type": "string",
      "enum": [
        "text-to-video",
        "first-frame",
        "first-last-frame",
        "reference",
        "video-edit",
        "video-extend"
      ]
    },
    "wanVideoMedia": {
      "maxItems": 70,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "type": {
            "type": "string",
            "enum": [
              "first_frame",
              "last_frame",
              "reference_image",
              "reference_video",
              "reference_audio",
              "file",
              "link"
            ]
          },
          "url": {
            "type": "string",
            "minLength": 1,
            "maxLength": 46137344
          }
        },
        "required": [
          "type",
          "url"
        ]
      }
    }
  },
  "localVideoUploadConfigured": true,
  "studioModes": [
    "prompt",
    "frames",
    "video-edit",
    "video-extend"
  ],
  "modes": [
    {
      "id": "text-to-video",
      "label": "文生视频",
      "hint": "仅凭提示词生成，不需要任何素材",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "first-frame",
      "label": "首帧生视频",
      "hint": "上传 1 张图作为视频第一帧",
      "imageSlots": [
        "first_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 1,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "first-last-frame",
      "label": "首尾帧生视频",
      "hint": "第 1 张为首帧，第 2 张为尾帧",
      "imageSlots": [
        "first_frame",
        "last_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 2,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "reference",
      "label": "参考生视频",
      "hint": "最多 50 张图、10 段视频和 10 段音频",
      "imageSlots": [
        "reference_image"
      ],
      "imageRepeatable": true,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": true,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 10,
        "audios": 10,
        "total": 70,
        "maxVideoSeconds": 45
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 50,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "video-edit",
      "label": "视频编辑",
      "hint": "对一段视频做风格或内容改写，不支持设置时长",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": true,
      "acceptsReferenceAudio": false,
      "durationEditable": false,
      "available": true,
      "localMedia": {
        "videos": 1,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": true,
      "maxImages": 0,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "video-extend",
      "label": "视频延长",
      "hint": "延长原视频，画幅自适应",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": true,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 1,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": true,
      "maxImages": 0,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    }
  ]
}
```

未配置本地上传服务时，以下字段替换上方同名字段。

```json
{
  "localVideoUploadConfigured": false,
  "studioModes": [
    "prompt",
    "frames"
  ],
  "modes": [
    {
      "id": "text-to-video",
      "label": "文生视频",
      "hint": "仅凭提示词生成，不需要任何素材",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "first-frame",
      "label": "首帧生视频",
      "hint": "上传 1 张图作为视频第一帧",
      "imageSlots": [
        "first_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 1,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "first-last-frame",
      "label": "首尾帧生视频",
      "hint": "第 1 张为首帧，第 2 张为尾帧",
      "imageSlots": [
        "first_frame",
        "last_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 2,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "reference",
      "label": "参考生视频",
      "hint": "最多 50 张图、10 段视频和 10 段音频",
      "imageSlots": [
        "reference_image"
      ],
      "imageRepeatable": true,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": true,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 10,
        "total": 70,
        "maxVideoSeconds": 45
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 50,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "video-edit",
      "label": "视频编辑",
      "hint": "对一段视频做风格或内容改写，不支持设置时长",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": true,
      "acceptsReferenceAudio": false,
      "durationEditable": false,
      "available": false,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": true,
      "maxImages": 0,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    },
    {
      "id": "video-extend",
      "label": "视频延长",
      "hint": "延长原视频，画幅自适应",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": true,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": false,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": true,
      "maxImages": 0,
      "resolutions": [
        "480P",
        "720P",
        "1080P"
      ]
    }
  ]
}
```

</details>

<details>
<summary>gemini-omni-video · gemini-omni-1.2-flash</summary>

```json
{
  "fields": {
    "aspectRatio": "param",
    "duration": "param",
    "resolution": "param"
  },
  "capabilities": {
    "label": "Gemini Omni 1.2 Flash",
    "maxReferenceImages": 1,
    "durations": {
      "min": 3,
      "max": 15,
      "fixed": null,
      "default": 10
    },
    "resolutions": [
      "720p"
    ],
    "aspectRatios": [
      "16:9",
      "9:16"
    ],
    "ratioField": "aspectRatio",
    "supportsPromptExtend": false,
    "supportsSeed": false,
    "supportsWatermark": false,
    "supportsAudio": false,
    "supportsSmartDuration": false
  },
  "defaults": {
    "duration": 10,
    "resolution": "720p",
    "audio": false
  },
  "chatModes": [
    "text-to-video",
    "first-frame"
  ],
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "referenceImages": {
      "maxItems": 1,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "base64": {
            "type": "string",
            "minLength": 4,
            "maxLength": 27962028,
            "pattern": "^[A-Za-z0-9+/]+={0,2}$"
          },
          "mimeType": {
            "type": "string",
            "enum": [
              "image/png",
              "image/jpeg",
              "image/webp"
            ]
          },
          "fileName": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "required": [
          "base64",
          "mimeType",
          "fileName"
        ]
      }
    },
    "aspectRatio": {
      "type": "string",
      "maxLength": 20
    },
    "duration": {
      "type": "integer",
      "minimum": 3,
      "maximum": 15
    },
    "resolution": {
      "type": "string",
      "maxLength": 10
    }
  },
  "localVideoUploadConfigured": true,
  "studioModes": [
    "prompt",
    "frames"
  ],
  "modes": [
    {
      "id": "text-to-video",
      "label": "文生视频",
      "hint": "仅凭提示词生成，不需要任何素材",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": false,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "720p"
      ]
    },
    {
      "id": "first-frame",
      "label": "首帧生视频",
      "hint": "上传 1 张图作为视频第一帧",
      "imageSlots": [
        "first_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": false,
      "adaptiveRatio": false,
      "maxImages": 1,
      "resolutions": [
        "720p"
      ]
    }
  ]
}
```

未配置本地上传服务时，以下字段替换上方同名字段。

```json
{
  "localVideoUploadConfigured": false
}
```

</details>

<details>
<summary>grok-video · grok-imagine-video、grok-imagine-video-1.5-preview、grok-imagine-video-1.5</summary>

```json
{
  "fields": {
    "aspectRatio": "param",
    "duration": "param",
    "resolution": "param"
  },
  "capabilities": {
    "label": "Grok Imagine",
    "maxReferenceImages": 7,
    "durations": {
      "min": 1,
      "max": 15,
      "fixed": null,
      "default": 8
    },
    "resolutions": [
      "480p",
      "720p",
      "1080p"
    ],
    "aspectRatios": [
      "16:9",
      "9:16",
      "1:1",
      "4:3",
      "3:4"
    ],
    "ratioField": "aspectRatio",
    "supportsPromptExtend": false,
    "supportsSeed": false,
    "supportsWatermark": false,
    "supportsAudio": false,
    "supportsSmartDuration": false
  },
  "defaults": {
    "duration": 8,
    "resolution": "720p",
    "audio": false
  },
  "chatModes": [
    "text-to-video",
    "reference"
  ],
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "referenceImages": {
      "maxItems": 7,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "base64": {
            "type": "string",
            "minLength": 4,
            "maxLength": 27962028,
            "pattern": "^[A-Za-z0-9+/]+={0,2}$"
          },
          "mimeType": {
            "type": "string",
            "enum": [
              "image/png",
              "image/jpeg",
              "image/webp"
            ]
          },
          "fileName": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "required": [
          "base64",
          "mimeType",
          "fileName"
        ]
      }
    },
    "aspectRatio": {
      "type": "string",
      "maxLength": 20
    },
    "duration": {
      "type": "integer",
      "minimum": 1,
      "maximum": 15
    },
    "resolution": {
      "type": "string",
      "maxLength": 10
    }
  },
  "localVideoUploadConfigured": true,
  "studioModes": [],
  "modes": [
    {
      "id": "prompt",
      "label": "提示词生视频",
      "hint": "不传素材就是文生视频；添加参考图（最多 7 张）后按参考生视频提交",
      "imageSlots": [
        "reference_image"
      ],
      "imageRepeatable": true,
      "imageMin": 0,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "compose": "prompt",
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": false,
      "adaptiveRatio": false,
      "maxImages": 7,
      "resolutions": [
        "480p",
        "720p",
        "1080p"
      ]
    }
  ]
}
```

未配置本地上传服务时，以下字段替换上方同名字段。

```json
{
  "localVideoUploadConfigured": false
}
```

</details>

<details>
<summary>seedance-video · sd-2.5</summary>

```json
{
  "fields": {
    "ratio": "param",
    "duration": "param",
    "resolution": "param",
    "audio": "param",
    "seed": "param",
    "watermark": "param"
  },
  "capabilities": {
    "label": "豆包 Seedance",
    "maxReferenceImages": 30,
    "durations": {
      "min": 4,
      "max": 30,
      "fixed": null,
      "default": 5
    },
    "resolutions": [
      "480p",
      "720p",
      "1080p"
    ],
    "aspectRatios": [
      "adaptive",
      "16:9",
      "9:16",
      "1:1",
      "4:3",
      "3:4",
      "21:9"
    ],
    "ratioField": "ratio",
    "supportsPromptExtend": false,
    "supportsSeed": true,
    "supportsWatermark": true,
    "supportsAudio": true,
    "supportsSmartDuration": true
  },
  "defaults": {
    "duration": 5,
    "resolution": "720p",
    "audio": false
  },
  "chatModes": [
    "text-to-video",
    "first-frame",
    "first-last-frame",
    "reference"
  ],
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "seed": {
      "type": "integer",
      "minimum": 0,
      "maximum": 2147483647
    },
    "duration": {
      "anyOf": [
        {
          "type": "integer",
          "minimum": 4,
          "maximum": 30
        },
        {
          "const": -1
        }
      ]
    },
    "resolution": {
      "type": "string",
      "maxLength": 10
    },
    "ratio": {
      "type": "string",
      "maxLength": 10
    },
    "audio": {
      "type": "boolean"
    },
    "watermark": {
      "type": "boolean"
    },
    "seedanceVideoMode": {
      "type": "string",
      "enum": [
        "text-to-video",
        "first-frame",
        "first-last-frame",
        "reference"
      ]
    },
    "seedanceVideoMedia": {
      "maxItems": 50,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "type": {
            "type": "string",
            "enum": [
              "image_url",
              "video_url",
              "audio_url"
            ]
          },
          "url": {
            "type": "string",
            "minLength": 1,
            "maxLength": 46137344
          },
          "role": {
            "type": "string",
            "enum": [
              "first_frame",
              "last_frame",
              "reference_image",
              "reference_video",
              "reference_audio"
            ]
          }
        },
        "required": [
          "type",
          "url"
        ]
      }
    }
  },
  "localVideoUploadConfigured": true,
  "studioModes": [
    "prompt",
    "frames"
  ],
  "mediaLimits": {
    "maxImages": 30,
    "maxVideos": 10,
    "maxAudios": 10,
    "maxTotal": 50
  },
  "modes": [
    {
      "id": "text-to-video",
      "label": "文生视频",
      "hint": "仅凭提示词生成，不需要任何素材",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "480p",
        "720p",
        "1080p"
      ]
    },
    {
      "id": "first-frame",
      "label": "首帧生视频",
      "hint": "上传 1 张图作为视频第一帧",
      "imageSlots": [
        "first_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": true,
      "maxImages": 1,
      "resolutions": [
        "480p",
        "720p",
        "1080p"
      ]
    },
    {
      "id": "first-last-frame",
      "label": "首尾帧生视频",
      "hint": "第 1 张为首帧，第 2 张为尾帧；2.5 下宽高比固定为自适应",
      "imageSlots": [
        "first_frame",
        "last_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": true,
      "maxImages": 2,
      "resolutions": [
        "480p",
        "720p",
        "1080p"
      ]
    },
    {
      "id": "reference",
      "label": "参考生视频",
      "hint": "参考图最多 9/30 张，可加参考视频与参考音频；提示词里用 @ 引用素材",
      "imageSlots": [
        "reference_image"
      ],
      "imageRepeatable": true,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": true,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 10,
        "audios": 10
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 30,
      "resolutions": [
        "480p",
        "720p",
        "1080p"
      ]
    }
  ]
}
```

未配置本地上传服务时，以下字段替换上方同名字段。

```json
{
  "localVideoUploadConfigured": false,
  "modes": [
    {
      "id": "text-to-video",
      "label": "文生视频",
      "hint": "仅凭提示词生成，不需要任何素材",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "480p",
        "720p",
        "1080p"
      ]
    },
    {
      "id": "first-frame",
      "label": "首帧生视频",
      "hint": "上传 1 张图作为视频第一帧",
      "imageSlots": [
        "first_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": true,
      "maxImages": 1,
      "resolutions": [
        "480p",
        "720p",
        "1080p"
      ]
    },
    {
      "id": "first-last-frame",
      "label": "首尾帧生视频",
      "hint": "第 1 张为首帧，第 2 张为尾帧；2.5 下宽高比固定为自适应",
      "imageSlots": [
        "first_frame",
        "last_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": true,
      "maxImages": 2,
      "resolutions": [
        "480p",
        "720p",
        "1080p"
      ]
    },
    {
      "id": "reference",
      "label": "参考生视频",
      "hint": "参考图最多 9/30 张，可加参考视频与参考音频；提示词里用 @ 引用素材",
      "imageSlots": [
        "reference_image"
      ],
      "imageRepeatable": true,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": true,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 10
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 30,
      "resolutions": [
        "480p",
        "720p",
        "1080p"
      ]
    }
  ]
}
```

</details>

<details>
<summary>seedance-video · sd-2.0、sd-2.0-fast、sd-2.0-mini</summary>

```json
{
  "fields": {
    "ratio": "param",
    "duration": "param",
    "resolution": "param",
    "audio": "param",
    "seed": "param",
    "watermark": "param"
  },
  "capabilities": {
    "label": "豆包 Seedance",
    "maxReferenceImages": 9,
    "durations": {
      "min": 4,
      "max": 30,
      "fixed": null,
      "default": 5
    },
    "resolutions": [
      "480p",
      "720p",
      "1080p"
    ],
    "aspectRatios": [
      "adaptive",
      "16:9",
      "9:16",
      "1:1",
      "4:3",
      "3:4",
      "21:9"
    ],
    "ratioField": "ratio",
    "supportsPromptExtend": false,
    "supportsSeed": true,
    "supportsWatermark": true,
    "supportsAudio": true,
    "supportsSmartDuration": true
  },
  "defaults": {
    "duration": 5,
    "resolution": "720p",
    "audio": false
  },
  "chatModes": [
    "text-to-video",
    "first-frame",
    "first-last-frame",
    "reference"
  ],
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "seed": {
      "type": "integer",
      "minimum": 0,
      "maximum": 2147483647
    },
    "duration": {
      "anyOf": [
        {
          "type": "integer",
          "minimum": 4,
          "maximum": 30
        },
        {
          "const": -1
        }
      ]
    },
    "resolution": {
      "type": "string",
      "maxLength": 10
    },
    "ratio": {
      "type": "string",
      "maxLength": 10
    },
    "audio": {
      "type": "boolean"
    },
    "watermark": {
      "type": "boolean"
    },
    "seedanceVideoMode": {
      "type": "string",
      "enum": [
        "text-to-video",
        "first-frame",
        "first-last-frame",
        "reference"
      ]
    },
    "seedanceVideoMedia": {
      "maxItems": 15,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "type": {
            "type": "string",
            "enum": [
              "image_url",
              "video_url",
              "audio_url"
            ]
          },
          "url": {
            "type": "string",
            "minLength": 1,
            "maxLength": 46137344
          },
          "role": {
            "type": "string",
            "enum": [
              "first_frame",
              "last_frame",
              "reference_image",
              "reference_video",
              "reference_audio"
            ]
          }
        },
        "required": [
          "type",
          "url"
        ]
      }
    }
  },
  "localVideoUploadConfigured": true,
  "studioModes": [
    "prompt",
    "frames"
  ],
  "mediaLimits": {
    "maxImages": 9,
    "maxVideos": 3,
    "maxAudios": 3,
    "maxTotal": 15
  },
  "modes": [
    {
      "id": "text-to-video",
      "label": "文生视频",
      "hint": "仅凭提示词生成，不需要任何素材",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "480p",
        "720p",
        "1080p"
      ]
    },
    {
      "id": "first-frame",
      "label": "首帧生视频",
      "hint": "上传 1 张图作为视频第一帧",
      "imageSlots": [
        "first_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 1,
      "resolutions": [
        "480p",
        "720p",
        "1080p"
      ]
    },
    {
      "id": "first-last-frame",
      "label": "首尾帧生视频",
      "hint": "第 1 张为首帧，第 2 张为尾帧；2.5 下宽高比固定为自适应",
      "imageSlots": [
        "first_frame",
        "last_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 2,
      "resolutions": [
        "480p",
        "720p",
        "1080p"
      ]
    },
    {
      "id": "reference",
      "label": "参考生视频",
      "hint": "参考图最多 9/30 张，可加参考视频与参考音频；提示词里用 @ 引用素材",
      "imageSlots": [
        "reference_image"
      ],
      "imageRepeatable": true,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": true,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 3,
        "audios": 3
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 9,
      "resolutions": [
        "480p",
        "720p",
        "1080p"
      ]
    }
  ]
}
```

未配置本地上传服务时，以下字段替换上方同名字段。

```json
{
  "localVideoUploadConfigured": false,
  "modes": [
    {
      "id": "text-to-video",
      "label": "文生视频",
      "hint": "仅凭提示词生成，不需要任何素材",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "480p",
        "720p",
        "1080p"
      ]
    },
    {
      "id": "first-frame",
      "label": "首帧生视频",
      "hint": "上传 1 张图作为视频第一帧",
      "imageSlots": [
        "first_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 1,
      "resolutions": [
        "480p",
        "720p",
        "1080p"
      ]
    },
    {
      "id": "first-last-frame",
      "label": "首尾帧生视频",
      "hint": "第 1 张为首帧，第 2 张为尾帧；2.5 下宽高比固定为自适应",
      "imageSlots": [
        "first_frame",
        "last_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 2,
      "resolutions": [
        "480p",
        "720p",
        "1080p"
      ]
    },
    {
      "id": "reference",
      "label": "参考生视频",
      "hint": "参考图最多 9/30 张，可加参考视频与参考音频；提示词里用 @ 引用素材",
      "imageSlots": [
        "reference_image"
      ],
      "imageRepeatable": true,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": true,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 3
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 9,
      "resolutions": [
        "480p",
        "720p",
        "1080p"
      ]
    }
  ]
}
```

</details>

<details>
<summary>kling-video · kling-3.0</summary>

```json
{
  "fields": {
    "aspectRatio": "param",
    "duration": "param",
    "resolution": "param",
    "audio": "param",
    "watermark": "param"
  },
  "capabilities": {
    "label": "可灵 Kling",
    "maxReferenceImages": 4,
    "durations": {
      "min": 3,
      "max": 15,
      "fixed": null,
      "default": 5
    },
    "resolutions": [
      "720p",
      "1080p",
      "4k"
    ],
    "aspectRatios": [
      "16:9",
      "9:16",
      "1:1"
    ],
    "ratioField": "aspectRatio",
    "supportsPromptExtend": false,
    "supportsSeed": false,
    "supportsWatermark": true,
    "supportsAudio": true,
    "supportsSmartDuration": false
  },
  "defaults": {
    "duration": 5,
    "resolution": "720p",
    "audio": false
  },
  "chatModes": [
    "text-to-video",
    "first-frame",
    "first-last-frame"
  ],
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "aspectRatio": {
      "type": "string",
      "maxLength": 20
    },
    "duration": {
      "type": "integer",
      "minimum": 3,
      "maximum": 15
    },
    "resolution": {
      "type": "string",
      "maxLength": 10
    },
    "audio": {
      "type": "boolean"
    },
    "watermark": {
      "type": "boolean"
    },
    "klingVideoMedia": {
      "maxItems": 10,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "type": {
            "type": "string",
            "enum": [
              "first_frame",
              "last_frame",
              "reference_image",
              "image",
              "video"
            ]
          },
          "url": {
            "type": "string",
            "minLength": 1,
            "maxLength": 46137344
          }
        },
        "required": [
          "type",
          "url"
        ]
      }
    },
    "klingVideoMode": {
      "type": "string",
      "enum": [
        "text-to-video",
        "first-frame",
        "first-last-frame",
        "motion-control"
      ]
    },
    "klingCharacterOrientation": {
      "type": "string",
      "enum": [
        "image",
        "video"
      ]
    },
    "klingMultiShot": {
      "type": "boolean"
    }
  },
  "localVideoUploadConfigured": true,
  "studioModes": [
    "prompt",
    "frames",
    "motion-control"
  ],
  "modes": [
    {
      "id": "text-to-video",
      "label": "文生视频",
      "hint": "仅凭提示词生成，支持 4K、原生音频与多镜头",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "720p",
        "1080p",
        "4k"
      ]
    },
    {
      "id": "first-frame",
      "label": "首帧生视频",
      "hint": "上传 1 张图作为视频第一帧；需要指定结尾就用「首尾帧生视频」",
      "imageSlots": [
        "first_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 1,
      "resolutions": [
        "720p",
        "1080p",
        "4k"
      ]
    },
    {
      "id": "first-last-frame",
      "label": "首尾帧生视频",
      "hint": "第 1 张为首帧，第 2 张为尾帧",
      "imageSlots": [
        "first_frame",
        "last_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 2,
      "resolutions": [
        "720p",
        "1080p",
        "4k"
      ]
    },
    {
      "id": "motion-control",
      "label": "运动控制",
      "hint": "上传角色图并给出参考动作视频；角色朝向选「图片」时视频 ≤10 秒，选「视频」时 ≤30 秒",
      "imageSlots": [
        "image"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": true,
      "acceptsReferenceAudio": false,
      "durationEditable": false,
      "available": true,
      "localMedia": {
        "videos": 1,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 1,
      "resolutions": [
        "720p",
        "1080p"
      ]
    }
  ]
}
```

未配置本地上传服务时，以下字段替换上方同名字段。

```json
{
  "localVideoUploadConfigured": false,
  "studioModes": [
    "prompt",
    "frames"
  ],
  "modes": [
    {
      "id": "text-to-video",
      "label": "文生视频",
      "hint": "仅凭提示词生成，支持 4K、原生音频与多镜头",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "720p",
        "1080p",
        "4k"
      ]
    },
    {
      "id": "first-frame",
      "label": "首帧生视频",
      "hint": "上传 1 张图作为视频第一帧；需要指定结尾就用「首尾帧生视频」",
      "imageSlots": [
        "first_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 1,
      "resolutions": [
        "720p",
        "1080p",
        "4k"
      ]
    },
    {
      "id": "first-last-frame",
      "label": "首尾帧生视频",
      "hint": "第 1 张为首帧，第 2 张为尾帧",
      "imageSlots": [
        "first_frame",
        "last_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 2,
      "resolutions": [
        "720p",
        "1080p",
        "4k"
      ]
    },
    {
      "id": "motion-control",
      "label": "运动控制",
      "hint": "上传角色图并给出参考动作视频；角色朝向选「图片」时视频 ≤10 秒，选「视频」时 ≤30 秒",
      "imageSlots": [
        "image"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": true,
      "acceptsReferenceAudio": false,
      "durationEditable": false,
      "available": false,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 1,
      "resolutions": [
        "720p",
        "1080p"
      ]
    }
  ]
}
```

</details>

<details>
<summary>kling-video · kling-3.0-turbo</summary>

```json
{
  "fields": {
    "aspectRatio": "param",
    "duration": "param",
    "resolution": "param",
    "audio": "param",
    "watermark": "param"
  },
  "capabilities": {
    "label": "可灵 Kling",
    "maxReferenceImages": 4,
    "durations": {
      "min": 3,
      "max": 15,
      "fixed": null,
      "default": 5
    },
    "resolutions": [
      "720p",
      "1080p",
      "4k"
    ],
    "aspectRatios": [
      "16:9",
      "9:16",
      "1:1"
    ],
    "ratioField": "aspectRatio",
    "supportsPromptExtend": false,
    "supportsSeed": false,
    "supportsWatermark": true,
    "supportsAudio": true,
    "supportsSmartDuration": false
  },
  "defaults": {
    "duration": 5,
    "resolution": "720p",
    "audio": false
  },
  "chatModes": [
    "text-to-video",
    "first-frame",
    "first-last-frame"
  ],
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "aspectRatio": {
      "type": "string",
      "maxLength": 20
    },
    "duration": {
      "type": "integer",
      "minimum": 3,
      "maximum": 15
    },
    "resolution": {
      "type": "string",
      "maxLength": 10
    },
    "audio": {
      "type": "boolean"
    },
    "watermark": {
      "type": "boolean"
    },
    "klingVideoMedia": {
      "maxItems": 10,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "type": {
            "type": "string",
            "enum": [
              "first_frame",
              "last_frame",
              "reference_image",
              "image",
              "video"
            ]
          },
          "url": {
            "type": "string",
            "minLength": 1,
            "maxLength": 46137344
          }
        },
        "required": [
          "type",
          "url"
        ]
      }
    },
    "klingVideoMode": {
      "type": "string",
      "enum": [
        "text-to-video",
        "first-frame",
        "first-last-frame"
      ]
    },
    "klingCharacterOrientation": {
      "type": "string",
      "enum": [
        "image",
        "video"
      ]
    },
    "klingMultiShot": {
      "type": "boolean"
    }
  },
  "localVideoUploadConfigured": true,
  "studioModes": [
    "prompt",
    "frames"
  ],
  "modes": [
    {
      "id": "text-to-video",
      "label": "文生视频",
      "hint": "仅凭提示词生成，支持 4K、原生音频与多镜头",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "720p",
        "1080p",
        "4k"
      ]
    },
    {
      "id": "first-frame",
      "label": "首帧生视频",
      "hint": "上传 1 张图作为视频第一帧；需要指定结尾就用「首尾帧生视频」",
      "imageSlots": [
        "first_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 1,
      "resolutions": [
        "720p",
        "1080p",
        "4k"
      ]
    },
    {
      "id": "first-last-frame",
      "label": "首尾帧生视频",
      "hint": "第 1 张为首帧，第 2 张为尾帧",
      "imageSlots": [
        "first_frame",
        "last_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 2,
      "resolutions": [
        "720p",
        "1080p",
        "4k"
      ]
    }
  ]
}
```

未配置本地上传服务时，以下字段替换上方同名字段。

```json
{
  "localVideoUploadConfigured": false
}
```

</details>

<details>
<summary>kling-video · kling-3.0-omni</summary>

```json
{
  "fields": {
    "aspectRatio": "param",
    "duration": "param",
    "resolution": "param",
    "audio": "param",
    "watermark": "param"
  },
  "capabilities": {
    "label": "可灵 Kling",
    "maxReferenceImages": 4,
    "durations": {
      "min": 3,
      "max": 15,
      "fixed": null,
      "default": 5
    },
    "resolutions": [
      "720p",
      "1080p",
      "4k"
    ],
    "aspectRatios": [
      "16:9",
      "9:16",
      "1:1"
    ],
    "ratioField": "aspectRatio",
    "supportsPromptExtend": false,
    "supportsSeed": false,
    "supportsWatermark": true,
    "supportsAudio": true,
    "supportsSmartDuration": false
  },
  "defaults": {
    "duration": 5,
    "resolution": "720p",
    "audio": false
  },
  "chatModes": [
    "text-to-video",
    "first-frame",
    "first-last-frame",
    "reference"
  ],
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "aspectRatio": {
      "type": "string",
      "maxLength": 20
    },
    "duration": {
      "type": "integer",
      "minimum": 3,
      "maximum": 15
    },
    "resolution": {
      "type": "string",
      "maxLength": 10
    },
    "audio": {
      "type": "boolean"
    },
    "watermark": {
      "type": "boolean"
    },
    "klingVideoMedia": {
      "maxItems": 10,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "type": {
            "type": "string",
            "enum": [
              "first_frame",
              "last_frame",
              "reference_image",
              "image",
              "video"
            ]
          },
          "url": {
            "type": "string",
            "minLength": 1,
            "maxLength": 46137344
          }
        },
        "required": [
          "type",
          "url"
        ]
      }
    },
    "klingVideoMode": {
      "type": "string",
      "enum": [
        "text-to-video",
        "first-frame",
        "first-last-frame",
        "reference"
      ]
    },
    "klingCharacterOrientation": {
      "type": "string",
      "enum": [
        "image",
        "video"
      ]
    },
    "klingMultiShot": {
      "type": "boolean"
    }
  },
  "localVideoUploadConfigured": true,
  "studioModes": [
    "prompt",
    "frames"
  ],
  "modes": [
    {
      "id": "text-to-video",
      "label": "文生视频",
      "hint": "仅凭提示词生成，支持 4K、原生音频与多镜头",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "720p",
        "1080p",
        "4k"
      ]
    },
    {
      "id": "first-frame",
      "label": "首帧生视频",
      "hint": "上传 1 张图作为视频第一帧；需要指定结尾就用「首尾帧生视频」",
      "imageSlots": [
        "first_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 1,
      "resolutions": [
        "720p",
        "1080p",
        "4k"
      ]
    },
    {
      "id": "first-last-frame",
      "label": "首尾帧生视频",
      "hint": "第 1 张为首帧，第 2 张为尾帧",
      "imageSlots": [
        "first_frame",
        "last_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 2,
      "resolutions": [
        "720p",
        "1080p",
        "4k"
      ]
    },
    {
      "id": "reference",
      "label": "参考生视频",
      "hint": "最多 4 张参考图，提示词里可用「图1」「图2」指代；仅 Omni 支持",
      "imageSlots": [
        "reference_image"
      ],
      "imageRepeatable": true,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": true,
      "adaptiveRatio": false,
      "maxImages": 4,
      "resolutions": [
        "720p",
        "1080p",
        "4k"
      ]
    }
  ]
}
```

未配置本地上传服务时，以下字段替换上方同名字段。

```json
{
  "localVideoUploadConfigured": false
}
```

</details>

<details>
<summary>minimax-video · MiniMax-H3</summary>

```json
{
  "fields": {
    "ratio": "param",
    "duration": "param",
    "resolution": "param"
  },
  "capabilities": {
    "label": "MiniMax H3",
    "maxReferenceImages": 9,
    "durations": {
      "min": 4,
      "max": 15,
      "fixed": null,
      "default": 5
    },
    "resolutions": [
      "768P",
      "2K"
    ],
    "defaultResolution": "768P",
    "aspectRatios": [
      "adaptive",
      "21:9",
      "16:9",
      "4:3",
      "1:1",
      "3:4",
      "9:16"
    ],
    "ratioField": "ratio",
    "supportsPromptExtend": false,
    "supportsSeed": false,
    "supportsWatermark": false,
    "supportsAudio": false,
    "nativeAudio": true,
    "maxPromptLength": 7000,
    "supportsSmartDuration": false
  },
  "defaults": {
    "duration": 5,
    "resolution": "768P",
    "audio": false
  },
  "chatModes": [
    "text-to-video",
    "first-frame",
    "first-last-frame",
    "reference"
  ],
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "duration": {
      "type": "integer",
      "minimum": 4,
      "maximum": 15
    },
    "resolution": {
      "type": "string",
      "maxLength": 10
    },
    "ratio": {
      "type": "string",
      "maxLength": 10
    },
    "minimaxVideoMode": {
      "type": "string",
      "enum": [
        "text-to-video",
        "first-frame",
        "first-last-frame",
        "reference"
      ]
    },
    "minimaxVideoMedia": {
      "maxItems": 15,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "type": {
            "type": "string",
            "enum": [
              "first_frame",
              "last_frame",
              "reference_image",
              "video",
              "audio"
            ]
          },
          "url": {
            "type": "string",
            "minLength": 1,
            "maxLength": 46137344
          }
        },
        "required": [
          "type",
          "url"
        ]
      }
    }
  },
  "localVideoUploadConfigured": true,
  "studioModes": [
    "prompt",
    "frames"
  ],
  "modes": [
    {
      "id": "text-to-video",
      "label": "文生视频",
      "hint": "仅凭提示词生成，不需要任何素材",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": false,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "768P",
        "2K"
      ]
    },
    {
      "id": "first-frame",
      "label": "首帧生视频",
      "hint": "上传 1 张首帧图，视频比例随图片",
      "imageSlots": [
        "first_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": false,
      "adaptiveRatio": true,
      "maxImages": 1,
      "resolutions": [
        "768P",
        "2K"
      ]
    },
    {
      "id": "first-last-frame",
      "label": "首尾帧生视频",
      "hint": "第 1 张为首帧，第 2 张为尾帧；视频比例随图片",
      "imageSlots": [
        "first_frame",
        "last_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": false,
      "adaptiveRatio": true,
      "maxImages": 2,
      "resolutions": [
        "768P",
        "2K"
      ]
    },
    {
      "id": "reference",
      "label": "参考生视频",
      "hint": "参考图、视频和音频可以组合。参考音频需搭配图片或视频。",
      "imageSlots": [
        "reference_image"
      ],
      "imageRepeatable": true,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": true,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 3,
        "audios": 3,
        "total": 12,
        "audioNeedsVisual": true
      },
      "audio": false,
      "adaptiveRatio": false,
      "maxImages": 9,
      "resolutions": [
        "768P",
        "2K"
      ]
    }
  ]
}
```

未配置本地上传服务时，以下字段替换上方同名字段。

```json
{
  "localVideoUploadConfigured": false,
  "modes": [
    {
      "id": "text-to-video",
      "label": "文生视频",
      "hint": "仅凭提示词生成，不需要任何素材",
      "imageSlots": [],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": false,
      "adaptiveRatio": false,
      "maxImages": 0,
      "resolutions": [
        "768P",
        "2K"
      ]
    },
    {
      "id": "first-frame",
      "label": "首帧生视频",
      "hint": "上传 1 张首帧图，视频比例随图片",
      "imageSlots": [
        "first_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": false,
      "adaptiveRatio": true,
      "maxImages": 1,
      "resolutions": [
        "768P",
        "2K"
      ]
    },
    {
      "id": "first-last-frame",
      "label": "首尾帧生视频",
      "hint": "第 1 张为首帧，第 2 张为尾帧；视频比例随图片",
      "imageSlots": [
        "first_frame",
        "last_frame"
      ],
      "imageRepeatable": false,
      "acceptsReferenceVideo": false,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": false,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 0
      },
      "audio": false,
      "adaptiveRatio": true,
      "maxImages": 2,
      "resolutions": [
        "768P",
        "2K"
      ]
    },
    {
      "id": "reference",
      "label": "参考生视频",
      "hint": "参考图、视频和音频可以组合。参考音频需搭配图片或视频。",
      "imageSlots": [
        "reference_image"
      ],
      "imageRepeatable": true,
      "acceptsReferenceVideo": true,
      "needsReferenceVideo": false,
      "acceptsReferenceAudio": true,
      "durationEditable": true,
      "available": true,
      "localMedia": {
        "videos": 0,
        "audios": 3,
        "total": 12,
        "audioNeedsVisual": true
      },
      "audio": false,
      "adaptiveRatio": false,
      "maxImages": 9,
      "resolutions": [
        "768P",
        "2K"
      ]
    }
  ]
}
```

</details>

<details>
<summary>suno-music · suno_damobi_music</summary>

```json
{
  "fields": {},
  "modes": {
    "inspiration": "灵感创作",
    "custom": "自定义歌词",
    "cover": "翻唱",
    "mashup": "混音",
    "sound": "音效",
    "playlist": "歌单风格",
    "sample": "取样"
  },
  "versions": [
    {
      "value": "chirp-hawk",
      "label": "v6"
    },
    {
      "value": "chirp-hawk-wild",
      "label": "v6-wild"
    },
    {
      "value": "chirp-goose",
      "label": "v6-mini"
    }
  ],
  "defaultVersion": "chirp-hawk",
  "targetDurations": [
    45,
    60
  ],
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "musicMode": {
      "type": "string",
      "enum": [
        "inspiration",
        "custom",
        "cover",
        "mashup",
        "sound",
        "playlist",
        "sample"
      ]
    },
    "musicTitle": {
      "type": "string",
      "maxLength": 80
    },
    "musicTags": {
      "type": "string",
      "maxLength": 1000
    },
    "musicNegativeTags": {
      "type": "string",
      "maxLength": 1000
    },
    "musicInstrumental": {
      "type": "boolean"
    },
    "musicVersion": {
      "type": "string",
      "maxLength": 40
    },
    "musicTargetDuration": {
      "anyOf": [
        {
          "type": "number",
          "const": 45
        },
        {
          "type": "number",
          "const": 60
        }
      ]
    },
    "musicStyleWeight": {
      "type": "number",
      "minimum": 0,
      "maximum": 1
    },
    "musicWeirdness": {
      "type": "number",
      "minimum": 0,
      "maximum": 1
    },
    "musicCoverClipId": {
      "type": "string",
      "maxLength": 100
    },
    "musicMashupClipIds": {
      "maxItems": 2,
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 100
      }
    },
    "musicSoundConfigs": {
      "type": "object",
      "properties": {
        "tempo": {
          "type": "integer",
          "minimum": 20,
          "maximum": 300
        },
        "key": {
          "type": "string",
          "maxLength": 10
        },
        "loop": {
          "type": "boolean"
        }
      }
    }
  },
  "byMode": {
    "inspiration": {
      "promptLimit": 500,
      "defaultVersion": "chirp-hawk",
      "targetDurations": [
        45,
        60
      ],
      "clipCount": 0,
      "styleControls": false,
      "versions": [
        "chirp-hawk",
        "chirp-hawk-wild",
        "chirp-goose"
      ]
    },
    "custom": {
      "promptLimit": 5000,
      "defaultVersion": "chirp-hawk",
      "targetDurations": [
        45,
        60
      ],
      "clipCount": 0,
      "styleControls": true,
      "versions": [
        "chirp-hawk",
        "chirp-hawk-wild",
        "chirp-goose"
      ]
    },
    "cover": {
      "promptLimit": 5000,
      "defaultVersion": "chirp-hawk",
      "targetDurations": [],
      "clipCount": 1,
      "styleControls": false,
      "versions": [
        "chirp-hawk"
      ]
    },
    "mashup": {
      "promptLimit": 5000,
      "defaultVersion": "chirp-hawk",
      "targetDurations": [],
      "clipCount": 2,
      "styleControls": false,
      "versions": [
        "chirp-hawk"
      ]
    },
    "sound": {
      "promptLimit": 5000,
      "defaultVersion": "chirp-hawk",
      "targetDurations": [],
      "clipCount": 0,
      "keys": [
        "C",
        "C#",
        "D",
        "D#",
        "E",
        "F",
        "F#",
        "G",
        "G#",
        "A",
        "A#",
        "B"
      ],
      "styleControls": false,
      "versions": [
        "chirp-hawk"
      ]
    },
    "playlist": {
      "promptLimit": 5000,
      "defaultVersion": "chirp-hawk",
      "targetDurations": [],
      "clipCount": 0,
      "styleControls": false,
      "versions": [
        "chirp-hawk"
      ]
    },
    "sample": {
      "promptLimit": 5000,
      "defaultVersion": "chirp-hawk",
      "targetDurations": [],
      "clipCount": 0,
      "styleControls": false,
      "versions": [
        "chirp-hawk"
      ]
    }
  }
}
```

</details>

<details>
<summary>gemini-tts · gemini-3.8-flash-tts、gemini-3.8-flash-lite-tts、gemini-3.1-flash-tts-preview</summary>

```json
{
  "fields": {},
  "voices": [
    "Zephyr",
    "Puck",
    "Charon",
    "Kore",
    "Fenrir",
    "Leda",
    "Orus",
    "Aoede",
    "Callirrhoe",
    "Autonoe",
    "Enceladus",
    "Iapetus",
    "Umbriel",
    "Algieba",
    "Despina",
    "Erinome",
    "Algenib",
    "Rasalgethi",
    "Laomedeia",
    "Achernar",
    "Alnilam",
    "Schedar",
    "Gacrux",
    "Pulcherrima",
    "Achird",
    "Zubenelgenubi",
    "Vindemiatrix",
    "Sadachbia",
    "Sadaltager",
    "Sulafat"
  ],
  "defaultVoice": "Kore",
  "languages": [
    {
      "value": "",
      "label": "自动判断"
    },
    {
      "value": "zh-CN",
      "label": "中文（普通话）"
    },
    {
      "value": "en-US",
      "label": "English (US)"
    },
    {
      "value": "en-GB",
      "label": "English (UK)"
    },
    {
      "value": "ja-JP",
      "label": "日本語"
    },
    {
      "value": "ko-KR",
      "label": "한국어"
    },
    {
      "value": "fr-FR",
      "label": "Français"
    },
    {
      "value": "de-DE",
      "label": "Deutsch"
    },
    {
      "value": "es-ES",
      "label": "Español"
    }
  ],
  "speakers": [
    "A",
    "B"
  ],
  "styles": [
    "自然、像聊天",
    "亲切、温和",
    "正式、播报腔",
    "纪录片旁白",
    "深夜电台",
    "开心、轻快",
    "悲伤、低沉",
    "轻声耳语，放慢语速",
    "逐字清晰，稍慢",
    "有笑意、活泼"
  ],
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "ttsVoice": {
      "type": "string",
      "maxLength": 40
    },
    "ttsStyle": {
      "type": "string",
      "maxLength": 200
    },
    "ttsLanguage": {
      "type": "string",
      "maxLength": 20
    },
    "ttsSpeakers": {
      "minItems": 2,
      "maxItems": 2,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "speaker": {
            "type": "string",
            "minLength": 1,
            "maxLength": 10
          },
          "voice": {
            "type": "string",
            "minLength": 1,
            "maxLength": 40
          }
        },
        "required": [
          "speaker",
          "voice"
        ]
      }
    }
  }
}
```

</details>

<details>
<summary>openai-chat-image · 自定义模型</summary>

```json
{
  "fields": {
    "size": "param",
    "quality": "param",
    "style": "param",
    "background": "param",
    "outputFormat": "param",
    "moderation": "param",
    "negativePrompt": "param",
    "count": "param"
  },
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "referenceImages": {
      "maxItems": 8,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "base64": {
            "type": "string",
            "minLength": 4,
            "maxLength": 27962028,
            "pattern": "^[A-Za-z0-9+/]+={0,2}$"
          },
          "mimeType": {
            "type": "string",
            "enum": [
              "image/png",
              "image/jpeg",
              "image/webp"
            ]
          },
          "fileName": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "required": [
          "base64",
          "mimeType",
          "fileName"
        ]
      }
    },
    "negativePrompt": {
      "type": "string",
      "maxLength": 10000
    },
    "size": {
      "type": "string",
      "maxLength": 60
    },
    "count": {
      "type": "integer",
      "minimum": 1,
      "maximum": 8
    },
    "quality": {
      "type": "string",
      "maxLength": 60,
      "enum": [
        "auto",
        "low",
        "medium",
        "high"
      ]
    },
    "outputFormat": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp",
        "gif",
        "svg"
      ]
    },
    "frameCount": {
      "type": "integer",
      "minimum": 1,
      "maximum": 24
    },
    "frameDurationMs": {
      "type": "integer",
      "minimum": 40,
      "maximum": 2000
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ]
    },
    "moderation": {
      "type": "string",
      "enum": [
        "auto",
        "low"
      ]
    },
    "style": {
      "type": "string",
      "enum": [
        "auto",
        "vivid",
        "natural"
      ]
    },
    "responseFormat": {
      "type": "string",
      "enum": [
        "auto",
        "url",
        "b64_json"
      ]
    },
    "stream": {
      "type": "boolean"
    }
  },
  "maxImages": 8,
  "sizePresets": [
    "1024x1024",
    "2048x2048",
    "1280x720",
    "1536x1024",
    "1600x1200",
    "2048x1152",
    "3840x2160",
    "720x1280",
    "1024x1536",
    "1200x1600",
    "1152x2048",
    "2160x3840"
  ],
  "qualities": [
    "auto",
    "low",
    "medium",
    "high"
  ]
}
```

</details>

<details>
<summary>generic-json · 自定义模型</summary>

```json
{
  "fields": {
    "size": "param",
    "quality": "param",
    "style": "param",
    "background": "param",
    "outputFormat": "param",
    "moderation": "param",
    "negativePrompt": "param",
    "count": "param"
  },
  "parameters": {
    "prompt": {
      "type": "string",
      "maxLength": 20000
    },
    "referenceImages": {
      "maxItems": 8,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "base64": {
            "type": "string",
            "minLength": 4,
            "maxLength": 27962028,
            "pattern": "^[A-Za-z0-9+/]+={0,2}$"
          },
          "mimeType": {
            "type": "string",
            "enum": [
              "image/png",
              "image/jpeg",
              "image/webp"
            ]
          },
          "fileName": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          }
        },
        "required": [
          "base64",
          "mimeType",
          "fileName"
        ]
      }
    },
    "negativePrompt": {
      "type": "string",
      "maxLength": 10000
    },
    "size": {
      "type": "string",
      "maxLength": 60
    },
    "count": {
      "type": "integer",
      "minimum": 1,
      "maximum": 8
    },
    "quality": {
      "type": "string",
      "maxLength": 60,
      "enum": [
        "auto",
        "low",
        "medium",
        "high"
      ]
    },
    "outputFormat": {
      "type": "string",
      "enum": [
        "png",
        "jpeg",
        "webp",
        "gif",
        "svg"
      ]
    },
    "frameCount": {
      "type": "integer",
      "minimum": 1,
      "maximum": 24
    },
    "frameDurationMs": {
      "type": "integer",
      "minimum": 40,
      "maximum": 2000
    },
    "background": {
      "type": "string",
      "enum": [
        "auto",
        "opaque",
        "transparent"
      ]
    },
    "moderation": {
      "type": "string",
      "enum": [
        "auto",
        "low"
      ]
    },
    "style": {
      "type": "string",
      "enum": [
        "auto",
        "vivid",
        "natural"
      ]
    },
    "responseFormat": {
      "type": "string",
      "enum": [
        "auto",
        "url",
        "b64_json"
      ]
    },
    "stream": {
      "type": "boolean"
    }
  },
  "maxImages": 8,
  "sizePresets": [
    "1024x1024",
    "2048x2048",
    "1280x720",
    "1536x1024",
    "1600x1200",
    "2048x1152",
    "3840x2160",
    "720x1280",
    "1024x1536",
    "1200x1600",
    "1152x2048",
    "2160x3840"
  ],
  "qualities": [
    "auto",
    "low",
    "medium",
    "high"
  ]
}
```

</details>

# Gemini 生视频 · 换 Key 跨账号查询实测 · 2026-12-08

> 验证问题：换 Key 后能否继续查任务？这取决于天梯中转是否允许同一账号用新 Key 查询旧 Key 创建的任务。
> 背景（来自用户截图）：语布 Web 正在后台轮询的任务会继续用提交时的 Key；服务重启或手动恢复查询时会读取渠道当前配置的 Key。如果旧 Key 立即失效，正在轮询的任务可能查不到最新进度。
> 真实消耗：**1 次视频生成**（3 秒 / 720p）。其余全部是零消耗的只读查询。
> 测试 key：均已脱敏（记为 OLD = `sk-1CgK…`，NEW = `sk-w0cC…`）。

---

## 结论

**可以。天梯中转按账号维度存任务，不按 Key 隔离。新 Key 能完整查询旧 Key 创建的任务，包括轮询中途换 Key。**

| 场景 | 结果 |
|---|---|
| 两个 Key 是否都有效、都能看到 `gemini-omni-1.2-flash` | ✅ 都是 129 个模型，`supported_endpoint_types: ["omini-1.2-flash"]` |
| 两个 Key 查不存在的任务 | ✅ 都返回 `task_not_exist`（行为一致） |
| **NEW 查 OLD 在 8 天前（11-30）创建的任务** | ✅ 两个历史任务都查到 `completed` / 100 / 相同下载链接 |
| **OLD 创建 → NEW 全程轮询（queued→in_progress→completed）** | ✅ 13 次轮询全部成功，直至 completed |
| 完成后两个 Key 交叉查询 | ✅ 都返回 `completed` / 100 / 相同下载链接 |

---

## 实测明细

### 1. 零消耗前置验证

- `GET /v1/models`（两个 Key）：均为 200，129 个模型，都含 `gemini-omni-1.2-flash`。
- `GET /v1/videos/task_FAKE123456`（两个 Key）：均为 400 `task_not_exist`。

### 2. 历史任务跨 Key 查询（零消耗）

用 NEW 查 11-30 用 OLD 创建的两个任务：

| 任务 | OLD 查询 | NEW 查询 |
|---|---|---|
| `task_HkaQvCUyRdRWAc4CnFG275QG18n6HYfa` | completed / 100 / 下载链接 A | completed / 100 / 下载链接 A |
| `task_QZR3nBgOwxOKIQZQi63jR7iiswDTpe7I` | completed / 100 / 下载链接 B | completed / 100 / 下载链接 B |

说明跨 Key 查询**至少在 8 天跨度内仍然有效**，且两个 Key 拿到的结果完全一致。

### 3. 实时轮询中途换 Key（消耗 1 次）

- OLD 创建任务：`task_rzNqUzl7YNnCgJ0zV5XIZhS8YaBYCEYF`，`model: omni-1.2-svip`，`status: queued`。
- NEW 全程轮询 13 次：

```
[1-4]  queued      | 0
[5-12] in_progress | 30
[13]   completed   | 100 | download/task_zeTmlQajlgMAuRWATEQmI69sfwRyANgH.mp4
```

- 完成后 OLD / NEW 交叉查询：都是 `completed` / 100 / 相同下载链接。

---

## 对语布 Web 的意义

截图里担心的场景——「服务重启或手动恢复查询时读取渠道当前配置的 Key，如果旧 Key 立即失效，正在轮询的任务可能查不到进度」——**在本中转站不会发生**：

1. 任务归属账号，不归属 Key。只要新旧 Key 属于同一账号，换 Key 不影响查询。
2. 后台轮询的任务用提交时的旧 Key、恢复查询用当前配置的新 Key，两条路径都能查到同一个任务。
3. 历史任务（至少 8 天内）也能跨 Key 查到，下载链接一致。

**前提**：新旧 Key 必须属于**同一账号**。本次两个 Key 属于同一账号（同一 `/v1/models` 视图、同一任务可见性）。如果是不同账号，结论不成立——本次未测。

---

## 未验证

- 不同账号的 Key 之间是否隔离（本次两个 Key 同账号）。
- 超过 8 天的任务是否仍可跨 Key 查询（中转站可能有任务保留期）。
- 旧 Key 被**删除/吊销**后（而非仅换配置）新 Key 是否仍能查——本次只是换 Key 查询，没有真的吊销旧 Key。
- 其它渠道（豆包生图、图片生成）是否也按账号维度存任务——本次只测了 Gemini 视频任务。

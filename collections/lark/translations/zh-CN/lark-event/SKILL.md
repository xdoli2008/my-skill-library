---
name: lark-event
version: 1.0.0
description: "飞书/Lark 实时事件监听、订阅和消费：通过 `lark-cli event consume <EventKey>` 以 NDJSON 流输出事件，涵盖即时消息、表情和群聊变更，审批状态、任务更新，会议开始、加入和结束，妙记生成，画板更新，云文档评论通知等。适用于飞书机器人、实时消息处理、长期运行的订阅程序，以及流式 Webhook/推送处理程序。支持 `--max-events` / `--timeout` 有界运行和 stderr 就绪标记协议，供作为子进程运行的 AI Agent 使用。"
metadata:
  requires:
    bins: ["lark-cli"]
  cliHelp: "lark-cli event --help"
---

# Lark 事件

> **前置条件：**先阅读 [`../lark-shared/SKILL.md`](../lark-shared/SKILL.md)，了解认证、`--as user/bot` 切换、`Permission denied` 处理及安全规则。

## 核心命令

| 命令 | 用途 |
|------|------|
| `lark-cli event list [--json]` | 列出所有可订阅的 EventKey |
| `lark-cli event schema <EventKey> [--json]` | 显示 EventKey 的参数与输出 schema |
| `lark-cli event consume <EventKey> [flags]` | 阻塞式消费；事件以 NDJSON 输出到 stdout |
| `lark-cli event status [--json] [--fail-on-orphan]` | 检查本地总线守护进程状态 |
| `lark-cli event stop [--all] [--force]` | 停止总线守护进程 |

## 常用参数

| 参数 | 说明 |
|---|---|
| `--param key=value` / `-p` | 业务参数，可重复；多个值以逗号分隔。未知键会报错并列出有效名称 |
| `--jq <expr>` | 用 jq 表达式过滤或转换每个事件；输出为空时跳过该事件 |
| `--max-events N` | 消费 N 个事件后退出。默认为 0，表示不限数量 |
| `--timeout D` | 经过 D 时长后退出，例如 `30s`、`2m`。默认为 0，表示不超时。`--max-events` 与 `--timeout` 以先触发者为准 |
| `--output-dir <dir>` | 将每个事件写入文件；只接受相对路径，以防目录穿越 |
| `--quiet` | 隐藏就绪/退出标记以及各事件的 stderr 诊断信息，包括丢弃警告。这可能掩盖事件丢失。**AI 不应使用此参数**，因为它会移除就绪和完整性信号 |
| `--as user\|bot\|auto` | 会话使用的身份，参见 lark-shared |

## 示例

```bash
# Default: stream every event for the key (no filter, no projection)
lark-cli event consume im.message.receive_v1 --as bot

# List every EventKey of one domain (the authoritative, always-current catalog)
lark-cli event list --domain vc --json

# Grab one sample event to inspect payload shape
lark-cli event consume im.message.receive_v1 --max-events 1 --timeout 30s --as bot

# Run for 10 minutes then auto-exit
lark-cli event consume im.message.receive_v1 --timeout 10m --as bot

# Consume multiple EventKeys concurrently (one shape per process, no dispatcher)
lark-cli event consume im.message.receive_v1          --as bot > receive.ndjson &
lark-cli event consume im.message.reaction.created_v1 --as bot > reaction.ndjson &
wait

```

## 调用流程

1. `lark-cli event list --json` → 选择有效 key。`--domain <d>` 可限定一个业务域；可选域为 `application`、`approval`、`board`、`card`、`drive`、`im`、`minutes`、`task`、`vc`。未知域会报错并在提示中列出有效值。
2. `lark-cli event schema <key> --json` → 读取 `resolved_output_schema` 和 `jq_root_path`，确定字段路径。
3. `lark-cli event consume <key> [--jq '<expr>']` → 消费事件。

## 子进程协议

### 就绪标记

`event consume` 的 stderr 会输出固定行 `[event] ready event_key=<key>`。**父进程应阻塞读取 stderr，直到该行出现，再开始读取 stdout。**不要退回使用 `sleep`。

### stdin EOF 表示优雅退出

`event consume` 将 stdin 关闭视为关闭信号，用于 AI 子进程调用。**有界运行例外：设置大于 0 的 `--max-events` 或 `--timeout` 时，会忽略 stdin EOF，仅在达到数量限制、超时或收到 SIGTERM 时退出。**无界运行时，`< /dev/null`、`nohup` 或 systemd 默认的 `StandardInput=null` 会导致立即优雅退出，stderr 显示 `reason: signal`。要保持无界运行：

- 为 stdin 提供不会 EOF 的来源：`< <(tail -f /dev/null)`
- 或改用有界运行：`--max-events N` / `--timeout D`

### 退出码和原因

退出时，stderr 最后一行为 `[event] exited — received N event(s) in Xs (reason: ...)`。

| 退出码 | 原因 | 触发条件 |
|---|---|---|
| 0 | `reason: limit` | 达到 `--max-events` |
| 0 | `reason: timeout` | 达到 `--timeout` |
| 0 | `reason: signal` | Ctrl+C、SIGTERM 或 stdin EOF；stdin EOF 仅适用于无界运行 |
| 1 | stderr 中的 JSON 错误信封 | 消费前设置阶段发生 Lark API 业务失败，例如创建或删除订阅 |
| 2 | stderr 中的 JSON 错误信封，没有 `exited` 行 | 校验失败，例如未知 EventKey、无效 `--param` / `--jq`，或已有其他总线连接 |
| 3 | stderr 中的 JSON 错误信封 | 认证失败，例如缺少 token 或 scope |
| 4 / 5 | stderr 中的 JSON 错误信封 | 网络或内部失败，例如总线启动、握手或文件 I/O |

启动及运行期失败会在 stderr 输出结构化 JSON 信封：`{"ok":false,"error":{"type","subtype","param","message","hint",...}}`；顶层也可能同时包含 `identity` / `_notice`。解析 `error.type` / `error.subtype` 决定分支，例如 `missing_scope` 带有 `missing_scopes` 列表；使用 `error.param` 定位有问题的参数，并根据 `error.hint` 恢复，不要用正则匹配消息文本。

编排程序应将 `reason: limit/timeout/signal`（退出码均为 0）视作“业务完成”，非零退出码视作失败。

### 不要使用 `kill -9`

对于 PreConsume 会注册服务端订阅且退出时会取消订阅的 EventKey（minutes、vc、board），**避免对 consume 进程使用 `kill -9`**：它会跳过 OAPI 取消订阅并遗留服务端订阅，表现为重启时提示“subscription already exists”或重复投递事件。订阅是持久关系且不在退出时清理的 key（task、approval、drive）不会以这种方式泄漏，但对所有 key 都应使用 SIGTERM 或关闭 stdin 结束。

### 一次 consume 对应一个 EventKey（多个 key 使用多个 shell）

命令只接受一个位置参数，不支持 `k1,k2` 或通配符。监听 N 个 key 需要 N 个子进程，这是**有意设计**：

- 每个进程的 stdout 只有一种数据结构，AI 不需要分发逻辑。
- 故障隔离：一个 key 失败不影响其他 key。
- 每个 key 可独立设置 `--as`、`--jq`、`--max-events` 和 `--timeout`。

所有 N 个消费者共享一个总线守护进程（UDS 本地 IPC），因此额外开销较小。

## 根据 schema 编写 jq

`event schema <key> --json` 是编写 `--jq` 的依据。查看以下四项：

**（1）字段从哪里开始**——查看 `jq_root_path`

- 值为 `"."` → 字段位于顶层，写 `.chat_id`
- 值为 `".event"` → 字段位于 V2 信封内，写 `.event.chat_id`

**（2）字段列表及类型**——查看 `resolved_output_schema.properties.<name>`

每个字段包含 `type` / `description`，有些还有 `format`。以下片段来自 `event schema im.message.receive_v1 --json`：

```json
{
  "chat_id":     {"type":"string", "format":"chat_id",      "description":"Chat ID, prefixed with oc_"},
  "sender_id":   {"type":"string", "format":"open_id",      "description":"Sender open_id, prefixed with ou_"},
  "create_time": {"type":"string", "format":"timestamp_ms", "description":"Send time as ms-epoch string"}
}
```

**（3）字段语义**——查看 `format` 标记

这些是 Lark 定义的语义标记，**不是** JSON Schema 标准的 `format`。常见值：`open_id` / `chat_id` / `message_id` / `timestamp_ms` / `email`。它们用于区分“字符串类型相同但含义不同”的字段，方便通过 API 反查或转换格式。

**（4）解码状态**——阅读字段的 `description`

`event consume` 会运行 Process 钩子，可能预先解码部分载荷字段，例如展开 V2 信封、将 `.content` 渲染为纯文本；行为与原始 OAPI 不同。**编写 jq 前始终阅读字段的 `description`**，尤其是 `content` / `data` / `body` / `payload` 等通用字段名。

**原因**：对已经解码的文本字段盲目使用 `fromjson`，会使 jq 对每个事件报错并静默跳过。消费者看起来仍在运行但不输出，stderr 里只有一行可能被淹没的 `WARN`。这是一般行为：任何 jq 运行时错误都会跳过该事件并输出一行 WARN，但循环不会中止。

**不要省略 schema**：使用 jq 投影 `event schema --json` 时，不要从 `properties` 中去掉 `.description`；该字段说明数据是否已解码。输出完整属性对象，而不是只输出键。

---

**补充**：`--param` 的有效参数也在 schema 中，`params` 部分列出 `name` / `type` / `required` / `enum` / `default` / `description`；**缺少该部分表示此 key 不接受 `--param`**。

## 主题索引

| 主题 | 参考资料 | 覆盖范围 |
|---|---|---|
| Application | [`references/lark-event-application.md`](references/lark-event-application.md) | Application EventKey 清单，包括用于自定义机器人菜单推送的 `application.bot.menu_v6`、展开的 `event_key` / 操作者字段及 jq 示例 |
| Approval | [`references/lark-event-approval.md`](references/lark-event-approval.md) | 2 个 Approval EventKey（`approval.instance.status_changed_v4`、`approval.task.status_changed_v4`）清单，以及可选/多个 `subscription_type` 预注册、用户授权订阅生命周期和平铺输出字段参考 |
| Drive | [`references/lark-event-drive.md`](references/lark-event-drive.md) | 1 个 Drive EventKey（`drive.notice.comment_add_v1`）清单，用于文档评论/回复通知（@bot 或 @me）；包含 user/bot 接收者语义、持久订阅、平铺字段参考和后续评论读取 |
| IM | [`references/lark-event-im.md`](references/lark-event-im.md) | 12 个 IM EventKey 清单、结构说明（平铺或 V2 信封）、`im.message.receive_v1` 字段注意事项（`sender_id` 仅为 open_id；除 `interactive` 卡片外，`.content` 为纯文本），以及常见 jq 示例（按 chat_type / message_type / sender 过滤）；`card.action.trigger` 另见 [`../lark-im/references/lark-im-card-action-reply.md`](../lark-im/references/lark-im-card-action-reply.md) |
| Task | [`references/lark-event-task.md`](references/lark-event-task.md) | 1 个 Task EventKey（`task.task.update_user_access_v2`）清单、原生 V2 信封结构、任务提交类型和 user/bot 订阅说明 |
| VC | [`references/lark-event-vc.md`](references/lark-event-vc.md) | 7 个 VC EventKey 清单：会议生命周期 `participant_meeting_started/joined/ended_v1`、`vc.note.generated_v1`、录制 `recording_started/transcript_generated/ended_v1`；包含字段参考和来源类型语义。实时清单始终以 `lark-cli event list --domain vc --json` 为准 |
| Minutes | [`references/lark-event-minutes.md`](references/lark-event-minutes.md) | 1 个 Minutes EventKey（`minutes.minute.generated_v1`）清单、字段参考和来源类型语义（仅会议） |
| Whiteboard | [`references/lark-event-whiteboard.md`](references/lark-event-whiteboard.md) | 1 个 Board EventKey（`board.whiteboard.updated_v1`）清单、逐画板订阅模型（需要 `-p whiteboard_id=<token>`）和载荷字段参考（whiteboard_id / operator_ids 三种 ID） |

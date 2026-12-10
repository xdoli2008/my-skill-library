---
name: lark-im
version: 1.0.0
description: "飞书即时通讯：收发消息和管理群聊。发送和回复消息、搜索聊天记录、管理群聊成员、上传下载图片和文件、管理表情回复、发送应用内/短信/电话加急、发送和处理交互卡片（Interactive Card）、监听卡片按钮回调（card.action.trigger）。当用户需要发消息、查看或搜索聊天记录、下载聊天中的文件、查看群成员、搜索群、创建群聊或话题群、管理标记数据、管理 Feed 置顶（添加/移除/查询置顶会话）、管理标签数据、处理卡片回调时使用。"
metadata:
  requires:
    bins: ["lark-cli"]
  cliHelp: "lark-cli im --help"
---

# im (v1)

**关键要求：开始前必须先用 Read 工具读取 [`../lark-shared/SKILL.md`](../lark-shared/SKILL.md)，其中包含认证和权限处理。**

## 核心概念

- **Message**：聊天中的单条消息，由 `message_id`（om_xxx）标识。支持 text、post、image、file、audio、video、sticker、interactive（卡片）、share_chat、share_user、merge_forward 等类型。
- **Chat**：群聊或点对点会话，由 `chat_id`（oc_xxx）标识。
- **Thread**：消息下的回复话题，由 `thread_id`（om_xxx 或 omt_xxx）标识。
- **Reaction**：消息上的表情回复。
- **Flag**：消息或话题上的收藏标记。
- **Feed Shortcut**：置顶在当前用户 Feed 侧边栏的聊天，由 `feed_card_id` 标识；CHAT 类型使用 `oc_xxx` open_chat_id。
- **Feed Group**：对 Feed 卡片分组的标签，由 `feed_group_id`（ofg_xxx）标识。成员是 Feed 卡片，每项由 `feed_id` + `feed_type` 标识。分为 `normal`（显式管理成员）和 `rule`（根据规则自动生成成员）两种。

## 资源关系

```
Chat (oc_xxx)
├── Message (om_xxx)
│   ├── Thread (reply thread)
│   ├── Reaction (emoji)
│   └── Resource (image / file / video / audio)
└── Member (user / bot)
```

## 注意事项

### AppLink 和分享链接

优先使用 CLI 返回的链接：`chat_app_link` 打开已加入的会话，`message_app_link` 打开消息，`share_link` 邀请他人入群。手动构造已加入会话的 AppLink 时，使用 `https://<applink_host>/client/chat/open?openChatId=<oc_xxx>`，不要使用 `chatId=<oc_xxx>` 或 `lark://...chat_id=<oc_xxx>`。

### 身份和 Token 对应关系

- `--as user` 表示**用户身份**，使用 `user_access_token`。调用以获授权的终端用户身份执行，权限取决于应用 scope 和该用户对目标聊天、消息或资源的访问权。
- `--as bot` 表示**机器人身份**，使用 `tenant_access_token`。调用以应用机器人的身份执行，行为取决于机器人是否入群、应用可见性、可用范围和机器人 scope。
- 如果 IM API 同时支持 `user` 和 `bot`，token 类型会改变操作者。群主/管理员身份、群成员身份、租户边界或应用可用性均按当前调用者检查，因此同一个 API 可能在一种身份下成功、另一种身份下失败。

### 发送者名称解析

获取消息（`+chat-messages-list`、`+threads-messages-list`、`+messages-mget`、`+messages-search`）时，CLI 会显示用户和机器人发送者的名称：

- **服务端提供的名称**：读取 API 在每条消息的 `sender` 中返回 `sender_name` 和完整多语言 `sender_i18n_names` 映射；CLI 对用户和机器人都将其作为发送者的 `name` 展示。无需额外名称查询或权限，**不需要通讯录 scope**，也不需要 `application:bot.basic_info:read`。
- **回退到 ID**：服务端没有提供名称时，用发送者 ID 展示，命令仍以 0 退出。不会回退查询通讯录。

原始 `sender_name` 不会在输出中重复出现，其值位于 `name`；需要特定语言的调用方仍可使用保留的完整 `sender_i18n_names` 映射。机器人发送者可能附带 `open_bot_id`（`ou_`），与消息接收事件通道对齐。系统消息（`msg_type: system`）没有发送者名称，属于正常情况。

### 默认消息补充信息（reactions / update_time）

四个拉取消息的 Shortcut（`+messages-mget`、`+chat-messages-list`、`+messages-search`、`+threads-messages-list`）会自动给返回的每条消息附加 `reactions`，编辑过的消息还会附加 `update_time`，无需单独调用 `im.reactions.batch_query`。传入 `--no-reactions` 可关闭。输出结构、`im:message.reactions:read` scope 要求，以及“字段缺失不等于获取失败”的规则，见 [`references/lark-im-message-enrichment.md`](references/lark-im-message-enrichment.md)。

### 精简消息输出（`--concise`）

部分消息列表 Shortcut 支持通过 `--concise` 输出精简 Markdown。当用户要求简洁输出或更小的结果/文件时使用；通过 `--help` 确认是否支持，不要与显式 `--format`、启用的 `--json` 或非空 `--jq` 同时使用。

### 按需自动下载资源（`--download-resources`）

`+chat-messages-list`、`+messages-mget` 和 `+threads-messages-list` 接受 `--download-resources`，将符合条件的附件保存到 `./lark-im-resources/`，并给每条消息增加 `resources` 数组。默认关闭；表情贴纸不可下载。单个附件下载失败会记录在该资源中，不会中断消息拉取。下载单个附件使用 [`+messages-resources-download`](references/lark-im-messages-resources-download.md)。输出协议见 [`references/lark-im-message-enrichment.md`](references/lark-im-message-enrichment.md)。

**文件夹资源**是容器，不是文件，不能直接下载文件夹 `file_key`。先使用 `lark-cli im files folder --recursive --file-key <folder_key> --srctype message --srcid <message_id>` 展开，再用 [`+messages-resources-download`](references/lark-im-messages-resources-download.md) 下载其中的文件。

### 卡片消息（Interactive）

**在发送、回复或更新任何 `interactive` 卡片（`+messages-send` / `+messages-reply` / `messages.patch`）之前，必须阅读 [`references/card/lark-im-card-create.md`](references/card/lark-im-card-create.md) 并遵循其工作流。**传给 `--msg-type interactive --content`（发送/回复）或 `messages.patch --data`（更新）的卡片 JSON 必须是该工作流的输出，不得手写或复制卡片载荷。

事件订阅暂不支持对 `interactive` 类型卡片消息进行精简转换。返回结果会保留原始事件数据，并在 stderr 输出提示。

`interactive` 卡片支持回调事件（`card.action.trigger`），见 [`references/lark-im-card-action-reply.md`](references/lark-im-card-action-reply.md)。

### 音频消息

`--audio` 发送语音消息，且只支持 Opus 音频文件，例如 `.opus` 文件或 Ogg Opus（`.ogg`）。对于 `mp3`、`wav` 或其他非 Opus 音频，可以先转换成 `.opus` 再使用 `--audio`，也可以使用 `--file` 将原文件作为附件发送。

### 将文档内容作为消息发送

将从飞书文档获取的内容作为消息发送时，使用 --doc-format im-markdown 获取文档，再使用 --markdown 格式发送。获取的内容已经是 Markdown；任何内容转发场景都应保留获取到的原文，并使用 --markdown 格式发送。若文档包含 type="user" 的 cite 标签，保留原样，不要删除。

### 标记类型

Flag 支持两个层级：

- **消息层标记**：`(ItemTypeDefault, FlagTypeMessage)`，普通消息收藏。
- **Feed 层标记**：`(ItemTypeThread/ItemTypeMsgThread, FlagTypeFeed)`，话题作为 Feed 层收藏。

Feed 层标记的 item type：
- **ItemTypeThread**（4）= 话题群中的话题。
- **ItemTypeMsgThread**（11）= 普通群中的消息话题。

### Feed 快捷入口

Feed 快捷入口将聊天添加到当前用户的 Feed 侧边栏，与 Flag 不同：

- **Flag** = 消息/话题上的收藏标记，属于用户收藏列表。
- **Feed shortcut** = 用户 Feed 侧边栏中的入口，目前只有聊天。

主要限制：
- OpenAPI 仅开放 **CHAT 类型**（`feed_card_id` 为 `oc_xxx`）；文档、应用和订阅快捷入口在内部存在，但尚未加入白名单。
- 创建、移除和列表三个操作均**仅支持用户身份**，使用 `user_access_token` 签名。
- 创建/移除每次最多 **10 项**；列表是单页封装，使用不透明的 `page_token` 分页。

## Shortcuts（推荐优先使用）

Shortcut 是对常用操作的高级封装（`lark-cli im +<verb> [flags]`）。有 Shortcut 的操作优先使用。

| Shortcut | 说明 |
|----------|------|
| [`+chat-create`](references/lark-im-chat-create.md) | 创建群聊或话题群；支持 user/bot、--chat-mode group|topic、私有/公开，邀请用户/机器人，并可设置机器人管理员 |
| [`+chat-list`](references/lark-im-chat-list.md) | 列出当前用户/机器人所在聊天；默认列群聊，传 --types=p2p,group 可包含点对点单聊（仅用户）；支持 user/bot、排序、自动分页和 --exclude-muted（仅用户） |
| [`+chat-members-list`](references/lark-im-chat-members-list.md) | 列出群成员，分别返回 users[] / bots[]；支持 user/bot、--member-types 类型筛选和 --page-all 分页；服务端限制某类结果时返回 truncations[] |
| [`+chat-messages-list`](references/lark-im-chat-messages-list.md) | 列出群聊或点对点会话的消息；支持 user/bot，接受 --chat-id 或 --user-id，解析点对点 chat_id，支持时间范围、--order asc/desc 排序和自动分页 |
| [`+chat-search`](references/lark-im-chat-search.md) | 通过 --query 关键词和/或 --member-ids 搜索可见群聊；支持 user/bot，例如按群名查找 chat_id；支持类型过滤、排序、自动分页和 --exclude-muted（仅用户身份） |
| [`+chat-update`](references/lark-im-chat-update.md) | 更新群聊名称或描述；支持 user/bot |
| [`+message-read-users`](references/lark-im-message-read-status.md) | 列出阅读过单条消息的用户；支持 user/bot、按身份区分的 scope 和有界自动分页 |
| [`+messages-edit`](references/lark-im-messages-edit.md) | 编辑消息内容（text/post，包括附件区）；仅支持 bot，服务器拒绝用户身份；PUT /open-apis/im/v1/messages/:message_id |
| [`+messages-mget`](references/lark-im-messages-mget.md) | 根据 ID 批量获取消息；支持 user/bot，最多获取 50 个 om_ 消息 ID，格式化发送者名称并展开话题回复 |
| [`+messages-read-status`](references/lark-im-message-read-status.md) | 批量查询当前用户是否已读 1–50 条消息；仅用户，返回可读取项目和无效消息 ID |
| [`+messages-reply`](references/lark-im-messages-reply.md) | 回复消息，支持话题回复；支持 user/bot、text/markdown/post/media、reply-in-thread 和幂等键 |
| [`+messages-resources-download`](references/lark-im-messages-resources-download.md) | 下载消息中的图片/文件；文件夹不能直接下载，先使用 `im files folder --recursive` 展开，再下载内部文件；支持 user/bot |
| [`+messages-search`](references/lark-im-messages-search.md) | 以用户或机器人身份跨聊天搜索消息，支持关键词、发送者、时间范围和聊天/附件筛选；通过 `--page-all` / `--page-limit` 自动分页，并通过批量 mget 和 chats batch_query 补充结果 |
| [`+messages-send`](references/lark-im-messages-send.md) | 向群聊或单聊发送消息；支持 user/bot、chat-id 或 user-id、text/markdown/post/media 及幂等键 |
| [`+threads-messages-list`](references/lark-im-threads-messages-list.md) | 列出话题中的消息；支持 user/bot，接受 om_/omt_ 输入，将消息 ID 解析为 thread_id，支持 --order asc/desc 排序和自动分页 |
| [`+flag-create`](references/lark-im-flag-create.md) | 收藏消息；仅用户；默认为消息层标记；使用 --flag-type feed 创建 Feed 层标记，item_type 根据聊天模式自动识别 |
| [`+flag-cancel`](references/lark-im-flag-cancel.md) | 取消收藏。未指定 --flag-type 时尽力执行双层取消：移除消息层，并在能确定 chat_type 时移除 Feed 层 |
| [`+flag-list`](references/lark-im-flag-list.md) | 列出收藏；仅用户；自动为 Feed 类型话题项补充消息内容；`--page-all` 受 `--page-limit` 限制，默认 20、最多 1000；`has_more=true` 表示结果不完整 |
| [`+feed-shortcut-create`](references/lark-im-feed-shortcut-create.md) | 将聊天添加到用户 Feed 快捷入口；仅用户；仅 oc_xxx 聊天 ID；每次最多 10 项；`--head`/`--tail` 控制插入顺序；部分失败返回 `ok:false` 明细 |
| [`+feed-shortcut-remove`](references/lark-im-feed-shortcut-remove.md) | 从用户 Feed 快捷入口移除聊天；仅用户，每次最多 10 项；移除不存在的快捷入口属于幂等成功，实际单项失败返回 `ok:false` 明细 |
| [`+feed-shortcut-list`](references/lark-im-feed-shortcut-list.md) | 列出用户 Feed 快捷入口的一页结果；仅用户；第一页不传 `--page-token`；默认在 `detail` 补充 CHAT 项详情，传 `--no-detail` 可跳过额外查询和 `im:chat:read` scope |
| [`+feed-group-list`](references/lark-im-feed-group-list.md) | 列出调用方的 Feed 分组（标签）；仅用户；支持 `--page-all` 自动分页 |
| [`+feed-group-list-item`](references/lark-im-feed-group-list-item.md) | 列出 Feed 分组（标签）中的卡片；仅用户；根据 feed_id 解析并补充 chat_name，支持 --page-all 自动分页 |
| [`+feed-group-query-item`](references/lark-im-feed-group-query-item.md) | 按 ID 查询 Feed 分组（标签）中的指定卡片；仅用户；根据 feed_id 解析并补充 chat_name |

## API 资源

```bash
lark-cli schema im.<resource>.<method>   # 调用 API 前必须先查看参数结构
lark-cli im <resource> <method> [flags] # 调用 API
```

> **重要**：使用原生 API 时，必须先运行 `schema` 查看 `--data` / `--params` 参数结构，不要猜测字段格式。

### chats

  - `create` — 创建群。身份：仅 `bot`（`tenant_access_token`）。
  - `get` — 获取群信息。身份：支持 `user` 和 `bot`；调用方必须在目标群中才能获取完整详情，内部群还要求属于同一租户。
  - `link` — 获取群分享链接。身份：支持 `user` 和 `bot`；调用方必须在目标群中；限制群分享时必须是群主或管理员；内部群还要求属于同一租户。
  - `update` — 更新群信息。身份：支持 `user` 和 `bot`。

### chat.members

  - `create` — 将用户或机器人拉入群聊。身份：支持 `user` 和 `bot`；调用方必须在目标群中；`bot` 调用时被添加用户必须在应用可用范围内；内部群的操作者必须属于同一租户；若仅群主/管理员可添加成员，调用方必须是群主、管理员，或具有 `im:chat:operate_as_owner` 的建群机器人。
  - `delete` — 将用户或机器人移出群聊。身份：支持 `user` 和 `bot`；只有群主、管理员或建群机器人能移除其他成员；每次最多 50 个用户或 5 个机器人。

### chat.user_setting

  - `batch_query` — 批量查询当前用户的群内个人偏好，例如 `is_muted` 免打扰普通消息、`is_mute_at_all` 免打扰 @all 消息；每次最多 10 个群。身份：仅 `user`（`user_access_token`）；调用方必须在每个目标群中。
  - `batch_update` — 批量更新当前用户的群内个人偏好，例如 `is_muted` 免打扰普通消息、`is_mute_at_all` 免打扰 @all 消息；每次最多 10 个群。身份：仅 `user`（`user_access_token`）；调用方必须在每个目标群中。

### chat.nickname

  - `get` — 获取自己的群昵称，仅本人。身份：仅 `user`（`user_access_token`）；未设置昵称时返回空字符串。
  - `update` — 设置或更新自己的群昵称，仅本人。身份：仅 `user`（`user_access_token`）；`nickname` 必须是非空字符串，最多 300 字节。清空时使用 DELETE。
  - `delete` — 清空自己的群昵称，仅本人。身份：仅 `user`（`user_access_token`）。

### chat.join_requests

  - `list` — 列出群的待审批入群申请。身份：仅 `user`（`user_access_token`），调用方必须是群主或管理员。支持分页（`page_size` 1-100）；应在 `has_more == false` 时停止，最后一页也会返回 `page_token`，因此只按 token 是否存在分页不会终止。
  - `handle` — 批量审批入群申请（approve/reject）。身份：仅 `user`（`user_access_token`），调用方必须是群主或管理员；每批 1-50 项，按顺序处理。`results[]` 与 `items[]` 数量和顺序对应，需逐项检查 `result`（`success` / `failed` / `already_handled`）；退出码 0 不代表每项都成功。

### chat.managers

  - `add_managers` — 指定群管理员。身份：支持 `user` 和 `bot`；仅群主可添加管理员；每群最多 10 名管理员（超大群为 20 名），每次最多添加 5 个机器人。
  - `delete_managers` — 删除群管理员。身份：支持 `user` 和 `bot`；仅群主可移除管理员；每次最多 50 个用户或 5 个机器人。

### chat.moderation

  - `get` — 获取群成员发言权限。身份：支持 `user` 和 `bot`；调用方必须在目标群中且属于同一租户。
  - `update` — 更新群发言权限。身份：支持 `user` 和 `bot`；仅群主或具有 `im:chat:operate_as_owner` 的建群机器人可更新，调用方必须在群中。

### messages

  - `read_status` — 批量查询当前用户对消息的已读状态。身份：仅 `user`（`user_access_token`）；最多接受 50 个消息 ID，返回可读取项目和无效消息 ID。[必读](references/lark-im-message-read-status.md)
  - `delete` — 撤回消息。身份：支持 `user` 和 `bot`；`bot` 撤回群消息时必须在群中；撤回其他用户的群消息时机器人必须是群主、管理员或创建者；用户撤回单聊消息时目标用户必须在机器人的可用范围内。
  - `forward` — 转发消息。身份：支持 `user` 和 `bot`。
  - `merge_forward` — 合并转发消息。身份：仅 `bot`（`tenant_access_token`）。
  - `read_users` — 查询消息已读信息。身份：支持 `user` 和 `bot`；调用方必须仍在群中。用户可查询自己过去 7 天发送的消息，机器人只能查询该机器人过去 7 天发送的消息。[必读](references/lark-im-message-read-status.md)
  - `patch` — 更新应用发送的交互式消息卡片。身份：支持 `user` 和 `bot`；消息必须在过去 14 天内发送，`content` 必须是最多 30 KB 的 JSON 序列化字符串。[必读](references/card/lark-im-card-create.md)
  - `urgent_app` — 发送应用内加急。身份：仅 `bot`（`tenant_access_token`）；机器人必须是消息发送者，且在消息所在会话中。
  - `urgent_phone` — 发送电话加急。身份：仅 `bot`（`tenant_access_token`）；机器人必须是消息发送者，且在消息所在会话中。
  - `urgent_sms` — 发送短信加急。身份：仅 `bot`（`tenant_access_token`）；机器人必须是消息发送者，且在消息所在会话中。

### reactions

  - `batch_query` — 批量获取消息表情。身份：支持 `user` 和 `bot`。[必读](references/lark-im-reactions.md)
  - `create` — 添加消息表情回复。身份：支持 `user` 和 `bot`；调用方必须在消息所在会话中。[必读](references/lark-im-reactions.md)
  - `delete` — 删除消息表情回复。身份：支持 `user` 和 `bot`；调用方必须在消息所在会话中，且只能删除自己添加的表情回复。[必读](references/lark-im-reactions.md)
  - `list` — 获取消息表情回复。身份：支持 `user` 和 `bot`；调用方必须在消息所在会话中。[必读](references/lark-im-reactions.md)

### threads

  - `forward` — 转发话题。身份：支持 `user` 和 `bot`。

### images

  - `create` — 上传图片。身份：支持 `user` 和 `bot`；用户身份需要 UAT 上具有 `im:resource` scope。

### files

  - `create` — 上传文件。身份：支持 `user` 和 `bot`；用户身份需要 UAT 上具有 `im:resource` scope。

### pins

  - `create` — 置顶消息。身份：支持 `user` 和 `bot`。
  - `delete` — 取消消息置顶。身份：支持 `user` 和 `bot`。
  - `list` — 获取群内置顶消息。身份：支持 `user` 和 `bot`。

### feed.groups

  - `batch_add_item` — 批量向 Feed 分组添加卡片。身份：仅 `user`（`user_access_token`）。[必读](references/lark-im-feed-groups.md)
  - `batch_query` — 批量查询 Feed 分组。身份：仅 `user`（`user_access_token`）。[必读](references/lark-im-feed-groups.md)
  - `batch_remove_item` — 批量从 Feed 分组移除卡片。身份：仅 `user`（`user_access_token`）。[必读](references/lark-im-feed-groups.md)
  - `create` — 创建 Feed 分组。身份：仅 `user`（`user_access_token`）。[必读](references/lark-im-feed-groups.md)
  - `delete` — 删除 Feed 分组。身份：仅 `user`（`user_access_token`）。[必读](references/lark-im-feed-groups.md)
  - `update` — 更新 Feed 分组。身份：仅 `user`（`user_access_token`）。[必读](references/lark-im-feed-groups.md)

## 权限表

| 方法 | 所需 scope |
|------|-----------|
| `chats.create` | `im:chat:create` |
| `chats.get` | `im:chat:read` |
| `chats.link` | `im:chat:read` |
| `chats.update` | `im:chat:update` |
| `chat.members.create` | `im:chat.members:write_only` |
| `chat.members.delete` | `im:chat.members:write_only` |
| `chat.members.get` | `im:chat.members:read` |
| `+chat-members-list` | `im:chat.members:read` |
| `chat.user_setting.batch_query` | `im:chat.user_setting:read` |
| `chat.user_setting.batch_update` | `im:chat.user_setting:write` |
| `chat.managers.add_managers` | `im:chat.managers:write_only` |
| `chat.managers.delete_managers` | `im:chat.managers:write_only` |
| `chat.moderation.get` | `im:chat.moderation:read` |
| `chat.moderation.update` | `im:chat:moderation:write_only` |
| `chat.join_requests.list` | `im:chat.membership_application:read` |
| `chat.join_requests.handle` | `im:chat.membership_application:write` |
| `+messages-read-status` | user：`im:message:readonly`（推荐）、`im:message` 或 `im:message:get_as_user` |
| `+message-read-users` | user：`im:message:readonly`（推荐）、`im:message`、`im:message:basic` 或 `im:message:get_as_user`；bot：`im:message:readonly` |
| `messages.read_status` | `im:message:readonly`（推荐）、`im:message` 或 `im:message:get_as_user` |
| `messages.delete` | `im:message:recall` |
| `messages.forward` | `im:message` |
| `messages.merge_forward` | `im:message` |
| `messages.read_users` | user：`im:message:readonly`（推荐）、`im:message`、`im:message:basic` 或 `im:message:get_as_user`；bot：`im:message:readonly` |
| `messages.patch` | `im:message:update` |
| `messages.urgent_app` | `im:message.urgent` |
| `messages.urgent_phone` | `im:message.urgent:phone` |
| `messages.urgent_sms` | `im:message.urgent:sms` |
| `reactions.batch_query` | `im:message.reactions:read` |
| `reactions.create` | `im:message.reactions:write_only` |
| `reactions.delete` | `im:message.reactions:write_only` |
| `reactions.list` | `im:message.reactions:read` |
| `threads.forward` | `im:message` |
| `images.create` | `im:resource` |
| `files.create` | `im:resource` |
| `pins.create` | `im:message.pins:write_only` |
| `pins.delete` | `im:message.pins:write_only` |
| `pins.list` | `im:message.pins:read` |
| `feed.groups.batch_add_item` | `im:feed_group_v1:write` |
| `feed.groups.batch_query` | `im:feed_group_v1:read` |
| `feed.groups.batch_remove_item` | `im:feed_group_v1:write` |
| `feed.groups.create` | `im:feed_group_v1:write` |
| `feed.groups.delete` | `im:feed_group_v1:write` |
| `feed.groups.update` | `im:feed_group_v1:write` |

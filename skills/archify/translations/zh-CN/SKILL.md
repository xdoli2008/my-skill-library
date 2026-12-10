# Archify

用 Archify 生成经过验证、可以探索的独立 HTML 图。它支持架构图、流程图、时序图、数据流图、生命周期图、ERD、类图、树图、时间线和瀑布图，也提供亮色／暗色主题、动效和图像、SVG、WebM 导出。可以从需求或 Mermaid 草图开始。根据代码绘图时，应追踪仓库中的实际证据。它可用于展示系统、API 调用、流水线、数据结构、历史和耗时。还可以用 Code Analysis 调查仓库架构、耦合和重构范围，或者为原生图添加导览和视频。这个技能用于流程与系统说明，仪表盘属于其他类型的产物。

原文元数据：名称 `archify`，版本 `3.3`，作者 `tt-a1i`，许可 `Apache-2.0`。

从当前工作目录执行命令。除非用户指定位置，每次新产物单独使用一个 `.archify/<type>-<slug>-<YYYYMMDD-HHMMSS>/` 目录。时间按本地时间选定一次。把候选文件和 `<slug>.html` 一起保存，后续修复继续使用该目录。原生图使用 `candidate.json`，其 `meta.output` 相对于工作目录。解释页可以使用 `candidate.archify.md` 和可移植的输出文件名。后续的新请求另开目录。命令里的 `bin/archify.mjs` 要替换成安装包里的绝对路径，或从当前工作目录出发的相对路径。CLI 的输入和输出路径均相对于工作目录解析。

根据真实代码绘制原生图时，追踪目标行为的同时阅读[仓库绘图](references/repository-authoring.md)。根据系统描述绘图时，按下面的原生图步骤操作。接手已经定稿的候选文件时，走[接手候选文件](#接手候选文件)流程。

## 选择产物

- **绘制系统、流程、结构或历史**：使用原生图和下方的[图类型选择](#图类型选择)，通过 `finalize` 交付。代码分析另有流程。
- **检查本地仓库的架构健康度**：涉及模块耦合、分层违规、大文件、复杂度热点或规划重构时，使用 Code Analysis。Agent 执行命令，无需编写架构 JSON。
- **制作导览、动效或视频**：需要导览、亮暗双主题的动态／静态 SVG、交互式阶段播放器，或基于一张或多张原生图生成 1080p MP4／WebM 时，阅读[导览制作](references/story-authoring.md)。用 `story draft`／`attach` 给原生 Viewer 添加播放内容，用 `story validate`／`svg`／`stage`／`video` 处理声明式组件编排。
- **解释 PR、分支差异或 `git diff`**：用户明确要求解释或可视化这些差异，要求给 PR 附上评审图，或者点名已安装的 `archify-pr` 时，先阅读 [PR 评审绘图](references/pr-review.md)。其中说明三点差异合并视图、带变更标记的图，以及 `pr validate`／`pr build`／`pr attach` 工作流。
- **制作一页式说明**：用户明确说「做成一页」「用页面讲」或 “answer with a page” 时，直接使用 `explainer`。阅读[解释页制作](references/explainer-authoring.md)，写好完整草稿，再运行 `finalize explainer`，完成校验、原子交付和产物检查。小范围修改可用面板补丁。

### 解释页模式

默认模式为 `offer`。可以用 `[archify explainer: <mode>]` 设置模式。本次对话里更具体的用户指令优先。

- **`offer`（默认）**：先用文字回答。只有复杂流程、诊断、故障排查、选项比较、取舍、测试或评审报告、结构化计划确实需要多个部分或步骤时，才在末尾简短提议制作离线、可分享的一页说明。说明页应先给结论，再用互动图和分区讲解。同一对话至多提议一次。用户明确要求时直接制作。可以提示用户如何开启自动页面或关闭提议。
- **`on-demand`**：只在用户要求时制作。
- **`proactive`（主动开启）**：`offer` 模式里适合提议的复杂回答，可以直接生成解释页。
- **`always-on`（主动开启）**：符合条件且得出结论的回答，附上一份最多四个面板的紧凑说明页。

闲聊、简短回答、普通代码编辑或修复、常规完成报告、原始命令输出、原生图请求和明确只要文字的请求，都无需生成或提议解释页。用户指定其他页面工具，或另一个技能已为本次回复生成页面时，同样跳过。每次回复最多制作一页。

只有用户要求切换模式时，才在当前 Agent 的全局规则文件中添加或替换一行，例如 `~/.codex/AGENTS.md`、`~/.claude/CLAUDE.md` 或 `~/.config/devin/AGENTS.md`，并告诉用户修改的是哪个文件。`[archify explainer: on-demand]` 可以关闭主动提议。`[archify explainer: proactive]` 用于主动制作符合条件的一页说明。主动模式由用户选择。删除该行会恢复默认的 `offer`。

## 接手候选文件

用户提供了定稿候选文件时，先调用一次 `finalize`。成功回执代表自动检查通过。声称完成视觉检查前，还要按[交付](#交付)里的视觉复核建议操作。需要修复时，遵循下方第 5 步。

`finalize` 的交付回执包含限量的版本检查，见[版本检查](#版本检查)。

## 原生图制作

1. 根据问题，选择 `architecture`、`workflow`、`sequence`、`dataflow`、`lifecycle`、`erd`、`class`、`tree`、`timeline` 或 `waterfall`。
2. 根据[图类型选择](#图类型选择)打开对应的 Schema 和示例，不必先列出整个目录。分批读取[制作默认规则](references/authoring-defaults.md)和对应示例，避免与项目文档和完整 Schema 合并读取时被截断。写作前补齐缺少的部分。新架构图使用 `"layout": {"mode": "auto"}`，由渲染器决定组件位置。从同类型示例了解组件与关系的字段结构，并保留用户提供的布局。除 Architecture 外，还要读取对应类型的 Schema 和公共 Schema。添加字段、枚举或受约束文本之前，先看定义，尤其是边界类型。示例用于理解格式，事实、ID、措辞和布局应按当前任务重新确定。直接编写候选文件，跳过额外的帮助命令、`doctor`、起步校验、临时图和输出目录枚举。只有用户明确要求品牌标志时才查找。如果不认识该用户指定的 URL，可阅读[品牌标志](references/brand-marks.md)。
3. 如果范围明确，且真实代码任务已有[源码证据](references/repository-authoring.md)，就直接写完整候选文件。新架构图先确定抽象层次，用制作默认规则选择相连组件的位置。主路径和必要分支都要能看清，并为关系标签留出空间。节点、关系、来源、视图、卡片和边界的数量由内容决定。优先自动走线。只有分支、返回、既定几何或有测量依据的修复需要时，才明确指定路由。`meta.quality_profile` 用 `"showcase"`，密集图可以按需使用 `standard`。
   - 网格 ERD 使用自动画布时，省略 `layout.entityW` 和实体的 `width`，让字段决定宽度。固定画布或手工走线时，要给字段较宽的表留出足够宽度。对于以表结构为主的 ERD，每个表优先使用 `entities[].attributes` 展示真实列，并保留 SQL 类型和来源注释。一个字段同时属于多种键时，使用数组，例如 `["pk", "fk"]`。每个外键都需要指向正确的目标列，例如 `"references": "users.id"`。列不能挪到卡片里代替表结构。
   - 领域分组优先使用标签。在有固定网格的图里，同一个标签的成员必须排成紧凑的矩形，可以是单行、单列或填满的矩形。打标签的表都必须有 `row` 和 `col`，否则渲染器会报 `erd/domain-not-drawn`。多领域时可以为每个领域留一列。自动画布很高时，可以用纵向滚动保住字段可读性。以表结构为主、超过约八张表或五十个字段的 ERD，先完整保留字段并用 `standard`，确认可读后再提高到 `showcase`。
4. 完整候选写好后直接运行 `finalize`。它的第一关就是 Showcase 校验，第一次通常无需额外预校验。命令运行时保持候选文件不变。

   ```bash
   node bin/archify.mjs finalize <type> <candidate.json> <output.html> --quality showcase --json
   ```

   根据仓库绘图时，从第一版就附上证据。第一次运行也要提供仓库根目录：

   ```bash
   node bin/archify.mjs finalize <type> <candidate.json> <output.html> --repo-root <repo-root> --quality showcase --json
   ```

   `--quality` 应与 `meta.quality_profile` 一致。成功回执说明 `validate`、`deliver`、严格的 `check` 和真实浏览器的 `browser-check` 已通过。优先看简短回执。只有独立请求或针对某个故障诊断时才分别运行这些命令。若架构图完成后回执带有 `codeAnalysisOffer`，对本次任务里的同一仓库只提示一次[架构诊断](references/delivery-contract.md#architecture-diagnosis-offer)，用用户的语言表达。用户接受后再运行。
5. 非零退出码表示失败。读取精简输出或 `evidence.summaryReceipt`，按[失败关卡与候选修复](references/delivery-contract.md#failed-finalize-and-candidate-repair)修复，并遵守其重试范围。架构图存在多条纠缠的走线时查阅[架构布局修复](references/architecture-layout-repair.md)，测得字段或几何错误时查阅[制作约定](references/authoring-contract.md)。保留含义和源码证据，修改受影响的相连区域，再运行第 4 步完整的 `finalize` 命令。一次运行进入 `browser-check` 后，原输出路径已绑定当时的证据。后续每次运行用新目录，例如 `--out-dir <folder>/review-<n>`。

## 版本检查

`finalize` 和单独的 `deliver` 都在回执中附带 `update`。同一次交付无需另查。若 `update.noticeRequired` 为真，阅读[版本检查说明](references/update-awareness.md)，在最终回复里给一条简短提示，即使产物检查没通过也应提示。一次任务有多张图时只提示一次。只有用户明确要求时才延后或忽略提醒，由用户决定是否安装或更新。

写第一版候选文件时，以制作参考和相关仓库代码为准。只有按诊断修复后问题仍无法定位，才需要阅读 Archify 自身的实现或测试。

## 图类型选择

| 类型 | 适用场景 | Schema | 示例 |
| --- | --- | --- | --- |
| `architecture` | 组件、服务、云与安全边界、基础设施、系统组成 | `schemas/architecture.schema.json` | 系统、服务、库或 CLI 见 `examples/web-app.architecture.json`，部署场景见 `examples/production-deployment.architecture.json` |
| `workflow` | 流程、审批、工具调用、运行手册、CI/CD、处理步骤 | `schemas/workflow.schema.json` | `examples/agent-tool-call.workflow.json` |
| `sequence` | API 调用链、请求生命周期、异步交互、请求与返回 | `schemas/sequence.schema.json` | `examples/cache-miss-request.sequence.json` |
| `dataflow` | 数据流、血缘、ETL/ELT、治理与消费者 | `schemas/dataflow.schema.json` | `examples/product-analytics.dataflow.json` |
| `lifecycle` | 状态转换、重试、等待和终止状态 | `schemas/lifecycle.schema.json` | `examples/deployment-release.lifecycle.json` |
| `erd` | 实体、表、属性、主键、外键、唯一键和基数关系 | `schemas/erd.schema.json` | `examples/orders.erd.json` |
| `tree` | 单一父级的文件夹、模块、能力和组织层次 | `schemas/tree.schema.json` | `examples/payment-platform.tree.json` |
| `class` | 类型、接口、选定成员、依赖、关联、继承、实现和组合 | `schemas/class.schema.json` | `examples/payments.class.json` |
| `timeline` | 事故回顾、发布历史、按实际时间比例分泳道排列的事件 | `schemas/timeline.schema.json` | `examples/payment-incident.timeline.json` |
| `waterfall` | 请求、依赖、数据库访问、重试或可并行任务的耗时与重叠 | `schemas/waterfall.schema.json` | `examples/checkout-request.waterfall.json` |

在多个原生图类型之间难以选择时，运行：

```bash
node bin/archify.mjs guide "<scenario>" --json
```

示例用于理解结构，不应把其中的事实照搬到当前任务。日常主题也可以使用同样的模式和语义类型，并用读者熟悉的名称表达。[节点图标](references/authoring-contract.md#node-icons)介绍常用 `icon` 和 `meta.legend` 标签。缺少个人事实时应询问，避免虚构日期、金额或规则。

## Mermaid 输入

先理解 Mermaid 中的拓扑与含义，再编写新的 Archify JSON，保留语义而非直接复刻 Mermaid 样式。

- `flowchart`／`graph` → 流程用 `workflow`，组件图用 `architecture`。
- `sequenceDiagram` → `sequence`，参与方用有语义的 participant，箭头用 message。
- `stateDiagram` → `lifecycle`，保留状态和转换的含义。
- `erDiagram` → `erd`，保留实体、关系名、键和基数。
- `classDiagram` → `class`，保留组件类型、选定成员和关系。

## 交付

第一次提交和每次修复都使用上文的 `finalize` 命令。原生图遇到第一个失败关卡即停止。精简输出和 `<output-stem>.finalize-summary.json` 是通常复核时使用的证据。默认的成功运行不会截图，回执中 `visualReview` 为 `"not-requested"`。

成功的 Architecture 回执若包含 `visualReviewRecommendation.signals.resolvedCrossovers`，先保存当前候选，再按[架构布局修复](references/architecture-layout-repair.md)复核。如果有多条线横跨主要阅读路径，只修改一次节点位置和尺寸。节点、关系（含 `from`／`to`）、标签和来源都应保留。用单独的 `--out-dir <folder>/review-2` 跑完整 `finalize`。若失败，或交叉变多，或交叉数量相同但 `signals.routesOverSuggestedBends` 变多，就恢复已保存的候选，再用 `--out-dir <folder>/review-3` 重新生成。不要开始第二轮位置调整。只提示折线偏多时可以自行决定是否优化。`--out-dir` 改变的是新浏览器检查和默认回执的位置。成功时仍会重写指定输出路径上的 HTML 和对应交付回执，旧的复核证据与当时的产物字节保持绑定。参见[已有输出位置上的新候选](references/delivery-contract.md#a-new-candidate-at-an-existing-output-path)。

如果 `layoutReviewRecommendation.action` 为 `inspect-sequence-width`，交付新时序图前执行[时序图宽度复核](references/delivery-contract.md#sequence-width-review)。

项目 README 默认使用静态 SVG。用户要求链接或交互式 HTML 时按其要求交付。要从已完成的 HTML 导出新 SVG，用 Chrome 或 Chromium 执行：

```bash
node <skill-dir>/bin/export-svg.mjs <diagram.html> <image.svg> [auto|light|dark]
```

如果答案依赖小标签或 Viewer 卡片，要提供可直接粘贴的 Markdown 图片，并用一句正常字号的说明指出重点。在 README 或项目文档的实际阅读尺寸下检查交付图。跟着箭头走完需要的调用和返回，核对条件、字段和检查项是否与源码一致。让读者能直接看到决定分支的条件。发现阅读路径断裂就修复并复查。多个运行时或有条件的交接，参见[读者检查](references/repository-authoring.md#check-the-readers-answer)。

一般生成任务可选择视觉复核。需要可重现的复核，或遇到实际走线、浏览器显示问题时，按[可选截图证据](references/delivery-contract.md#optional-capture-evidence)操作并提供 `--out-dir <folder>/visual-check`。`visualReviewRecommendation` 是建议。只有看过截图才可以声称视觉检查通过；只有自动检查时，应明确这样表述。

[交付规则](references/delivery-contract.md)还包含失败关卡、独立命令、来源与恢复、重复交付、导出和打开方式。原生图恢复顺序为 `deliver` → 严格来源 `check` → `browser-check`。截图需要严格来源校验。解释页按其制作说明运行 validate、deliver 和 check。报告验证时应区分文件检查、浏览器证据、截图和人工视觉检查。用户明确要求即时预览或桌面互动时，可参考[打开产物](references/delivery-contract.md#optional-opening)。

流程图超出可见区域时，下次调整布局之前先阅读[修复流程图溢出](references/authoring-contract.md#workflow-viewport-repair)。

## Code Analysis：本地仓库架构

调查仓库时，运行：

```bash
node bin/archify.mjs code-analysis prepare <repo-root> --out <analysis-dir> [--locale zh-CN|en] [--language ts|py|java|go|rust|c|cpp]
```

中文对话使用 `--locale zh-CN`。命令会生成 `analysis/repo.analysis.html`，包含有源码依据的工作台、互动 Atlas 和已采集的 AI 任务。这个流程不需要架构 JSON 或原生图制作。只有已有一张相关图，或用户也想把已绘制的架构边界与代码证据对应时，才加 `--ir <architecture.json>`。这样会保留架构和 Atlas 两种视图以及经过核对的源码映射。

关于适配器前提、无界面检查、交互式重新分析及覆盖范围，见 [Code Analysis 使用说明](modules/code-analysis/docs/USAGE.md#agent-entry-and-investigation)。交付 HTML 时附上一到两条范围明确的发现，或者在当前对话里继续调查。用户无需会用 CLI 或另设维护目标。分析对象是当前工作树，包括未提交代码。提交证据需独立处理。修改前先核实源码，再做范围清晰的改进或解释保留现状的原因，随后重跑分析和项目测试。报告实测耗时和工具缺口。某个环节失败时，保留之前已经交付的图，避免把静态证据或缺失证据当作运行时失败或修复的证明。

## 可选 Viewer 功能

Architecture、Workflow、Sequence、Dataflow 和 Lifecycle 的节点可以带纯文本 `explanation`，长度 1–1200 字符。聚焦后的语义护照会显示解释。说明文字放在独立区域，不进入标准 SVG 和视觉导出。节点名、副标题和来源已足够时可省略。让读者用 Viewer 的 Live／Still 按钮控制播放，省略 `meta.animation`。没有保存过偏好时，Viewer 默认使用 Still。

### 跨图导航

跨图目标限同目录的 `filename.html`，可以带 `?` 或 `#`。目标不能使用 `../`、`/` 或协议。节点的 `href` 是单个跳转的快捷写法，标签默认用节点名。有 `drilldowns` 时以它为准。

- 一个下级图：原生 SVG 链接带角标。点击跳转，Alt+点击聚焦语义护照。
- 多个下级图：语义护照列出全部目标。点击聚焦，Ctrl+点击或双击打开第一项。
- 下级图可以设 `meta.parentHref`。标题栏的返回按钮可在该字段或 URL 的 `?from=` 提供来源时显示。

示例：同级互链见 `examples/drilldown-platform.architecture.json` ↔ `examples/drilldown-integrations.architecture.json`，多子图见 `examples/drilldown-overview.architecture.json`。只有用户明确要求分享卡片、路径／可达性卡片、动效、深链接、演示模式、搜索／聚焦或其他 Viewer Runtime 功能时，才阅读 [Viewer Runtime](references/viewer-runtime.md)。

## 设置与回退

技能包内部无需安装。排查设置时可以运行：

```bash
node bin/archify.mjs doctor
node bin/archify.mjs demo <output-directory>
```

没有 Shell 时，原生架构图可在 `assets/template.html` 手工放置 SVG，通过 CSS 语义类控制样式，并遵守视觉复核要求。解释页需要对应的渲染器和真实的交付关卡。条件不具备时，如实说明，能用文字回答就给文字，勿声称已交付 HTML。

## 回复与交付链接

用用户的语言简短回复，让图承载主要内容。单张图通常一句即可。README 场景先链接到请求的产物，默认是导出的 SVG。如果编辑了 README，也提供对应链接。其他原生图先给 HTML 链接，绝对路径包含空格时，按 Markdown 格式用尖括号包裹路径。

用户是想理解系统或代码，而非仅把描述画出来时，补一到两句具体结论，只写影响理解的关系、边界或阅读前提。说明会影响读图的抽象层次、刻意省略的部分、示意数值与实测的区别、缺失证据，或修复中合并或删去的请求内容。多张图一次交付，链接到实际存在的总览或各产物。

命令、修复轮次、哈希、质量等级和清单保留在回执。用户询问检验结果时，用一句话区分自动检查与实际视觉复核。只有为了复现或排障才附回执链接。请求的视觉复核没能做时需如实说明。版本提示仍遵循[版本检查](#版本检查)。

原生图的交付示例：`Created [Checkout request timing](/abs/path/checkout-timing.html). Durations are illustrative, not measured.` 这句话说明「结账请求耗时」图已生成，图中的耗时是示意数值。

解释页的回复应自成一体。用一到三行说明结论、关键原因、数字或建议，最后一行给描述性的 Markdown 链接。用绝对路径，不用 `file://`。版本提示放在链接之前。链接应指向解释页，而非目录、终端日志或 `--open`。若 `finalize explainer` 失败或渲染器不可用，简短说明页面没有产出，再给可用的文字内容。只有仍有失败关卡或写入警告时才需要点出；无需粘贴解释页草稿。

处于 `offer` 模式且符合提议条件时，末尾用一句话说明如何请求离线可分享的解释页，以及如何用 `[archify explainer: proactive]` 开启自动制作或用 `[archify explainer: on-demand]` 关闭提议。

---
name: show-me
description: Help the user understand the current topic visually with concise diagrams, code-shape sketches, and focused HTML artifacts.
disable-model-invocation: true
---

用可视化方式帮助用户理解当前讨论的话题。省略开场白，保持文字简短。选择能清楚说明关键点的最小视图。

- 用伪代码展示逻辑或算法：

```text
on(save)
  if content is unchanged
    return cached result
  write new content
  return fresh result
```

- 用调用树展示运行时控制流：

```text
submitForm
  createSession
    persistPrompt
    launchAgent
  navigateToSession
```

- 用组件树展示界面结构，包括重要的状态和模块边界：

```tsx
<SessionPage> (apps/example/src/routes/session.tsx)
  useSessionEvents()
  <SessionToolbar>
    <RunSkillButton> (packages/ui)
```

- 用浅层文件树展示文件职责或较大范围的重构：

```text
src/
├── commands/       # parses user actions
├── sessions/       # owns session state
└── transport/      # sends API requests
```

- 用 Mermaid 展示组件交互、控制流或数据流：

```mermaid
sequenceDiagram
    participant User
    participant UI
    participant Daemon
    User->>UI: choose command
    UI->>Daemon: send expanded prompt
    Daemon-->>UI: stream result
```

- 如果重点是已有结构发生了什么变化，就使用 `diff`。让 diff 的形式与讨论对象相匹配。

组件变化示例：

```diff
 <SessionPage>
   useSessionEvents()
   <SessionToolbar>
+    <RunSkillButton />
   <SessionTimeline>
+    <SkillResultCard />
```

文件布局变化示例：

```diff
 src/
 ├── commands/
+│   └── show-me.ts       # expands the slash command
 ├── sessions/
-└── transport.ts
+└── transport/
+    ├── client.ts
+    └── stream.ts
```

调用树或调用栈变化示例：

```diff
 submitForm
   createSession
     persistPrompt
+    expandSkillMention
     launchAgent
-  navigateToSession
+  navigateToSession
+    subscribeToEvents
```

状态或控制流变化示例：

```diff
 on(save)
-  write content
+  if content is unchanged
+    return cached result
+  write new content
+  invalidate cache
```

- 当代码块大部分是新增内容、省略上下文会掩盖归属或顺序，或者用户需要可复制的目标结构时，展示完整代码块：

```ts
function expandSkill(command: string): string {
  const skillName = command.slice(1)
  return `use the ${skillName} skill`
}
```

- 对于可视化界面、布局、状态对比或对 Mermaid 而言过于复杂的概念，编写一个聚焦的 HTML 文件：可以是图表、信息图或简短的幻灯片，选择最适合说明重点的形式。匹配产品的颜色、字体、间距和组件；使用真实标签和数据；支持桌面与移动端。然后为用户打开它：

```
Bash(open path/to/show-me-{description}.html)
```

### 指导原则

将每个可视化内容放在它所支持的简短文字旁边。只保留回答用户当前问题或解决当前讨论所需的选项所必需的调用、文件、属性、状态和边界。

可以使用其中一种，也可以使用多种，但不太可能全部用到。请自行判断，不要让用户应接不暇。

# 换一个对话，接着做未完的任务

## 适用场景
同一项目里，昨天的实现已经做完一部分，但回归没跑完。不想重新计划、重复安装或覆盖已有改动。

## 示例输入
原任务是给 CSV 统计补边界测试，手上有同一仓库和对应的 Session / Run 标识。标识由实际输出取得，下面是占位符。

## 操作示例
先查清正在使用哪个会话与 Run，不新建同名任务：

```powershell
evolve session list
evolve session get --session <session-id>
evolve run get <run-id> --session <session-id>
```

> 在同一项目续做对应 Session / Run。先对照已有验收条件、未完成项和本地未提交内容；确认进度后只做剩余测试和验证。如果 Git 基线或状态对不上，先报告差异，不清空状态、不重新初始化。

## 预期结果（示意）
列出已通过和仍待验证的项目，保留用户改动，回报从哪一步接上。没有原状态时明确说不可直接续跑，不把新会话冒充原会话。

参考：[Session / Run 执行与恢复](https://github.com/catlog22/self-evolving-workflow/blob/a45ad51f45a27f342c2be296361cc4c9585244cc/skills/ew-orchestrate/references/orchestrator-run-loop.md)。

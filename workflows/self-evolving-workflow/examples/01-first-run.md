# 新项目跑通一次小任务

## 适用场景
第一次在一个已初始化的 Codex 项目使用此工作流。只用练习仓库，不动正在交付的项目。

## 示例输入
小任务是给 CSV 统计脚本补一个“空文件返回零”的行为。示例文件名是 `src/count.mjs`，已有 `npm test`。

## 操作示例
在目标仓库确认 CLI 和项目级安装已就绪，打开该项目的 Codex 会话。把下面的任务交给它：

> 使用项目里的 `ew-orchestrate`。先读项目规则并检查 Git 状态，把「空 CSV 返回计数 0」作为验收条件。只改统计逻辑和对应测试，执行 `npm test`，最后列出修改、测试结果和可供下次继续的 Session / Run 标识。不要改其他模块或自动提交。

## 预期结果（示意）
空输入 → `0`；普通输入继续得到原来的计数；留下 Session / Run 标识和可核对的测试记录。记录来自实际试跑时的工具输出，不沿用示例中的假编号。

参考：[项目级安装](https://github.com/catlog22/self-evolving-workflow/blob/a45ad51f45a27f342c2be296361cc4c9585244cc/docs/install.md) · [执行与恢复机制](https://github.com/catlog22/self-evolving-workflow/blob/a45ad51f45a27f342c2be296361cc4c9585244cc/skills/ew-orchestrate/references/orchestrator-run-loop.md)。

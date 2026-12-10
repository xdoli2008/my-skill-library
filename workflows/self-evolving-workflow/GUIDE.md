## 什么时候用

适合要跨对话继续的工程任务：拆任务、做实现、跑验证、下一次从原步骤接着走。它把 Session / Run、代码图谱、Wiki 和项目工作记忆连在一起；内置 Skill 是流程的部件。只写一个小改动时，不必为此初始化全套系统。

## 新 Codex 项目怎么开始

需要 Git 和 Node.js 22.16.0 或更新版本。先确认已进入目标项目的 Git 根目录，并检查 `git status`。不要在技能库目录中执行下列命令。

首次使用且本机没有 `evolve` 时，才安装 CLI：

```powershell
npm install -g self-evolving-workflow@0.12.0
evolve --version
```

已装好 CLI 后，在目标项目里选择 Codex 的项目级安装：

```powershell
evolve skill install --scope project --host codex --yes
evolve skill status --scope project --host codex
git status --short
```

官方安装方式会写入目标项目的 `.codex/skills/`、`.codex/agents/` 与 `AGENTS.md`。检查生成内容和现有项目规则后再提交。默认布局、团队隔离布局和其他宿主的路径不同，按官方指南选一种即可。运行数据库、索引和过程记录留本机，不要和可共享的流程规则一起提交。

## 下次怎么继续

在同一项目中让 Agent 从 `ew-orchestrate` 入口做一次小任务并按项目标准验证。中断后用 `evolve session list` 查已有会话，不要为恢复任务重复安装。若只是找回安装配方，回技能库搜索「evolve」「项目记忆」或「工作流」。

## 版本依据

记录的是 [npm 发布版 0.12.0](https://www.npmjs.com/package/self-evolving-workflow/v/0.12.0) 对应的[源码快照 a45ad51](https://github.com/catlog22/self-evolving-workflow/tree/a45ad51f45a27f342c2be296361cc4c9585244cc)，不是本机安装状态。以上命令来自该版本的官方资料，仅作记录，未在你的电脑上安装或执行。

Slipwing 是让 AI 助手操作 Windows 应用和浏览器的命令行工具，不是单独一个 Skill。它是 Vercel 的 agent-desktop 和 agent-browser 的第三方 Windows 版本，支持命令行和 MCP。项目主打后台操作，但能否保持前台不动取决于目标应用和具体动作，本库未实测。

## 什么时候用

你正在前台工作，又想让 Agent 在后台读测试网页、取一段数据，或操作一个指定的 Windows 应用。只需要网页接口时，优先用官方 API 或现成的浏览器工具；需要把网页步骤和桌面步骤连起来时，再考虑 Slipwing。

## 官方示例与资料

- [官方中文演示视频](https://github.com/user-attachments/assets/ba7ed6d3-b4db-4920-818d-1e4c7708f7d1)：看作者怎样展示浏览器和桌面应用配合。演示封面不是 Slipwing 自己的界面截图，本页不把它当截图收录。
- [后台、可见和录制模式](https://github.com/narmi924/slipwing/blob/v0.5.1/README.zh-CN.md#用法)：对照不同模式，了解哪些动作可能占用真实鼠标和键盘。
- [官方中文说明（v0.5.1）](https://github.com/narmi924/slipwing/blob/v0.5.1/README.zh-CN.md)：查看系统要求、安装会修改什么，以及 CLI 和 MCP 的接入方式。

幻画画布（HuanHua Canvas）是一款装在本机的桌面应用，主体是一张可以铺开的无限画布：文字、图片、视频和音频都能放上去，用连线接 ComfyUI 或 RunningHub 的工作流，把生成结果留在同一张画布上整理、比较，再合成为视频。

## 什么时候用

手里已经有 ComfyUI 环境或 RunningHub 账号，一次产出多张图、多段视频，需要并排比较、挑素材、再拼成一条短片；或者希望提示词、参考图和成品待在一起，下次打开还能照着当时的节点复现。只生一张图、不需要比较和拼接时，平时用的对话式工具更快。

## 官方示例与资料

- [首页截图](https://github.com/VisualLex/HuanHua-Canvas/blob/v0.3.0/docs/assets/app-home.png)：官方放在官网首屏的产品界面图。左边是项目导航（首页、我的画布、工作流、资产、提示词、任务中心，底部是「配置」），中间是一句「让想像，在此成画」和一个写着「描述你的创作想法，或添加参考图…」的输入框，框里可以选对话模型；输入框下面当前是「幻画 Agent」模式，右侧有「全部技能」。再往下是三条官方示例引导——做四张春日香氛产品海报、让参考图动起来把镜头向前推、把两段视频各取前三秒拼成一段——最后是「新建项目 / 从空白画布开始」。截图右上角还标着 v0.1.0，是较早版本拍的界面，不代表 0.3.0 每一处都一样。
- [下载与安装](https://github.com/VisualLex/HuanHua-Canvas/blob/v0.3.0/README.md#下载与安装)：Windows x64 有安装版和绿色版，macOS 有 Apple 芯片和 Intel 两个 DMG，附 SHA-256 校验清单；也写到 Windows 需要 WebView2。
- [开始使用](https://github.com/VisualLex/HuanHua-Canvas/blob/v0.3.0/README.md#开始使用)：新建画布后拖入本机素材，或双击空白处添加节点；接 ComfyUI、RunningHub 或在线模型需要在「配置」里填自己的服务地址和凭据。
- [更新记录](https://github.com/VisualLex/HuanHua-Canvas/blob/v0.3.0/CHANGELOG.md)：目前只有 v0.1.0 一条，列出侧栏的普通对话与 Agent 自由对话、画布 LLM 节点可引用素材并从回复生成文本节点，以及本机 Ollama 渠道可留空 API Key。v0.2.0、v0.3.0 的改动没有写进这份记录。
- [官网](https://visuallex.github.io/HuanHua-Canvas/)：下载入口和产品一句话介绍。

介绍整理自官方 README、更新记录和官网首页截图。技能库没有下载或运行这个应用，界面细节以官方实际版本为准。

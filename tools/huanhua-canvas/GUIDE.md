## 什么时候用

已经在用本机 ComfyUI 或 RunningHub，一轮会出好几张图、几段视频，想把它们并排比较、挑出能用的再拼成一段；或者希望提示词、参考图和成品留在同一张画布上，下次打开还看得见当时怎么做的。只做一次生图、不需要比较和拼接时，平时用的对话式工具更快。

## 从哪里获取

[官方说明](https://github.com/VisualLex/HuanHua-Canvas/blob/v0.3.0/README.md) · [v0.3.0 发布页](https://github.com/VisualLex/HuanHua-Canvas/releases/tag/v0.3.0) · [官网](https://visuallex.github.io/HuanHua-Canvas/)

2026-12-13 核对到稳定版 v0.3.0（2026-12-11 发布，上一个稳定版 v0.2.0 于 12-10 发布）。官网「下载与安装」区的按钮此刻仍指向 v0.2.0，下载时以 GitHub Releases 的 v0.3.0 为准。

| 文件 | 怎么用 |
| --- | --- |
| `HuanhuaCanvas-Setup-0.3.0.exe` | Windows x64 安装版，双击安装后从开始菜单打开 |
| `HuanhuaCanvas-Portable-0.3.0.zip` | Windows x64 绿色版，完整解压后运行目录里的 `huanhua.exe` |
| `HuanhuaCanvas-0.3.0-macos-arm64-local.dmg` | Apple 芯片 Mac，打开 DMG 后把幻画拖进「应用程序」 |
| `HuanhuaCanvas-0.3.0-macos-x86_64-local.dmg` | Intel 处理器 Mac，同上 |

Windows 需要 WebView2：安装版在缺少时会尝试联网准备，绿色版要求电脑已经装好。下载后先核对校验值，与官方 `SHA256SUMS.txt` 一致再安装：

| 文件 | SHA-256 |
| --- | --- |
| Setup-0.3.0.exe | `7ea4cbc28a21bc6ac86ec78b889823d042e0a9a37bec41dd4a92e97f7965ed62` |
| Portable-0.3.0.zip | `0c2d249293f1b46a467f9a3e24e40bf61cca796cec1102950e19e04a0ec28257` |
| macOS ARM64 DMG | `3e03bb6bfb8aa8b2e4af49260238800cc0c7767ca52abc719e16ffc8754bb1ac` |
| macOS x86_64 DMG | `d96f646f069859cf8e1fa4f9095a91079138b57723c13bc72063e4e4b2a3ff6d` |

```powershell
Get-FileHash .\HuanhuaCanvas-Setup-0.3.0.exe -Algorithm SHA256
```

上表取自官方 `docs/updates.json`，并与同版本发布页的 `SHA256SUMS.txt` 核对一致。技能库只记录来源和校验值，不下载、不安装这个应用。

## 第一次怎么验证

1. 先启动本机 ComfyUI，或确认 RunningHub 账号可用，再打开幻画。在「配置」里填服务地址和凭据；这一步由你亲自填，别把密钥交给 Agent 或贴进画布。
2. 新建一张空白画布，按官方说明双击空白处添加节点（也可以直接拖入本机素材）。先用一张不含个人信息的小图和一个短提示词，跑一次低分辨率、少步数的测试。
3. 确认结果确实来自你指定的服务，画布上只出现测试素材。要顺带试视频合成，用两段几秒钟的自拍测试片段，先确认导出的是本机文件。
4. 退出应用后备份 `%APPDATA%\huanhua-canvas`。再打开同一张画布，确认刚才的节点还在，说明改动确实写进了这个目录。macOS 的保存位置官方未说明，先在应用内确认，再按同样方式备份。

## 数据边界

- 画布、节点和「配置」都保存在本机：Windows 为 `%APPDATA%\huanhua-canvas`。ComfyUI 地址、RunningHub 凭据和在线模型 API Key 写在应用里，本库不代为填写，也不保存任何凭据。
- 数据出不出机器取决于你接什么：只连本机 ComfyUI 或本机 Ollama 时，请求留在自己的电脑上，但 ComfyUI 工作流里如果用了云端节点，数据仍会发出去；接 RunningHub 或在线模型时，提示词、参考图和生成参数会交给对应服务，按那家的数据政策处理。公司素材和未公开产品图先确认能不能上传。
- 视频拼接走本机合成。官方第三方组件声明提到 Windows 包含 FFmpeg 9.0.2（GPL-3.0-or-later）构建，该声明在 v0.3.0 仓库里仍写的是 v0.1.0 候选包，具体到 0.3.0 是否相同未核实。
- 官方仓库只放官网页面和发布包，不含应用源码，也没有应用本身的许可证文件。对外分发包装、商用或改写前先向作者确认授权，别把「能免费下载」当成可任意再分发。

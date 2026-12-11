# Strata 使用说明

## Windows 上怎么选

1. 确认 Windows 版本、显卡型号、专用显存、系统内存和 SSD 剩余空间。先看[官方安装要求](https://github.com/Niko1221/Strata/blob/v0.2.29/docs/INSTALL.md#what-you-need)，再看[模型指南](https://github.com/Niko1221/Strata/blob/v0.2.29/docs/MODELS.md)。不要只按权重文件大小选模型，模型准备和长上下文都需要额外空间。
2. 确认支持后，从 [v0.2.29 官方发行页](https://github.com/Niko1221/Strata/releases/tag/v0.2.29) 下载对应的 Windows x64 安装包。第一次打开应用还会提示下载适配的推理引擎，再选模型和存储目录。Windows 上的 Intel Arc 要看具体型号：[v0.2.29 的追加发版说明](https://github.com/Niko1221/Strata/releases/tag/v0.2.29#engine-update-control-0178-intel-arc-on-windows)为 Arc Pro B70/B65 提供 Control 与引擎 0.1.78，作者在 B70 上做过验证。Arc A 系列、B580 等其他型号及 Intel 集显不在这次 Windows Qwen4 支持范围内。
3. 第一次试跑只开一个模型、使用短对话。不导入工作目录，不开局域网共享与联网工具。先核对能正常生成、显存和内存不持续上涨，再逐项试更长的上下文或多模态。

## 接给其他工具

已安装终端版以后，可以运行 `strata connect` 查该客户端的官方接入步骤。用 Strata 实际显示的本地地址和模型 ID。官方默认地址为 `http://127.0.0.1:8080`，端口改过时不要照抄默认值。先用普通测试文本验证，再决定是否改日常 Agent 的配置。

## 数据与版本

- 本机推理不等于所有功能离线。下载引擎、模型和更新需要访问相应站点。启用网页搜索、外部模型或远程工具时会按功能访问第三方，具体看[官方数据说明](https://github.com/Niko1221/Strata/blob/v0.2.29/docs/SAFETY.md)。首次测试不放真实源代码、密钥或客户资料。
- 项目代码的许可与模型权重的许可不同，商用前分别核对。图标与截图只在本机技能库展示。
- 档案核对日：2026-12-11。这里只记录工具，没有下载程序、模型或改 Agent 配置。

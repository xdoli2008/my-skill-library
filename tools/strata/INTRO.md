Strata 是开源的本地模型推理工具。它把模型选择、下载和运行放在一起：你可以直接在桌面应用中聊天，也可以从终端启动模型，给支持兼容接口的客户端使用。

## 什么时候用

- **想在 Windows 上试跑开源模型**：先按显卡型号、显存和系统内存选支持的量化版本，再用桌面聊天验证。能启动和能流畅使用是两回事。
- **想给开发工具接一个本机模型**：先跑通 Strata 自带聊天或本机 API，再试接支持自定义地址的客户端。工具调用、图片输入和长上下文要分别验证。
- **和 vLLM Recipes 的区别**：Strata 是实际运行模型的软件；[vLLM Recipes](https://recipes.vllm.ai/) 是查 vLLM 部署参数的手册。

## 官方示例

- [桌面聊天和代码预览](https://github.com/Niko1221/Strata/blob/v0.2.29/docs/media/app-chat.png)：看聊天、文件与预览同屏的样子。图中是 Gyro 模型的示例。
- [终端监控](https://github.com/Niko1221/Strata/blob/v0.2.29/docs/media/terminal-monitor.png)：看模型活动、显存和请求情况。图中是 Gyro-S 会话，不是统一条件下的性能测试。
- [官方中文 README](https://github.com/Niko1221/Strata/blob/v0.2.29/docs/lang/README.zh-CN.md) · [图文出处与演示](https://github.com/Niko1221/Strata/blob/v0.2.29/docs/MEDIA_KIT.md) · [模型与硬件选择](https://github.com/Niko1221/Strata/blob/v0.2.29/docs/MODELS.md)

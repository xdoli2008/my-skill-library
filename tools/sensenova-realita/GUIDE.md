## 先选输入

| 你手里有什么 | 对应模式 |
| --- | --- |
| 角色参考图、现成配音 | RefA2V：音频驱动画面 |
| 角色参考图、台词、获准使用的参考音色 | RefA2VA：从台词生成声音和画面 |
| 角色参考图、台词、用文字描述的声音 | Ref2VA：从提示词生成声音和画面 |

## 本地复现

1. 先看[官方中文安装说明](https://github.com/OpenSenseNova/SenseNova-Realita/blob/main/README_zh-CN.md)。仓库自带推理路径面向 Linux，文档列出 Python 3.11.13、CUDA 12.6 与 PyTorch 2.13.0。没有在这台 Windows 电脑验证原生安装或 WSL 运行；先用官方视频判断值不值得部署。
2. 从 [V1.0 模型卡](https://huggingface.co/sensenova/SenseNova-Realita-V1.0) 核对权重与许可。基础 MiniMax-H3 权重不能替代 Realita 的推理权重。用 LightX2V 时按模式选对应配置，不混用不同引擎的参数。
3. **单卡能运行和多卡能实时是两件事。** 官方给了单张 RTX 5090（32 GB）的 LightX2V FP8 预设：[RefA2V](https://github.com/ModelTC/LightX2V/blob/main/configs/minimax_h3_causal/5090/refa2v_fp8_1gpu.json) / [RefA2VA](https://github.com/ModelTC/LightX2V/blob/main/configs/minimax_h3_causal/5090/refa2av_fp8_1gpu.json)。仓库列出的稳态离线基准是 4 张 RTX 5090 跑 544p、8 张跑 768p，两种模式在这些配置下都超过 24 fps；不能据此承诺单卡实时，也不能用这个帧率推算端到端延迟。
4. 第一次用原创插画或已授权素材做短片，先看口型、动作切换、首段等待时间和显存峰值。要做实时交互，再单独测从输入到出画的完整耗时。

## 许可与资料范围

推理代码采用 Apache-2.0；模型权重及衍生权重按各自条款核对，包括 [V1.0 模型卡所指的 MiniMax H3 Community License](https://huggingface.co/sensenova/SenseNova-Realita-V1.0#license-and-citation)。人物肖像、声音、样片另需相应授权。不要把真实客户音视频或未获授权的人物素材放进测试；使用在线 API 前另查数据传输与留存条件。

档案核对：2026-12-11，SenseNova-Realita V1.0。这里只保留中文说明和官方链接，不下载模型、安装依赖或调用 API。

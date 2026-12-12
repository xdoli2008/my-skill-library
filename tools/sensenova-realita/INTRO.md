SenseNova-Realita 是商汤发布的数字人音视频生成模型。给一张角色参考图，先定好人物和场景，再用音频、台词或分段动作提示生成连续音视频。

## 什么时候用

- **做互动角色原型**：验证虚拟导览员、教学角色或虚拟主持人的说话画面，先看口型、动作切换和角色一致性。
- **已有配音，想让角色跟着说**：用 RefA2V，由输入音频驱动画面。希望从文字同时生成声音和画面时，官方还提供带参考音色的 RefA2VA，以及在提示词里描述声音的 Ref2VA。
- **要接完整对话或直播系统**：模型负责生成音画，语音识别、对话逻辑和推流另外接。商汤也有独立的[企业实时视频交互 API 介绍](https://www.sensetime.com/cn/news/sensenova-realita-open-source-api-20261211-1238)，不是这个仓库自带的功能。

## 官方示例

- [动作切换演示](https://github.com/OpenSenseNova/SenseNova-Realita#per-chunk-switching-every-17-frames)：对照视频上方的动作指令，看角色何时开始响应、过渡是否连贯。约 0.71 秒指官方示例的提示词切换间隔，不是完整对话延迟。
- [长时间音频驱动演示](https://github.com/OpenSenseNova/SenseNova-Realita#refa2v--audio-driven-video-long-horizon-generation-up-to-24-hours)：对照同一次运行在第 0、8、16 和 24 小时的四段摘录，观察角色与布景是否一致。
- [商汤项目主页](https://www.sensenova.cn/realita) · [官方中文说明](https://github.com/OpenSenseNova/SenseNova-Realita/blob/main/README_zh-CN.md) · [V1.0 模型卡](https://huggingface.co/sensenova/SenseNova-Realita-V1.0)

这些链接展示生成效果，不是产品操作界面。

## 什么时候会想起它

在交付代码前多做一轮独立审查，尤其是变更多、需要把问题定位到具体代码行时。它把文件选择与规则匹配交给 CLI，再由模型分析和解释。把结果当作人工复核清单，不替代测试或最终验收。

## 换到新 Windows 电脑

官方支持 Windows；差异审查需 Git 2.41 或更新版本。使用当前受支持的 Node.js 和 npm，先在独立的测试仓库试用。本条记录对应已经核对的 1.14.10，不代表本机已安装。

```powershell
npm install -g @alibaba-group/open-code-review@1.14.10
ocr --version
```

安装后先确认 `ocr --version` 能运行。npm 安装会把 CLI 装到当前环境，并可能下载对应平台的发行包；也可以从[官方发行页](https://github.com/alibaba/open-code-review/releases/tag/v1.14.10)选择 Windows 资产。

## 第一次怎么选模式

- **原生审查**：由 OCR 调用自己配置的模型端点。已有 Codex 或 Claude Code 订阅不等于 OCR 自己的 API 凭据。
- **委托审查**：由 Codex 或其它宿主 Agent 调用它原有的模型；OCR 负责划定文件和规则。可以先在小型示例项目里用 `ocr delegate preview` 核对审查范围。
- **源码边界**：本地运行 CLI 不代表源码留在本机。正式审查时，差异和需要的上下文可能发给配置的模型；委托模式也遵循宿主的数据策略。公司代码先确认允许使用的模型端点与文件范围，不把密钥、生产日志或未审核的文件交进去。

## 官方来源

[中文说明（v1.14.10）](https://github.com/alibaba/open-code-review/blob/v1.14.10/docs/i18n/README.zh-CN.md) · [npm 发布版 1.14.10](https://www.npmjs.com/package/@alibaba-group/open-code-review/v/1.14.10)。技能库只收录并提供手动复制，不安装工具、不触发审查，也不保存认证信息。

# 先预览审查范围，再决定要不要送审

## 适用场景
新电脑刚装好 OCR，想确认它会看哪些文件。先在独立的练习仓库验证，不打开任何公司项目。

## 示例输入
练习仓库只有 `src/price.js` 和 `test/price.test.js` 两个有改动的公开测试样本，不带密钥或客户资料。

## 操作示例
在练习仓库根目录对照 Git 变更，并使用委托模式的预览：

```powershell
git status --short
ocr delegate preview
```

将预览中的文件名单与预期对照。如果出现不该审的目录，先缩小范围。不要仅凭 CLI 在本地运行，就认为后续模型审查不会上传代码。

## 预期结果（示意）
能解释每个待审文件为什么在范围内，确认没有日志、凭据或无关项目文件；这一步不等于正式审查结果。

参考：[官方委托模式命令与说明](https://github.com/alibaba/open-code-review/blob/v1.14.10/docs/i18n/README.zh-CN.md)。

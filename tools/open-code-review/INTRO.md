Open Code Review 把待审查的代码差异整理成带文件和行号的问题清单。它先用规则和语法分析缩小范围，再让模型判断上下文；最后仍由人确认问题是否成立。

## 什么时候用

改完功能或修完 Bug，打算合并前复查一个提交、一段分支差异，或本机还没提交的改动。只想看某个文件的变更时，不必扫整个仓库。

## 官方示例与资料

- [审查单个提交或分支差异](https://github.com/alibaba/open-code-review/blob/v1.14.10/README.md#L175-L195)：官方快速入门把本机未提交改动、分支差异和单个提交分开，适合先挑一小段试。
- [官方文档](https://open-codereview.ai/docs)：查看审查模式、输入与输出。接外部模型前，先确认哪些源码可以发送。

中文介绍整理自 [官方 README](https://github.com/alibaba/open-code-review/blob/v1.14.10/README.md)。

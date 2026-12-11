# 检查本机 API 是否能列出模型

自建验证场景，参考 [官方接口验证步骤](https://github.com/Niko1221/Strata/blob/v0.2.29/docs/AI_SETUP.md#5-verify-the-running-service)。先由用户启动本地服务，确认 Strata 显示的地址。示例按官方默认端口 8080 写，只查询模型，不改客户端配置。

```powershell
Invoke-RestMethod 'http://127.0.0.1:8080/v1/models'
```

预期：返回本机服务的模型清单。端口不同时以实际地址为准。如果身份验证已启用，按官方指南提供本机密钥，不在技能库保存它。只有核对服务确实属于 Strata 后，再把真实模型 ID 交给客户端测试。

# magpie-getdeepin

GetDeepin AI 的 Magpie 供应商插件：通过你自己的 AxonHub 兼容网关使用模型，并在 Magpie 的用量卡片里显示 GetDeepin AI 的配额用量。

## 功能

- 通过 OpenAI 兼容的 AxonHub 网关列出并使用模型。
- 显示国内模型、国外模型的日额度和月额度剩余比例。
- 显示每个模型分组的累计消耗 token 数。
- API 地址、AxonHub API Key、用量服务地址和用量 Token 全部分开配置。

## 安装

在能运行 Magpie 的终端执行：

```bash
magpie plugin add github:BLumia/magpie-getdeepin
```

安装后打开 Magpie，在 GetDeepin AI 提供商页面登录；也可以在终端执行：

```bash
magpie plugin login getdeepin
```

插件声明的提供商 ID 是 `getdeepin`，因此模型前缀通常是 `getdeepin/<model>`。Magpie 的插件 ID 由插件在代码中声明，登录界面不能单独修改；只有当这个 ID 已被预设、内置订阅或自定义提供商占用时，Magpie 才会自动追加 `-plugin`。

用量查询只依赖独立的用量 Token，和模型请求走哪个 provider 无关。即使继续使用其他提供商，也可以只把本插件当作配额用量卡片使用。

## 登录

登录时需要填写三项，没有内置默认地址：

| 字段 | 用途 | 示例 |
| --- | --- | --- |
| API 地址 | 模型列表和模型调用 | `https://ai.example.com/UT114514/v1` |
| AxonHub API Key | 模型列表和模型调用 | `ah-…` |
| 用量查询 Token | 查询配额用量 | `sk-portal-…`，在 `/me` 页面获取 |

API 地址填 OpenAI 兼容接口的根地址。没有写 `/v1` 时插件会自动补上；例如填入 `https://ai.example.com/UT114514` 也会按 `https://ai.example.com/UT114514/v1` 使用。

用量服务地址不需要单独填写，它由 API 地址推导：去掉末尾的 `/UTXXXXXX/v1`（或单独的 `/v1`），保留前面的路径。例如：

```text
https://ai.example.com/UT114514/v1  ->  https://ai.example.com/
https://ai.example.com/foo/UT114514/v1  ->  https://ai.example.com/foo/
```

用量 Token 在上述站点的 `/me` 页面获取，前缀是 `sk-portal-`，例如：

```text
https://ai.example.com/me
```

插件会分别验证两组配置：

1. 用 AxonHub API Key 请求 `{API 地址}/models`。
2. 用用量 Token 请求 `{推导出的站点地址}/api/me/quota`。

任一验证失败都会拒绝登录，并说明是哪一个凭据或地址的问题。

## 用量接口

插件严格使用 `vscode-getdeepin-quota` 相同的接口：

```http
GET {推导出的站点地址}/api/me/quota
Authorization: Bearer {用量查询 Token}
Accept: application/json
```

返回结构：

```json
{
  "user": {
    "job_id": "10086",
    "display_name": "张三",
    "email": "zhangsan@example.com"
  },
  "groups": [
    {
      "key": "domestic",
      "label": "国内模型",
      "models": ["deepseek-v4.1-flash"],
      "remaining_daily_percent": 96.5,
      "remaining_monthly_percent": 42,
      "usage": {
        "total_tokens": 1234567,
        "unpriced_models": []
      }
    }
  ]
}
```

插件会把每个分组转换成 Magpie 的用量窗口：

- `国内模型 · 日额度`：已用百分比 = `100 - remaining_daily_percent`。
- `国内模型 · 月额度`：已用百分比 = `100 - remaining_monthly_percent`。
- `国内模型 · 累计消耗`：`usage.total_tokens`。

`remaining_daily_percent` 为 `null` 时不显示日额度窗口。分组不限于 `domestic` 和 `global`，接口以后新增分组也会自动显示。

用量接口失败时，用量卡片显示错误，但不会把账号标记为登出，也不会影响模型调用；因为用量 Token 和 AxonHub API Key 是两套凭据。

## 模型

- API 地址在登录时必填，插件不内置任何厂商地址。
- 提供商页面里的 API 基地址是 Magpie 的占位值（`ai.example.com`），不是实际请求地址；实际请求会重写到登录时填写的 API 地址。
- 模型列表来自 `GET {API 地址}/models`，使用 AxonHub API Key。
- 在线列表优先；Magpie 已有的模型元数据（名称、上下文长度、能力）会保留。
- 在线列表取不到时，保留上一次的列表；首次登录前显示插件内置的常用模型作为兜底。
- 默认所有模型走 OpenAI Chat Completions。若某个模型在网关上要求 Responses API，可以用 `magpie model api <provider>/<model> responses` 单独调整。

## 安全

- 两个凭据都保存在运行 Magpie 的机器上，由 Magpie 的登录存储管理。
- 插件不会把凭据写入日志、错误信息或测试数据。
- 用量请求和模型请求都设置了 20 秒超时和 256 KiB 响应上限。
- API 地址只接受 `http(s)`，且不允许把用户名、密码、查询串或片段写进地址。
- 不会自动跟随重定向，避免把 Bearer Token 发到另一个站点。

## 常见问题

**看不到模型？**

检查 API 地址和 AxonHub API Key 是否填对。插件在登录时会验证 `{API 地址}/models`。

**用量卡片显示“Token 无效或已过期”？**

用量 Token 和 AxonHub API Key 是两套凭据。Token 以 `sk-portal-` 开头；请到站点根地址的 `/me` 页面重新生成，然后重新登录插件。

**用量接口地址怎么确定？**

不需要单独填写。插件从 API 地址推导：去掉末尾的 `/UTXXXXXX/v1`（或单独的 `/v1`），再拼上 `/api/me/quota`。例如：

- `https://ai.example.com/UT114514/v1` → `https://ai.example.com/api/me/quota`
- `https://ai.example.com/foo/UT114514/v1` → `https://ai.example.com/foo/api/me/quota`

**为什么提供商标识变成了 `getdeepin-plugin`？**

说明本机已经有一个同 ID 的 `getdeepin` 提供商。插件仍可正常使用；移除占用该 ID 的提供商，或修改 `src/config.mjs` 中的 `PROVIDER`，即可换一个前缀。

**能像自定义提供商那样自己填 ID 吗？**

不能。Magpie 的提供商插件在加载时就由 `auth.provider` / `provider.id` 声明 ID，登录界面没有单独的 ID 字段；Magpie 只在 ID 冲突时自动追加 `-plugin`。其他插件看起来能自定义 ID，通常是作者在代码里选了一个不会冲突的 ID（例如 `kiro-custom`），而不是在登录界面填写。需要换 ID 时，修改 `src/config.mjs` 里的 `PROVIDER` 常量并重新加载插件即可。

## 开发

运行时是 ESM JavaScript，没有构建步骤，也不需要安装依赖。在仓库根目录执行：

```bash
npm test
npm run check
```

测试使用 Node 内置的 `node:test`，所有网络请求都由测试替换，不会访问真实服务。

## 许可

MIT

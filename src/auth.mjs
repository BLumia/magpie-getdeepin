// The sign-in flow. Both service addresses are required from the user: this
// plugin has no built-in vendor host. The AxonHub API key and the quota token
// are separate credentials.

import { QUOTA_BASE_EXAMPLE, modelsEndpoint, normalizeBaseUrl, normalizeEndpoint, quotaEndpoint } from "./config.mjs";
import { requestJSON } from "./http.mjs";
import { parseQuota, quotaError } from "./quota.mjs";

const text = (value) => (typeof value === "string" ? value.trim() : "");

function tokenOK(value) {
  const token = text(value);
  return token.length > 0 && token.length <= 4096 && !/\s/.test(token);
}

export const ACCOUNT_PROMPTS = [
  {
    type: "text",
    key: "endpoint",
    message: "API 地址（必填，OpenAI 兼容接口根地址）",
    placeholder: "https://ai.example.com/UT114514/v1",
    validate: (value) => (normalizeEndpoint(value) ? undefined : "请输入有效的 http(s) API 地址"),
  },
  {
    type: "password",
    key: "apiKey",
    message: "AxonHub API Key（用于模型）",
    placeholder: "ah-…",
    validate: (value) => (tokenOK(value) ? undefined : "请输入有效的 AxonHub API Key（不能包含空格）"),
  },
  {
    type: "text",
    key: "quotaBase",
    message: "用量服务站点地址（必填）",
    placeholder: QUOTA_BASE_EXAMPLE,
    validate: (value) => (normalizeBaseUrl(value) ? undefined : "请输入有效的 http(s) 站点地址"),
  },
  {
    type: "password",
    key: "quotaToken",
    message: "用量查询 Token（与 AxonHub API Key 不同）",
    placeholder: "在用量服务的 /me 页面生成",
    validate: (value) => (tokenOK(value) ? undefined : "请输入有效的用量查询 Token（不能包含空格）"),
  },
];

function failed(error) {
  return { type: "failed", error };
}

function modelKeyError(why, status) {
  switch (why) {
    case "rejected":
      return "AxonHub 拒绝了 API Key（401/403），请核对后重试。";
    case "timeout":
      return "AxonHub 请求超时，请稍后重试。";
    case "network":
      return "无法连接 AxonHub，请检查网络、代理或 API 地址。";
    case "redirect":
      return "AxonHub 接口返回了重定向，请检查 API 地址。";
    case "login-page":
      return "AxonHub 返回了登录页面，请检查 API 地址。";
    case "invalid-response":
      return "AxonHub 返回格式无法识别，请检查 API 地址。";
    case "upstream":
      return `AxonHub 暂时不可用（HTTP ${status ?? "5xx"}）。`;
    case "cancelled":
      return "登录已取消。";
    default:
      return `AxonHub 请求失败（HTTP ${status ?? "?"}）。`;
  }
}

export async function authorizeAccount(inputs = {}, context = {}) {
  const endpoint = normalizeEndpoint(inputs.endpoint);
  if (!endpoint) return failed("请输入有效的 API 地址。");
  const apiKey = text(inputs.apiKey);
  if (!apiKey) return failed("请输入 AxonHub API Key。");
  const quotaBase = normalizeBaseUrl(inputs.quotaBase);
  if (!quotaBase) return failed("请输入有效的用量服务站点地址。");
  const quotaToken = text(inputs.quotaToken);
  if (!quotaToken) return failed("请输入用量查询 Token。");
  if (apiKey === quotaToken) {
    return failed("AxonHub API Key 与用量查询 Token 用途不同，不能填写为同一个值。");
  }
  const quotaUrl = quotaEndpoint(quotaBase);
  if (!quotaUrl) return failed("用量服务地址无效。");

  const models = await requestJSON(modelsEndpoint(endpoint), {
    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
    signal: context.signal,
  });
  if (!models.ok) return failed(`AxonHub API Key 验证失败：${modelKeyError(models.why, models.status)}`);
  const list = Array.isArray(models.json?.data) ? models.json.data : Array.isArray(models.json?.models) ? models.json.models : null;
  if (!list) return failed("AxonHub API Key 验证失败：模型列表格式无法识别。");

  const quota = await requestJSON(quotaUrl, {
    headers: { Authorization: `Bearer ${quotaToken}`, Accept: "application/json" },
    signal: context.signal,
  });
  if (!quota.ok) return failed(`用量查询 Token 验证失败：${quotaError(quota.why, quota.status)}`);
  const parsed = parseQuota(quota.json);
  if (parsed.error) return failed(`用量查询 Token 验证失败：${parsed.error}`);

  return {
    type: "success",
    key: apiKey,
    metadata: { endpoint, quotaBase, quotaToken },
  };
}

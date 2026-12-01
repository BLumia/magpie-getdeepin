// Quota data comes from the same interface as vscode-getdeepin-quota:
//   GET {quotaBase}/api/me/quota
//   Authorization: Bearer {quotaToken}
// It returns { user, groups: [...] }, where each group has remaining daily
// and monthly percentages plus a cumulative token count. The quota token and
// quota base are separate from the AxonHub API key and API endpoint.

import { meta, normalizeEndpoint, quotaBaseFromEndpoint, quotaEndpoint } from "./config.mjs";
import { requestJSON } from "./http.mjs";

const text = (value) => (typeof value === "string" ? value.trim() : "");

function finite(value) {
  const number =
    typeof value === "number"
      ? value
      : typeof value === "string" && value.trim() !== ""
        ? Number(value)
        : Number.NaN;
  return Number.isFinite(number) ? number : null;
}

function percentUsed(remaining) {
  return Math.round(Math.max(0, 100 - remaining) * 10) / 10;
}

function formatTokens(value) {
  return new Intl.NumberFormat("zh-CN").format(Math.round(value));
}

function groupLabel(group) {
  const label = text(group?.label);
  if (label) return label;
  const key = text(group?.key);
  if (key === "domestic") return "国内模型";
  if (key === "global") return "国外模型";
  return key || "用量";
}

function userText(user) {
  const name = text(user?.display_name) || text(user?.email);
  const id = text(user?.job_id);
  if (name && id && name !== id) return `${name}（${id}）`;
  return name || id;
}

function quotaWindow(label, kind, remaining) {
  return {
    name: `${label} · ${kind}`,
    used: percentUsed(remaining),
    display: `剩余 ${remaining.toFixed(1)}%`,
  };
}

// parseQuota turns the quota service's response into Magpie usage windows.
// It accepts any number of groups, not only the two the VSCode extension
// knows, so a future group appears without a plugin update.
export function parseQuota(payload) {
  if (!payload || typeof payload !== "object" || !Array.isArray(payload.groups)) {
    return { error: "用量接口返回格式无法识别。" };
  }
  const windows = [];
  for (const group of payload.groups) {
    if (!group || typeof group !== "object") continue;
    const label = groupLabel(group);
    const daily = finite(group.remaining_daily_percent);
    if (daily !== null) windows.push(quotaWindow(label, "日额度", daily));
    const monthly = finite(group.remaining_monthly_percent);
    if (monthly !== null) windows.push(quotaWindow(label, "月额度", monthly));
    const tokens = finite(group.usage?.total_tokens);
    if (tokens !== null) {
      const amount = Math.max(0, tokens);
      windows.push({
        name: `${label} · 累计消耗`,
        amount,
        unit: "tokens",
        display: `${formatTokens(amount)} tokens`,
      });
    }
  }
  if (windows.length === 0) {
    return { error: "用量接口没有返回可展示的额度数据。" };
  }
  const user = userText(payload.user);
  return { windows, ...(user ? { user } : {}) };
}

export function quotaError(why, status) {
  switch (why) {
    case "rejected":
      return "用量查询 Token 无效或已过期，请在用量服务的 /me 页面重新生成。";
    case "timeout":
      return "用量查询超时，请稍后重试。";
    case "network":
      return "用量查询网络请求失败，请检查网络、代理或用量服务地址。";
    case "redirect":
      return "用量接口返回了重定向，可能需要登录或地址不正确，请检查地址并使用 https。";
    case "login-page":
      return "用量接口返回了登录页面，Token 可能已过期，请重新生成。";
    case "too-large":
      return "用量接口返回的数据过大。";
    case "invalid-response":
      return "用量接口返回格式无法识别。";
    case "invalid-url":
      return "无法从 API 地址推导用量接口，请重新登录 GetDeepin AI。";
    case "cancelled":
      return "用量查询已取消。";
    case "upstream":
      return `用量接口暂时不可用（HTTP ${status ?? "5xx"}）。`;
    default:
      return `用量查询失败（HTTP ${status ?? "?"}）。`;
  }
}

export async function fetchQuota(base, token, signal) {
  const endpoint = quotaEndpoint(base);
  if (!endpoint) return { ok: false, why: "invalid-url" };
  return requestJSON(endpoint, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
    signal,
  });
}

export async function usageOf(getAuth, provider, context) {
  const auth = await getAuth();
  const token = text(meta(auth, "quotaToken"));
  if (!token) {
    return { windows: [], error: "缺少用量查询 Token，请重新登录 GetDeepin AI。" };
  }
  const endpoint = normalizeEndpoint(meta(auth, "endpoint"));
  if (!endpoint) {
    return { windows: [], error: "缺少 API 地址，请重新登录 GetDeepin AI。" };
  }
  const base = quotaBaseFromEndpoint(endpoint);
  if (!base) {
    return { windows: [], error: "无法从 API 地址推导用量服务地址，请重新登录 GetDeepin AI。" };
  }
  const result = await fetchQuota(base, token, context?.signal);
  if (!result.ok) {
    // A quota token is separate from the model API key. Do not report the
    // account as signed out: an expired quota token must not stop model use.
    return { windows: [], error: quotaError(result.why, result.status) };
  }
  return parseQuota(result.json);
}

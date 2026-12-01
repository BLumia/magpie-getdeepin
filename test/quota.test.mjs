import assert from "node:assert/strict";
import test from "node:test";
import { parseQuota, usageOf, quotaError } from "../src/quota.mjs";

const sample = {
  user: { job_id: "10086", display_name: "张三", email: "zhangsan@example.com" },
  groups: [
    {
      key: "domestic",
      label: "国内模型",
      models: ["deepseek-v4.1-flash"],
      remaining_daily_percent: 96.5,
      remaining_monthly_percent: 42,
      usage: { total_tokens: 1234567, unpriced_models: [] },
    },
    {
      key: "global",
      label: "国外模型",
      models: ["gpt-5.4"],
      remaining_daily_percent: null,
      remaining_monthly_percent: 100,
      usage: { total_tokens: 0, unpriced_models: [] },
    },
  ],
};

function mockFetch(fn) {
  const original = globalThis.fetch;
  globalThis.fetch = fn;
  return () => {
    globalThis.fetch = original;
  };
}

test("parseQuota maps every group to percentage and token windows", () => {
  const parsed = parseQuota(sample);
  assert.equal(parsed.error, undefined);
  assert.equal(parsed.user, "张三（10086）");
  assert.deepEqual(
    parsed.windows.map((w) => w.name),
    [
      "国内模型 · 日额度",
      "国内模型 · 月额度",
      "国内模型 · 累计消耗",
      "国外模型 · 月额度",
      "国外模型 · 累计消耗",
    ],
  );
  assert.equal(parsed.windows[0].used, 3.5);
  assert.equal(parsed.windows[0].display, "剩余 96.5%");
  assert.equal(parsed.windows[1].used, 58);
  assert.equal(parsed.windows[2].amount, 1234567);
  assert.equal(parsed.windows[2].unit, "tokens");
  assert.match(parsed.windows[2].display, /1,234,567 tokens/);
  assert.equal(parsed.windows[3].used, 0);
});

test("parseQuota accepts numeric strings", () => {
  const parsed = parseQuota({
    groups: [
      {
        key: "domestic",
        remaining_daily_percent: "80.5",
        remaining_monthly_percent: "40",
        usage: { total_tokens: "1234" },
      },
    ],
  });
  assert.equal(parsed.error, undefined);
  assert.equal(parsed.windows[0].used, 19.5);
  assert.equal(parsed.windows[0].display, "剩余 80.5%");
  assert.equal(parsed.windows[2].amount, 1234);
});

test("parseQuota rejects responses without a usable group list", () => {
  assert.equal(parseQuota(null).error, "用量接口返回格式无法识别。");
  assert.equal(parseQuota({ groups: [] }).error, "用量接口没有返回可展示的额度数据。");
  assert.equal(parseQuota({ groups: [{ key: "domestic" }] }).error, "用量接口没有返回可展示的额度数据。");
});

test("usageOf reads the quota API with the stored quota token", async (t) => {
  let seen;
  t.after(mockFetch(async (url, init) => {
    seen = { url: String(url), authorization: init.headers.Authorization };
    return new Response(JSON.stringify(sample), { status: 200 });
  }));
  const result = await usageOf(
    async () => ({ key: "ah-model", metadata: { quotaToken: "quota-token", endpoint: "https://quota.example.com/UT114514/v1" } }),
    {},
    {},
  );
  assert.equal(result.error, undefined);
  assert.equal(seen.url, "https://quota.example.com/api/me/quota");
  assert.equal(seen.authorization, "Bearer quota-token");
});

test("usageOf reports a rejected quota token without marking the model sign-in expired", async (t) => {
  t.after(mockFetch(async () => new Response("{}", { status: 401 })));
  const result = await usageOf(
    async () => ({ key: "ah-model", metadata: { quotaToken: "bad", endpoint: "https://quota.example.com/UT114514/v1" } }),
    {},
    {},
  );
  assert.deepEqual(result.windows, []);
  assert.match(result.error, /Token 无效或已过期/);
  assert.equal(result.signIn, undefined);
});

test("usageOf reports a network failure", async (t) => {
  t.after(mockFetch(async () => {
    throw new Error("network down");
  }));
  const result = await usageOf(
    async () => ({ key: "ah-model", metadata: { quotaToken: "t", endpoint: "https://quota.example.com/UT114514/v1" } }),
    {},
    {},
  );
  assert.match(result.error, /网络请求失败/);
});

test("usageOf needs both a token and a valid base", async () => {
  let missing = await usageOf(async () => ({ key: "ah-model", metadata: {} }), {}, {});
  assert.match(missing.error, /缺少用量查询 Token/);

  missing = await usageOf(
    async () => ({ key: "ah-model", metadata: { quotaToken: "t", endpoint: "ftp://quota.example/" } }),
    {},
    {},
  );
  assert.match(missing.error, /缺少 API 地址/);
});

test("usageOf recognizes an HTML sign-in page", async (t) => {
  t.after(mockFetch(async () => new Response("<html><body>login</body></html>", { status: 200 })));
  const result = await usageOf(
    async () => ({ key: "ah-model", metadata: { quotaToken: "expired", endpoint: "https://quota.example.com/UT114514/v1" } }),
    {},
    {},
  );
  assert.match(result.error, /登录页面/);
});

test("usageOf stops when its caller cancels", async (t) => {
  const signal = AbortSignal.abort();
  t.after(mockFetch(async (url, init) => {
    assert.equal(init.signal.aborted, true);
    throw new DOMException("Aborted", "AbortError");
  }));
  const result = await usageOf(
    async () => ({ key: "ah-model", metadata: { quotaToken: "t", endpoint: "https://quota.example.com/UT114514/v1" } }),
    {},
    { signal },
  );
  assert.match(result.error, /已取消/);
});

test("quotaError names each failure", () => {
  assert.match(quotaError("rejected"), /无效或已过期/);
  assert.match(quotaError("timeout"), /超时/);
  assert.match(quotaError("redirect"), /重定向/);
  assert.match(quotaError("invalid-url"), /无法从 API 地址/);
  assert.match(quotaError("upstream", 503), /HTTP 503/);
  assert.match(quotaError("http", 404), /HTTP 404/);
});

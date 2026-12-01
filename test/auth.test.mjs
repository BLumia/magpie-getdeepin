import assert from "node:assert/strict";
import test from "node:test";
import { ACCOUNT_PROMPTS, authorizeAccount } from "../src/auth.mjs";

const quotaPayload = {
  user: { job_id: "1", display_name: "张三" },
  groups: [
    {
      key: "domestic",
      label: "国内模型",
      remaining_daily_percent: 100,
      remaining_monthly_percent: 50,
      usage: { total_tokens: 10 },
    },
  ],
};

const endpoint = "https://ai.example.com/UT114514/v1";

function mockFetch(fn) {
  const original = globalThis.fetch;
  globalThis.fetch = fn;
  return () => {
    globalThis.fetch = original;
  };
}

function promptFor(key) {
  return ACCOUNT_PROMPTS.find((p) => p.key === key);
}

function inputs(overrides = {}) {
  return {
    endpoint,
    apiKey: "ah-key",
    quotaToken: "sk-portal-quota-token",
    ...overrides,
  };
}

test("prompts require the API address and two different non-empty tokens", () => {
  assert.match(promptFor("endpoint").validate(""), /API 地址/);
  assert.equal(promptFor("endpoint").validate(endpoint), undefined);
  assert.equal(promptFor("endpoint").validate("https://ai.example.com/UT114514"), undefined);
  assert.match(promptFor("apiKey").validate(""), /API Key/);
  assert.equal(promptFor("apiKey").validate("ah-abc"), undefined);
  assert.match(promptFor("quotaToken").validate("a b"), /不能包含空格/);
  assert.equal(promptFor("quotaToken").validate("sk-portal-abc.def"), undefined);
  assert.match(promptFor("quotaToken").message, /sk-portal-/);
  assert.equal(promptFor("quotaToken").placeholder, "sk-portal-…");
});

test("authorizeAccount derives the quota URL from the API address", async (t) => {
  const seen = [];
  t.after(mockFetch(async (url) => {
    const target = String(url);
    seen.push(target);
    if (target.endsWith("/models")) {
      return new Response(JSON.stringify({ data: [{ id: "deepseek-v4.1-flash-1017" }] }), { status: 200 });
    }
    if (target.endsWith("/api/me/quota")) {
      return new Response(JSON.stringify(quotaPayload), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  }));

  const result = await authorizeAccount(inputs());
  assert.equal(result.type, "success");
  assert.equal(result.key, "ah-key");
  assert.deepEqual(result.metadata, {
    endpoint,
    quotaToken: "sk-portal-quota-token",
  });
  assert.deepEqual(seen, [
    `${endpoint}/models`,
    "https://ai.example.com/api/me/quota",
  ]);
});

test("authorizeAccount keeps a path prefix before the UT segment", async (t) => {
  const seen = [];
  t.after(mockFetch(async (url) => {
    const target = String(url);
    seen.push(target);
    if (target.endsWith("/models")) return new Response(JSON.stringify({ data: [] }), { status: 200 });
    return new Response(JSON.stringify(quotaPayload), { status: 200 });
  }));
  const result = await authorizeAccount(inputs({ endpoint: "https://gateway.example.com/foo/UT114514/v1" }));
  assert.equal(result.type, "success");
  assert.deepEqual(seen, [
    "https://gateway.example.com/foo/UT114514/v1/models",
    "https://gateway.example.com/foo/api/me/quota",
  ]);
});

test("authorizeAccount adds /v1 to an API address without it", async (t) => {
  const seen = [];
  t.after(mockFetch(async (url) => {
    const target = String(url);
    seen.push(target);
    if (target.endsWith("/models")) return new Response(JSON.stringify({ data: [] }), { status: 200 });
    return new Response(JSON.stringify(quotaPayload), { status: 200 });
  }));
  const result = await authorizeAccount(inputs({ endpoint: "https://ai.example.com/UT114514" }));
  assert.equal(result.type, "success");
  assert.equal(result.metadata.endpoint, "https://ai.example.com/UT114514/v1");
  assert.equal(seen[0], "https://ai.example.com/UT114514/v1/models");
  assert.equal(seen[1], "https://ai.example.com/api/me/quota");
});

test("authorizeAccount rejects the same value for both credentials", async () => {
  const result = await authorizeAccount(inputs({ apiKey: "same", quotaToken: "same" }));
  assert.equal(result.type, "failed");
  assert.match(result.error, /不能填写为同一个值/);
});

test("authorizeAccount rejects an invalid API address before any request", async (t) => {
  let called = false;
  t.after(mockFetch(async () => {
    called = true;
    return new Response("{}", { status: 200 });
  }));
  const result = await authorizeAccount(inputs({ endpoint: "ftp://ai.example.com/v1" }));
  assert.equal(result.type, "failed");
  assert.match(result.error, /API 地址/);
  assert.equal(called, false);
});

test("authorizeAccount stops at a rejected model key", async (t) => {
  const seen = [];
  t.after(mockFetch(async (url) => {
    seen.push(String(url));
    return new Response("{}", { status: 401 });
  }));
  const result = await authorizeAccount(inputs({ apiKey: "bad-key" }));
  assert.equal(result.type, "failed");
  assert.match(result.error, /AxonHub 拒绝了 API Key/);
  assert.equal(seen.length, 1);
});

test("authorizeAccount stops at a rejected quota token", async (t) => {
  t.after(mockFetch(async (url) => {
    if (String(url).endsWith("/models")) return new Response(JSON.stringify({ data: [] }), { status: 200 });
    return new Response("{}", { status: 403 });
  }));
  const result = await authorizeAccount(inputs({ quotaToken: "sk-portal-bad" }));
  assert.equal(result.type, "failed");
  assert.match(result.error, /用量查询 Token 验证失败/);
  assert.match(result.error, /Token 无效或已过期/);
});

test("authorizeAccount rejects a model response without a list", async (t) => {
  t.after(mockFetch(async () => new Response(JSON.stringify({ nope: true }), { status: 200 })));
  const result = await authorizeAccount(inputs());
  assert.equal(result.type, "failed");
  assert.match(result.error, /模型列表格式无法识别/);
});

test("authorizeAccount reports cancellation", async (t) => {
  t.after(mockFetch(async (url, init) => {
    assert.equal(init.signal.aborted, true);
    throw new DOMException("Aborted", "AbortError");
  }));
  const result = await authorizeAccount(inputs(), { signal: AbortSignal.abort() });
  assert.equal(result.type, "failed");
  assert.match(result.error, /登录已取消/);
});

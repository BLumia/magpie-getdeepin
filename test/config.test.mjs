import assert from "node:assert/strict";
import test from "node:test";
import GetDeepinPlugin from "../src/index.mjs";
import {
  PLACEHOLDER_ENDPOINT,
  modelsEndpoint,
  normalizeBaseUrl,
  normalizeEndpoint,
  quotaBaseFromEndpoint,
  quotaEndpoint,
  rewriteEndpoint,
} from "../src/config.mjs";

function mockFetch(fn) {
  const original = globalThis.fetch;
  globalThis.fetch = fn;
  return () => {
    globalThis.fetch = original;
  };
}

test("the config hook declares a complete provider", async () => {
  const hooks = await GetDeepinPlugin();
  const cfg = { provider: {} };
  await hooks.config(cfg);
  const provider = cfg.provider.getdeepin;
  assert.equal(provider.name, "GetDeepin AI");
  assert.equal(provider.npm, "@ai-sdk/openai-compatible");
  assert.equal(provider.api, PLACEHOLDER_ENDPOINT);
  assert.ok(provider.models["deepseek-v4.1-flash-1017"]);
});

test("the config hook keeps an existing provider entry", async () => {
  const hooks = await GetDeepinPlugin();
  const existing = { name: "Custom", npm: "x", api: "https://example.com/v1", models: {} };
  const cfg = { provider: { getdeepin: existing } };
  await hooks.config(cfg);
  assert.equal(cfg.provider.getdeepin, existing);
});

test("the provider hook serves the declared id and model list", async () => {
  const hooks = await GetDeepinPlugin();
  assert.equal(hooks.provider.id, "getdeepin");
  assert.equal(typeof hooks.provider.models, "function");
});

test("the auth hook exposes one API sign-in and usage", async () => {
  const hooks = await GetDeepinPlugin();
  assert.equal(hooks.auth.provider, "getdeepin");
  assert.equal(hooks.auth.methods.length, 1);
  assert.equal(hooks.auth.methods[0].type, "api");
  assert.equal(typeof hooks.auth.usage, "function");
  assert.equal(typeof hooks.auth.loader, "function");
});

test("the loader rewrites the config placeholder to the signed-in endpoint", async (t) => {
  const hooks = await GetDeepinPlugin();
  const loader = await hooks.auth.loader(async () => ({
    type: "api",
    key: "ah-key",
    metadata: { endpoint: "https://gateway.example.com/openai/v1" },
  }));
  let seen;
  t.after(mockFetch(async (url, init) => {
    seen = { url: String(url), authorization: init.headers.get("Authorization"), accept: init.headers.get("Accept") };
    return new Response("ok", { status: 200 });
  }));
  const response = await loader.fetch(`${PLACEHOLDER_ENDPOINT}/chat/completions`, {
    method: "POST",
    headers: { Accept: "text/event-stream" },
  });
  assert.equal(response.status, 200);
  assert.equal(seen.url, "https://gateway.example.com/openai/v1/chat/completions");
  assert.equal(seen.authorization, "Bearer ah-key");
  assert.equal(seen.accept, "text/event-stream");
});

test("the loader rewrites a Request and keeps its body and method", async (t) => {
  const hooks = await GetDeepinPlugin();
  const loader = await hooks.auth.loader(async () => ({
    type: "api",
    key: "ah-key",
    metadata: { endpoint: "https://gateway.example.com/openai/v1" },
  }));
  let seen;
  t.after(mockFetch(async (request, init) => {
    seen = {
      url: request.url,
      method: init.method ?? request.method,
      authorization: init.headers?.get("Authorization") ?? request.headers.get("Authorization"),
      body: await request.text(),
    };
    return new Response("ok", { status: 200 });
  }));
  const response = await loader.fetch(new Request(`${PLACEHOLDER_ENDPOINT}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: "m" }),
  }));
  assert.equal(response.status, 200);
  assert.equal(seen.url, "https://gateway.example.com/openai/v1/chat/completions");
  assert.equal(seen.method, "POST");
  assert.equal(seen.authorization, "Bearer ah-key");
  assert.deepEqual(JSON.parse(seen.body), { model: "m" });
});

test("the loader refuses to call the gateway without a key or endpoint", async (t) => {
  const hooks = await GetDeepinPlugin();
  t.after(mockFetch(async () => {
    throw new Error("must not be called");
  }));

  const noKey = await (await hooks.auth.loader(async () => ({ metadata: { endpoint: PLACEHOLDER_ENDPOINT } }))).fetch(
    `${PLACEHOLDER_ENDPOINT}/chat/completions`,
  );
  assert.equal(noKey.status, 400);
  assert.equal((await noKey.json()).error.code, "getdeepin_missing_api_key");

  const noEndpoint = await (await hooks.auth.loader(async () => ({ key: "ah-key" }))).fetch(
    `${PLACEHOLDER_ENDPOINT}/chat/completions`,
  );
  assert.equal(noEndpoint.status, 400);
  assert.equal((await noEndpoint.json()).error.code, "getdeepin_missing_endpoint");
});

test("URL helpers normalize addresses and build the two endpoints", () => {
  assert.equal(normalizeBaseUrl("https://quota.example.com"), "https://quota.example.com/");
  assert.equal(normalizeBaseUrl("https://quota.example.com/UT1"), "https://quota.example.com/UT1/");
  assert.equal(normalizeBaseUrl("https://u:p@quota.example.com/"), null);
  assert.equal(normalizeBaseUrl("ftp://quota.example.com/"), null);

  assert.equal(normalizeEndpoint("https://ai.example.com/UT114514/v1"), "https://ai.example.com/UT114514/v1");
  assert.equal(normalizeEndpoint("https://ai.example.com/UT114514/v1/"), "https://ai.example.com/UT114514/v1");
  assert.equal(normalizeEndpoint("https://ai.example.com/UT114514"), "https://ai.example.com/UT114514/v1");
  assert.equal(normalizeEndpoint(""), null);

  assert.equal(quotaEndpoint("https://quota.example.com/"), "https://quota.example.com/api/me/quota");
  assert.equal(quotaEndpoint("https://quota.example.com/api"), "https://quota.example.com/api/me/quota");
  assert.equal(quotaEndpoint("https://quota.example.com/api/me/quota"), "https://quota.example.com/api/me/quota");
  assert.equal(quotaEndpoint(""), null);

  assert.equal(quotaBaseFromEndpoint("https://ai.example.com/UT114514/v1"), "https://ai.example.com/");
  assert.equal(quotaBaseFromEndpoint("https://ai.example.com/foo/UT114514/v1"), "https://ai.example.com/foo/");
  assert.equal(quotaBaseFromEndpoint("https://ai.example.com/v1"), "https://ai.example.com/");
  assert.equal(quotaBaseFromEndpoint(""), null);

  assert.equal(modelsEndpoint("https://ai.example.com/UT114514/v1"), "https://ai.example.com/UT114514/v1/models");
  assert.equal(modelsEndpoint(""), null);
});

test("rewriteEndpoint moves placeholder paths and leaves the user's endpoint alone", () => {
  assert.equal(
    rewriteEndpoint(`${PLACEHOLDER_ENDPOINT}/chat/completions`, "https://gateway.example.com/openai/v1"),
    "https://gateway.example.com/openai/v1/chat/completions",
  );
  assert.equal(
    rewriteEndpoint(`${PLACEHOLDER_ENDPOINT}/chat/completions?x=1`, "https://gateway.example.com/openai/v1"),
    "https://gateway.example.com/openai/v1/chat/completions?x=1",
  );
  assert.equal(
    rewriteEndpoint("https://gateway.example.com/openai/v1/models", "https://gateway.example.com/openai/v1"),
    "https://gateway.example.com/openai/v1/models",
  );
  assert.equal(
    rewriteEndpoint(`${PLACEHOLDER_ENDPOINT}/chat/completions`, ""),
    null,
  );
});

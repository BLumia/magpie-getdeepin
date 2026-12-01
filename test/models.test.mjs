import assert from "node:assert/strict";
import test from "node:test";
import { configModels, modelsOf } from "../src/models.mjs";
import { PLACEHOLDER_ENDPOINT } from "../src/config.mjs";

const givenProvider = {
  api: PLACEHOLDER_ENDPOINT,
  models: {
    "deepseek-v4.1-flash-1017": {
      id: "deepseek-v4.1-flash-1017",
      providerID: "getdeepin",
      name: "DeepSeek V4.1 Flash 1017 (catalog)",
      api: { id: "deepseek-v4.1-flash-1017", url: PLACEHOLDER_ENDPOINT, npm: "@ai-sdk/openai-compatible" },
      limit: { context: 128000, output: 8192 },
      capabilities: { reasoning: true, toolcall: true, input: { text: true }, output: { text: true } },
    },
  },
};

const endpoint = "https://ai.example.com/UT114514/v1";

function mockFetch(fn) {
  const original = globalThis.fetch;
  globalThis.fetch = fn;
  return () => {
    globalThis.fetch = original;
  };
}

function authWithEndpoint(value = endpoint) {
  return { key: "ah-key", metadata: { endpoint: value } };
}

test("configModels declares the fallback in Magpie's config shape", () => {
  const models = configModels();
  const model = models["deepseek-v4.1-flash-1017"];
  assert.equal(model.name, "DeepSeek V4.1 Flash 1017");
  assert.equal(model.provider.npm, "@ai-sdk/openai-compatible");
  assert.equal(model.provider.api, PLACEHOLDER_ENDPOINT);
  assert.deepEqual(models["flux-2-pro"].modalities, { output: ["image"] });
});

test("modelsOf keeps catalog metadata while taking the live model list", async (t) => {
  let seen;
  t.after(mockFetch(async (url, init) => {
    seen = { url: String(url), authorization: init.headers.Authorization };
    return new Response(
      JSON.stringify({
        data: [
          { id: "deepseek-v4.1-flash-1017", object: "model" },
          { id: "brand-new-model", object: "model" },
        ],
      }),
      { status: 200 },
    );
  }));

  const models = await modelsOf(givenProvider, { auth: authWithEndpoint() });
  assert.equal(seen.url, `${endpoint}/models`);
  assert.equal(seen.authorization, "Bearer ah-key");

  const known = models["deepseek-v4.1-flash-1017"];
  assert.equal(known.name, "DeepSeek V4.1 Flash 1017 (catalog)");
  assert.deepEqual(known.limit, { context: 128000, output: 8192 });
  assert.equal(known.capabilities.reasoning, true);

  const added = models["brand-new-model"];
  assert.equal(added.name, "brand-new-model");
  assert.deepEqual(added.api, {
    id: "brand-new-model",
    url: endpoint,
    npm: "@ai-sdk/openai-compatible",
  });
});

test("modelsOf uses the account's endpoint, not the config placeholder", async (t) => {
  let seen;
  t.after(mockFetch(async (url) => {
    seen = String(url);
    return new Response(JSON.stringify({ data: [{ id: "m" }] }), { status: 200 });
  }));
  const models = await modelsOf(
    { api: PLACEHOLDER_ENDPOINT, models: {} },
    { auth: authWithEndpoint("https://gateway.example.com/openai/v1") },
  );
  assert.equal(seen, "https://gateway.example.com/openai/v1/models");
  assert.equal(models.m.api.url, "https://gateway.example.com/openai/v1");
});

test("modelsOf keeps the previous list when the live list cannot be read", async (t) => {
  t.after(mockFetch(async () => new Response("{}", { status: 401 })));
  const models = await modelsOf(givenProvider, { auth: authWithEndpoint() });
  assert.equal(models, givenProvider.models);
});

test("modelsOf does not ask the gateway without a key or endpoint", async (t) => {
  let called = false;
  t.after(mockFetch(async () => {
    called = true;
    return new Response("{}", { status: 200 });
  }));
  assert.equal(await modelsOf(givenProvider, { auth: {} }), givenProvider.models);
  assert.equal(
    await modelsOf(givenProvider, { auth: { key: "ah-key", metadata: {} } }),
    givenProvider.models,
  );
  assert.equal(called, false);
});

test("modelsOf marks a known image model", async (t) => {
  t.after(mockFetch(async () => new Response(JSON.stringify({ data: [{ id: "flux-2-pro" }] }), { status: 200 })));
  const models = await modelsOf({ api: PLACEHOLDER_ENDPOINT, models: {} }, { auth: authWithEndpoint() });
  assert.deepEqual(models["flux-2-pro"].capabilities, { output: { image: true } });
});

test("modelsOf accepts the models envelope and appends /v1 when omitted", async (t) => {
  let seen;
  t.after(mockFetch(async (url) => {
    seen = String(url);
    return new Response(JSON.stringify({ models: [{ id: "m" }] }), { status: 200 });
  }));
  await modelsOf(
    { api: PLACEHOLDER_ENDPOINT, models: {} },
    { auth: authWithEndpoint("https://ai.example.com/UT114514") },
  );
  assert.equal(seen, "https://ai.example.com/UT114514/v1/models");
});

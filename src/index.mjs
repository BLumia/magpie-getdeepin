// GetDeepin AI for Magpie.
//
// The provider is an OpenAI-compatible AxonHub gateway whose address the user
// enters at sign-in. Usage is read from the separate quota service used by
// vscode-getdeepin-quota, which also has a user-entered address and token.

import { NPM, PLACEHOLDER_ENDPOINT, PROVIDER, PROVIDER_NAME, meta, normalizeEndpoint, rewriteEndpoint } from "./config.mjs";
import { ACCOUNT_PROMPTS, authorizeAccount } from "./auth.mjs";
import { configModels, modelsOf } from "./models.mjs";
import { usageOf } from "./quota.mjs";

function jsonError(code, message) {
  return new Response(JSON.stringify({ error: { type: "invalid_request_error", code, message } }), {
    status: 400,
    headers: { "content-type": "application/json" },
  });
}

function missingKey() {
  return jsonError("getdeepin_missing_api_key", "尚未配置 AxonHub API Key，请重新登录 GetDeepin AI。");
}

function missingEndpoint() {
  return jsonError("getdeepin_missing_endpoint", "尚未配置 API 地址，请重新登录 GetDeepin AI。");
}

export const GetDeepinPlugin = async () => ({
  config: async (cfg) => {
    cfg.provider ??= {};
    cfg.provider[PROVIDER] ??= {
      name: PROVIDER_NAME,
      npm: NPM,
      api: PLACEHOLDER_ENDPOINT,
      models: configModels(),
    };
  },

  auth: {
    provider: PROVIDER,
    methods: [
      {
        type: "api",
        label: PROVIDER_NAME,
        prompts: ACCOUNT_PROMPTS,
        authorize: authorizeAccount,
      },
    ],
    async loader(getAuth) {
      const auth = (await getAuth()) ?? {};
      const key = typeof auth.key === "string" ? auth.key.trim() : "";
      const endpoint = normalizeEndpoint(meta(auth, "endpoint"));
      return {
        apiKey: key,
        async fetch(input, init = {}) {
          if (!key) return missingKey();
          if (!endpoint) return missingEndpoint();
          const target = rewriteEndpoint(input, endpoint);
          if (!target) return missingEndpoint();
          const headers = new Headers(init.headers ?? (input instanceof Request ? input.headers : undefined));
          headers.set("Authorization", `Bearer ${key}`);
          const request = input instanceof Request ? new Request(target, input) : target;
          return fetch(request, { ...init, headers });
        },
      };
    },
    usage: usageOf,
  },

  provider: {
    id: PROVIDER,
    models: modelsOf,
  },
});

export default GetDeepinPlugin;

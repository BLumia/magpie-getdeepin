// Constants and small helpers shared by the plugin's hooks. Nothing here
// touches the network, and nothing here reads credentials or endpoints from
// the environment: every credential and both service addresses come from
// Magpie's sign-in store.

export const PROVIDER = "getdeepin";
export const PROVIDER_NAME = "GetDeepin AI";

// Magpie needs a config-time API base for a plugin provider. The real
// endpoint is required at sign-in and kept in the account metadata; the
// loader rewrites requests from this placeholder to that endpoint. The host
// is an example domain, never a vendor.
export const PLACEHOLDER_ENDPOINT = "https://ai.example.com/UT114514/v1";

export const NPM = "@ai-sdk/openai-compatible";

// The models listed when this plugin was written. They are only the fallback
// shown before sign-in and when /models cannot be reached; the live list wins.
export const KNOWN_MODELS = [
  { id: "deepseek-v4.1-flash-1017", name: "DeepSeek V4.1 Flash 1017" },
  { id: "deepseek-v4-flash-0731", name: "DeepSeek V4 Flash 0731" },
  { id: "deepseek-v4-pro-0813", name: "DeepSeek V4 Pro 0813" },
  { id: "deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash" },
  { id: "MiniMax-M3", name: "MiniMax M3" },
  { id: "kimi-k2.7-code", name: "Kimi K2.7 Code" },
  { id: "glm-5.2", name: "GLM-5.2" },
  { id: "glm-5.3-flash", name: "GLM-5.3 Flash" },
  { id: "gemini-3.1-pro-preview", name: "Gemini 3.1 Pro Preview" },
  { id: "gpt-5.4", name: "GPT-5.4" },
  { id: "flux-2-pro", name: "FLUX.2 Pro", image: true },
];

const KNOWN_BY_ID = new Map(KNOWN_MODELS.map((model) => [model.id, model]));

export function displayName(id) {
  return KNOWN_BY_ID.get(id)?.name ?? id;
}

export function isImageModel(id) {
  return KNOWN_BY_ID.get(id)?.image === true;
}

export function trimSlash(value) {
  return String(value ?? "").replace(/\/+$/, "");
}

export function meta(auth, name) {
  const flat = auth?.[name];
  if (flat !== undefined && flat !== null && String(flat).trim() !== "") return flat;
  return auth?.metadata?.[name];
}

// normalizeBaseUrl returns a canonical site root ending in "/", or null when
// the value is not a plain http(s) URL. Credentials, query strings and
// fragments are rejected so a mistyped URL cannot move a token elsewhere.
export function normalizeBaseUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password || url.search || url.hash) return null;
  url.pathname = `${trimSlash(url.pathname)}/`;
  return url.toString();
}

// normalizeEndpoint accepts the OpenAI-compatible API root. A path that does
// not already end in /v1 gets one, so both .../UT114514 and .../UT114514/v1
// work. The returned value has no trailing slash.
export function normalizeEndpoint(value) {
  const base = normalizeBaseUrl(value);
  if (!base) return null;
  const url = new URL(base);
  const path = trimSlash(url.pathname);
  url.pathname = /\/v1$/i.test(path) ? path : `${path}/v1`;
  return url.toString().replace(/\/+$/, "");
}

// quotaEndpoint accepts the site root the VSCode extension used, an /api
// root, or the full /api/me/quota endpoint, so a copied address still works.
export function quotaEndpoint(base) {
  const normalized = normalizeBaseUrl(base);
  if (!normalized) return null;
  const url = new URL(normalized);
  const path = trimSlash(url.pathname);
  if (/\/api\/me\/quota$/i.test(path)) {
    url.pathname = path;
    return url.toString();
  }
  if (/\/api$/i.test(path)) {
    url.pathname = `${path}/me/quota`;
    return url.toString();
  }
  url.pathname = `${path}/api/me/quota`;
  return url.toString();
}

export function modelsEndpoint(base) {
  const endpoint = normalizeEndpoint(base);
  return endpoint ? `${endpoint}/models` : null;
}

// The quota service sits beside the LLM gateway: take the API root, drop the
// trailing /UT<digits>/v1 (or a bare /v1), and keep any path before it.
// Example: https://ai.example.com/UT114514/v1 -> https://ai.example.com/
export function quotaBaseFromEndpoint(endpoint) {
  const normalized = normalizeEndpoint(endpoint);
  if (!normalized) return null;
  const url = new URL(normalized);
  let path = url.pathname;
  path = path.replace(/\/UT\d+\/v1$/i, "");
  path = path.replace(/\/v1$/i, "");
  url.pathname = `${path}/`;
  return url.toString();
}

// rewriteEndpoint moves a request Magpie built on the placeholder to the
// endpoint the user gave at sign-in, keeping the path after the API root and
// the query string. Requests already on the user's endpoint stay there.
export function rewriteEndpoint(input, endpoint) {
  const target = normalizeEndpoint(endpoint);
  if (!target) return null;
  const from = new URL(PLACEHOLDER_ENDPOINT);
  const to = new URL(target);
  const url = new URL(input instanceof Request ? input.url : String(input));
  let path = url.pathname;
  if (path === from.pathname || path.startsWith(`${from.pathname}/`)) {
    path = `${to.pathname}${path.slice(from.pathname.length)}`;
  } else {
    const at = path.indexOf("/v1/");
    path = `${to.pathname}${at >= 0 ? path.slice(at + 3) : ""}`;
  }
  url.protocol = to.protocol;
  url.host = to.host;
  url.pathname = path;
  return url.toString();
}

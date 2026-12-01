// Model discovery. The gateway is OpenAI-compatible: GET {endpoint}/models
// with the AxonHub API key. The endpoint comes from the account's sign-in,
// never from a built-in vendor constant. The live list is authoritative, but
// every model it returns is merged over what Magpie already knows (models.dev
// or the fallback declared by the config hook), so names, limits and
// capabilities are not lost just because this plugin fetched the list.

import { KNOWN_MODELS, NPM, PLACEHOLDER_ENDPOINT, displayName, isImageModel, meta, modelsEndpoint, normalizeEndpoint, trimSlash } from "./config.mjs";
import { requestJSON } from "./http.mjs";

// configModels is the shape Magpie's config hook takes: an OpenCode provider
// entry, not the provider.models hook's shape.
export function configModels() {
  const out = {};
  for (const model of KNOWN_MODELS) {
    out[model.id] = {
      name: model.name,
      provider: { npm: NPM, api: PLACEHOLDER_ENDPOINT },
      ...(model.image ? { modalities: { output: ["image"] } } : {}),
    };
  }
  return out;
}

function liveList(json) {
  if (Array.isArray(json?.data)) return json.data;
  if (Array.isArray(json?.models)) return json.models;
  return null;
}

function modelId(item) {
  if (typeof item === "string") return item.trim();
  if (item && typeof item.id === "string") return item.id.trim();
  return "";
}

// modelsOf is the provider.models hook. Returning the given object unchanged
// is Magpie's signal that the vendor list was not obtained, so the previous
// list is kept instead of being replaced by an empty one.
export async function modelsOf(provider, context = {}) {
  const given = provider?.models && typeof provider.models === "object" ? provider.models : {};
  const key = typeof context.auth?.key === "string" ? context.auth.key.trim() : "";
  const endpoint = normalizeEndpoint(meta(context.auth, "endpoint"));
  if (!key || !endpoint) return given;

  const result = await requestJSON(modelsEndpoint(endpoint), {
    headers: {
      Authorization: `Bearer ${key}`,
      Accept: "application/json",
    },
    signal: context.signal,
  });
  const items = result.ok ? liveList(result.json) : null;
  if (!items) return given;

  const base = trimSlash(endpoint);
  const out = {};
  for (const item of items) {
    const id = modelId(item);
    if (!id) continue;
    const was = given[id] ?? {};
    const capabilities = was.capabilities ?? (isImageModel(id) ? { output: { image: true } } : undefined);
    out[id] = {
      ...was,
      id,
      name: was.name ?? displayName(id),
      api: { ...(was.api ?? {}), id, url: base, npm: was.api?.npm ?? NPM },
      ...(capabilities ? { capabilities } : {}),
    };
  }
  return Object.keys(out).length > 0 ? out : given;
}

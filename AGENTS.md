# AGENTS.md

## Project overview

- `magpie-getdeepin` is a Magpie provider plugin for an OpenAI-compatible AxonHub gateway and the separate GetDeepin AI quota service.
- The runtime is ESM JavaScript on Node.js 20+ / Bun. There is no build step and no runtime dependency.
- The API address is required at sign-in and stored in the account metadata. The project contains no vendor host: the config hook's `PLACEHOLDER_ENDPOINT` is only Magpie's config-time API base, and the loader rewrites requests to the user's endpoint.
- The quota service base is derived from the API address: drop a trailing `/UT<digits>/v1` (or a bare `/v1`), keeping any path before it. Usage then comes from `{derivedBase}/api/me/quota`, the same interface `vscode-getdeepin-quota` uses. There is no separate quota-base prompt and no default.
- The AxonHub API key and the quota token are different credentials. Never merge, infer, or substitute one for the other.
- The provider id is `getdeepin`, declared by `PROVIDER` in `src/config.mjs`. Magpie's plugin API has no per-user provider id field; Magpie appends `-plugin` only when the declared id is already taken by a preset, a built-in subscription or a custom provider.

## Repository map

| Path | Responsibility |
| --- | --- |
| `src/index.mjs` | Magpie plugin entry: config, auth, loader, provider, usage |
| `src/config.mjs` | Constants, fallback models, URL normalization, request rewrite |
| `src/http.mjs` | Bounded JSON GET with timeout and cancellation |
| `src/auth.mjs` | Sign-in prompts, validation, credential checks |
| `src/models.mjs` | Config fallback models and live `/models` discovery |
| `src/quota.mjs` | Quota response parsing and Magpie usage windows |
| `test/` | Node built-in tests; no network |

## Commands

```bash
npm test
npm run check
npm pack --dry-run
```

## Invariants

- Never hardcode a real vendor host or account domain. Examples use `example.com`; the API example is `https://ai.example.com/UT114514/v1`.
- The endpoint is required at sign-in. Do not add a default endpoint.
- The quota base is derived from the endpoint. Do not add a separate quota-base prompt or default.
- The config hook's `PLACEHOLDER_ENDPOINT` is only Magpie's config-time API base. The loader must rewrite requests from it to the account's `endpoint`; the models hook must list from that same endpoint.
- The quota token is used only for the quota service; the AxonHub key is used only for `/models` and model calls. Do not send one to the other service.
- A quota failure must not set `signIn: "expired"` and must not stop model requests. They are independent credentials.
- Never log, echo, or store credentials in fixtures. Tests use synthetic values and replace `globalThis.fetch`.
- Keep requests bounded: 20 second timeout, 256 KiB response limit, no redirect following.
- Accept only `http(s)` addresses, and reject credentials, query strings and fragments in the URL.
- The live `/models` list is authoritative, but merge each model over the metadata Magpie already knows. Returning the given list unchanged tells Magpie the live list was not obtained.
- The config hook declares fallback models in Magpie's OpenCode config shape (`provider: { npm, api }`); the provider.models hook returns the internal shape (`api: { id, url, npm }`, `capabilities`). Do not mix them up.
- The loader must preserve the incoming `Accept` header so streaming requests stay streaming.
- Changing the provider id means changing `PROVIDER` in `src/config.mjs`.

## Testing

- New behavior needs a test in `test/`. Use `node:test` and `assert/strict`.
- Restore `globalThis.fetch` in every test that replaces it.
- Run the focused test first, then `npm test` and `npm run check`.
- A test that only loads the module does not prove the live vendor works. Report live checks separately.

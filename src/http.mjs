// A small bounded JSON client. Every request made by this plugin is a
// single GET that either finishes, is stopped by its caller, or times out.
// Response bodies are capped before parsing, and errors never carry the
// response text, which can contain account or credential details.

export const TIMEOUT_MS = 20_000;
export const BODY_LIMIT = 256 * 1024;

function linkedSignal(signal, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    timedOut: () => timedOut,
    cancel: () => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
    },
  };
}

async function readLimited(response, limit) {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

function whyForStatus(status) {
  if (status === 401 || status === 403) return "rejected";
  if (status >= 500) return "upstream";
  if (status >= 300 && status < 400) return "redirect";
  return "http";
}

// requestJSON returns { ok, status, json, why }. on !ok, why is one of
// cancelled, timeout, network, redirect, login-page, too-large,
// invalid-response, rejected, upstream, http.
export async function requestJSON(url, { headers = {}, signal, timeout = TIMEOUT_MS, limit = BODY_LIMIT } = {}) {
  const link = linkedSignal(signal, timeout);
  try {
    const response = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json", ...headers },
      redirect: "manual",
      signal: link.signal,
    });
    if (response.status >= 300 && response.status < 400) {
      return { ok: false, status: response.status, why: "redirect" };
    }
    const text = await readLimited(response, limit);
    if (text === null) return { ok: false, status: response.status, why: "too-large" };
    let json;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      // A gateway behind a sign-in page often answers 200 with HTML.
      return {
        ok: false,
        status: response.status,
        why: /^\s*</.test(text) ? "login-page" : "invalid-response",
      };
    }
    if (!response.ok) return { ok: false, status: response.status, why: whyForStatus(response.status), json };
    return { ok: true, status: response.status, json };
  } catch {
    if (link.timedOut()) return { ok: false, why: "timeout" };
    if (signal?.aborted) return { ok: false, why: "cancelled" };
    return { ok: false, why: "network" };
  } finally {
    link.cancel();
  }
}

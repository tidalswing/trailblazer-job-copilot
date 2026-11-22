// Fake fetch: exact URL (query string ignored unless given) -> JSON object or HTML string.
export function fakeFetch(routes) {
  const calls = [];
  const fn = async (url) => {
    calls.push(String(url));
    const u = String(url);
    const body = routes[u] ?? routes[u.split("?")[0]];
    if (body === undefined) return { ok: false, status: 404, json: async () => ({}), text: async () => "" };
    return { ok: true, status: 200, json: async () => body, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) };
  };
  fn.calls = calls;
  return fn;
}

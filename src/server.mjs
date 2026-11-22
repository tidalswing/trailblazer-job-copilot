// Live command center on http://127.0.0.1:<port>, this machine only.
// Every POST needs the per-launch token embedded in the page, a request from any other Origin
// is refused, and the Host header must be the loopback address, so no website can drive it
// (including through DNS rebinding). Long actions run as background tasks in this process.
import { randomBytes } from "node:crypto";
import http from "node:http";
import { buildDashboard } from "./dashboard.mjs";
import { setStatus } from "./queue.mjs";
import { addFromLink, runOnce } from "./run.mjs";

export function createServer(ctx, { token = randomBytes(24).toString("hex"), fetchImpl = fetch } = {}) {
  const tasks = []; // { id, label, started, ended, error }
  let timer = null;
  const task = (label, fn) => {
    if (tasks.some((t) => !t.ended && t.label === label)) return { ok: false, why: `${label}: already running` };
    const t = { id: tasks.length + 1, label, started: new Date().toISOString(), ended: null, error: null };
    tasks.push(t);
    Promise.resolve().then(fn).catch((e) => { t.error = String(e.message).slice(0, 200); }).finally(() => { t.ended = new Date().toISOString(); });
    return { ok: true, task: t };
  };
  const search = () => task("Run the search", () => runOnce(ctx, { fetchImpl }));

  const ACTIONS = {
    run: search,
    applied: ({ id }) => {
      const r = setStatus(ctx.store, id, "applied", { allowed: ["queued", "held"] });
      if (r.ok) ctx.store.log(`Marked applied: ${r.job.title} at ${r.job.company}`);
      return r.ok ? { ok: true } : r;
    },
    skip: ({ id }) => {
      const r = setStatus(ctx.store, id, "skipped", { allowed: ["queued", "held", "scored", "discovered"], reason: "skipped by you" });
      if (r.ok) ctx.store.log(`Skipped: ${r.job.title} at ${r.job.company}`);
      return r.ok ? { ok: true } : r;
    },
    pause: ({ on }) => ({ ok: true, ...ctx.store.setPaused(Boolean(on)) }),
    auto: ({ on }) => {
      clearInterval(timer); timer = null;
      if (on) { timer = setInterval(search, (ctx.cfg.auto_run_minutes ?? 60) * 60000); timer.unref(); }
      ctx.store.log(`Scheduled search ${on ? "on" : "off"}`);
      return { ok: true };
    },
    link: ({ url }) => addFromLink(ctx, url, { fetchImpl })
  };

  const send = (res, code, type, body) => {
    res.writeHead(code, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer" });
    res.end(body);
  };
  const json = (res, code, v) => send(res, code, "application/json", JSON.stringify(v));

  const server = http.createServer(async (req, res) => {
    try {
      const port = server.address().port;
      const self = `127.0.0.1:${port}`;
      if (req.headers.host !== self && req.headers.host !== `localhost:${port}`) return json(res, 403, { ok: false, why: "wrong host" });
      const u = new URL(req.url, `http://${self}`);
      if (req.method === "GET" && u.pathname === "/") return send(res, 200, "text/html; charset=utf-8", buildDashboard(ctx, { token, port, auto: Boolean(timer) }));
      if (req.method === "GET" && u.pathname === "/api/tasks") return json(res, 200, tasks.slice(-8).reverse());
      if (req.method === "POST" && u.pathname.startsWith("/api/")) {
        const origin = req.headers.origin;
        if (req.headers["x-token"] !== token || (origin && origin !== `http://${self}` && origin !== `http://localhost:${port}`)) return json(res, 403, { ok: false, why: "forbidden" });
        const act = ACTIONS[u.pathname.slice(5)];
        if (!act) return json(res, 404, { ok: false, why: "unknown action" });
        let body = "";
        for await (const c of req) { body += c; if (body.length > 10000) return json(res, 413, { ok: false, why: "body too large" }); }
        return json(res, 200, await act(JSON.parse(body || "{}")));
      }
      send(res, 404, "text/plain", "not found");
    } catch (e) { json(res, 500, { ok: false, why: String(e.message).slice(0, 300) }); }
  });
  server.on("close", () => clearInterval(timer));
  return { server, token };
}

export function startServer(ctx, port = 8762) {
  const { server } = createServer(ctx);
  return new Promise((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

#!/usr/bin/env node
// trailblazer-job-copilot CLI. Finds and ranks roles; you apply on the employer's site yourself.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { buildDashboard } from "../src/dashboard.mjs";
import { checkDraft } from "../src/grounding.mjs";
import { readJson, setStatus } from "../src/queue.mjs";
import { addFromLink, loadContext, runOnce } from "../src/run.mjs";
import { startServer } from "../src/server.mjs";

const HELP = `usage: copilot <command> [--config file] [--data dir]

  run                 read watchlist boards, filter, score, verify, apply limits, queue
  list [status]       show jobs (default: queued); statuses: queued held applied skipped scored filtered
  add <url>           add a posting from a Greenhouse, Lever or Ashby link
  applied <id>        mark a role applied, after you applied on the employer's site
  track --company c --title t [--url u]
                      record an application made somewhere this tool does not read, so limits count it
  skip <id>           drop a role from the queue
  pause | resume      stop or restart discovery and queueing
  dashboard [--out f] write the command center as one HTML file
  serve [--port n]    live command center on http://127.0.0.1 (default port 8762)
  check <draft.json> [--company name]
                      grounding check for a tailored resume or cover letter`;

const { values: opt, positionals: [cmd, arg] } = parseArgs({
  allowPositionals: true,
  options: { config: { type: "string" }, data: { type: "string" }, out: { type: "string" }, port: { type: "string" }, company: { type: "string" }, title: { type: "string" }, url: { type: "string" }, help: { type: "boolean", short: "h" } }
});
if (!cmd || opt.help) { console.log(HELP); process.exit(cmd ? 0 : 1); }

const ctx = loadContext(opt);
const done = (r) => { console.log(r.ok ? "ok" : `not done: ${r.why}`); process.exit(r.ok ? 0 : 1); };
const show = (status) => {
  for (const j of ctx.store.jobs().filter((x) => x.status === status).sort((a, b) => (b.score ?? 0) - (a.score ?? 0)))
    console.log(`${String(j.score ?? "-").padStart(3)}  ${j.id}  ${j.company}: ${j.title}\n     ${j.apply_url}${j.reason ? `\n     ${j.reason}` : ""}`);
};

switch (cmd) {
  case "run":
    await runOnce(ctx, { log: (m) => console.log(m) });
    show("queued");
    break;
  case "list":
    show(arg ?? "queued");
    break;
  case "add": {
    const r = await addFromLink(ctx, arg);
    console.log(r.ok ? `${r.existing ? "already tracked" : "added"}: ${r.company}: ${r.title} (${r.status}${r.reason ? `, ${r.reason}` : ""})` : `not added: ${r.why}`);
    process.exit(r.ok ? 0 : 1);
  }
  case "applied": {
    const r = setStatus(ctx.store, arg, "applied", { allowed: ["queued", "held", "scored"] });
    if (r.ok) ctx.store.log(`Marked applied: ${r.job.title} at ${r.job.company}`);
    done(r);
    break;
  }
  case "track": {
    if (!opt.company || !opt.title) done({ ok: false, why: "track needs --company and --title" });
    const jobs = ctx.store.jobs();
    const at = new Date().toISOString();
    jobs.push({ id: `manual:${Date.now()}`, title: opt.title, company: opt.company, url: opt.url ?? "", apply_url: opt.url ?? "", source: "manual", status: "applied", discovered: at, applied: at });
    ctx.store.saveJobs(jobs);
    ctx.store.log(`Tracked an application: ${opt.title} at ${opt.company}`);
    done({ ok: true });
    break;
  }
  case "skip": {
    const r = setStatus(ctx.store, arg, "skipped", { allowed: ["queued", "held", "scored", "discovered"], reason: "skipped by you" });
    if (r.ok) ctx.store.log(`Skipped: ${r.job.title} at ${r.job.company}`);
    done(r);
    break;
  }
  case "pause":
  case "resume":
    ctx.store.setPaused(cmd === "pause");
    console.log(cmd === "pause" ? "paused" : "resumed");
    break;
  case "dashboard": {
    const out = path.resolve(opt.out ?? path.join(ctx.store.dir, "dashboard.html"));
    mkdirSync(path.dirname(out), { recursive: true });
    writeFileSync(out, buildDashboard(ctx, { port: Number(opt.port ?? 8762) }));
    console.log(out);
    break;
  }
  case "serve": {
    const s = await startServer(ctx, Number(opt.port ?? ctx.cfg.port ?? 8762));
    console.log(`Job Copilot: http://127.0.0.1:${s.address().port}/  (Ctrl+C to stop)`);
    break;
  }
  case "check": {
    const draft = arg && readJson(path.resolve(arg), null);
    if (!draft) { console.log(`no draft file: ${arg ?? "(none given)"}`); process.exit(1); }
    const problems = checkDraft(draft, ctx.profile, { company: opt.company });
    console.log(problems.length ? problems.map((p) => `- ${p}`).join("\n") : "grounded: every figure is in your facts and every bullet cites one");
    process.exit(problems.length ? 1 : 0);
  }
  default:
    console.log(HELP);
    process.exit(1);
}

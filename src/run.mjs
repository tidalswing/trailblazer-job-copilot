// One pass of the pipeline: discover -> filter -> score -> verify -> limits -> queue.
// Nothing here applies to a job. Queued roles wait for the user to apply on the employer's site.
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { addLink, boardJobs, jobRecord } from "./boards.mjs";
import { prefilter, titleMatches } from "./filters.mjs";
import { limitCheck } from "./limits.mjs";
import { now, openStore, readJson } from "./queue.mjs";
import { scoreJob, scoreWith } from "./score.mjs";
import { verifyListing } from "./verify.mjs";

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// Paths in the config resolve from the current directory (run from the repo root).
export function loadContext({ config, data } = {}) {
  const cfgPath = path.resolve(config ?? (existsSync("config.local.json") ? "config.local.json" : path.join(REPO, "config", "example.config.json")));
  const cfg = readJson(cfgPath, null);
  if (!cfg) throw new Error(`config not found: ${cfgPath}`);
  const profile = readJson(path.resolve(cfg.profile ?? "examples/profile.example.json"), null);
  if (!profile) throw new Error(`profile not found: ${cfg.profile}`);
  return { cfg, cfgPath, profile, store: openStore(path.resolve(data ?? cfg.data_dir ?? "data")) };
}

// cfg.score_hook: path to a module whose default export is async ({ posting, profile, deterministic }) => { score, why }.
async function scorer(ctx) {
  if (!ctx.cfg.score_hook) return (rec) => scoreJob(rec, ctx.profile);
  const fn = (await import(pathToFileURL(path.resolve(ctx.cfg.score_hook)).href)).default;
  return (rec) => scoreWith(rec, ctx.profile, fn);
}

async function scoreStep(ctx, rec, score) {
  if (rec.status !== "discovered") return;
  const why = prefilter(rec, ctx.cfg);
  if (why) Object.assign(rec, { status: "filtered", filtered: now(), reason: why });
  else Object.assign(rec, await score(rec), { status: "scored", scored: now() });
}

async function queueStep(ctx, jobs, rec, fetchImpl) {
  if (!["scored", "held"].includes(rec.status)) return;
  if (!rec.manual && rec.score < (ctx.cfg.min_score ?? 55)) return;
  const v = await verifyListing(ctx.cfg, rec, fetchImpl);
  rec.verified = { ok: v.ok, why: v.why, at: now() };
  const hold = v.ok ? limitCheck(ctx.cfg, jobs, rec) : `listing check: ${v.why}`;
  if (hold) Object.assign(rec, { status: "held", held: rec.held ?? now(), reason: hold });
  else Object.assign(rec, { status: "queued", queued: now(), reason: undefined });
}

export async function runOnce(ctx, { fetchImpl = fetch, log = () => {} } = {}) {
  const { cfg, store } = ctx;
  if (store.pauseState().paused) { log("paused; nothing discovered or queued (resume to continue)"); return { paused: true }; }
  const jobs = store.jobs();
  const byId = new Map(jobs.map((j) => [j.id, j]));
  let found = 0;
  for (const entry of cfg.watchlist ?? []) {
    let list;
    try { list = await boardJobs(entry, fetchImpl); } catch (e) { log(`${entry}: ${e.message}`); continue; }
    for (const j of list.filter((x) => titleMatches(x.title, cfg.keywords ?? []))) {
      if (byId.has(j.id)) { byId.get(j.id).last_seen = now(); continue; }
      const rec = jobRecord(cfg, entry, j, { source: "watchlist" });
      byId.set(j.id, rec); jobs.push(rec); found += 1;
    }
    log(`${entry}: ${list.length} postings read`);
  }
  const score = await scorer(ctx);
  const fresh = jobs.filter((j) => j.status === "discovered");
  for (const rec of fresh) await scoreStep(ctx, rec, score);
  // Best fit first, so a company's limit is spent on its strongest roles. Held roles are
  // re-checked each run: a limit window may have passed, or a listing gone.
  const pending = jobs.filter((j) => (fresh.includes(j) && j.status === "scored") || j.status === "held").sort((a, b) => b.score - a.score);
  for (const rec of pending) await queueStep(ctx, jobs, rec, fetchImpl);
  store.saveJobs(jobs);
  const count = (s) => jobs.filter((j) => j.status === s).length;
  const summary = `Run: ${found} new matching role(s); ${count("queued")} queued, ${count("held")} held`;
  store.log(summary);
  log(summary);
  return { found, queued: count("queued"), held: count("held") };
}

// A link the user pasted: same filter, verify and limit rules, but no minimum score.
export async function addFromLink(ctx, url, { fetchImpl = fetch } = {}) {
  const r = await addLink(ctx.cfg, url, fetchImpl);
  if (!r.ok) return r;
  const jobs = ctx.store.jobs();
  const old = jobs.find((j) => j.id === r.rec.id);
  if (old) return { ok: true, existing: true, id: old.id, title: old.title, company: old.company, status: old.status };
  const rec = Object.assign(r.rec, { manual: true });
  jobs.push(rec);
  await scoreStep(ctx, rec, await scorer(ctx));
  await queueStep(ctx, jobs, rec, fetchImpl);
  ctx.store.saveJobs(jobs);
  ctx.store.log(`Added from link: ${rec.title} at ${rec.company} (${rec.status})`, rec.reason ?? "");
  return { ok: true, id: rec.id, title: rec.title, company: rec.company, status: rec.status, reason: rec.reason };
}

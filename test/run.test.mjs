import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { openStore } from "../src/queue.mjs";
import { addFromLink, runOnce } from "../src/run.mjs";
import { fakeFetch } from "./helpers.mjs";

const profile = JSON.parse(readFileSync(new URL("../examples/profile.example.json", import.meta.url)));
const cfg = { watchlist: ["greenhouse:acme"], keywords: ["Salesforce"], remote: "remote_only", pay_floor: 150000, min_score: 55, default_limit: "2/30" };
const body = "&lt;p&gt;Apex, LWC, Flow, SOQL, Agentforce, Data Cloud, Service Cloud, MuleSoft, Platform Events. $170,000 - $200,000&lt;/p&gt;";
const job = (id, title, location = "Remote - United States", content = body) => ({ id, title, absolute_url: `https://job-boards.greenhouse.io/acme/jobs/${id}`, location: { name: location }, content });
const jobs = [job(1, "Senior Salesforce Architect"), job(2, "Senior Salesforce Engineer"), job(3, "Senior Salesforce Developer"),
  job(4, "Salesforce Architect", "New York (Hybrid)"), job(5, "Data Engineer")];
const routes = { "https://boards-api.greenhouse.io/v1/boards/acme/jobs": { jobs }, "https://boards-api.greenhouse.io/v1/boards/acme": { name: "Acme" } };
for (const j of jobs) routes[`https://boards-api.greenhouse.io/v1/boards/acme/jobs/${j.id}`] = { id: j.id, absolute_url: j.absolute_url };

const fresh = (c = cfg) => ({ cfg: c, profile, store: openStore(mkdtempSync(path.join(os.tmpdir(), "tjc-"))) });

test("run discovers, filters, scores, verifies and holds at the company limit", async () => {
  const ctx = fresh();
  const r = await runOnce(ctx, { fetchImpl: fakeFetch(routes) });
  const by = Object.fromEntries(ctx.store.jobs().map((j) => [j.id, j]));
  assert.equal(r.found, 4, "Data Engineer does not match the keywords");
  assert.equal(by["greenhouse:4"].status, "filtered");
  assert.equal(r.queued, 2);
  assert.equal(r.held, 1);
  assert.match(ctx.store.jobs().find((j) => j.status === "held").reason, /limit: 2 applied or queued at Acme/);
  assert.ok(by["greenhouse:1"].discovered && by["greenhouse:1"].scored && by["greenhouse:1"].queued);
  const again = await runOnce(ctx, { fetchImpl: fakeFetch(routes) });
  assert.equal(again.found, 0, "known postings are not re-added");
});

test("a posting that disappears from the board is held, not queued", async () => {
  const ctx = fresh();
  const gone = { ...routes };
  for (const j of jobs) delete gone[`https://boards-api.greenhouse.io/v1/boards/acme/jobs/${j.id}`];
  await runOnce(ctx, { fetchImpl: fakeFetch(gone) });
  assert.ok(ctx.store.jobs().filter((j) => j.status === "held").every((j) => /listing check/.test(j.reason)));
  assert.equal(ctx.store.jobs().filter((j) => j.status === "queued").length, 0);
});

test("pause stops discovery entirely", async () => {
  const ctx = fresh();
  ctx.store.setPaused(true);
  const f = fakeFetch(routes);
  assert.deepEqual(await runOnce(ctx, { fetchImpl: f }), { paused: true });
  assert.equal(f.calls.length, 0);
});

test("a pasted link goes through the same checks", async () => {
  const ctx = fresh();
  const r = await addFromLink(ctx, "https://job-boards.greenhouse.io/acme/jobs/5", { fetchImpl: fakeFetch(routes) });
  assert.equal(r.ok, true);
  assert.equal(r.status, "queued", "no minimum score for a role the user picked");
  const dup = await addFromLink(ctx, "https://job-boards.greenhouse.io/acme/jobs/5", { fetchImpl: fakeFetch(routes) });
  assert.equal(dup.existing, true);
});

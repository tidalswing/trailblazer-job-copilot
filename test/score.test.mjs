import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { family, insightStats, scoreJob, scoreWith, titleLevel } from "../src/score.mjs";

const profile = JSON.parse(readFileSync(new URL("../examples/profile.example.json", import.meta.url)));
const strong = { title: "Senior Salesforce Architect", location: "Remote", text: "Apex, LWC, Flow, SOQL, Agentforce, Data Cloud, Service Cloud, MuleSoft and Platform Events. Rollout for support agents, handle time, integrations." };
const weak = { title: "Marketing Cloud Developer", location: "Boston (on-site)", text: "AMPscript and SQL for email journeys." };

test("scoreJob is deterministic and explains itself", () => {
  const a = scoreJob(strong, profile);
  assert.deepEqual(a, scoreJob(strong, profile));
  assert.ok(a.score >= 80, `strong fit scored ${a.score}`);
  assert.equal(a.band, "strong");
  assert.match(a.why, /skills .*seniority match; remote/);
  assert.ok(a.lead_with.length > 0);
  const b = scoreJob(weak, profile);
  assert.ok(b.score < 40, `weak fit scored ${b.score}`);
  assert.deepEqual(b.missing, ["Marketing Cloud"], "Salesforce terms the profile lacks are reported");
});

test("titleLevel and family", () => {
  assert.equal(titleLevel("VP, CRM"), 5);
  assert.equal(titleLevel("Principal Architect"), 3);
  assert.equal(titleLevel("Sr. Salesforce Developer"), 2);
  assert.equal(titleLevel("Salesforce Developer"), 1);
  assert.equal(family("Agentforce Technical Architect"), "Architect");
  assert.equal(family("Salesforce Solutions Engineer"), "Pre-sales / solutions");
  assert.equal(family("Product Manager, CRM"), "Product");
});

test("scoreWith uses a valid model result and falls back otherwise", async () => {
  const m = await scoreWith(strong, profile, async ({ deterministic }) => ({ score: 42.4, why: `model read (base ${deterministic.score})` }));
  assert.equal(m.score, 42);
  assert.equal(m.scored_by, "model");
  assert.equal(m.deterministic_score, scoreJob(strong, profile).score);
  const bad = await scoreWith(strong, profile, async () => ({ score: "high" }));
  assert.equal(bad.scored_by, "deterministic");
  assert.match(bad.why, /model hook failed/);
  const thrown = await scoreWith(strong, profile, async () => { throw new Error("offline"); });
  assert.match(thrown.why, /offline/);
});

test("insightStats groups by role family", () => {
  const s = insightStats([{ title: "Salesforce Architect", company: "A", score: 80, status: "applied" }, { title: "Solution Architect", company: "B", score: 60 }, { title: "Salesforce Admin", company: "C", score: 50, missing: ["CPQ"] }, { title: "x", company: "D" }]);
  assert.equal(s.scored, 3);
  assert.deepEqual(s.families[0], { family: "Architect", n: 2, sum: 140, strong: 1, applied: 1, examples: ["Salesforce Architect (A, 80)"], avg: 70 });
  assert.deepEqual(s.gaps, [["CPQ", 1]]);
});

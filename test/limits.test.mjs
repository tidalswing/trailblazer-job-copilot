import assert from "node:assert/strict";
import { test } from "node:test";
import { companyCap, limitCheck, submittedTo } from "../src/limits.mjs";

const daysAgo = (n) => new Date(Date.now() - n * 86400000).toISOString();

test("companyCap: config wins over the posting and the default", () => {
  const cfg = { company_limits: { Salesforce: "3/365" } };
  assert.deepEqual(companyCap(cfg, "salesforce", "a maximum of 1 application within 30 days"), { max: 3, days: 365, source: "config" });
});

test("companyCap: reads limits stated in posting text", () => {
  assert.deepEqual(companyCap({}, "Acme", "You may apply to a maximum of 3 roles within 12 months."), { max: 3, days: 365, source: "stated in the posting" });
  assert.deepEqual(companyCap({}, "Acme", "Please submit no more than two applications in any 6 months."), { max: 2, days: 183, source: "stated in the posting" });
  assert.deepEqual(companyCap({}, "Acme", "Apply to up to 5 positions per year."), { max: 5, days: 365, source: "stated in the posting" });
  assert.deepEqual(companyCap({}, "Acme", "at most one application every 2 weeks"), { max: 1, days: 14, source: "stated in the posting" });
});

test("companyCap: default is 3 per 30 days, or config default_limit", () => {
  assert.deepEqual(companyCap({}, "Acme", "We hire up to 40 engineers."), { max: 3, days: 30, source: "default" });
  assert.deepEqual(companyCap({ default_limit: "2/60" }, "Acme"), { max: 2, days: 60, source: "default" });
});

test("submittedTo counts applied roles inside the window only", () => {
  const jobs = [
    { company: "Acme", status: "applied", applied: daysAgo(5) },
    { company: "ACME", status: "applied", applied: daysAgo(29) },
    { company: "Acme", status: "applied", applied: daysAgo(31) },
    { company: "Acme", status: "queued", queued: daysAgo(1) },
    { company: "Other", status: "applied", applied: daysAgo(1) }
  ];
  assert.equal(submittedTo(jobs, "acme", 30), 2);
  assert.equal(submittedTo(jobs, "acme", 365), 3);
  assert.equal(submittedTo(jobs, "acme", 30, ["applied", "queued"]), 3);
});

test("limitCheck holds a role once applied + queued reach the cap", () => {
  const jobs = [{ id: "a", company: "Acme", status: "applied", applied: daysAgo(2) }, { id: "b", company: "Acme", status: "queued", queued: daysAgo(1) }];
  assert.equal(limitCheck({ default_limit: "3/30" }, jobs, { id: "c", company: "Acme", text: "" }), null);
  assert.match(limitCheck({ default_limit: "2/30" }, jobs, { id: "c", company: "Acme", text: "" }), /limit: 2 applied or queued at Acme in 30 days \(max 2, default\)/);
  assert.match(limitCheck({}, jobs, { id: "c", company: "Acme", text: "a maximum of 2 roles within 6 months" }), /stated in the posting/);
});

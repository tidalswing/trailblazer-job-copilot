import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyListing } from "../src/verify.mjs";
import { fakeFetch } from "./helpers.mjs";

const cfg = { watchlist: ["greenhouse:acme", "lever:acme", "ashby:acme"] };
const gh = {
  "https://boards-api.greenhouse.io/v1/boards/acme/jobs/123": { id: 123, absolute_url: "https://careers.acme.example/jobs?gh_jid=123" },
  "https://boards-api.greenhouse.io/v1/boards/acme": { name: "Acme Cloud" }
};
const rec = (o) => ({ id: "greenhouse:123", company: "Acme Cloud", board: "greenhouse:acme", apply_url: "https://job-boards.greenhouse.io/acme/jobs/123", ...o });

test("verifies a live posting with an ATS apply URL", async () => {
  const r = await verifyListing(cfg, rec({}), fakeFetch(gh));
  assert.equal(r.ok, true);
  assert.match(r.why, /live on greenhouse:acme \(Acme Cloud\)/);
});

test("accepts the employer's own published host", async () => {
  assert.equal((await verifyListing(cfg, rec({ apply_url: "https://careers.acme.example/jobs?gh_jid=123" }), fakeFetch(gh))).ok, true);
});

test("rejects http, foreign hosts, closed postings and name mismatches", async () => {
  assert.match((await verifyListing(cfg, rec({ apply_url: "http://job-boards.greenhouse.io/acme/jobs/123" }), fakeFetch(gh))).why, /not https/);
  const foreign = await verifyListing(cfg, rec({ apply_url: "https://jobs-aggregator.example/acme-123" }), fakeFetch({ ...gh, "https://jobs-aggregator.example/acme-123": "<html>Apply now</html>" }));
  assert.equal(foreign.ok, false);
  assert.match(foreign.why, /neither the ATS nor the employer's published host/);
  assert.match((await verifyListing(cfg, rec({ id: "greenhouse:999" }), fakeFetch(gh))).why, /not live/);
  const other = await verifyListing(cfg, rec({ company: "Globex" }), fakeFetch(gh));
  assert.equal(other.ok, false);
  assert.match(other.why, /does not name Globex/);
});

test("accepts a careers page only when it embeds this exact job from the board", async () => {
  const page = "https://www.acme.example/careers/salesforce-architect";
  const embed = `<script src="https://boards.greenhouse.io/embed/job_board/js?for=acme"></script><div id="grnhse_app" data-job="123"></div><iframe src="https://boards.greenhouse.io/embed/job_app?for=acme&token=123"></iframe>`;
  assert.equal((await verifyListing(cfg, rec({ apply_url: page }), fakeFetch({ ...gh, [page]: embed }))).ok, true);
  const wrongJob = embed.replaceAll("123", "777");
  assert.equal((await verifyListing(cfg, rec({ apply_url: page }), fakeFetch({ ...gh, [page]: wrongJob }))).ok, false);
  const wrongBoard = embed.replaceAll("for=acme", "for=globex");
  assert.equal((await verifyListing(cfg, rec({ apply_url: page }), fakeFetch({ ...gh, [page]: wrongBoard }))).ok, false);
});

test("lever and ashby postings verify against their boards", async () => {
  const f = fakeFetch({
    "https://api.lever.co/v0/postings/acme/abc": { id: "abc", hostedUrl: "https://jobs.lever.co/acme/abc" },
    "https://api.ashbyhq.com/posting-api/job-board/acme": { jobs: [{ id: "x1", jobUrl: "https://jobs.ashbyhq.com/acme/x1" }] }
  });
  assert.equal((await verifyListing(cfg, { id: "lever:abc", company: "Acme", apply_url: "https://jobs.lever.co/acme/abc" }, f)).ok, true);
  assert.equal((await verifyListing(cfg, { id: "ashby:x1", company: "Acme", apply_url: "https://jobs.ashbyhq.com/acme/x1" }, f)).ok, true);
  assert.equal((await verifyListing(cfg, { id: "ashby:nope", company: "Acme", apply_url: "https://jobs.ashbyhq.com/acme/nope" }, f)).ok, false);
});

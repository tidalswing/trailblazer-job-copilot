import assert from "node:assert/strict";
import { test } from "node:test";
import { addLink, boardJobs, htmlToText, parseLink } from "../src/boards.mjs";
import { fakeFetch } from "./helpers.mjs";

const ghBoard = { jobs: [{ id: 123, title: "Salesforce Architect", absolute_url: "https://job-boards.greenhouse.io/acme/jobs/123", location: { name: "Remote" }, content: "&lt;p&gt;Apex &amp;amp; LWC&lt;/p&gt;" }] };
const routes = {
  "https://boards-api.greenhouse.io/v1/boards/acme/jobs": ghBoard,
  "https://api.lever.co/v0/postings/fabrikam": [{ id: "lv1", text: "CRM Lead", hostedUrl: "https://jobs.lever.co/fabrikam/lv1", categories: { location: "Remote" }, descriptionPlain: "Flow" }],
  "https://api.ashbyhq.com/posting-api/job-board/globex": { jobs: [{ id: "ab1", title: "Agentforce Architect", jobUrl: "https://jobs.ashbyhq.com/globex/ab1", location: "US", isRemote: true, descriptionPlain: "Agents" }, { id: "hidden", title: "x", isListed: false }] }
};

test("htmlToText decodes entities then strips tags", () => {
  assert.equal(htmlToText("&lt;p&gt;Apex &amp;amp; LWC&lt;/p&gt;&lt;li&gt;Flow&lt;/li&gt;"), "Apex & LWC\n- Flow");
});

test("boardJobs normalizes all three boards and refuses others", async () => {
  const f = fakeFetch(routes);
  assert.deepEqual((await boardJobs("greenhouse:acme", f))[0], { id: "greenhouse:123", title: "Salesforce Architect", url: "https://job-boards.greenhouse.io/acme/jobs/123", location: "Remote", text: "Apex & LWC" });
  assert.equal((await boardJobs("lever:fabrikam", f))[0].id, "lever:lv1");
  const ash = await boardJobs("ashby:globex", f);
  assert.equal(ash.length, 1, "unlisted Ashby postings are dropped");
  assert.equal(ash[0].location, "US · Remote");
  await assert.rejects(boardJobs("workday:acme", f), /unsupported/);
});

test("parseLink recognises ATS links and careers pages with gh_jid", () => {
  const cfg = { watchlist: ["greenhouse:acmecloud"] };
  assert.deepEqual(parseLink(cfg, "https://job-boards.greenhouse.io/acme/jobs/123").tries, [["greenhouse", "acme", "123"]]);
  assert.deepEqual(parseLink(cfg, "https://boards.greenhouse.io/embed/job_app?for=acme&token=123").tries, [["greenhouse", "acme", "123"]]);
  assert.deepEqual(parseLink(cfg, "https://jobs.lever.co/fabrikam/lv1/apply").tries, [["lever", "fabrikam", "lv1"]]);
  assert.deepEqual(parseLink(cfg, "https://jobs.ashbyhq.com/globex/ab1").tries, [["ashby", "globex", "ab1"]]);
  assert.deepEqual(parseLink(cfg, "https://careers.acme.example/open-roles?gh_jid=123").tries, [["greenhouse", "acme", "123"], ["greenhouse", "acmecloud", "123"]]);
  assert.match(parseLink(cfg, "http://jobs.lever.co/fabrikam/lv1").why, /https/);
  assert.match(parseLink(cfg, "https://www.linkedin.com/jobs/view/1").why, /not a Greenhouse/);
  assert.match(parseLink(cfg, "not a url").why, /valid/);
});

test("addLink fetches the posting from the employer's board", async () => {
  const f = fakeFetch(routes);
  const r = await addLink({}, "https://job-boards.greenhouse.io/acme/jobs/123", f);
  assert.equal(r.ok, true);
  assert.equal(r.rec.id, "greenhouse:123");
  assert.equal(r.rec.company, "Acme");
  assert.equal(r.rec.board, "greenhouse:acme");
  assert.equal(r.rec.status, "discovered");
  const page = await addLink({}, "https://careers.acme.example/x?gh_jid=123", f);
  assert.equal(page.rec.apply_url, "https://careers.acme.example/x?gh_jid=123", "careers page link is kept as the apply URL");
  assert.match((await addLink({}, "https://job-boards.greenhouse.io/acme/jobs/999", f)).why, /not found/);
});

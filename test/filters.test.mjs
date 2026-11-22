import assert from "node:assert/strict";
import { test } from "node:test";
import { postedMax, prefilter, titleMatches, workplace } from "../src/filters.mjs";

test("postedMax reads the top of a posted range", () => {
  assert.equal(postedMax("Base pay $157,640 - $287,910 per year"), 287910);
  assert.equal(postedMax("$215K-$250K plus equity"), 250000);
  assert.equal(postedMax("$185.5k to $199k"), 199000);
  assert.equal(postedMax("A $5,000 signing stipend; base $180,000"), 180000, "figures under $40k are ignored");
  assert.equal(postedMax("$12 per hour, 401(k)"), null);
  assert.equal(postedMax("No pay listed"), null);
});

test("titleMatches matches whole-word keyword starts, any spacing", () => {
  assert.ok(titleMatches("Senior Solution  Architect", ["solution architect"]));
  assert.ok(titleMatches("Salesforce Developer", ["salesforce"]));
  assert.ok(!titleMatches("Rearchitecture Lead", ["architect"]));
  assert.ok(!titleMatches("Data Engineer", ["salesforce", "agentforce"]));
  assert.ok(titleMatches("Sr. Salesforce Architect", ["Sr. Salesforce"]));
  assert.ok(!titleMatches("SrX Salesforce Architect", ["Sr. Salesforce"]), "regex characters in keywords are literal");
});

const cfg = { title_exclude: ["\\bintern\\b"], location_include: ["United States", "Remote"], remote: "remote_only", pay_floor: 150000 };
const rec = (o) => ({ title: "Salesforce Architect", location: "Remote - United States", text: "$160,000 - $200,000", ...o });

test("workplace prefers the location field", () => {
  assert.equal(workplace(rec({})), "remote");
  assert.equal(workplace(rec({ location: "Denver (Hybrid)" })), "hybrid");
  assert.equal(workplace(rec({ location: "Denver", text: "This role is remote." })), "remote");
  assert.equal(workplace(rec({ location: "Denver", text: "Work on-site with the team." })), "onsite");
  assert.equal(workplace(rec({ location: "Denver", text: "" })), "unknown");
});

test("prefilter applies title, location, remote and pay rules in order", () => {
  assert.equal(prefilter(rec({}), cfg), null);
  assert.match(prefilter(rec({ title: "Salesforce Intern" }), cfg), /exclude/);
  assert.match(prefilter(rec({ location: "London, UK" }), cfg), /outside location_include/);
  assert.match(prefilter(rec({ location: "Remote, United States (Hybrid)" }), cfg), /remote only/);
  assert.match(prefilter(rec({ text: "$90,000 - $120,000" }), cfg), /under the \$150,000 floor/);
  assert.equal(prefilter(rec({ text: "pay not listed" }), cfg), null, "unknown pay is not filtered");
  assert.equal(prefilter(rec({ location: "Austin (Hybrid), United States" }), { ...cfg, remote: "remote_or_hybrid" }), null);
  assert.match(prefilter(rec({ location: "United States", text: "on-site $200,000" }), { ...cfg, remote: "remote_or_hybrid" }), /onsite/);
});

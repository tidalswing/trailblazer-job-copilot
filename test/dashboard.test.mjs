import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { buildDashboard, esc } from "../src/dashboard.mjs";
import { openStore } from "../src/queue.mjs";

const evil = `<script>alert("x")</script>`;

function ctxWith(jobs) {
  const store = openStore(mkdtempSync(path.join(os.tmpdir(), "tjc-")));
  store.saveJobs(jobs);
  store.log(`Found ${evil}`);
  return { cfg: { min_score: 55 }, store, profile: {} };
}

test("esc covers the five HTML characters", () => {
  assert.equal(esc(`<a href="x" onclick='y'>&</a>`), "&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;");
});

test("posting text is escaped everywhere it appears", () => {
  const ctx = ctxWith([{ id: "greenhouse:1", title: `Architect ${evil}`, company: `Acme ${evil}`, location: evil, status: "queued", score: 80, why: evil,
    apply_url: `javascript:alert(1)`, text: evil, queued: new Date().toISOString(), lead_with: [evil] }]);
  for (const token of [null, "t0ken"]) {
    const html = buildDashboard(ctx, { token });
    assert.ok(!html.includes(evil), "raw script tag never appears");
    assert.ok(html.includes("Architect &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"));
    assert.ok(!html.includes("javascript:alert"), "non-https links are not rendered");
  }
});

test("static snapshot has no action buttons; live page does", () => {
  const ctx = ctxWith([{ id: "greenhouse:2", title: "Architect", company: "Acme", status: "queued", score: 70, apply_url: "https://job-boards.greenhouse.io/acme/jobs/2" }]);
  assert.ok(!buildDashboard(ctx).includes('data-act="applied"'));
  const live = buildDashboard(ctx, { token: "abc" });
  assert.ok(live.includes('data-act="applied"') && live.includes('id="linkForm"') && live.includes('id="pauseBtn"'));
});

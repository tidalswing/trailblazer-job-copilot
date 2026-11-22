import assert from "node:assert/strict";
import { test } from "node:test";
import { checkDraft, ungroundedNumbers } from "../src/grounding.mjs";

const profile = { facts: [{ id: "F1", text: "Led a rollout for 400 agents, cutting handle time by 22%." }, { id: "F2", text: "Built components used by 1,200 reps." }] };

test("ungroundedNumbers finds figures missing from the source", () => {
  assert.deepEqual(ungroundedNumbers("Cut handle time 22% for 400 agents", "400 agents ... 22%"), []);
  assert.deepEqual(ungroundedNumbers("Served 1200 reps and saved $2M", "1,200 reps"), ["$2M"]);
  assert.deepEqual(ungroundedNumbers("Grew revenue 40%.", "nothing"), ["40%"]);
});

test("checkDraft passes a grounded draft", () => {
  const draft = { headline: "Salesforce Architect", bullets: [{ text: "Cut handle time 22% across 400 agents", fact_ids: ["F1"] }], cover_letter: "Dear Acme team, I built tools for 1,200 reps." };
  assert.deepEqual(checkDraft(draft, profile, { company: "Acme" }), []);
});

test("checkDraft flags uncited bullets, unknown ids, invented and misattributed figures", () => {
  const draft = {
    summary: "Architect with 15 years of experience.",
    bullets: [{ text: "Led a big rollout", fact_ids: [] }, { text: "Saved 30% cost", fact_ids: ["F9"] }, { text: "Built components used by 400 reps", fact_ids: ["F2"] }],
    cover_letter: "Hello hiring team."
  };
  const p = checkDraft(draft, profile, { company: "Acme" });
  assert.ok(p.some((x) => /cites no fact ids/.test(x)));
  assert.ok(p.some((x) => /unknown fact F9/.test(x)));
  assert.ok(p.some((x) => /figures not in its cited facts \(30%\)/.test(x)));
  assert.ok(p.some((x) => /figures not in its cited facts \(400\)/.test(x)), "400 is in F1, not in the cited F2");
  assert.ok(p.some((x) => /summary uses figures not in the profile: 15/.test(x)));
  assert.ok(p.some((x) => /never names Acme/.test(x)));
});

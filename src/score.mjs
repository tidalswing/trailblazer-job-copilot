// Deterministic fit score, 0-100. Same posting + same profile = same score, every time,
// and every point is explained in `why`. No model, no network, no API key.
//   skills    45  profile skills named in the posting (full marks at 8 matches)
//   facts     15  profile facts whose key terms appear in the posting (full at 3)
//   seniority 20  title level vs profile level
//   workplace 20  remote 20, hybrid 12, unknown 10, onsite 4
import { workplace } from "./filters.mjs";

const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const mentions = (text, term) => new RegExp(`(^|[^a-z0-9])${reEscape(term.toLowerCase())}([^a-z0-9]|$)`).test(text);
const STOP = new Set(["about", "across", "after", "their", "there", "these", "which", "while", "where", "within", "would", "using", "other", "built", "build", "years", "teams", "work"]);
const terms = (s) => [...new Set(String(s).toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length >= 5 && !STOP.has(w)))];

// Common Salesforce terms. A posting term the profile lacks is reported as a gap.
export const SF_TERMS = ["Apex", "LWC", "Lightning Web Components", "Flow", "SOQL", "Agentforce", "Data Cloud", "Einstein", "Prompt Builder",
  "Sales Cloud", "Service Cloud", "Experience Cloud", "Marketing Cloud", "Commerce Cloud", "Revenue Cloud", "CPQ", "Field Service",
  "OmniStudio", "Industries", "Financial Services Cloud", "Health Cloud", "MuleSoft", "Tableau", "Heroku", "Slack", "DevOps Center",
  "Copado", "Gearset", "Salesforce DX", "Platform Events", "Shield", "Data Migration", "Integration", "CTA"];

const LEVELS = { junior: 0, mid: 1, senior: 2, lead: 3, director: 4, vp: 5 };
export function titleLevel(title) {
  const t = String(title);
  if (/\b(vp|vice president|chief|cto|cio)\b/i.test(t)) return 5;
  if (/\b(director|head of)\b/i.test(t)) return 4;
  if (/\b(principal|staff|lead|manager|distinguished)\b/i.test(t)) return 3;
  if (/\b(senior|sr\.?)\b/i.test(t)) return 2;
  if (/\b(junior|jr\.?|associate|intern|entry)\b/i.test(t)) return 0;
  return 1;
}

export function scoreJob(rec, profile) {
  const text = `${rec.title}\n${rec.text ?? ""}`.toLowerCase();
  const words = new Set(terms(text));
  const skills = profile.skills ?? [];
  const hit = skills.filter((s) => mentions(text, s));
  const skillPts = skills.length ? 45 * Math.min(1, hit.length / Math.min(8, skills.length)) : 0;

  const facts = (profile.facts ?? []).filter((f) => terms(f.text).filter((w) => words.has(w)).length >= 2);
  const factPts = 15 * Math.min(1, facts.length / 3);

  const gap = Math.abs(titleLevel(rec.title) - (LEVELS[profile.seniority] ?? 2));
  const senPts = [20, 12, 4][gap] ?? 0;

  const w = workplace(rec);
  const wPts = { remote: 20, hybrid: 12, unknown: 10, onsite: 4 }[w];

  const score = Math.round(skillPts + factPts + senPts + wPts);
  const missing = SF_TERMS.filter((t) => mentions(text, t) && !skills.some((s) => s.toLowerCase() === t.toLowerCase()));
  return {
    score,
    band: score >= 70 ? "strong" : score >= 50 ? "fair" : "weak",
    why: `${hit.length}/${skills.length} skills${hit.length ? ` (${hit.slice(0, 6).join(", ")})` : ""}; ${facts.length} matching facts; seniority ${gap === 0 ? "match" : `${gap} level(s) off`}; ${w}`,
    matched_skills: hit,
    lead_with: facts.map((f) => f.id),
    missing,
    scored_by: "deterministic"
  };
}

// Optional model hook. modelFn({ posting, profile, deterministic }) returns { score, why }.
// Bring your own model; anything invalid or thrown falls back to the deterministic score.
export async function scoreWith(rec, profile, modelFn) {
  const base = scoreJob(rec, profile);
  try {
    const r = await modelFn({ posting: { title: rec.title, company: rec.company, location: rec.location, text: rec.text }, profile, deterministic: base });
    const s = Number(r?.score);
    if (!Number.isFinite(s) || s < 0 || s > 100) throw new Error("score must be a number from 0 to 100");
    return { ...base, score: Math.round(s), why: String(r.why ?? base.why), scored_by: "model", deterministic_score: base.score };
  } catch (e) {
    return { ...base, why: `${base.why} (model hook failed: ${e.message})` };
  }
}

// Fit statistics by role family: where the profile scores best, and what the market asks for.
const FAMILIES = [["Architect", /architect|\bcta\b/i], ["Agentforce / AI", /agentforce|\bai\b|agent|einstein|machine learning/i],
  ["Pre-sales / solutions", /solutions?|pre-?sales|sales engineer/i], ["Product", /product (manager|owner)/i],
  ["Developer / engineer", /developer|engineer/i], ["Consultant", /consultant|consulting/i], ["Admin", /admin/i],
  ["Leadership", /manager|director|head of|\bvp\b|practice lead/i]];
export const family = (title) => FAMILIES.find(([, re]) => re.test(title))?.[0] ?? "Other";

export function insightStats(jobs) {
  const scored = jobs.filter((j) => typeof j.score === "number");
  const groups = {};
  for (const j of scored) {
    const g = (groups[family(j.title)] ??= { family: family(j.title), n: 0, sum: 0, strong: 0, applied: 0, examples: [] });
    g.n += 1; g.sum += j.score;
    if (j.score >= 70) { g.strong += 1; if (g.examples.length < 3) g.examples.push(`${j.title} (${j.company}, ${j.score})`); }
    if (j.status === "applied") g.applied += 1;
  }
  const gaps = {};
  for (const j of scored) for (const m of j.missing ?? []) gaps[m] = (gaps[m] ?? 0) + 1;
  return {
    scored: scored.length,
    strong: scored.filter((j) => j.score >= 70).length,
    families: Object.values(groups).map((g) => ({ ...g, avg: Math.round(g.sum / g.n) })).sort((a, b) => b.strong - a.strong || b.avg - a.avg),
    gaps: Object.entries(gaps).sort((a, b) => b[1] - a[1]).slice(0, 8)
  };
}

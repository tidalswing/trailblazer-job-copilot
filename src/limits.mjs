// Per-employer application limits. Some employers state one ("a maximum of 3 roles within
// 12 months"); applying past it gets every application ignored. First match wins:
//   1. config company_limits, "max/days" (e.g. "Salesforce": "3/365")
//   2. a limit stated in the posting text
//   3. config default_limit, else 3 per 30 days

const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, twelve: 12 };
const n = (x) => Number(x) || NUM[String(x).toLowerCase()] || 1;
const parseLimit = (s) => { const [max, days] = String(s).split("/").map(Number); return { max, days: days || 30 }; };

export function companyCap(cfg, company, postingText = "") {
  const lim = Object.entries(cfg.company_limits ?? {}).find(([k]) => k.toLowerCase() === String(company).toLowerCase())?.[1];
  if (lim) return { ...parseLimit(lim), source: "config" };
  const m = String(postingText).match(/(?:maximum of|no more than|up to|at most)\s+(\d+|one|two|three|four|five)\s+(?:roles?|positions?|applications?|jobs?)\b[^.]{0,60}?\b(?:within|in|per|every)\s+(?:a\s+|the\s+|any\s+)?(?:(\d+|one|two|three|six|twelve)\s+)?(day|week|month|year)s?/i);
  if (m) {
    const k = n(m[2] ?? 1);
    const unit = m[3].toLowerCase();
    const days = unit === "month" ? Math.round((k * 365) / 12) : k * { day: 1, week: 7, year: 365 }[unit];
    return { max: n(m[1]), days, source: "stated in the posting" };
  }
  return { ...parseLimit(cfg.default_limit ?? "3/30"), source: "default" };
}

// Applications the user has marked as sent to this company inside the window.
export function submittedTo(jobs, company, days, statuses = ["applied"]) {
  const cutoff = Date.now() - days * 86400000;
  return jobs.filter((j) => statuses.includes(j.status) && j.company?.toLowerCase() === String(company).toLowerCase()
    && Date.parse(j.applied ?? j.queued ?? 0) > cutoff).length;
}

// The cap for a company, reading a stated limit from any of its postings we hold.
export const capFor = (cfg, jobs, company) =>
  companyCap(cfg, company, jobs.filter((j) => j.company?.toLowerCase() === String(company).toLowerCase()).map((j) => j.text ?? "").join("\n"));

// Reason to hold a role, or null. Queued roles count too: they are about to be applied to.
export function limitCheck(cfg, jobs, rec) {
  const cap = capFor(cfg, [...jobs, rec], rec.company);
  const used = submittedTo(jobs.filter((j) => j.id !== rec.id), rec.company, cap.days, ["applied", "queued"]);
  return used >= cap.max ? `limit: ${used} applied or queued at ${rec.company} in ${cap.days} days (max ${cap.max}, ${cap.source})` : null;
}

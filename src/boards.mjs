// Readers for the public, unauthenticated job-board APIs that employers publish so their
// postings can be listed elsewhere: Greenhouse, Lever and Ashby. Read-only GET requests.
import { now } from "./queue.mjs";

const UA = { "user-agent": "trailblazer-job-copilot (+open source; read-only)", accept: "application/json" };

export async function fetchJson(url, fetchImpl = fetch) {
  const r = await fetchImpl(url, { headers: UA, signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error(`${r.status} from ${new URL(url).hostname}`);
  return r.json();
}

// Greenhouse sends HTML-escaped HTML: unescape once to get the markup, strip tags, then
// decode the entities left in the text.
const decode = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
export const htmlToText = (h) => decode(decode(String(h ?? ""))
  .replace(/<(br|\/p|\/li|\/h\d)[^>]*>/gi, "\n").replace(/<li[^>]*>/gi, "- ").replace(/<[^>]+>/g, ""))
  .replace(/\n{3,}/g, "\n\n").trim();

// "greenhouse:stripe" -> [{ id, title, url, location, text }]
export async function boardJobs(entry, fetchImpl = fetch) {
  const [ats, slug] = String(entry).split(":");
  if (ats === "greenhouse") {
    const d = await fetchJson(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`, fetchImpl);
    return d.jobs.map((j) => ({ id: `greenhouse:${j.id}`, title: j.title, url: j.absolute_url, location: j.location?.name ?? "", text: htmlToText(j.content) }));
  }
  if (ats === "lever") {
    const d = await fetchJson(`https://api.lever.co/v0/postings/${slug}?mode=json`, fetchImpl);
    return d.map((j) => ({ id: `lever:${j.id}`, title: j.text, url: j.hostedUrl,
      location: [j.categories?.location, j.workplaceType].filter(Boolean).join(" · "),
      text: [j.descriptionPlain, ...(j.lists ?? []).map((l) => `${l.text}\n${htmlToText(l.content)}`), j.additionalPlain, j.salaryDescriptionPlain].filter(Boolean).join("\n\n") }));
  }
  if (ats === "ashby") {
    const d = await fetchJson(`https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`, fetchImpl);
    return d.jobs.filter((j) => j.isListed !== false).map((j) => ({ id: `ashby:${j.id}`, title: j.title, url: j.jobUrl,
      location: [j.location, j.isRemote ? "Remote" : ""].filter(Boolean).join(" · "),
      text: [j.descriptionPlain, j.compensation?.compensationTierSummary].filter(Boolean).join("\n\nCompensation: ") }));
  }
  // Workday and other career sites are deliberately not read: no public posting API.
  throw new Error(`unsupported board "${entry}" (use greenhouse:, lever: or ashby:)`);
}

export const companyName = (cfg, slug) =>
  cfg.company_names?.[slug] ?? slug.replace(/(^|-)(\w)/g, (_, a, b) => (a ? " " : "") + b.toUpperCase());

export function jobRecord(cfg, board, j, extra = {}) {
  const company = companyName(cfg, board.split(":")[1]);
  return { id: j.id, title: j.title, company, location: j.location, url: j.url, apply_url: j.url, board,
    text: j.text, status: "discovered", discovered: now(), ...extra };
}

// Which board and job id a pasted link points at. Returns candidate [ats, slug, id] triples:
// a careers page carrying gh_jid can belong to several slugs, so try each.
export function parseLink(cfg, rawUrl) {
  let u;
  try { u = new URL(String(rawUrl).trim()); } catch { return { why: "not a valid link" }; }
  if (u.protocol !== "https:") return { why: "only https links" };
  const seg = u.pathname.split("/").filter(Boolean);
  const gh = u.searchParams.get("gh_jid") ?? u.searchParams.get("token");
  const tries = [];
  if (/(^|\.)greenhouse\.io$/.test(u.hostname) && seg.includes("jobs")) tries.push(["greenhouse", seg[seg.indexOf("jobs") - 1] ?? u.searchParams.get("for"), seg[seg.indexOf("jobs") + 1]]);
  else if (/(^|\.)greenhouse\.io$/.test(u.hostname) && u.searchParams.get("for")) tries.push(["greenhouse", u.searchParams.get("for"), gh]);
  else if (u.hostname === "jobs.lever.co") tries.push(["lever", seg[0], seg[1]]);
  else if (u.hostname === "jobs.ashbyhq.com") tries.push(["ashby", seg[0], seg[1]]);
  else if (gh) {
    const host = u.hostname.replace(/^(www|careers|jobs)\./, "").split(".")[0];
    const slugs = (cfg.watchlist ?? []).filter((e) => e.startsWith("greenhouse:")).map((e) => e.slice(11));
    for (const s of new Set([host, ...slugs.filter((x) => x.includes(host) || host.includes(x))])) tries.push(["greenhouse", s, gh]);
  }
  const ok = tries.filter(([, s, id]) => s && id);
  return ok.length ? { url: u, tries: ok } : { why: "not a Greenhouse, Lever or Ashby posting, or a careers page with gh_jid" };
}

// Owner-pasted link: fetch the posting from the employer's own board so it is verified at the
// source, then hand back a record for the normal filter, score, verify and limit steps.
export async function addLink(cfg, rawUrl, fetchImpl = fetch) {
  const p = parseLink(cfg, rawUrl);
  if (!p.tries) return { ok: false, why: p.why };
  for (const [ats, slug, id] of p.tries) {
    let jobs;
    try { jobs = await boardJobs(`${ats}:${slug}`, fetchImpl); } catch { continue; }
    const j = jobs.find((x) => x.id === `${ats}:${id}`);
    if (!j) continue;
    const onAts = /(^|\.)greenhouse\.io$/.test(p.url.hostname) || ["jobs.lever.co", "jobs.ashbyhq.com"].includes(p.url.hostname);
    return { ok: true, rec: jobRecord(cfg, `${ats}:${slug}`, j, { apply_url: onAts ? j.url : p.url.href, source: "link" }) };
  }
  return { ok: false, why: "posting not found on that company's job board (closed, or unknown board name)" };
}

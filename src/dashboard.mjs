// Command center: one self-contained HTML page built from the local data directory.
// No outside assets, no tracking. Every value that came from a posting is escaped.
// With a token (from `serve`) the page gets buttons; without one it is a read-only snapshot.
import { postedMax } from "./filters.mjs";
import { capFor, submittedTo } from "./limits.mjs";
import { insightStats } from "./score.mjs";

export const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const webLink = (u, label) => (/^https:\/\//.test(u ?? "") ? `<a href="${esc(u)}" rel="noreferrer noopener" target="_blank">${esc(label)}</a>` : "");

const STATUS = { discovered: ["New", "hold"], scored: ["Scored", "hold"], queued: ["Ready for you", "you"], held: ["Held", "hold"],
  applied: ["Applied", "ok"], skipped: ["Skipped", "off"], filtered: ["Filtered", "off"] };
const pill = ([label, tone]) => `<span class="pill ${tone}">${esc(label)}</span>`;
const latest = (j) => ["applied", "skipped", "queued", "held", "scored", "filtered", "discovered"].map((k) => j[k]).find(Boolean);

export function buildDashboard(ctx, { token = null, port = 8762, auto = false } = {}) {
  const { cfg, store } = ctx;
  const live = Boolean(token);
  const tz = cfg.timezone || undefined;
  const when = (iso) => { const t = Date.parse(iso ?? ""); return Number.isNaN(t) ? "" : new Date(t).toLocaleString("en-US", { timeZone: tz, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); };
  const time = (iso) => (iso ? `<time datetime="${esc(iso)}">${esc(when(iso))}</time>` : "");
  const jobs = store.jobs();
  const acts = store.activity();
  const paused = store.pauseState();
  const min = cfg.min_score ?? 55;
  const by = (s) => jobs.filter((j) => j.status === s);
  const applied = by("applied");
  const weekAgo = Date.now() - 7 * 86400000;

  const tiles = [
    ["Ready for you", by("queued").length, "verified, under limits"],
    ["Applied", applied.length, `${applied.filter((j) => Date.parse(j.applied) > weekAgo).length} this week`],
    ["Held", by("held").length, "limits or listing checks"],
    ["Companies", new Set(applied.map((j) => j.company)).size, "with an application in"],
    ["Tracked", jobs.length, `${jobs.filter((j) => typeof j.score === "number").length} scored`]
  ].map(([k, v, s]) => `<div class="tile"><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div><div class="s">${esc(s)}</div></div>`).join("");

  const needs = by("queued").sort((a, b) => b.score - a.score).concat(by("held")).map((j) => {
    const btns = !live ? `<div class="note">When you have applied: <code>node bin/copilot.mjs applied ${esc(j.id)}</code></div>`
      : `<div class="btns">${j.status === "queued" ? `<button class="act primary" data-act="applied" data-id="${esc(j.id)}" data-confirm="Mark ${esc(j.company)}: ${esc(j.title)} as applied? Only do this after you submitted it yourself.">I applied</button>` : ""}<button class="act" data-act="skip" data-id="${esc(j.id)}" data-confirm="Skip ${esc(j.company)}: ${esc(j.title)}?">Skip</button></div>`;
    return `<li>${pill(STATUS[j.status])} <b>${esc(j.company)}</b> · ${esc(j.title)} <span class="num sub">fit ${esc(j.score)}</span> ${webLink(j.apply_url, "Open posting")}
<div class="note">${esc(j.status === "held" ? j.reason : j.why)}</div>${j.lead_with?.length ? `<div class="note">Lead with facts: ${esc(j.lead_with.join(", "))}</div>` : ""}${btns}</li>`;
  }).join("") || `<li class="empty">Nothing needs you right now.</li>`;

  const funnel = [["Discovered", jobs.length], ["Passed filters", jobs.filter((j) => j.status !== "filtered").length],
    [`Fit ${min}+`, jobs.filter((j) => j.score >= min).length], ["Queued", jobs.filter((j) => j.queued).length], ["Applied", applied.length]];
  const maxF = Math.max(1, ...funnel.map((f) => f[1]));
  const funnelHtml = funnel.map(([k, v]) => `<div class="frow"><span>${esc(k)}</span><div class="bar"><i style="width:${Math.max(2, (v / maxF) * 100).toFixed(1)}%"></i></div><b>${v}</b></div>`).join("");

  const companies = [...new Set(jobs.filter((j) => ["applied", "queued", "held"].includes(j.status)).map((j) => j.company))].sort();
  const limits = companies.map((c) => {
    const cap = capFor(cfg, jobs, c);
    const sent = submittedTo(jobs, c, cap.days);
    const queued = submittedTo(jobs, c, cap.days, ["queued"]);
    return `<tr><td><b>${esc(c)}</b></td><td class="num">${sent} / ${cap.max}</td><td class="num">${queued}</td><td>${cap.days} days</td><td class="sub">${esc(cap.source)}</td><td>${sent >= cap.max ? pill(["At limit", "hold"]) : pill(["Open", "ok"])}</td></tr>`;
  }).join("") || `<tr><td colspan="6" class="empty">No applications yet.</td></tr>`;

  const rows = jobs.slice().sort((a, b) => Date.parse(latest(b) ?? 0) - Date.parse(latest(a) ?? 0)).map((j) => {
    const pay = postedMax(j.text);
    return `<tr data-status="${esc(j.status)}" data-text="${esc(`${j.company} ${j.title} ${j.location ?? ""}`.toLowerCase())}">
<td><b>${esc(j.company)}</b><div class="sub">${esc(j.title)}</div></td><td>${pill(STATUS[j.status] ?? [j.status, "hold"])}</td>
<td class="num">${esc(j.score ?? "")}</td><td>${time(latest(j))}</td><td class="sub">${esc(String(j.location ?? "").slice(0, 60))}</td>
<td class="num sub">${pay ? `up to $${esc(pay.toLocaleString("en-US"))}` : ""}</td><td class="sub">${j.verified ? esc(j.verified.ok ? "Verified" : "Failed") : ""}</td>
<td>${webLink(j.apply_url, "Posting")}</td><td class="sub reason">${esc(String(j.reason ?? j.why ?? "").slice(0, 160))}</td></tr>`;
  }).join("");

  const st = insightStats(jobs);
  const fam = st.families.map((f) => `<tr><td>${esc(f.family)}</td><td class="num">${f.n}</td><td class="num">${f.avg}</td><td class="num">${f.strong}</td><td class="num">${f.applied}</td><td class="sub">${esc(f.examples.join("; ").slice(0, 160))}</td></tr>`).join("");
  const gaps = st.gaps.map(([t, c]) => `<li>${esc(t)} <span class="sub">in ${c} posting(s)</span></li>`).join("") || `<li class="empty">No gaps found yet.</li>`;
  const log = acts.slice(-200).reverse().map((a) => `<li>${time(a.at)}<span>${esc(a.summary)}</span>${a.detail ? `<small class="sub">${esc(String(a.detail).slice(0, 160))}</small>` : ""}</li>`).join("");

  const controls = !live ? "" : `<section class="card controls"><div class="row">
<button class="act ${paused.paused ? "primary" : "danger"}" id="pauseBtn" data-paused="${paused.paused ? 1 : 0}">${paused.paused ? "Resume" : "Pause"}</button>
<button class="act primary" data-act="run">Run search now</button>
<label class="switch"><input type="checkbox" id="autoSw" ${auto ? "checked" : ""}> Run the search every ${esc(cfg.auto_run_minutes ?? 60)} minutes while this is open</label></div>
<form id="linkForm" class="row"><input type="url" id="link" required placeholder="Paste a job link (Greenhouse, Lever, Ashby, or a careers page with gh_jid)" aria-label="Job listing link"><button class="act primary" type="submit">Add listing</button></form>
<div id="msg" class="sub" role="status"></div><ul id="tasks" class="tasks"></ul></section>`;

  const safeToken = JSON.stringify(token).replace(/</g, "\\u003c");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'none'; base-uri 'none'">
<title>Job Copilot</title><style>
:root{--ink:#1d2430;--mute:#5d6878;--line:#e3e7ee;--bg:#f6f7f9;--card:#fff;--ok:#1f7a4d;--okb:#e6f4ec;--you:#8a4b00;--youb:#fff1dc;--go:#1f5fbf;--hold:#5d6878;--holdb:#eef1f5;--off:#8b93a1;--offb:#f3f4f6}
*{box-sizing:border-box}body{margin:0;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:var(--ink);background:var(--bg)}
header{background:var(--card);border-bottom:1px solid var(--line);padding:20px 32px;display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:8px}
h1{font-size:22px;margin:0}h2{font-size:17px;margin:0 0 12px}h3{font-size:14px;margin:12px 0 4px}main{max-width:1280px;margin:0 auto;padding:24px 32px 64px}
.meta,.sub,.note,.empty{color:var(--mute)}.meta,.note,.sub{font-size:13px}.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin-bottom:24px}
.tile,.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:16px}.card{margin-bottom:16px}.tile .k{color:var(--mute);font-size:13px}.tile .v{font-size:30px;font-weight:650;line-height:1.2}.tile .s{color:var(--mute);font-size:12px}
.grid{display:grid;grid-template-columns:1.2fr 1fr;gap:16px;margin-bottom:8px}@media(max-width:900px){.grid{grid-template-columns:1fr}}
ul{list-style:none;margin:0;padding:0}.action li{padding:10px 0;border-top:1px solid var(--line)}.action li:first-child{border-top:0}
.pill{display:inline-block;font-size:12px;font-weight:600;padding:2px 8px;border-radius:999px;white-space:nowrap}
.ok{color:var(--ok);background:var(--okb)}.you{color:var(--you);background:var(--youb)}.hold{color:var(--hold);background:var(--holdb)}.off{color:var(--off);background:var(--offb)}
table{width:100%;border-collapse:collapse;font-size:14px}th{text-align:left;font-size:12px;color:var(--mute);font-weight:600;padding:8px;border-bottom:1px solid var(--line);position:sticky;top:0;background:var(--card)}
td{padding:10px 8px;border-bottom:1px solid var(--line);vertical-align:top}.num{text-align:right;font-variant-numeric:tabular-nums}a{color:var(--go)}
time{white-space:nowrap}.reason{max-width:280px}.scroll{max-height:620px;overflow:auto}.tools{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px;align-items:center}
input[type=search],input[type=url]{font:inherit;padding:7px 10px;border:1px solid var(--line);border-radius:8px;min-width:240px}input[type=url]{flex:1;min-width:320px}
.chip{font:inherit;font-size:13px;padding:5px 10px;border:1px solid var(--line);border-radius:999px;background:var(--card);cursor:pointer}.chip[aria-pressed=true]{background:var(--ink);color:#fff;border-color:var(--ink)}
.frow{display:grid;grid-template-columns:130px 1fr 48px;gap:10px;align-items:center;margin:6px 0;font-size:14px}.bar{background:var(--holdb);border-radius:4px;height:10px}.bar i{display:block;height:10px;border-radius:4px;background:var(--go)}.frow b{text-align:right}
.log li{display:grid;grid-template-columns:130px 1fr;gap:4px 12px;padding:8px 0;border-top:1px solid var(--line)}.log li small{grid-column:2}
.banner{background:#fff4e5;border:1px solid #f5c27a;color:#7a4300;border-radius:10px;padding:12px 16px;margin-bottom:16px;font-weight:600}
.btns{margin-top:6px;display:flex;gap:6px}.act{font:inherit;font-size:13px;padding:6px 12px;border-radius:8px;border:1px solid var(--line);background:var(--card);cursor:pointer}.act.primary{background:var(--go);border-color:var(--go);color:#fff}.act.danger{background:#b42318;border-color:#b42318;color:#fff}.act:disabled{opacity:.5}
.row{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px}.switch{display:flex;gap:6px;align-items:center;font-size:14px}.tasks li{font-size:13px;padding:4px 0;border-top:1px solid var(--line)}
.dots{list-style:disc;padding-left:18px}code{font-size:12px;background:var(--holdb);padding:1px 5px;border-radius:4px}
</style></head><body>
<header><h1>Job Copilot</h1><div class="meta">${live ? "Live" : `Snapshot · live version: <code>node bin/copilot.mjs serve</code> then http://127.0.0.1:${esc(port)}/`} · updated ${esc(when(new Date().toISOString()))}</div></header>
<main>
${paused.paused ? `<div class="banner">Paused since ${esc(when(paused.at))}: runs do not discover or queue roles.</div>` : ""}${controls}
<section class="tiles">${tiles}</section>
<div class="grid"><section class="card"><h2>Needs you</h2><p class="sub">You apply on the employer's site yourself. This tool never fills or submits forms.</p><ul class="action">${needs}</ul></section>
<div><section class="card"><h2>Pipeline</h2>${funnelHtml}</section>
<section class="card"><h2>Company limits</h2><div class="scroll" style="max-height:300px"><table><thead><tr><th>Company</th><th class="num">Applied</th><th class="num">Queued</th><th>Window</th><th>Rule</th><th></th></tr></thead><tbody>${limits}</tbody></table></div></section></div></div>
<section class="card"><h2>Applications</h2><div class="tools"><input type="search" id="q" placeholder="Search company, role, location" aria-label="Search applications">
${["all", "queued", "applied", "held", "scored", "skipped", "filtered"].map((v) => `<button class="chip" data-f="${v}" aria-pressed="${v === "all"}">${v === "all" ? "All" : esc(STATUS[v][0])}</button>`).join("")}</div>
<div class="scroll"><table id="apps"><thead><tr><th>Company / role</th><th>Status</th><th class="num">Fit</th><th>Updated</th><th>Location</th><th class="num">Pay</th><th>Listing</th><th>Link</th><th>Note</th></tr></thead><tbody>${rows}</tbody></table></div></section>
<section class="card"><h2>Insights</h2><p class="sub">${st.scored} scored postings, ${st.strong} with fit 70+.</p>
<h3>Fit by role family</h3><table><thead><tr><th>Role family</th><th class="num">Seen</th><th class="num">Avg fit</th><th class="num">Fit 70+</th><th class="num">Applied</th><th>Best examples</th></tr></thead><tbody>${fam}</tbody></table>
<h3>Asked for in postings, missing from your skills</h3><ul class="dots">${gaps}</ul></section>
<section class="card"><h2>Activity</h2><ul class="log scroll">${log}</ul></section>
</main>
<script>
const q=document.getElementById('q'),chips=[...document.querySelectorAll('.chip')],rows=[...document.querySelectorAll('#apps tbody tr')];
let f='all';
function apply(){const t=q.value.trim().toLowerCase();chips.forEach(c=>c.setAttribute('aria-pressed',c.dataset.f===f));
rows.forEach(r=>{r.hidden=!((f==='all'||r.dataset.status===f)&&(!t||r.dataset.text.includes(t)));});}
chips.forEach(c=>c.onclick=()=>{f=c.dataset.f;apply();});q.oninput=apply;apply();
${live ? `const TOKEN=${safeToken};const msg=document.getElementById('msg');
async function post(a,b){const r=await fetch('/api/'+a,{method:'POST',headers:{'x-token':TOKEN,'content-type':'application/json'},body:JSON.stringify(b||{})});return r.json();}
document.querySelectorAll('button.act[data-act]').forEach(b=>b.onclick=async()=>{if(b.dataset.confirm&&!confirm(b.dataset.confirm))return;b.disabled=true;const r=await post(b.dataset.act,{id:b.dataset.id});msg.textContent=r.ok?(r.task?'Started: '+r.task.label:'Done.'):'Not done: '+r.why;b.disabled=false;if(r.ok&&!r.task)setTimeout(()=>location.reload(),500);poll();});
document.getElementById('pauseBtn').onclick=async e=>{const on=e.target.dataset.paused!=='1';const r=await post('pause',{on});msg.textContent=r.ok?(on?'Paused.':'Resumed.'):'Not changed: '+r.why;setTimeout(()=>location.reload(),400);};
document.getElementById('autoSw').onchange=async e=>{const r=await post('auto',{on:e.target.checked});msg.textContent=r.ok?('Scheduled search is '+(e.target.checked?'on':'off')+'.'):'Not changed: '+r.why;if(!r.ok)e.target.checked=!e.target.checked;};
document.getElementById('linkForm').onsubmit=async e=>{e.preventDefault();const i=document.getElementById('link');msg.textContent='Checking the listing...';const r=await post('link',{url:i.value});msg.textContent=r.ok?(r.existing?'Already tracked: '+r.company+': '+r.title+' ('+r.status+')':'Added '+r.company+': '+r.title+' ('+r.status+(r.reason?', '+r.reason:'')+')'):'Not added: '+r.why;if(r.ok){i.value='';setTimeout(()=>location.reload(),1200);}};
let running=0;async function poll(){const t=await (await fetch('/api/tasks')).json();const ul=document.getElementById('tasks');ul.replaceChildren(...t.map(x=>{const li=document.createElement('li');li.textContent=(x.ended?(x.error?'Failed: '+x.error:'Done'):'Running')+' · '+x.label;return li;}));const n=t.filter(x=>!x.ended).length;if(running&&!n)location.reload();running=n;if(n)setTimeout(poll,3000);}
poll();` : ""}
</script></body></html>`;
}

// Rules before scoring: a role with the wrong title, place, workplace or pay is filtered
// with a stated reason and never reaches the queue.

const reEscape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Keyword at a word start, any whitespace between words: "solution architect" matches
// "Senior Solution  Architect" but "architect" does not match "Rearchitecture Lead".
export function titleMatches(title, keywords) {
  return keywords.some((k) => new RegExp(`\\b${reEscape(k).replace(/\s+/g, "\\s+")}`, "i").test(title));
}

// Highest base figure in a posting's pay range ("$157,640 - $287,910", "$215K-$250K"), or null.
export function postedMax(text) {
  const nums = [...String(text).matchAll(/\$\s?(\d{2,3}(?:,\d{3})+|\d{2,3}(?:\.\d)?\s?[kK])\b/g)]
    .map((m) => (/[kK]/.test(m[1]) ? parseFloat(m[1]) * 1000 : Number(m[1].replace(/,/g, ""))))
    .filter((n) => n >= 40000 && n <= 2000000);
  return nums.length ? Math.max(...nums) : null;
}

// remote | hybrid | onsite | unknown. The location field wins over the description.
export function workplace(rec) {
  const loc = String(rec.location ?? "");
  const text = String(rec.text ?? "");
  if (/hybrid/i.test(loc)) return "hybrid";
  if (/remote/i.test(loc)) return "remote";
  if (/\b(fully remote|remote[- ]first|100% remote|work from anywhere|this (role|position) is remote)\b/i.test(text)) return "remote";
  if (/\bhybrid\b/i.test(text)) return "hybrid";
  if (/\b(on-?site|in[- ]office)\b/i.test(loc + " " + text)) return "onsite";
  return "unknown";
}

// cfg.remote: "remote_only" (remote stated), "remote_or_hybrid" (anything but onsite), "any".
export function prefilter(rec, cfg) {
  const bad = (cfg.title_exclude ?? []).find((t) => new RegExp(t, "i").test(rec.title));
  if (bad) return `title matches exclude "${bad}"`;
  const inc = cfg.location_include ?? [];
  if (inc.length && rec.location && !inc.some((l) => new RegExp(l, "i").test(rec.location))) return `location "${rec.location}" outside location_include`;
  const w = workplace(rec);
  if (cfg.remote === "remote_only" && w !== "remote") return `workplace is ${w}; config wants remote only`;
  if (cfg.remote === "remote_or_hybrid" && w === "onsite") return "workplace is onsite; config wants remote or hybrid";
  const max = postedMax(rec.text);
  if (cfg.pay_floor && max !== null && max < cfg.pay_floor) return `posted pay tops out at $${max.toLocaleString("en-US")}, under the $${cfg.pay_floor.toLocaleString("en-US")} floor`;
  return null;
}

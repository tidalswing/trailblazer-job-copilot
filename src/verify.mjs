// A role is queued only if the posting is real and the apply link goes where it should:
//  1. the posting is live right now on the employer's own ATS board (its own board, or one
//     on the watchlist for the same ATS),
//  2. the board's name matches the company,
//  3. the apply URL is https on the ATS domain or on the host the employer publishes, or it is
//     an employer careers page that embeds this exact job id from that board.
// This keeps reposted, scraped and look-alike listings out of the queue.

const host = (u) => { try { return new URL(u).hostname; } catch { return ""; } };
const ATS_HOST = /(^|\.)(greenhouse\.io|lever\.co|ashbyhq\.com)$/;

export async function verifyListing(cfg, rec, fetchImpl = fetch) {
  const [ats, id] = String(rec.id).split(/:(.+)/);
  const apply = rec.apply_url ?? rec.url;
  if (!String(apply).startsWith("https://")) return { ok: false, why: "apply URL is not https" };
  const getJson = async (u) => { try { const r = await fetchImpl(u, { signal: AbortSignal.timeout(20000) }); return r.ok ? await r.json() : null; } catch { return null; } };
  const own = String(rec.board ?? "").startsWith(`${ats}:`) ? [rec.board.slice(ats.length + 1)] : [];
  const slugs = [...new Set([...own, ...(cfg.watchlist ?? []).filter((e) => e.startsWith(`${ats}:`)).map((e) => e.slice(ats.length + 1))])];
  const first = String(rec.company).split(/[\s,(]/)[0].toLowerCase();

  for (const slug of slugs) {
    let official = null;
    let board = slug;
    if (ats === "greenhouse") {
      const j = await getJson(`https://boards-api.greenhouse.io/v1/boards/${slug}/jobs/${id}`);
      if (!j) continue;
      official = j.absolute_url;
      board = (await getJson(`https://boards-api.greenhouse.io/v1/boards/${slug}`))?.name ?? slug;
    } else if (ats === "lever") {
      const j = await getJson(`https://api.lever.co/v0/postings/${slug}/${id}`);
      if (!j) continue;
      official = j.hostedUrl;
    } else if (ats === "ashby") {
      const j = (await getJson(`https://api.ashbyhq.com/posting-api/job-board/${slug}`))?.jobs?.find((x) => x.id === id);
      if (!j) continue;
      official = j.jobUrl;
    } else {
      return { ok: false, why: `unsupported board type ${ats}` };
    }
    const h = host(apply);
    const hostOk = ATS_HOST.test(h) || h === host(official);
    const nameOk = board.toLowerCase().includes(first) || String(rec.company).toLowerCase().includes(board.toLowerCase());
    // An employer careers page counts only if it embeds this exact posting from its ATS board.
    let embeds = false;
    if (!hostOk) {
      try {
        const html = await (await fetchImpl(apply, { signal: AbortSignal.timeout(20000) })).text();
        embeds = html.includes(id) && new RegExp(`(ashbyhq\\.com|greenhouse\\.io|lever\\.co)/(embed/job_app\\?for=)?${slug}\\b`, "i").test(html);
      } catch { /* stays false */ }
    }
    if (!hostOk && !embeds) return { ok: false, why: `apply host ${h} is neither the ATS nor the employer's published host ${host(official)}` };
    if (!nameOk) return { ok: false, why: `board "${board}" does not name ${rec.company}` };
    return { ok: true, why: `live on ${ats}:${slug} (${board})${embeds ? ", embedded on the employer's careers page" : ""}` };
  }
  return { ok: false, why: `posting not live on any known ${ats} board` };
}

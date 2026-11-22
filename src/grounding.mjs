// Grounding check for a tailored resume or cover letter, however it was written (by hand or by
// a model). It never edits; it lists problems so a draft with an invented figure or an uncited
// claim is fixed before anyone sees it.

// Every figure in `text` that does not appear in `sourceText` ("40%", "$2M", "12+", "1,200").
export function ungroundedNumbers(text, sourceText) {
  const norm = (s) => String(s).replace(/,/g, "");
  const src = norm(sourceText);
  return [...new Set((String(text).match(/\$?\d[\d,.]*\s?(%|k|m|\+)?/gi) ?? []).map((x) => x.trim().replace(/[.,]$/, "")))]
    .filter((x) => x.length > 0 && !src.includes(norm(x).replace(/^\$/, "").replace(/\s/g, "")));
}

// draft: { headline, summary, bullets: [{ text, fact_ids: ["F1"] }], cover_letter }
// Each bullet must cite known fact ids, and its figures must appear in the facts it cites.
// Other fields may use any figure found in the profile.
export function checkDraft(draft, profile, { company } = {}) {
  const problems = [];
  const facts = new Map((profile.facts ?? []).map((f) => [f.id, f.text]));
  const profileText = JSON.stringify(profile);
  for (const b of draft.bullets ?? []) {
    const ids = b.fact_ids ?? [];
    const label = `"${String(b.text).slice(0, 60)}"`;
    if (!ids.length) problems.push(`bullet cites no fact ids: ${label}`);
    for (const id of ids) if (!facts.has(id)) problems.push(`bullet cites unknown fact ${id}: ${label}`);
    const bad = ungroundedNumbers(b.text, ids.map((id) => facts.get(id) ?? "").join(" "));
    if (bad.length) problems.push(`bullet uses figures not in its cited facts (${bad.join(", ")}): ${label}`);
  }
  for (const field of ["headline", "summary", "cover_letter"]) {
    const bad = ungroundedNumbers(draft[field] ?? "", profileText);
    if (bad.length) problems.push(`${field} uses figures not in the profile: ${bad.join(", ")}`);
  }
  if (company && draft.cover_letter && !draft.cover_letter.toLowerCase().includes(company.toLowerCase())) problems.push(`cover letter never names ${company}`);
  if ((draft.cover_letter ?? "").split(/\s+/).length > 350) problems.push("cover letter is over 350 words");
  return problems;
}

// Style picker: given a subject, rank the registry styles by fit.
//
// The picker never silently draws a subject in a style that does not
// fit it. A fit below FIT_WARN_BELOW (50) warns and names the best
// style instead; a fit below FIT_REFUSE_BELOW (30) refuses to proceed
// without an explicit human override. The Great Wall demo renders all
// eight styles on purpose, including the poor fits, so the difference
// is visible; a real scene must go through this picker first.
import { STYLES, STYLE_IDS, FIT_WARN_BELOW, FIT_REFUSE_BELOW, normalizeStyleId } from "./registry.mjs";

// Subject words to subject categories. A subject can also be named by
// its category directly ("hardware", "map", "space", ...).
const SUBJECT_KEYWORDS = [
  [/rocket|starship|booster|spacecraft|satellite|engine|machine|vehicle|plane|train|hardware/i, "hardware"],
  [/black hole|event horizon|photon|accretion|neutron|galaxy|nebula|planet|orbit|space/i, "space"],
  [/map|route|border|country|geography|atlas|journey/i, "map"],
  [/great wall|wall|dynasty|empire|ancient|battle|history|war|king|queen/i, "history"],
  [/lion|dog|cat|bird|fish|bear|animal|pet|horse|elephant/i, "animal"],
  [/character|person|man|woman|child|boy|girl|hero|walker|figure|family/i, "character"],
  [/ship|sea|sunset|mountain|forest|desert|landscape|beach|ocean|valley|sunrise/i, "landscape"],
  [/diagram|explain|how it works|science|chart|label|callout|anatomy/i, "diagram"],
  [/portrait|face|self|close.?up/i, "portrait"],
];

export function subjectCategory(subject) {
  if (!subject || typeof subject !== "string") return null;
  const s = subject.trim().toLowerCase();
  if (STYLES && Object.prototype.hasOwnProperty.call(STYLES, s)) return null;
  for (const cat of ["character", "animal", "hardware", "space", "map", "history", "landscape", "diagram", "portrait"]) {
    if (s === cat) return cat;
  }
  for (const [re, cat] of SUBJECT_KEYWORDS) {
    if (re.test(subject)) return cat;
  }
  return null;
}

/** Rank every style for a subject. Returns [{id, name, score, reason, verdict}]. */
export function pickStyle(subject, intent = "") {
  const category = subjectCategory(`${subject} ${intent}`.trim());
  const ranked = STYLE_IDS.map((id) => {
    const st = STYLES[id];
    const score = category ? st.fit[category] : 50;
    const worst = st.worst.find((w) => w.subject === category);
    const reason = category
      ? worst
        ? worst.reason
        : score >= FIT_WARN_BELOW
          ? st.best.includes(category)
            ? `${st.name} is built for ${category}: ${st.tagline}`
            : `${st.name} handles ${category} adequately. ${st.tagline}`
          : `${st.name} fits ${category} poorly at ${score}/100: ${st.badAt} ${st.tagline}`
      : `No subject category recognised in "${subject}"; scored neutral. Name the subject (rocket, lion, map, black hole) for a real ranking.`;
    return {
      id,
      name: st.name,
      score,
      reason,
      verdict: score >= FIT_WARN_BELOW ? "ok" : score >= FIT_REFUSE_BELOW ? "warn" : "refuse",
    };
  }).sort((a, b) => b.score - a.score);
  return { subject, category, ranked, top: ranked[0] };
}

/** Top 3 styles for a subject, with fit scores and reasons. */
export function topStyles(subject, intent = "", n = 3) {
  return pickStyle(subject, intent).ranked.slice(0, n);
}

/**
 * Check one chosen style against a subject.
 * Returns {styleId, name, score, verdict, warning, suggestion}.
 * verdict: "ok" | "warn" | "refuse". suggestion is the best style id
 * when the chosen style does not fit.
 */
export function fitFor(subject, styleId, intent = "") {
  const picked = pickStyle(subject, intent);
  const nid = normalizeStyleId(styleId);
  const style = nid ? STYLES[nid] : null;
  if (!style) {
    return { styleId, name: null, score: 0, verdict: "refuse", warning: `Unknown style "${styleId}".`, suggestion: picked.top.id };
  }
  const entry = picked.ranked.find((r) => r.id === nid);
  const suggestion = entry.score >= FIT_WARN_BELOW ? null : picked.top.id;
  const warning =
    entry.score >= FIT_WARN_BELOW
      ? null
      : entry.score >= FIT_REFUSE_BELOW
        ? `${style.name} fits ${picked.category ?? "this subject"} at ${entry.score}/100. ${entry.reason} Best fit is ${picked.top.name} at ${picked.top.score}/100.`
        : `${style.name} does not fit ${picked.category ?? "this subject"} at ${entry.score}/100. ${entry.reason} Draw it in ${picked.top.name} (${picked.top.score}/100) instead, or get an explicit override.`;
  return { styleId: nid, name: style.name, score: entry.score, verdict: entry.verdict, warning, suggestion };
}

export function listStyles() {
  return STYLE_IDS.map((id) => ({
    id,
    name: STYLES[id].name,
    tagline: STYLES[id].tagline,
    origin: STYLES[id].origin,
    best: STYLES[id].best,
  }));
}

export function stylePalette(id) {
  const st = STYLES[normalizeStyleId(id) ?? ""];
  return st ? st.palette : null;
}

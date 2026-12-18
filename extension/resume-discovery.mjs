import {boardsFrom,boardRows} from "./boards.mjs";
import {guideFor, matchingGuides, resumePhrases, titleMatches} from "./roles.mjs";
import {skillSet,assess,boardDetails,rank,technicalSkills} from "./matching.mjs";
export {locationTier} from "./matching.mjs";
import {normalizeSearchPreferences} from "./search.mjs";

export const discoveryAlarm = "resume-job-search";

export function nextSearch(now = new Date()) {
  const next = new Date(now);
  next.setHours(12, 30, 0, 0);
  if (next <= now) next.setHours(18, 0, 0, 0);
  if (next <= now) {
    next.setDate(next.getDate() + 1);
    next.setHours(12, 30, 0, 0);
  }
  return next.getTime();
}

const stopWords = new Set("a an the and or of in for to with at on i ii iii iv senior junior lead principal staff associate intern internship head director manager management specialist professional team experience skills years work business remote hybrid india engineer engineering development global new us uk".split(" "));

function words(text) {
  return text.toLowerCase().replace(/front[ -]end/g, "frontend").replace(/back[ -]end/g, "backend")
    .replace(/full[ -]stack/g, "fullstack").match(/[a-z][a-z0-9+#]*/g) ?? [];
}

export function resumeTerms(text) {
  // Drop contact details before deriving local matching terms.
  const clean = text.replace(/\S+@\S+|https?:\/\/\S+/g, " ");
  const tokens = words(clean);
  const terms = new Set();
  for (let i = 0; i < tokens.length; i++) {
    if (!stopWords.has(tokens[i])) terms.add(tokens[i]);
    if (i && !(stopWords.has(tokens[i - 1]) && stopWords.has(tokens[i]))) terms.add(tokens[i - 1] + " " + tokens[i]);
  }
  for (const phrase of resumePhrases(clean)) terms.add(phrase);
  return [...terms].slice(0, 6000);
}

function titleScore(title, terms) {
  const tokens = words(title);
  let score = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (terms.has(tokens[i]) && !stopWords.has(tokens[i])) score++;
    if (i && terms.has(tokens[i - 1] + " " + tokens[i])) score += 4;
  }
  if (score === 1 && tokens.filter(word => !stopWords.has(word)).length === 1) return 2;
  return score;
}

export async function findResumeJobs(terms, fetcher = fetch, tracked = [], values = {}, boardConfig) {
  const prefs = {...normalizeSearchPreferences(values),blocked:values.blocked};
  const preferred = new Set(resumeTerms([prefs.role, prefs.skills].join(" ")));
  const keywords = new Set(terms);
  const knownSkills = skillSet(terms);
  const guides = matchingGuides(prefs.role, keywords);
  const backendRole = preferred.has("backend") && !guides.length;
  const explicitGuides = guides.length && prefs.role.trim() &&
    prefs.role.split(/[,;|\n]/).filter(part => part.trim()).every(guideFor);
  const stackTerms = technicalSkills.filter(skill => preferred.has(skill.toLowerCase()));
  const known = new Set(tracked.flatMap(job => [job.url, job.company + "/" + job.requisition]));
  const results = await Promise.allSettled(boardsFrom(boardConfig).map(async board => {
    const {company} = board;
    const jobs = await boardRows(board,fetcher);
    return jobs.flatMap(row => {
      if (!row?.id || typeof row.title !== "string" || !/^https:\/\//i.test(row.absolute_url)) return [];
      if (known.has(row.absolute_url) || known.has(company + "/" + row.id)) return [];
      const related = guides.length && titleMatches(row.title, guides);
      if (explicitGuides && !related) return [];
      const job = {company, title:row.title, requisition:String(row.id), url:row.absolute_url,
        location:row.location?.name || "", ...boardDetails(row.content,row.title,backendRole), ...row.details};
      const fit = assess(job,prefs,knownSkills);
      if (fit.reasons.length) return [];
      let score = titleScore(row.title, keywords) + titleScore(row.title, preferred) + (related ? 8 : 0);
      if (backendRole) {
        const title = words(row.title).join(" ");
        if (/\b(intern|internship|staff|principal|director|manager|frontend|mobile|android|ios|qa|sdet|test|support)\b/.test(title)) return [];
        const stack = stackTerms.some(skill => job.preferredSkills?.includes(skill));
        const backend = /\b(backend|microservices|server side|apis?)\b/.test(title);
        if (!backend && !(stack && /\b(software|sde|developer|platform|java|jvm)\b/.test(title))) return [];
        score += (stack ? 8 : 0) + (backend ? 4 : 0) + (/\bii\b/.test(title) ? 2 : 0);
      }
      if (score < 2) return [];
      const description = new Set(words(String(row.content ?? "")));
      for (const term of preferred) if (description.has(term)) score++;
      return [{fit,score,updated:Date.parse(row.updated_at) || 0,job}];
    });
  }));
  const available = results.filter(r => r.status === "fulfilled");
  const failed = results.length - available.length;
  if (!available.length) throw new Error("Employer boards unavailable.");
  const matches = available.flatMap(r => r.value).sort((a, b) => a.fit.tier - b.fit.tier || Number(b.fit.preferred)-Number(a.fit.preferred) || b.score - a.score || rank(a,b) || b.updated - a.updated);
  return {jobs: matches.slice(0, 12).map(match => match.job), failed};
}

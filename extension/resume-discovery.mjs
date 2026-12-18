import {normalizeSearchPreferences} from "./search.mjs";

// Greenhouse board tokens are public identifiers used on the employer's careers page.
const boards = {mongodb: "MongoDB", gitlab: "GitLab", stripe: "Stripe", razorpay: "Razorpay", elastic: "Elastic", cloudflare: "Cloudflare"};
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
  const tokens = words(text.replace(/\S+@\S+|https?:\/\/\S+/g, " "));
  const terms = new Set();
  for (let i = 0; i < tokens.length; i++) {
    if (!stopWords.has(tokens[i])) terms.add(tokens[i]);
    if (i && !(stopWords.has(tokens[i - 1]) && stopWords.has(tokens[i]))) terms.add(tokens[i - 1] + " " + tokens[i]);
  }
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

function locationName(value) {
  return value.toLowerCase().replace(/\bgurgaon\b/g, "gurugram").replace(/\bbangalore\b/g, "bengaluru").replace(/[^a-z0-9]+/g, " ").trim();
}

function matchesPlace(place, label) {
  const name = locationName(place);
  if (!name) return false;
  if (name === "delhi ncr") return /\b(delhi|gurugram|noida|faridabad|ghaziabad|ncr)\b/.test(label);
  if (["remote india", "india remote"].includes(name)) return /\bindia\b/.test(label) && /\bremote\b/.test(label) && !/\b(hybrid|onsite|office)\b/.test(label);
  return (" " + label + " ").includes(" " + name + " ");
}

// Public board descriptions sometimes state Indian annual compensation directly.
function disclosedLpa(content) {
  const plain = String(content ?? "").replace(/&lt;[^&]*?&gt;|<[^>]*>/gi, " ").replace(/&nbsp;/gi, " ");
  const matches = plain.matchAll(/(?:₹|INR|Rs\.?)?\s*(\d+(?:\.\d+)?)\s*(?:LPA\s*)?(?:[-–—]|to)\s*(?:₹|INR|Rs\.?)?\s*(\d+(?:\.\d+)?)\s*(?:LPA|lakhs? per annum)\b/gi);
  const ranges = Array.from(matches, match => Number(match[2]));
  if (ranges.length) return Math.max(...ranges);
  const single = plain.match(/(?:salary|CTC|compensation|budget)\s*[:=-]?\s*(?:₹|INR|Rs\.?)?\s*(\d+(?:\.\d+)?)\s*LPA\b/i);
  return single ? Number(single[1]) : null;
}

export function locationTier(location, prefs, maxLpa = null) {
  const places = prefs.locations.split(/[,;|]/).filter(s => s.trim());
  const label = locationName(location);
  const index = places.findIndex(place => matchesPlace(place, label));
  if (!prefs.includeUnlisted && maxLpa === null) return -1;
  if (index >= 0) return index;
  if (prefs.relocation.split(/[,;|]/).some(place => matchesPlace(place, label))) {
    return prefs.relocationMin && maxLpa !== null && maxLpa >= Number(prefs.relocationMin) ? places.length : -1;
  }
  return places.length || prefs.relocation ? -1 : 0;
}

export async function findResumeJobs(terms, fetcher = fetch, tracked = [], values = {}) {
  const prefs = normalizeSearchPreferences(values);
  const preferred = new Set(resumeTerms([prefs.role, prefs.skills].join(" ")));
  const keywords = new Set(terms);
  const javaBackend = preferred.has("java") && preferred.has("backend");
  const target = Number(prefs.experience.match(/target\s+(\d+)\+?\s+years?/i)?.[1]);
  const known = new Set(tracked.flatMap(job => [job.url, job.company + "/" + job.requisition]));
  const results = await Promise.allSettled(Object.entries(boards).map(async ([token, company]) => {
    const response = await fetcher("https://boards-api.greenhouse.io/v1/boards/" + token + "/jobs?content=true", {
      credentials: "omit", redirect: "error", signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error(company);
    const {jobs} = await response.json();
    return jobs.flatMap(row => {
      if (!row?.id || typeof row.title !== "string" || !/^https:\/\//i.test(row.absolute_url)) return [];
      if (known.has(row.absolute_url) || known.has(company + "/" + row.id)) return [];
      const tier = locationTier(row.location?.name || "", prefs, disclosedLpa(row.content));
      if (tier < 0) return [];
      let score = titleScore(row.title, keywords) + titleScore(row.title, preferred);
      if (javaBackend) {
        const title = words(row.title).join(" ");
        if (/\b(intern|internship|staff|principal|director|manager|frontend|mobile|android|ios|qa|sdet|test|support)\b/.test(title)) return [];
        const body = String(row.content ?? "").replace(/&lt;.*?&gt;|<[^>]*>/gi, " ");
        const minimum = body.match(/\b(\d+)\s*(?:\+|[-–]\s*\d+)?\s*years? (?:of )?(?:relevant |professional |industry |software development )*experience\b/i);
        if (target && Number(minimum?.[1]) > target) return [];
        const stack = /\b(java|jvm|spring boot)\b/i.test(title + " " + body);
        const backend = /\b(backend|microservices|server side|apis?)\b/.test(title);
        if (!backend && !(stack && /\b(software|sde|developer|platform|java|jvm)\b/.test(title))) return [];
        score += (stack ? 8 : 0) + (backend ? 4 : 0) + (/\bii\b/.test(title) ? 2 : 0);
      }
      if (score < 2) return [];
      const description = new Set(words(String(row.content ?? "")));
      for (const term of preferred) if (description.has(term)) score++;
      return [{tier, score, updated: Date.parse(row.updated_at) || 0, job: {company, title: row.title,
        requisition: String(row.id), url: row.absolute_url, location: row.location?.name || ""}}];
    });
  }));
  const available = results.filter(r => r.status === "fulfilled");
  const failed = results.length - available.length;
  if (!available.length) throw new Error("Employer boards unavailable.");
  const matches = available.flatMap(r => r.value).sort((a, b) => a.tier - b.tier || b.score - a.score || b.updated - a.updated);
  return {jobs: matches.slice(0, 12).map(match => match.job), failed};
}

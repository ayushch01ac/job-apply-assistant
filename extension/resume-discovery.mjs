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

export async function findResumeJobs(terms, fetcher = fetch, tracked = []) {
  const keywords = new Set(terms);
  const known = new Set(tracked.flatMap(job => [job.url, job.company + "/" + job.requisition]));
  const results = await Promise.allSettled(Object.entries(boards).map(async ([token, company]) => {
    const response = await fetcher("https://boards-api.greenhouse.io/v1/boards/" + token + "/jobs", {
      credentials: "omit", redirect: "error", signal: AbortSignal.timeout(10000)
    });
    if (!response.ok) throw new Error(company);
    const {jobs} = await response.json();
    return jobs.flatMap(row => {
      if (!row?.id || typeof row.title !== "string" || !/^https:\/\//i.test(row.absolute_url)) return [];
      if (known.has(row.absolute_url) || known.has(company + "/" + row.id)) return [];
      const score = titleScore(row.title, keywords);
      if (score < 2) return [];
      return [{score, updated: Date.parse(row.updated_at) || 0, job: {company, title: row.title,
        requisition: String(row.id), url: row.absolute_url, location: row.location?.name || ""}}];
    });
  }));
  const available = results.filter(r => r.status === "fulfilled");
  const failed = results.length - available.length;
  if (!available.length) throw new Error("Employer boards unavailable.");
  const matches = available.flatMap(r => r.value).sort((a, b) => b.score - a.score || b.updated - a.updated);
  return {jobs: matches.slice(0, 12).map(match => match.job), failed};
}

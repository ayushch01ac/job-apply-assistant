import {trackedIndex} from "./review.mjs";
import {boardsFrom,boardRows} from "./boards.mjs";
import {guideFor, matchingGuides, resumePhrases, titleMatches} from "./roles.mjs";
import {locationTier,skillSet,assess,boardDetails,rank,technicalSkills} from "./matching.mjs";
import {canonical,webUrl} from "./model.mjs";
export {locationTier};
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

export const searchLimit = 20;

function primaryReason(reasons) {
  if (reasons.includes("Excluded employer")) return "excluded";
  if (reasons.includes("Past closing date")) return "closed";
  if (reasons.includes("Experience minimum too high")) return "experience";
  if (reasons.includes("Below salary target") || reasons.includes("Pay undisclosed")) return "salary";
  return "location";
}

// Process each response before taking another board, so only a few full
// descriptions are in memory at a time. Keep the counts even on partial runs.
export async function findResumeJobs(terms, fetcher = fetch, tracked = [], values = {}, boardConfig, portalResults = [], signal, progress, priorReview=new Set(), dismissed=new Set()) {
  const prefs = {...normalizeSearchPreferences(values),blocked:values.blocked};
  const preferred = new Set(resumeTerms([prefs.role, prefs.skills].join(" ")));
  const keywords = new Set(terms);
  const knownSkills = skillSet(terms);
  const guides = matchingGuides(prefs.role, keywords);
  const backendRole = preferred.has("backend") && !guides.length;
  const explicitGuides = guides.length && prefs.role.trim() &&
    prefs.role.split(/[,;|\n]/).filter(part => part.trim()).every(guideFor);
  const stackTerms = technicalSkills.filter(skill => preferred.has(skill.toLowerCase()));
  const known=new Set();
  const isTracked=trackedIndex(tracked);
  const boards=boardsFrom(boardConfig);
  const sources=[], matches=[], reviews=[];
  const rechecked=new Set();
  const dates={};
  const now=Date.now();
  const cutoff=now-14*86400000;
  const places=prefs.locations.split(/[,;|]/).filter(s=>s.trim()).length;
  const relocation=place=>prefs.relocation && prefs.relocationMin &&
    locationTier(place,prefs,Number(prefs.relocationMin))===places;
  const mayMatch=boards.length>24 && prefs.locations ? row=>
    !(Date.parse(row.first_published)<cutoff) &&
    locationTier(row.location?.name || "",prefs,Number(prefs.relocationMin)||0)>=0 : undefined;
  function consider(row,source) {
    const company=source.portal ? row?.company : source.name;
    if (!company || !row?.id || typeof row.title!=="string" || !row.title.trim() ||
        !webUrl(row.absolute_url) || row.absolute_url.length>2000 ||
        /\/careers\/success\//i.test(row.absolute_url)) return "invalid";
    const key=canonical(row.absolute_url);
    if (!rechecked.has(key)) {
      const date=row.details?.postedDate;
      const bucket=!date ? "undated" : Date.parse(date)<cutoff ? "older" : date;
      dates[bucket]=(dates[bucket]||0)+1;
      rechecked.add(key);
    }
    if (row.closed) return "closed";
    if (known.has(key) || dismissed.has(key) || isTracked({url:row.absolute_url,company,requisition:source.portal ? "" : String(row.id)})) return "duplicate";
    if (row.details?.postedDate && Date.parse(row.details.postedDate)<cutoff) return "older";
    const location=row.location?.name || "";
    const tier=locationTier(location,prefs,Number(prefs.relocationMin)||0);
    if (tier<0 && !(source.portal && !location)) return "location";
    const related = guides.length && titleMatches(row.title, guides);
    if (explicitGuides && !related) return "role";
    const job={company,title:row.title,requisition:source.portal ? "" : String(row.id),url:row.absolute_url,
      location,...boardDetails(row.content,row.title,backendRole),...row.details};
    const fit=assess(job,prefs,knownSkills);
    const checkPay=prefs.includeUnlisted && job.salaryType==="unlisted" && relocation(location);
    const reasons=fit.reasons.filter(r=>!(r==="Outside location or relocation budget" &&
      (checkPay || (source.portal && !location))));
    if (reasons.length) return relocation(location) && reasons.length===1 && reasons[0].startsWith("Outside") ?
      "salary" : primaryReason(reasons);
    let score = titleScore(row.title, keywords) + titleScore(row.title, preferred) + (related ? 8 : 0);
    if (backendRole) {
      const title = words(row.title).join(" ");
      if (/\b(intern|internship|staff|principal|director|manager|frontend|mobile|android|ios|qa|sdet|test|support)\b/.test(title)) return "role";
      const stack = stackTerms.some(skill => job.preferredSkills?.includes(skill));
      const backend = /\b(backend|microservices|server side|apis?)\b/.test(title);
      if (!backend && !(stack && /\b(software|sde|developer|platform|java|jvm)\b/.test(title))) return "role";
      score += (stack ? 8 : 0) + (backend ? 4 : 0) + (/\bii\b/.test(title) ? 2 : 0);
    }
    if (score < 2) return "role";
    const description = new Set(words(String(row.content ?? "")));
    for (const term of preferred) if (description.has(term)) score++;
    const age=(now-Date.parse(job.postedDate))/86400000;
    const freshness=age<=3 ? 0 : age<=7 ? 1 : Number.isFinite(age) ? 2 : 3;
    const entry={fit,score,tier:tier<0 ? places+1 : tier,freshness,updated:Date.parse(row.updated_at)||0,job,source};
    known.add(key);
    if (checkPay || source.portal) {
      entry.reason=[source.portal && "Check listing and eligibility",checkPay && "Confirm relocation budget"].filter(Boolean).join(" · ");
      reviews.push(entry);
    } else matches.push(entry);
    return null;
  }
  const count=(source,outcome)=>source.counts[outcome]=(source.counts[outcome]||0)+1;
  function collect(source,rows) {
    source.total=rows.length;
    for (const row of rows) {
      let outcome;
      try { outcome=consider(row,source); } catch { outcome="invalid"; }
      if (outcome) count(source,outcome);
    }
  }
  const pending=boards.values();
  let completed=0;
  async function scan() {
    for (const board of pending) {
      const source={name:board.company,counts:{},total:0};
      sources.push(source);
      if (signal?.aborted) {source.error="Time limit";continue;}
      try {
        const rows=await boardRows(board,fetcher,signal,mayMatch);
        collect(source,rows);
      } catch { source.error=signal?.aborted ? "Time limit" : "Board unavailable"; }
      completed++;
      if (completed===boards.length || completed%10===0) await progress?.(completed,boards.length);
    }
  }
  await Promise.all(Array.from({length:Math.min(6,boards.length)},scan));
  for (const {rows,...site} of portalResults) {
    const source={...site,counts:{}};
    sources.push(source);
    collect(source,rows);
  }
  const compare=(a,b)=>a.tier-b.tier || a.freshness-b.freshness || Number(b.fit.preferred)-Number(a.fit.preferred) ||
    b.score-a.score || rank(a,b) || b.updated-a.updated || a.job.url.localeCompare(b.job.url);
  function shortlist(entries,outcome) {
    entries.sort((a,b)=>outcome==="review" ?
      Number(priorReview.has(canonical(a.job.url)))-Number(priorReview.has(canonical(b.job.url))) || compare(a,b) :
      compare(a,b)).forEach(({source},i)=>count(source,i<searchLimit ? outcome : "overflow"));
    return entries.slice(0,searchLimit);
  }
  const jobs=shortlist(matches,"matched").map(m=>m.job);
  const review=shortlist(reviews,"review").map(({job,reason,source})=>({job,reason,site:source.name}));
  // Eligible overflow should not evict a previously saved lead.
  for (const {job} of reviews.slice(searchLimit)) rechecked.delete(canonical(job.url));
  const failed=sources.filter(s=>s.error).length;
  const report={at:now,dates,sources,failed,total:sources.reduce((n,s)=>n+s.total,0),counts:{}};
  for (const source of sources) for (const [key,n] of Object.entries(source.counts))
    report.counts[key]=(report.counts[key]||0)+n;
  return {jobs,review,failed,report,rechecked};
}

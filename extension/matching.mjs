import {matchingGuides, roleSkills, titleMatches} from "./roles.mjs";
import {normalizeSearchPreferences} from "./search.mjs";

const cleanList = values => Array.isArray(values) ? [...new Set(values.filter(v => typeof v === "string" &&
  /^[\p{L}\d +#./&()-]{1,50}$/u.test(v)).map(v => v.trim()).filter(Boolean))].slice(0, 24) : [];
const dateOnly = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().startsWith(value);

// Never accept a fit score, personal answers or automation state from an assistant.
export function publicDetails(row) {
  const out = {};
  for (const key of ["experienceMin","experienceMax","salaryMinLpa","salaryMaxLpa"]) {
    const value = row?.[key];
    if (Number.isFinite(value) && value >= 0 && value <= (key.startsWith("salary") ? 10000 : 80)) out[key] = value;
  }
  if (out.experienceMin > out.experienceMax) delete out.experienceMax;
  if (out.salaryMinLpa > out.salaryMaxLpa) {
    delete out.salaryMinLpa;
    delete out.salaryMaxLpa;
  }
  if (["disclosed","inferred","unlisted"].includes(row?.salaryType)) out.salaryType = row.salaryType;
  if (out.salaryType === "inferred" && dateOnly(row.budgetDate) && Date.parse(row.budgetDate) <= Date.now()+86400000 &&
      typeof row.budgetUrl === "string" && row.budgetUrl.length <= 1000 && URL.canParse(row.budgetUrl)) {
    const url = new URL(row.budgetUrl);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port) {
      out.budgetUrl = url.href;
      out.budgetDate = row.budgetDate;
    }
  }
  if (out.salaryType !== "disclosed" && !out.budgetUrl) {
    delete out.salaryMinLpa;
    delete out.salaryMaxLpa;
  }
  for (const key of ["requiredSkills","preferredSkills"]) {
    const skills = cleanList(row?.[key]);
    if (skills.length) out[key] = skills;
  }
  for (const key of ["postedDate","expiresOn"]) if (dateOnly(row?.[key])) out[key] = row[key];
  if (/^(remote|hybrid|onsite|on-site)$/i.test(row?.workMode)) out.workMode = row.workMode;
  return out;
}

export const technicalSkills = ["Java", "Spring Boot", "Kafka", "Redis", "MySQL", "PostgreSQL", "MongoDB", "Hibernate",
  "Python", "React", "TypeScript", "Docker", "Kubernetes", "AWS", "Go", "Rust", "C++", "Azure", "GCP", "Django",
  "Node", "SQL", "JavaScript", "C#", "Ruby", "Angular", "Excel", "Figma", "Tableau", "Kotlin", "Swift", "Scala", "GraphQL"];
export const vocabulary = [...new Set([...technicalSkills, ...roleSkills])];
const canonical = text => text.toLowerCase().replace(/spring[ -]?boot/g,"spring boot").replace(/\bpostgres\b/g,"postgresql")
  .replace(/\bk8s\b/g,"kubernetes").replace(/\bnode\.?js\b/g,"node").replace(/back[ -]end/g,"backend")
  .replace(/front[ -]end/g,"frontend").replace(/[^\p{L}\d+#]+/gu," ").trim();
const split = text => text.split(/[,;|\n]/).map(canonical).filter(Boolean);
const has = (text, word) => Boolean(word) && (" "+text+" ").includes(" "+word+" ");
const companyName = text => canonical(text).replace(/ (?:private limited|pvt ltd|limited|inc|ltd|llp)$/,"");

// Compile once per worker, rather than normalizing every skill for each vacancy.
const patterns = skills => skills.map(skill => [skill, canonical(skill)]);
const technicalPatterns = patterns(technicalSkills);
const allPatterns = patterns(vocabulary);

export function boardDetails(content, title, backendOnly = false) {
  const plain = String(content ?? "").replace(/&lt;.*?&gt;|<[^>]*>|&nbsp;/gi," ").replace(/\s+/g," ");
  const years = plain.match(/\b(\d+(?:\.\d+)?)\s*(?:\+|(?:[-–—]|to)\s*(\d+))?\s*(?:years?|yrs?) (?:of )?(?:relevant |professional |industry |work |software development )*experience\b/i);
  const pay = plain.match(/(\d+(?:\.\d+)?)\s*(?:LPA\s*)?(?:[-–—]|to)\s*(?:₹|INR|Rs\.?)?\s*(\d+(?:\.\d+)?)\s*(?:LPA|lakhs? per annum)\b/i);
  const single = plain.match(/(?:salary|CTC|compensation|budget)\s*[:=-]?\s*(?:₹|INR|Rs\.?)?\s*(\d+(?:\.\d+)?)\s*(?:LPA|lakhs? per annum)\b/i);
  const text = " " + canonical(title+" "+plain) + " ";
  const preferredSkills = [];
  for (const [skill, name] of backendOnly ? technicalPatterns : allPatterns) {
    if (text.includes(" " + name + " ")) preferredSkills.push(skill);
  }
  return publicDetails({experienceMin:Number(years?.[1]),experienceMax:Number(years?.[2]),
    salaryMinLpa:Number(pay?.[1] ?? single?.[1]),salaryMaxLpa:Number(pay?.[2] ?? single?.[1]),
    salaryType:pay || single ? "disclosed" : "unlisted", preferredSkills});
}

export const skillSet = terms=>new Set((terms??[]).map(canonical));

export function localPreferences(values, jobs, employer, now=Date.now()) {
  const prefs=normalizeSearchPreferences(values);
  const blocked=new Set(split(prefs.excludedCompanies).map(companyName));
  if (prefs.excludeCurrent && employer) blocked.add(companyName(employer));
  if (+prefs.cooldownDays) for (const job of jobs) {
    if (job.status==="Rejected" && job.rejectedAt>now-Number(prefs.cooldownDays)*86400000)
      blocked.add(companyName(job.company));
  }
  return {...prefs,blocked};
}

export function assess(job, values = {}, terms = [], now = Date.now()) {
  const prefs = normalizeSearchPreferences(values);
  const company = companyName(job.company);
  const preferred = split(prefs.preferredCompanies).map(companyName).includes(company);
  const denied = values?.blocked?.has(company) || split(prefs.excludedCompanies).map(companyName).includes(company);
  const target = experienceLimit(prefs.experience);
  const minimum = numericTarget(prefs.compensation);
  const salary = job.salaryType === "disclosed" || (job.salaryType === "inferred" && job.budgetUrl && prefs.includeUnlisted)
    ? job.salaryMaxLpa ?? job.salaryMinLpa ?? null : null;
  const tier = locationTier([job.location,job.workMode].filter(Boolean).join(" "),prefs,salary);
  const reasons = [];
  if (denied) reasons.push("Excluded employer");
  if (job.expiresOn && Date.parse(job.expiresOn)+86400000 <= now) reasons.push("Past closing date");
  if (!prefs.includeUnlisted && salary === null) reasons.push("Pay undisclosed");
  if (salary !== null && salary < minimum) reasons.push("Below salary target");
  if (target !== null && job.experienceMin > target) reasons.push("Experience minimum too high");
  if (tier < 0 && (prefs.locations || prefs.relocation)) reasons.push("Outside location or relocation budget");
  const known = terms instanceof Set ? terms : skillSet(terms);
  const skills = [...new Set([...(job.requiredSkills ?? []),...(job.preferredSkills ?? [])])];
  const matched = skills.filter(s=>known.has(canonical(s)));
  const missing = skills.filter(s=>!known.has(canonical(s)));
  const title = canonical(job.title);
  const roles = split(prefs.role).map(role=>role.split(" ").filter(w=>!["and","or","ii","iii"].includes(w)));
  let roleFit = roles.length ? Math.max(...roles.map(words=>words.filter(w=>has(title,w)).length/(words.length || 1))) : null;
  if (roleFit !== null && roleFit < 1 && !roles.some(words => words.includes("backend"))) {
    const guides = matchingGuides(prefs.role, known);
    if (guides.length && titleMatches(title, guides)) roleFit = 1;
  }
  const age = (now-Date.parse(job.postedDate))/86400000;
  const weights=prefs.weights.split(",").map(Number);
  const factors = [
    ["Skills",skills.length && known.size ? matched.length/skills.length : null],
    ["Role",roleFit], ["Experience",target !== null && job.experienceMin != null ? +(target>=job.experienceMin) : null],
    ["Pay",minimum && salary !== null ? +(salary>=minimum) : null],
    ["Location",prefs.locations ? (tier<0 ? 0 : 1/(tier+1)) : null],
    ["Freshness",Number.isFinite(age) ? age<=3 ? 1 : age<=7 ? .5 : 0 : null]
  ].map(([name,fraction],i)=>[name,weights[i],fraction]).filter(([,weight,factor])=>weight && factor !== null);
  const possible = factors.reduce((n,[,w])=>n+w,0);
  const points = factors.reduce((n,[,w,f])=>n+w*f,0);
  return {tier,preferred,matched,missing,reasons,possible,score:possible ? Math.round(points/possible*100) : null,
    breakdown:factors.map(([label,w,f])=>label+" "+Math.round(w*f)+"/"+w).join(" · ")};
}

export function rank(a,b) {
  return a.fit.reasons.length-b.fit.reasons.length || a.fit.tier-b.fit.tier ||
    Number(b.fit.preferred)-Number(a.fit.preferred) || (b.fit.score ?? -1)-(a.fit.score ?? -1);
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

export function experienceLimit(text) {
  const match = text.match(/(?:target\s+)?(\d+(?:\.\d+)?)(?:\s*(?:[-–]|to)\s*(\d+(?:\.\d+)?))?\s*\+?\s*(?:years?|yrs?|$)/i);
  return match ? Number(match[2] ?? match[1]) : null;
}

export function numericTarget(text) {
  return Number(text.match(/(\d+(?:\.\d+)?)\s*\+?\s*(?:lpa|lakhs?|\s*[-–]|$)/i)?.[1] ?? 0);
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


import {publicDetails} from "./matching.mjs";
import {combineRuns, normalizeRuns} from "./runs.mjs";

export const additionalProfileFields = {
  javaYears:"", springYears:"", workMode:"", switchReason:"", answerBank:"",
  currentCtcLpa: "",
  noticePeriodDays: "",
  experienceYears: "",
  preferredLocation: "",
  portfolio: ""
};

export const defaultProfile = {
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
  city: "",
  country: "",
  linkedin: "",
  github: "",
  employer: "",
  currentTitle: "",
  joiningDate: "",
  expectedCtcLpa: "",
  ...additionalProfileFields
};

export const statuses = ["Queued", "Needs review", "Applied", "Recruiter contacted", "Assessment", "Interview", "Offer", "Accepted", "Rejected", "Closed", "Skipped"];
export const queuedAutofillOrigin = "https://*/*";

export function webUrl(value) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:" && !url.username && !url.password && !url.port) return url;
  } catch {
    return null;
  }
  return null;
}

// Opening a tab, restoring history or recording any attempt takes a role out
// of background processing, even if the user later changes its status to Queued.
export function canScheduleJob(job) {
  return job?.status === "Queued" && !job.applicationMethod && !job.launched &&
    !job.runs?.length && !job.appliedDate && Boolean(webUrl(job.url));
}

export function syncBlock(sync) {
  if (sync.paused) return "Searches and imports are paused.";
  if (!sync.enabled) return "Imports are off.";
  if (sync.importOnly) return "Import only is on.";
  return "";
}

export function portal(value) {
  const host = webUrl(value)?.hostname ?? "";
  if (host.endsWith(".keka.com")) return "Keka";
  if (host.endsWith(".myworkdayjobs.com")) return "Workday";
  if (["job-boards.greenhouse.io", "boards.greenhouse.io"].includes(host)) return "Greenhouse";
  if (["jobs.lever.co", "jobs.eu.lever.co"].includes(host)) return "Lever";
  if (host === "jobs.ashbyhq.com") return "Ashby";
  if (["jobs.smartrecruiters.com", "careers.smartrecruiters.com"].includes(host)) return "SmartRecruiters";
  return "";
}

export function portalJobId(value) {
  const url = webUrl(value);
  if (!url) return "";
  const path = url.pathname;
  switch (portal(value)) {
    case "Keka":
      return path.match(/\/careers\/(?:applyjob|jobdetails|success)\/(\d+)/i)?.[1] ?? "";
    case "Workday":
      return path.match(/_([a-z0-9]+(?:-[a-z0-9]+)*\d|\d+)(?:\/|$)/i)?.[1] ?? "";
    case "Greenhouse":
      return path.match(/\/jobs\/(\d+)/i)?.[1] ?? url.searchParams.get("gh_jid") ?? "";
    case "Lever":
    case "Ashby":
      return path.match(/\/([\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12})(?:\/|$)/i)?.[1] ?? "";
    case "SmartRecruiters":
      return path.match(/\/(\d{10,})(?:[-/]|$)/)?.[1] ?? "";
    default:
      return "";
  }
}

function clean(value, maxLength = 250) {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}

function cmp(value) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function companyKey(value) {
  return cmp(value.replace(/\s+(?:private limited|pvt\.?\s+ltd\.?|limited|ltd\.?|llp|inc\.?)$/i, ""));
}

export function canonical(value) {
  const url = webUrl(value);
  if (!url) return "";
  const platform = portal(value);
  const req = portalJobId(value);
  if (platform && req) return `${url.hostname}/${cmp(req)}`;
  if (/(^|\.)naukri\.com$/.test(url.hostname)) {
    const id=url.pathname.match(/\/job-listings-.*-(\d+)\/?$/)?.[1];
    if (id) return "naukri.com/job/"+id;
  }
  if (/(^|\.)linkedin\.com$/.test(url.hostname)) {
    const id = url.pathname.match(/\/jobs\/view\/(?:[^/]+-)?(\d+)\/?$/i)?.[1];
    if (id) return `linkedin.com/jobs/view/${id}`;
  }
  const relevant = [...url.searchParams].filter(([key]) =>
    !key.startsWith("utm_") && !["source", "gh_src", "ref", "trk"].includes(key.toLowerCase())
  ).sort(([a], [b]) => a.localeCompare(b));
  const query = new URLSearchParams(relevant).toString();
  return url.hostname + url.pathname.replace(/\/$/, "") + (query ? "?" + query : "") + url.hash;
}

export function requisitionKeys(job) {
  const company=companyKey(job.company??"");
  if (!company) return [];
  return [job.requisition??"",portalJobId(job.url),...(job.aliases??[])]
    .map(cmp).filter(Boolean).map(id=>company+"/"+id);
}

function sameJob(a, b) {
  const aUrl = canonical(a.url);
  if (aUrl && aUrl === canonical(b.url)) return true;
  const ids=requisitionKeys(a);
  return ids.length>0 && requisitionKeys(b).some(id=>ids.includes(id));
}

export function todayLocal(now = new Date(), timeZone) {
  const parts = new Intl.DateTimeFormat("en", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(now);
  const fields = Object.fromEntries(parts.map(({type, value}) => [type, value]));
  return `${fields.year}-${fields.month}-${fields.day}`;
}

export function normalizeJob(input) {
  if (!input || typeof input !== "object") throw new Error("Each job needs a company and title.");
  const company = clean(input.company);
  const title = clean(input.title);
  const requisition = clean(input.requisition);
  const url = clean(input.url, 2000);
  if (!company || !title) throw new Error("Each job needs a company and title.");
  if (url && !webUrl(url)) throw new Error(`Use a valid HTTPS application link for ${company}.`);
  if (/\/careers\/success\//i.test(webUrl(url)?.pathname ?? "")) {
    throw new Error(`Use the application listing for ${company}, before the confirmation page.`);
  }
  if (!url && !requisition) throw new Error(`Add a requisition ID or application link for ${company}.`);
  return {
    id: /^[\da-f-]{36}$/i.test(input.id ?? "") ? input.id : crypto.randomUUID(),
    ...publicDetails(input), company, title, requisition, url,
    ...(["email", "manual"].includes(input.applicationMethod) ? {applicationMethod: input.applicationMethod} : {}),
    location: clean(input.location),
    aliases: Array.isArray(input.aliases) ? input.aliases.map(value => clean(value)).filter(Boolean).slice(0, 15) : [],
    status: statuses.includes(input.status) ? input.status : "Queued",
    appliedDate: typeof input.appliedDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(input.appliedDate) ? input.appliedDate : "",
    milestones:Array.isArray(input.milestones)?input.milestones.filter(s=>statuses.includes(s)).slice(0,statuses.length):[],
    ...Object.fromEntries(["appliedAt","statusAt","activityAt"].filter(key=>
      Number.isSafeInteger(input[key]) && input[key]>0 && input[key]<253402214400000
    ).map(key=>[key,input[key]])),
    rejectedAt:Number.isFinite(input.rejectedAt)?input.rejectedAt:0,
    notes: clean(input.notes,2000), bookmark:input.bookmark===true,
    remindAt:Number.isFinite(input.remindAt) && input.remindAt>0 && input.remindAt<253402214400000 ? input.remindAt : 0, reminded:input.reminded===true,
    resumeUsed:clean(input.resumeUsed,180),
    evidence: clean(input.evidence, 500),
    ...(["board","chat","library","desktop","manual"].includes(input.source) ? {source:input.source} : {}),
    discoveredAt: Number.isFinite(input.discoveredAt) ? input.discoveredAt : Date.now(),
    scheduled: input.scheduled === true,
    launched: input.launched === true,
    runs: normalizeRuns(input.runs)
  };
}

function mergedDetails(saved, incoming) {
  const details=publicDetails(incoming);
  // Keep one coherent salary and evidence record. A missing or inferred
  // amount must never overwrite a previously disclosed employer range.
  const payKeys=["salaryType","salaryMinLpa","salaryMaxLpa","budgetDate","budgetUrl"];
  const freshPay=details.salaryMaxLpa!=null || details.salaryMinLpa!=null;
  const usePay=freshPay && (details.salaryType==="disclosed" || saved.salaryType!=="disclosed");
  const base={...saved};
  for (const key of payKeys) {
    if (usePay) delete base[key];
    else delete details[key];
  }
  return {...base,...details};
}

export function mergeJobs(existing, inputs, onInvalid) {
  const jobs = [...existing];
  let added = 0;
  let duplicates = 0;
  for (const [rowIndex, raw] of inputs.entries()) {
    let job;
    try {
      job = normalizeJob(raw);
    } catch (error) {
      if (!onInvalid) throw error;
      onInvalid(`Row ${rowIndex + 1}: ${error.message}`);
      continue;
    }
    const index = jobs.findIndex(saved => sameJob(saved, job));
    if (index < 0) {
      jobs.push(jobs.some(saved => saved.id === job.id) ? { ...job, id: crypto.randomUUID() } : job);
      added++;
      continue;
    }
    const saved = jobs[index];
    jobs[index] = {
      ...mergedDetails(saved,job),
      location:saved.location || job.location,
      url: saved.url || job.url,
      ...(["email", "manual"].includes(job.applicationMethod) ? {applicationMethod: job.applicationMethod, url: job.url || saved.url} : {}),
      requisition: saved.requisition || job.requisition,
      aliases: [...new Set([...saved.aliases, ...job.aliases])].slice(0, 15),
      runs: combineRuns(saved.runs, job.runs)
    };
    duplicates++;
  }
  return { jobs, added, duplicates };
}

export function parseBatch(raw, onInvalid) {
  const source = raw.trim().replace(/^```(?:tsv|text|json)?\s*\n([\s\S]*?)\n```$/i, "$1");
  if (!source) throw new Error("Paste a job batch or a tracker backup.");
  if (source.length > 4_000_000) throw new Error("This import is too large.");
  if (source.startsWith("[") || source.startsWith("{")) {
    const value = JSON.parse(source);
    const jobs = Array.isArray(value) ? value : value.jobs;
    if (!Array.isArray(jobs) || jobs.length === 0) throw new Error("No jobs were found in the JSON.");
    return jobs;
  }
  const rows = source.split(/\r?\n/).filter(line => line.trim());
  if (rows[0].split("\t")[0].trim().toLowerCase() === "company") rows.shift();
  if (!rows.length) throw new Error("No jobs were found in the batch.");
  return rows.flatMap((line, index) => {
    const [company, title, location, requisition, url] = line.split("\t").map(value => value.trim());
    if (!url) {
      const reason = `Row ${index + 1}: Use five tab-separated columns: Company, Role, Location, Requisition, Apply URL.`;
      if (!onInvalid) throw new Error(reason);
      onInvalid(reason);
      return [];
    }
    const job = {company, title, location, requisition, url};
    if (onInvalid) {
      try {
        normalizeJob(job);
      } catch (error) {
        onInvalid(`Row ${index + 1}: ${error.message}`);
        return [];
      }
    }
    return [job];
  });
}

export function normalizeProfile(values) {
  return Object.fromEntries(Object.keys(defaultProfile).map(key => [key, clean(values?.[key],key==="answerBank"?4000:250)]));
}

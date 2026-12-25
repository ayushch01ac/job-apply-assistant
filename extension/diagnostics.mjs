import {analytics} from "./insights.mjs";
import {portal,webUrl} from "./model.mjs";

export const retention=20*86400000;
export const reasons={
  salary:"Salary too low",stack:"Technology mismatch",experience:"Experience mismatch",
  location:"Location mismatch",company:"Company preference",applied:"Already applied",
  expired:"Expired listing",description:"Poor description",other:"Other"
};
const categories=new Set(("firstName lastName fullName email phone phoneCode city country linkedin portfolio preferredLocation github employer currentTitle joiningDate javaYears springYears currentCtcLpa expectedCtcLpa noticePeriodDays noticePeriod workMode experienceYears unknown").split(" "));
const outcomes=new Set(["filled","unmapped","empty","edited","manual","changed","revised","selection","rejected"]);
// Restrict independently opened tabs to job areas of supported portals.
const jobSites = [
  ["www.linkedin.com",/^\/jobs(?:\/|$)/i],
  ["www.naukri.com",/^\/(?:job-listings-|(?:[^/]+-)?jobs(?:-|\/|$)|mnjuser\/(?:recommendedjobs|jobs)|apply(?:\/|$))/i],
  ["*.keka.com",/^\/careers(?:\/|$)/i],
  ["*.myworkdayjobs.com",/^\/(?:[^/]+\/)*job(?:\/|$)/i],
  ...["job-boards.greenhouse.io","boards.greenhouse.io","jobs.lever.co","jobs.eu.lever.co",
    "jobs.ashbyhq.com","jobs.smartrecruiters.com","careers.smartrecruiters.com"].map(host=>[host,/^\//])
];
export const jobSiteOrigins=jobSites.map(([host])=>"https://"+host+"/*");
export function jobSitePage(value) {
  const url=webUrl(value);
  return !!url && jobSites.some(([host,path])=>
    (host.startsWith("*.")?url.hostname.endsWith(host.slice(1)):url.hostname===host) && path.test(url.pathname));
}

export function site(url) {
  const host=webUrl(url)?.hostname ?? "";
  if (/(^|\.)linkedin\.com$/.test(host)) return "LinkedIn";
  if (/(^|\.)naukri\.com$/.test(host)) return "Naukri";
  return portal(url)||"Other";
}

// Only predefined dimensions cross the page boundary. No text or user values.
export function fieldCounts(items) {
  const counts={};
  if (Array.isArray(items)) for (const item of items.slice(0,250)) {
    if (!categories.has(item?.key)||!outcomes.has(item.outcome)) continue;
    const control=["select","combobox","textarea","checkbox","radio"].includes(item.control)?item.control:"input";
    const label="field "+item.outcome+" "+item.key+" "+control;
    counts[label]=(counts[label]||0)+1;
  }
  return counts;
}

export function actionCounts(name) {
  if (name==="invalid") return {"invalid field":1};
  if (name==="resumeSelected" || name==="fileSelected" || name==="fileDropped") return {["manual "+name]:1};
  return ["apply","next","review","back","upload","submit","save","edit","add","remove","cancel","other"].includes(name) ? {["manual click "+name]:1} : {};
}

export function scanCounts(report) {
  const counts={scans:1,rows:report.total,added:report.added,unavailable:report.failed};
  for (const key of "invalid closed duplicate older location role salary experience excluded matched review overflow".split(" "))
    if (report.counts[key]) counts["search "+key]=report.counts[key];
  return counts;
}

const codes=new Set(`application_form_not_found application_step_timeout approval_required automation_paused
brave_step_failed confirmation_monitor_unavailable confirmation_origin_changed confirmation_timeout
consent_or_selection_required custom_input_required declaration_required destination_changed direct_form_needed
employer_access_missing employer_not_approved employer_origin_changed employer_reports_duplicate employer_submission_failed
exact_requisition_not_approved flow_review form_blocked form_read_failed form_result_missing form_validation_error
identity_unverified invalid_field_pattern other_document_required preferences_changed previous_submission_unverified profile_value_mismatch
queued_form_unavailable ready_for_manual_submission required_details_incomplete required_fields_unanswered
requisition_mismatch requisition_or_origin_changed resume_already_selected resume_ambiguous resume_field_not_found
resume_not_saved resume_pdf_not_accepted resume_rejected saved_profile_changed screening_answer_required
sign_in_or_verification standard_form_not_found step_changed step_limit step_repeated step_timeout
submission_result_unknown submit_control_not_unique submit_origin_mismatch submit_target_changed tab_closed
tab_open_failed tab_url_unavailable unverified_submission_method verification_required watch_start_failed`.split(/\s+/));

export function runCounts(state,code) {
  if (state==="Confirmed") return {confirmed:1};
  if (["Failed","Needs review"].includes(state)||code==="submission_result_unknown")
    return {[(state==="Failed"?"failed ":"review ")+(codes.has(code)?code:"other")]:1};
  return ["automatic_clicked","manual_clicked","step_advanced","resume_attached","resume_ready"].includes(code)?{[code]:1}:{};
}

// Separate database keeps transient counts out of tracker backups and migrations.
let connection;
async function transaction(action) {
  connection??=new Promise((resolve,reject)=>{
    const req=indexedDB.open("job-apply-diagnostics",1);
    req.onupgradeneeded=()=>req.result.createObjectStore("events",{autoIncrement:true}).createIndex("time","at");
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>resolve(req.result);
  }).catch(error=>{connection=undefined;throw error;});
  const db=await connection;
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("events","readwrite");
    const store=tx.objectStore("events");
    const request=action(store);
    tx.oncomplete=()=>resolve(request?.result);
    tx.onabort=()=>reject(tx.error);
  });
}

export async function record(group,counts) {
  if (!globalThis.indexedDB || !Object.keys(counts).length) return;
  const version=chrome.runtime.getManifest().version;
  return transaction(store=>store.add({at:Date.now(),version,group,counts})).catch(()=>{});
}

export async function undoReason(id,changed) {
  if (!id || !changed) return;
  await transaction(store=>{
    const req=store.get(id);
    req.onsuccess=()=>{
      const row=req.result;
      if (!row) return;
      const [key]=Object.keys(row.counts);
      if ((row.counts[key]-=changed)<=0) store.delete(id);
      else store.put(row,id);
    };
  }).catch(()=>{});
}
export async function prune() {
  if (!globalThis.indexedDB) return;
  await transaction(store=>{
    const cursor=store.index("time").openKeyCursor(IDBKeyRange.upperBound(Date.now()-retention));
    cursor.onsuccess=()=>{
      if (!cursor.result) return;
      store.delete(cursor.result.primaryKey);
      cursor.result.continue();
    };
  }).catch(()=>{});
}
export function clearDiagnostics() {
  return transaction(store=>store.clear());
}
export async function diagnostics(jobs=[]) {
  await prune();
  const {diagnosticReset=0}=await chrome.storage.local.get("diagnosticReset");
  return report(await transaction(store=>store.getAll()),Date.now(),jobs,diagnosticReset);
}

// Only fixed categories and aggregate numbers leave the tracker. Never copy
// activity details, field labels, raw source names or employer hosts.
function trackerSummary(jobs,now,reset) {
  const since=Math.max(reset,now-retention);
  const recent=jobs.filter(job=>job.discoveredAt>since && job.discoveredAt<=now).map(job=>({
    ...job,source:["manual","library","desktop","board","chat"].includes(job.source)?job.source:"other",
    runs:(job.runs??[]).filter(run=>Date.parse(run.startedAt)>since && Date.parse(run.startedAt)<=now)
  }));
  if (!recent.length) return [];
  const stats=analytics(recent);
  const lines=["","Tracker outcomes for jobs discovered in this window",
    "Discovered "+recent.length+" · Applied "+stats.applied+" · Interviews "+stats.interviews+
    " · Offers "+stats.offers+" · Awaiting response "+stats.awaiting,
    "Attempts filling at least one field "+stats.successful+" of "+stats.fills+" with fill results"];
  for (const [source,row] of stats.sources)
    lines.push(source+" · discovered "+row.total+" · applied "+row.applied+" · interviews "+row.interviews);
  return lines;
}

function suggestion(key) {
  if (key.startsWith("skip ")) return ({
    salary:"Review salary limits and undisclosed pay",stack:"Review role keywords and stack filters",
    experience:"Review experience bounds",location:"Check location and relocation filters",
    company:"Review employer exclusions",applied:"Check duplicate detection",expired:"Check listing freshness",
    description:"Check listing detail quality",other:"Review search criteria"
  })[key.slice(5)];
  if (key==="invalid field") return "Check form validation rules";
  if (/^field (rejected|selection|unmapped)/.test(key)) return "Test field recognition and controls";
  if (/^(failed|review) /.test(key)) return "Review the stop before changing automation";
  if (key==="unavailable"||key==="sync errors") return "Check source access and parsing";
}

export function report(events,now=Date.now(),jobs=[],reset=0) {
  const versions=new Map(), issues=new Map();
  let first=now;
  for (const {at,version,group,counts} of events) {
    if (at<=now-retention||at>now) continue;
    first=Math.min(first,at);
    if (!versions.has(version)) versions.set(version,new Map());
    const groups=versions.get(version);
    if (!groups.has(group)) groups.set(group,new Map());
    const totals=groups.get(group);
    for (const [key,n] of Object.entries(counts)) {
      totals.set(key,(totals.get(key)||0)+n);
      const tip=suggestion(key);
      if (tip&&n) {
        const label=group+" · "+key+" — "+tip;
        issues.set(label,(issues.get(label)||0)+n);
      }
    }
  }
  const lines=["Improvement report · last 20 days · "+new Date(now).toISOString().slice(0,10)];
  lines.push(...trackerSummary(jobs,now,reset));
  if (!versions.size) return [...lines,"No diagnostic events yet."].join("\n");
  lines.push("","First event "+new Date(first).toISOString().slice(0,10)+" UTC",
    "Counts are events. Edits may be intentional. Confirmations require a recognized receipt.",
    "Navigation groups show destination, entry method and starting site. Counts are actions, not unique applications.",
    "Manual clicks and file selections show intent only. Submit clicks may also appear in manual_clicked attempts.",
    "Revised = additional changes on a control. Invalid field events may come from browser checks.",
    "Field manual = entered after a blank remained. Edited = changed after filling. Changed = first change outside the fill sample.",
    "","Most frequent review signals across versions");
  const ranked=[...issues].sort((a,b)=>b[1]-a[1]);
  if (!ranked.length) lines.push("No issues recorded.");
  for (const [label,count] of ranked.slice(0,10)) lines.push(count+" × "+label);
  let previous;
  for (const [version,groups] of versions) {
    lines.push("","Version "+version);
    const signals=new Set();
    for (const [group,totals] of groups) {
      const actions=[], other=[];
      for (const [key,n] of totals) {
        const target=/^(manual |field (manual|edited|changed|revised) )/.test(key)?actions:other;
        target.push(key+" "+n);
      }
      if (other.length) lines.push(group+" · "+other.join(", "));
      if (actions.length) lines.push(group+" · User actions · "+actions.join(", "));
      for (const [key,n] of totals) if (n&&suggestion(key)) signals.add(group+" · "+key);
    }
    if (previous) for (const key of signals) if (!previous.has(key)) lines.push("Unseen in preceding version sample · "+key);
    previous=signals;
  }
  return lines.join("\n");
}

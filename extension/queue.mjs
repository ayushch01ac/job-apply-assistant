import {canScheduleJob,todayLocal,webUrl,portal} from "./model.mjs";
import {skillSet,assess,rank} from "./matching.mjs";

export function limits(values = {}) {
  const time = value=>/^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : "";
  return {tabLimit:[1,2,3].includes(Number(values.tabLimit)) ? Number(values.tabLimit) : 3,
    dailyLimit:Math.min(100,Math.max(0,Math.trunc(Number(values.dailyLimit)||0))),
    startTime:time(values.startTime),endTime:time(values.endTime),notify:values.notify===true};
}

export function availableSlots(jobs,settings,now=new Date()) {
  const {startTime,endTime,tabLimit,dailyLimit} = limits(settings);
  const time = now.toTimeString().slice(0,5);
  if (startTime && endTime && (startTime<endTime ? time<startTime || time>=endTime :
    time<startTime && time>=endTime)) return 0;
  if (!dailyLimit) return tabLimit;
  const today=todayLocal(now);
  const used=jobs.filter(job=>job.runs?.some(run=>run.mode==="Scheduled" && todayLocal(new Date(run.startedAt))===today)).length;
  return Math.min(tabLimit,Math.max(0,dailyLimit-used));
}

export function selectQueue(jobs,settings,prefs,terms,now=new Date()) {
  const slots = availableSlots(jobs,settings,now);
  if (!slots) return [];
  const keywords=skillSet(terms);
  return jobs.filter(job=>job.scheduled && canScheduleJob(job))
    .map(job=>({job,fit:assess(job,prefs,keywords,now.getTime())}))
    .filter(row=>!row.fit.reasons.length).sort(rank).slice(0,slots).map(row=>row.job);
}

export function readiness(job,fit,sync,approved,hasPdf) {
  if (job.applicationMethod==="email") return "Use the email invitation";
  if (job.applicationMethod==="manual") return "Manual form · sign in if needed";
  if (!job.url) return "Listing link needed";
  if (fit.reasons.length) return "Automatic opening blocked · "+fit.reasons.join(", ");
  if (!hasPdf) return "Save a résumé before submission";
  if (portal(job.url)==="Keka" && !/\/applyjob\//i.test(job.url)) return "Open the direct application form";
  if (approved.some(row=>row.company===job.company && row.origin===webUrl(job.url)?.origin))
    return "Employer approval saved · rechecked on the application page";
  return sync.queuedAutofill || sync.sites?.includes(webUrl(job.url)?.origin) ? "Autofill only · verify site access" : "Review submission approval on the form";
}

export function intervalMinutes(date,paired) {
  const minute=date.getHours()*60+date.getMinutes();
  return paired || [750,1080].some(slot=>minute>=slot-10 && minute<slot+45) ? 3 : 12;
}

export function dueReminders(jobs,now=Date.now()) {
  return jobs.filter(job=>job.remindAt && job.remindAt<=now && !job.reminded &&
    !["Closed","Skipped","Accepted","Rejected"].includes(job.status));
}

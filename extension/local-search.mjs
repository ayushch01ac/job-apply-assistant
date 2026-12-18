import {getJobs,saveJobs} from "./tracker-store.mjs";
import {assess,localPreferences,vocabulary} from "./matching.mjs";
import {findResumeJobs,nextSearch,discoveryAlarm} from "./resume-discovery.mjs";
import {mergeJobs} from "./model.mjs";
import {validateResume} from "./backup.mjs";

// The worker calls these operations through its serial event queue.
export function localSearch({preferences,publicState}) {
  async function runResumeSearch() {
    const {discovery} = await chrome.storage.local.get("discovery");
    if (!discovery?.enabled || (await preferences()).paused || !(await chrome.storage.local.get("setup")).setup?.complete) return;
    try {
      const jobs = await getJobs();
      const {searchPreferences:values,boards,profile} = await chrome.storage.local.get(["searchPreferences","boards","profile"]);
      const searchPreferences=localPreferences(values,jobs,profile?.employer);
      const result = await findResumeJobs(discovery.terms, fetch, jobs, searchPreferences,boards);
      const batch = mergeJobs(jobs, result.jobs.map(job => ({...job, source: "board"})));
      const status = `Last search ${new Date().toLocaleString()}. ${batch.added} new matches. ${result.failed} employer boards unavailable.`;
      await saveJobs(batch.jobs,jobs);
      await alertMatches(batch.jobs.slice(jobs.length),searchPreferences,discovery.terms);
      await chrome.storage.local.set({discovery: {...discovery, status}});
    } catch {
      await chrome.storage.local.set({discovery: {...discovery, status: "Search failed. Retrying at the next scheduled time."}});
    } finally {
      await chrome.alarms.create(discoveryAlarm, {when: nextSearch()});
    }
  }

  async function restoreSearchAlarm() {
    const {discovery} = await chrome.storage.local.get("discovery");
    if (discovery?.enabled && !(await preferences()).paused && !await chrome.alarms.get(discoveryAlarm)) {
      await chrome.alarms.create(discoveryAlarm, {when: Date.now() + 1000});
    }
  }

  async function saveResume(resume, terms = []) {
    const {discovery} = await chrome.storage.local.get("discovery");
    const readable = Array.isArray(terms) && terms.length > 0;
    const enabled = readable && !(discovery?.terms?.length && !discovery.enabled);
    const before = new Set(discovery?.terms);
    const after = new Set(terms);
    const added = vocabulary.filter(skill => after.has(skill.toLowerCase()) && !before.has(skill.toLowerCase()));
    const removed = vocabulary.filter(skill => before.has(skill.toLowerCase()) && !after.has(skill.toLowerCase()));
    const skillChanges = readable ? [added.length && "Newly detected: " + added.join(", "), removed.length && "No longer detected: " + removed.join(", ")].filter(Boolean).join(". ") : "PDF text unavailable. Enter your preferred skills manually.";
    await chrome.storage.local.set({resume: validateResume(resume), searchRevision: crypto.randomUUID(), discovery: {
      enabled, skillChanges, terms: readable ? terms.slice(0, 6000) : [], status: enabled ? "First search queued." : readable ? "Résumé search paused." : "Upload a text-based PDF to start matching."
    }});
    if (enabled && !(await preferences()).paused) await chrome.alarms.create(discoveryAlarm, {when: Date.now() + 1000});
    else await chrome.alarms.clear(discoveryAlarm);
    return publicState();
  }

  async function alertUser(message) {
    if (!(await preferences()).notify || !chrome.notifications) return false;
    try {
      const canvas=new OffscreenCanvas(64,64);
      const pen=canvas.getContext("2d");
      pen.fillStyle="#214b3b";
      pen.fillRect(0,0,64,64);
      pen.fillStyle="white";
      pen.font="bold 29px sans-serif";
      pen.fillText("JA",14,43);
      const blob=await canvas.convertToBlob();
      const iconUrl="data:image/png;base64,"+btoa(String.fromCharCode(...new Uint8Array(await blob.arrayBuffer())));
      await chrome.notifications.create({type:"basic",iconUrl,title:"Job Apply Assistant",message});
      return true;
    } catch { return false; }
  }

  async function alertMatches(jobs,prefs,terms) {
    if (!jobs.length || !(await preferences()).notify) return;
    const count=jobs.filter(job=>{
      const fit=assess(job,prefs,terms);
      return !fit.reasons.length && fit.possible>=50 && fit.score>=80;
    }).length;
    if (count) await alertUser(count+" new strong match(es). Open Applications to review.");
  }

  return {runResumeSearch,restoreSearchAlarm,saveResume,alertUser,alertMatches};
}

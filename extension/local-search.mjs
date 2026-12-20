import {record,scanCounts} from "./diagnostics.mjs";
import {getJobs,saveJobs} from "./tracker-store.mjs";
import {assess,localPreferences,vocabulary} from "./matching.mjs";
import {findResumeJobs,nextSearch,discoveryAlarm} from "./resume-discovery.mjs";
import {refreshPortals} from "./portal-search.mjs";
import {readPortals,selectedPortals,savedPortalHosts} from "./portals.mjs";
import {canonical,mergeJobs} from "./model.mjs";
import {validateResume} from "./backup.mjs";

const week=7*86400000;
const configKeys=["searchRevision","boards","portalHosts","autoPortals","searchPreferences","discovery","setup","profile"];
const snapshot=state=>JSON.stringify([state.searchRevision,state.boards,state.portalHosts,state.autoPortals,state.searchPreferences,state.profile?.employer]);
const active=state=>state.discovery?.enabled && state.discovery.terms?.length && state.setup?.complete;

// Network requests must not hold up pause, receipt detection or application
// events. Serialize the commit against the latest tracker and settings.
export function localSearch({preferences,publicState,serial}) {
  let current;
  function cancelSearch() { current?.abort(); }
  function searching() { return Boolean(current && !current.signal.aborted); }
  async function runResumeSearch(manual=false) {
    if (searching()) {
      if (manual) throw Error("A local search is already in progress.");
      return;
    }
    const controller=new AbortController();
    current=controller;
    const started=Date.now();
    const progress=async (done=0,total=0)=>{
      if (controller.signal.aborted) return;
      await chrome.storage.session.set({scanProgress:{started,done,total}});
    };
    let running=false;
    try {
      const state=await chrome.storage.local.get(configKeys);
      if (!state.setup?.complete || !state.discovery?.terms?.length) {
        if (manual) throw Error("Finish setup with a readable résumé first.");
        return;
      }
      if (!active(state) || (await preferences()).paused || controller.signal.aborted) {
        if (manual) throw Error("Resume local search and global searches first.");
        return;
      }
      running=true;
      await progress();
      await chrome.alarms.create(discoveryAlarm,{when:nextSearch()});
      const jobs=await getJobs();
      const searchPreferences=localPreferences(state.searchPreferences,jobs,state.profile?.employer);
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(150000)]);
      const hosts=savedPortalHosts(state.portalHosts);
      const portals=await readPortals(hosts,controller.signal);
      if (state.autoPortals && hosts.length)
        await refreshPortals(selectedPortals(hosts),portals,searchPreferences,state.discovery.terms,signal);
      if (controller.signal.aborted) return;
      const {reviewLeads=[]}=await chrome.storage.local.get("reviewLeads");
      const priorReview=new Set(reviewLeads.filter(row=>row.at>Date.now()-week).map(row=>canonical(row.job.url)));
      const result=await findResumeJobs(state.discovery.terms,fetch,jobs,searchPreferences,state.boards,portals,signal,progress,priorReview);
      const committed=await serial(async()=>{
        const latest=await chrome.storage.local.get([...configKeys,"searchReports","reviewLeads"]);
        if (controller.signal.aborted || !active(latest) || snapshot(latest)!==snapshot(state) || (await preferences()).paused) return;
        const before=await getJobs();
        const batch=mergeJobs(before,result.jobs.map(job=>({...job,source:"board"})));
        await saveJobs(batch.jobs,before);
        const {report}=result;
        report.added=batch.added;
        report.duplicatesAtImport=batch.duplicates;
        const searchReports=[report,...(latest.searchReports??[]).filter(r=>r.at>Date.now()-week)].slice(0,28);
        const known=new Set(batch.jobs.map(j=>canonical(j.url)));
        // Do not carry a previously seen review lead over a closure,
        // disqualifying pay update or a newly verified match.
        const previous=new Set((latest.reviewLeads??[]).filter(row=>row.at>Date.now()-week).map(row=>canonical(row.job.url)));
        for (const source of report.sources) if (source.portal) source.newLeads=0;
        const carry=(latest.reviewLeads??[]).filter(row=>!result.rechecked.has(canonical(row.job.url)));
        const reviewLeads=[...result.review.map(row=>({...row,at:report.at})),...carry]
          .filter(({job,at,site})=>{
            const key=canonical(job.url);
            if (!key || known.has(key) || at<Date.now()-week) return false;
            const source=report.sources.find(s=>s.portal && s.name===site);
            if (source && !previous.has(key)) source.newLeads++;
            known.add(key);
            return true;
          }).slice(0,100);
        const summary=report.failed===report.sources.length ? "All sources unavailable." :
          batch.added+" new matches · "+result.review.length+" for review · "+report.failed+" unavailable sources.";
        await chrome.storage.local.set({discovery:{...latest.discovery,status:new Date().toLocaleString()+" · "+summary},searchReports,reviewLeads});
        await record("Local search",scanCounts(report));
        for (const source of report.sources) if (source.portal && ["LinkedIn","Naukri"].includes(source.name))
          await record(source.name,scanCounts({...source,added:source.newLeads,failed:Number(!!source.error)}));
        await alertMatches(batch.jobs.slice(before.length),searchPreferences,state.discovery.terms).catch(()=>{});
        return true;
      });
      return {completed:Boolean(committed)};
    } catch (error) {
      if (!running) throw error;
      await serial(async()=>{
        const {discovery}=await chrome.storage.local.get("discovery");
        if (!controller.signal.aborted && discovery?.enabled)
          await chrome.storage.local.set({discovery:{...discovery,status:"Search failed. Retrying at the next scheduled time."}});
      });
      if (manual) throw Error("Local search could not finish. Check your board list and site access, then try again.");
    } finally {
      if (current===controller) {
        current=null;
        await chrome.storage.session.remove("scanProgress");
      }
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
    const validated=validateResume(resume);
    cancelSearch();
    await chrome.storage.local.remove("reviewLeads");
    const readable = Array.isArray(terms) && terms.length > 0;
    const enabled = readable && !(discovery?.terms?.length && !discovery.enabled);
    const before = new Set(discovery?.terms);
    const after = new Set(terms);
    const added = vocabulary.filter(skill => after.has(skill.toLowerCase()) && !before.has(skill.toLowerCase()));
    const removed = vocabulary.filter(skill => before.has(skill.toLowerCase()) && !after.has(skill.toLowerCase()));
    const skillChanges = readable ? [added.length && "Newly detected: " + added.join(", "), removed.length && "No longer detected: " + removed.join(", ")].filter(Boolean).join(". ") : "PDF text unavailable. Enter your preferred skills manually.";
    await chrome.storage.local.set({resume:validated, searchRevision: crypto.randomUUID(), discovery: {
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

  return {cancelSearch,runResumeSearch,restoreSearchAlarm,saveResume,alertUser,alertMatches};
}

import {foundAt} from "./review.mjs";
import {record,site,jobSitePage,actionCounts,fieldCounts,runCounts,prune,undoReason,diagnostics,clearDiagnostics,reasons} from "./diagnostics.mjs";
import {localSearch} from "./local-search.mjs";
import {copies,saveCopies,getJobs,saveJobs,editJob} from "./tracker-store.mjs";
import {limits,selectQueue,dueReminders,intervalMinutes} from "./queue.mjs";
import {selectedPortals,savedPortalHosts} from "./portals.mjs";
import {boardsFrom} from "./boards.mjs";
import {assess,localPreferences} from "./matching.mjs";
import {isProviderChat, initialProvider, recurringSources, scheduledConversation} from "./schedule.mjs";
import {flowDestination, runSteps} from "./flow.mjs";
import {discoveryAlarm, nextSearch} from "./resume-discovery.mjs";
import {conversationUrl, readWebChat} from "./web-chat.mjs";
import {normalizeSearchPreferences} from "./search.mjs";
import {decryptBackup, encryptBackup, restoreBackup} from "./backup.mjs";
import {addEvent, addRun, canInterrupt, lastEvent, methodOf} from "./runs.mjs";
import {downloadFeed, downloadLibraryFeed, feedAlarm, feedOrigin, libraryFeedId, libraryOrigin} from "./feed.mjs";
import {buildDefaults} from "./build-defaults.mjs";
import {canonical, additionalProfileFields, canScheduleJob, syncBlock, queuedAutofillOrigin, defaultProfile, mergeJobs, normalizeProfile, parseBatch, portal, portalJobId, statuses, todayLocal, webUrl} from "./model.mjs";

chrome.storage.local.setAccessLevel?.({accessLevel: "TRUSTED_CONTEXTS"}).catch(() => {});

const {cancelSearch,runResumeSearch,restoreSearchAlarm,saveResume,alertUser,alertMatches}=localSearch({preferences,publicState,serial});

let pending = Promise.resolve();
function serial(work) {
  const next = pending.then(work);
  pending = next.catch(() => {});
  return next;
}

const tabKey = tabId => `application:${tabId}`;
const reviewAlarm = "application-progress";
const maxWait = 2 * 60_000;
const reviewable = job => job && ["Queued", "Needs review"].includes(job.status);

async function preferences() {
  const {sync} = await chrome.storage.local.get("sync");
  const fresh = !sync && !(await chrome.storage.local.get("setup")).setup?.complete;
  return {importOnly: fresh, enabled: Boolean(buildDefaults.sync.libraryFeedId), ...buildDefaults.sync, ...sync};
}

async function savePreferences(next) {
  await chrome.storage.local.set({sync: {...await preferences(), ...next}});
}

async function scheduleSync() {
  const settings = await preferences();
  if (!settings.enabled || settings.paused || !(await chrome.storage.local.get("setup")).setup?.complete) {
    await chrome.alarms.clear(feedAlarm);
  } else {
    const periodInMinutes = intervalMinutes(new Date(),Boolean(await pairingToken()));
    if ((await chrome.alarms.get(feedAlarm))?.periodInMinutes !== periodInMinutes)
      await chrome.alarms.create(feedAlarm, {periodInMinutes});
  }
}

async function pairingToken() {
  return (await chrome.storage.local.get("pairingToken")).pairingToken;
}

// A sign-in redirect must not generate a new tab on every three-minute poll.
async function reopenChat(settings, discarded) {
  if (!settings.autoReopen || !settings.chatConfirmed || !isProviderChat(settings.chatUrl) ||
      Date.now() < (settings.reopenAfter || 0)) return false;
  const {setup} = await chrome.storage.local.get("setup");
  if (!setup?.complete) return false;
  await savePreferences({reopenAfter: nextSearch()});
  if (discarded) await chrome.tabs.reload(discarded.id);
  else await chrome.tabs.create({url: settings.chatUrl, active: false});
  return true;
}

async function syncFeed() {
  if (!(await chrome.storage.local.get("setup")).setup?.complete) throw new Error("Finish setup before syncing jobs.");
  const settings = await preferences();
  if (settings.paused) throw new Error("Resume extension searches first.");
  if (!settings.enabled) throw new Error("Enable imports in the tracker first.");
  const health = {};
  try {
    const token = await pairingToken();
    const sources = [];
    const skipped = [];
    async function read(key, label, load) {
      const record = health[key] = {...settings.health?.[key], error: ""};
      let latest = 0;
      try {
        const jobs = await load(reason => skipped.push(`${label} · ${reason}`),
          timestamp => { latest = Math.max(latest, timestamp); });
        record.checkedAt = Date.now();
        record.resultAt = latest || null;
        const bytes = new TextEncoder().encode(JSON.stringify(jobs));
        const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes))).join(".");
        const unchanged = fingerprint===record.fingerprint;
        record.fingerprint=fingerprint;
        return unchanged ? [] : jobs.map(job=>({...job,source:key}));
      } catch (error) {
        record.error = error.message;
        throw error;
      }
    }
    if (settings.libraryFeedId) sources.push(read("library", "Scheduled", (invalid, batch) =>
      readScheduledFeed(settings.libraryFeedId, invalid, batch)));
    if (settings.chatUrl) sources.push(read("chat", "Web chat", (invalid, batch) =>
      readWebChat(settings.chatUrl, invalid, batch, discarded => reopenChat(settings, discarded))));
    if (token) sources.push(read("desktop", "Desktop", (invalid, batch) => downloadFeed(token, fetch, invalid, batch)));
    if (!sources.length) throw new Error("Connect a scheduled feed, web conversation or local bridge first.");
    const results = await Promise.allSettled(sources);
    const available = results.filter(result => result.status === "fulfilled");
    const sourceError = results.filter(result => result.status === "rejected").map(result => result.reason.message).join(" ");
    if (!available.length) throw new Error(sourceError);
    const incoming = available.flatMap(result => result.value);
    const jobs = await getJobs();
    const batch = mergeJobs(jobs, incoming.map(job => ({...job, scheduled: true})));
    await saveJobs(batch.jobs,jobs);
    let opened = 0;
    const {searchPreferences:values,discovery,profile} = await chrome.storage.local.get(["searchPreferences","discovery","profile"]);
    const searchPreferences=localPreferences(values,batch.jobs,profile?.employer);
    await alertMatches(batch.jobs.slice(jobs.length),searchPreferences,discovery?.terms);
    const toOpen = settings.importOnly ? [] : selectQueue(batch.jobs,settings,searchPreferences,discovery?.terms);
    const batchId = crypto.randomUUID();
    for (const job of toOpen) {
      const runId = await startRun(job.id, "Scheduled", "open", "tab_opening", "Opening a match from the local queue.", {launched: true, status: "Needs review"}, batchId);
      let tab;
      try {
        tab = await openJob(job, false, runId);
      } catch {
        await pauseRun(job.id, runId, "open", "tab_open_failed", "The browser could not open the application tab.", {failed: true});
        continue;
      }
      opened++;
      await logRun(job.id, runId, "open", "Running", "tab_opened", "Application tab created in the browser.");
      const {issue: blocked} = await scheduledAction(job, webUrl(job.url));
      if (blocked) {
        await pauseRun(job.id, runId, blocked.stage, blocked.code, blocked.detail);
      } else if (tab.status === "complete") {
        await autoRunOnTab(tab.id, tab, await contextFor(tab.id));
      }
    }
    await record("Imports",{syncs:1,added:batch.added,opened,"sync errors":Number(!!sourceError)});
    await savePreferences({health, lastSync: new Date().toISOString(), error: sourceError, skipped,
      ...(batch.added ? {lastImport: Date.now()} : {}), added: batch.added, opened});
    return {added: batch.added, opened, ...(sourceError ? {sourceError} : {}), ...(skipped.length ? {skipped} : {})};
  } catch (error) {
    for (const [key,record] of Object.entries(health)) record.fingerprint=settings.health?.[key]?.fingerprint;
    await record("Imports",{"sync errors":1});
    await savePreferences({health, error: error.message});
    throw error;
  }
}

async function readScheduledFeed(id, onInvalid, onBatch) {
  if (!await chrome.permissions.contains({origins: [libraryOrigin]})) {
    throw new Error("Allow the browser to read your private scheduled feed in the tracker.");
  }
  return downloadLibraryFeed(id, fetch, onInvalid, onBatch);
}

async function startRun(jobId, mode, stage, code, detail, changes = {}, batchId) {
  let runId,group;
  await editJob(jobId, job => {
    group=site(job.url);
    const started = addRun(job, mode, {stage, state: "Running", code, detail}, undefined, batchId);
    runId = started.id;
    return {...started.change, ...changes, ...(changes.status && changes.status!==job.status ? {statusAt:Date.now()} : {})};
  });
  await record(group,{["attempt "+mode]:1});
  return runId;
}

async function logRun(jobId, runId, stage, state, code, detail, fields, changes = {}) {
  if (!runId) return;
  let group;
  await editJob(jobId, job => {
    if (!reviewable(job)) return null;
    const update = addEvent(job, runId, {stage, state, code, detail, fields});
    if (update) group=site(job.url);
    return update && {...update, ...changes, ...(changes.status && changes.status!==job.status ? {statusAt:Date.now()} : {})};
  });
  if (group) await record(group,runCounts(state,code));
}

async function pauseRun(jobId, runId, stage, code, detail, {fields, failed = false} = {}) {
  if (failed) await alertUser("An application failed. Check Activity before retrying.");
  await logRun(jobId, runId, stage, failed ? "Failed" : "Needs review", code, detail, fields,
    {status: "Needs review", evidence: detail});
}

async function openJob(job, active, runId) {
  const url = webUrl(job?.url);
  if (!url || !reviewable(job)) throw new Error("This role needs a queue or review status and an Apply link.");
  const tab = await chrome.tabs.create({url: url.href, active});
  await saveContext(tab.id, {jobId: job.id, runId, autoOpened: !active});
  if (job.applicationMethod!=="email")
    await rememberRoute(tab.id,active?"Tracker":"Daily run",site(job.url)).catch(()=>{});
  return tab;
}

async function approvedEmployers() {
  return (await chrome.storage.local.get("approvedEmployers")).approvedEmployers ?? [];
}

async function profileDigest(profile, resume) {
  // Empty optional answers must produce the same digest as a profile saved before they existed.
  const answers = Object.fromEntries(Object.entries(profile).filter(([key, value]) =>
    value || !Object.hasOwn(additionalProfileFields, key)));
  const bytes = new TextEncoder().encode(JSON.stringify({profile: answers, resume}));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).join(".");
}

const standardPlatform = "Standard form";
const kekaApplyPath = /^\/careers\/applyjob\/\d+\/?$/i;

function pageUrl(url) {
  return url?.href ?? "";
}

function exactPage(job, url) {
  return Boolean(job?.url && url && pageUrl(webUrl(job.url)) === pageUrl(url));
}

function submitDestination(job, url) {
  if (!url || job?.applicationMethod) return false;
  return portal(url.href) === "Keka" ? kekaApplyPath.test(url.pathname) && compatibleJob(job, url) : exactPage(job, url);
}

function tabJob(jobs, saved, url) {
  if (saved) return jobs.find(job => job.id === saved.jobId);
  const exact = jobs.find(job => exactPage(job, url));
  if (exact) return exact;
  const matches = jobs.filter(job => flowDestination(job, url));
  return matches.length === 1 ? matches[0] : undefined;
}

async function allowEmployer(message) {
  const tab = await chrome.tabs.get(message.tabId);
  const url = webUrl(tab.url);
  const tracked = await contextFor(message.tabId);
  const {jobs, profile, resume} = await getState();
  const job = tabJob(jobs, tracked, url);
  if (!reviewable(job) || !resume || !submitDestination(job, url) ||
      url.origin !== message.approvedOrigin || message.approvedCompany !== job.company ||
      !await chrome.permissions.contains({origins: [url.origin + "/*"]})) {
    throw new Error("Approve the exact destination from its queued application tab.");
  }
  const rows = (await approvedEmployers()).filter(row => row.origin !== url.origin || row.company !== job.company);
  rows.push({origin: url.origin, company: job.company, digest: await profileDigest(profile, resume)});
  await chrome.storage.local.set({approvedEmployers: rows});
  return {};
}

async function approvalIssue(job, url) {
  if (url && portal(url.href) === "Keka" && !kekaApplyPath.test(url.pathname)) {
    return {stage: "form", code: "direct_form_needed", detail: "This link opens a job listing. Open the employer’s application form to continue."};
  }
  if (!submitDestination(job, url)) {
    return {stage: "form", code: "requisition_or_origin_changed", detail: "The tab moved away from the queued application link. Check the destination in the browser."};
  }
  const approval = (await approvedEmployers()).find(row => row.origin === url.origin && row.company === job.company);
  if (!approval) return {stage: "authorization", code: "employer_not_approved", detail: "No saved employer approval. Open the application form and choose Review submission approval in the extension, or enable queued autofill in Permissions to fill without submitting."};
  const {profile, resume} = await getState();
  if (!resume) return {stage: "resume", code: "resume_not_saved", detail: "Save a résumé PDF in the tracker before applying."};
  if (approval.digest !== await profileDigest(profile, resume)) {
    return {stage: "authorization", code: "saved_profile_changed", detail: "The saved profile or résumé changed. Approve this employer again."};
  }
  if (!await chrome.permissions.contains({origins: [url.origin + "/*"]})) {
    return {stage: "authorization", code: "employer_access_missing", detail: "Browser site access for this employer needs approval."};
  }
  return null;
}

async function canAutofill(job, url) {
  if (!(await chrome.storage.local.get("setup")).setup?.complete) return false;
  const settings = await preferences();
  return settings.enabled && !settings.paused && !job.applicationMethod && job.scheduled && exactPage(job, url) && !settings.importOnly &&
    ((settings.sites?.includes(url.origin) && await chrome.permissions.contains({origins:[url.origin+"/*"]})) ||
    (settings.queuedAutofill === true && await chrome.permissions.contains({origins: [queuedAutofillOrigin]})));
}

async function scheduledAction(job, url) {
  const issue = await approvalIssue(job, url);
  if (!issue) return {submit: true};
  return await canAutofill(job, url) ? {submit: false} : {issue};
}

async function autofillOpenJobs() {
  const jobs = await getJobs();
  const {searchPreferences,profile}=await chrome.storage.local.get(["searchPreferences","profile"]);
  const prefs=localPreferences(searchPreferences,jobs,profile?.employer);
  const queued = jobs.filter(job => job.scheduled && reviewable(job) && !assess(job,prefs).reasons.length);
  if (!queued.length) return 0;
  let prepared = 0;
  const seen = new Set();
  for (const tab of await chrome.tabs.query({status: "complete"})) {
    const url = webUrl(tab.url);
    const job = queued.find(item => exactPage(item, url));
    if (!job || seen.has(job.id) || !(await canAutofill(job, url))) continue;
    const context = await contextFor(tab.id);
    if (context?.submitRequested || (context && context.jobId !== job.id)) continue;
    seen.add(job.id);
    const result = await fillTab(tab.id, {fill: true, queuedUrl: pageUrl(url)});
    if (!result.blocked && (result.filled > 0 || (result.attached && !result.reused))) prepared++;
  }
  return prepared;
}

async function autoRunOnTab(tabId, tab, context) {
  if (!context?.autoOpened || context.autoChecked || !context.runId) return;
  const jobs = await getJobs();
  const job = jobs.find(item => item.id === context.jobId);
  if (!reviewable(job) || !canInterrupt(job.runs?.find(run => run.id === context.runId))) return;
  await saveContext(tabId, {...context, autoChecked: true});
  const block = !(await chrome.storage.local.get("setup")).setup?.complete ? "Finish setup first." : syncBlock(await preferences());
  if (block) {
    await pauseRun(job.id, context.runId, "open", "automation_paused", block);
    return;
  }
  const {searchPreferences,profile}=await chrome.storage.local.get(["searchPreferences","profile"]);
  if (assess(job,localPreferences(searchPreferences,jobs,profile?.employer)).reasons.length) {
    await pauseRun(job.id,context.runId,"validation","preferences_changed","This job no longer matches your filters.");
    return;
  }
  const url = webUrl(tab.url);
  if (!url) {
    await pauseRun(job.id, context.runId, "form", "tab_url_unavailable", "The browser could not read the final application URL. Check the open tab.");
    return;
  }
  const {issue, submit} = await scheduledAction(job, url);
  if (issue) {
    await pauseRun(job.id, context.runId, issue.stage, issue.code, issue.detail);
    return;
  }
  if (!submit) {
    await fillTab(tabId, {fill: true, runId: context.runId, queuedUrl: pageUrl(url)});
    return;
  }
  await logRun(job.id, context.runId, "authorization", "Running", "employer_approved", "The saved employer approval and profile matched.");
  await fillTab(tabId, {
    fill: true, attach: true, submit: true, approvedOrigin: url.origin,
    approvedRequisition: portalJobId(tab.url), approvedUrl: pageUrl(url), runId: context.runId
  });
}

async function getState() {
  const state = await chrome.storage.local.get(["profile", "resume", "searchPreferences"]);
  return {...state, jobs: await getJobs(), profile: {...defaultProfile, ...buildDefaults.profile, ...state.profile}};
}

async function publicState() {
  const {jobs, profile, resume} = await getState();
  const settings = await preferences();
  const libraryAccess = Boolean(settings.libraryFeedId) && await chrome.permissions.contains({origins: [libraryOrigin]});
  const autofillAccess = await chrome.permissions.contains({origins: [queuedAutofillOrigin]});
  return {jobs, profile, resumeName: resume?.name ?? "", sync: {...settings, paired: Boolean(await pairingToken()), libraryAccess, autofillAccess},
    approvedEmployers: (await approvedEmployers()).map(({company, origin}) => ({company, origin}))};
}

async function restoreTracker(file, passphrase) {
  const snapshot = await decryptBackup(file, passphrase);
  const state = await getState();
  const {profile} = await chrome.storage.local.get("profile");
  const {values, added, duplicates} = restoreBackup({...state, profile, copies:await copies()}, snapshot);
  const {jobs,copies:restored,...settings} = values;
  await saveJobs(jobs,state.jobs);
  if (restored) await saveCopies(restored);
  await chrome.storage.local.set(settings);
  return {...await publicState(), added, duplicates};
}

// Only the worker can issue an undo. Never roll back attempt events or later edits.
let lastArchive;
function rememberArchive(before, after) {
  const rows=new Map();
  after.forEach((job,i)=>{
    if (job!==before[i] && ["Closed","Skipped"].includes(job.status) && job.status!==before[i].status)
      rows.set(job.id,{previous:before[i],snapshot:JSON.stringify(job)});
  });
  if (!rows.size) return;
  lastArchive={token:crypto.randomUUID(),until:Date.now()+15000,rows};
  return lastArchive.token;
}

async function changeStatus(jobId, status, evidence = "Manually recorded in the tracker.") {
  if (!statuses.includes(status)) throw new Error("Unknown application status.");
  const jobs = await getJobs();
  const job = jobs.find(item => item.id === jobId);
  if (!job) throw new Error("The role was not found.");
  if (job.status === status) return publicState();
  const appliedDate = status === "Applied" ? job.appliedDate || todayLocal() : job.appliedDate;
  const now=Date.now();
  let updated = {...job, status, statusAt:now, appliedDate, evidence,
    ...(status==="Applied" && !job.appliedDate ? {appliedAt:now} : {}), milestones:[...new Set([...(job.milestones??[]),job.status,status])]};
  if (status==="Rejected") updated.rejectedAt=Date.now();
  if (!reviewable(updated)) {
    for (const attempt of (job.runs ?? []).filter(canInterrupt)) {
      const stage = lastEvent(attempt).stage;
      const change = addEvent(updated, attempt.id, {stage, state: "Manually recorded",
        code: "manual_status_update", detail: `Tracker status changed manually to ${status.toLowerCase()}.`});
      if (change) updated = {...updated, ...change};
    }
  }
  const after=jobs.map(item => item.id === jobId ? updated : item);
  await saveJobs(after,jobs);
  await record(site(job.url),{["marked "+status]:1});
  return {...await publicState(),undo:rememberArchive(jobs,after)};
}

async function contextFor(tabId) {
  const key = tabKey(tabId);
  return (await chrome.storage.session.get(key))[key];
}

async function saveContext(tabId, value) {
  await chrome.storage.session.set({[tabKey(tabId)]: value});
}

async function changeState(message) {
  switch (message.type) {
    case "refreshObservers":
      await refreshObservers();
      return {};
    case "state": {
      const state = await publicState();
      const stored = await chrome.storage.local.get(["setup", "searchPreferences"]);
      let setup = stored.setup;
      if (!setup?.complete && !recurringSources.includes(setup?.provider)) {
        // A résumé, pairing or old import alone cannot establish a recurring task.
        setup = {provider: initialProvider(state.sync), complete: false};
        await chrome.storage.local.set({setup});
      }
      return {...state, setup, searchPreferences: stored.searchPreferences};
    }
    case "diagnostics": return diagnostics(await getJobs());
    case "clearDiagnostics":
      await chrome.storage.local.set({diagnosticReset:Date.now()});
      return clearDiagnostics();
    case "filterUse":
      if (["job-query","bookmarks","eligible","stage-filter","job-sort"].includes(message.control))
        await record("Tracker",{[message.control]:1});
      return;
    case "skipReason":
      if (lastArchive && lastArchive.token===message.token && lastArchive.until>Date.now() &&
          !lastArchive.reason && typeof message.reason==="string" && Object.hasOwn(reasons,message.reason)) {
        lastArchive.reason=message.reason;
        lastArchive.reasonId=await record("Tracker",{["skip "+message.reason]:lastArchive.rows.size});
      }
      return;
    case "jobs": return getJobs();
    case "limits": {
      const values=limits(message.values);
      if (values.notify && !await chrome.permissions.contains({permissions:["notifications"]})) throw Error("Grant notification access first.");
      await savePreferences(values);
      return preferences();
    }
    case "details":
      await editJob(message.jobId,job=>{
        const remindAt=Number(message.remindAt)||0;
        if (remindAt<0 || remindAt>=253402214400000) throw Error("Choose a valid reminder date.");
        return {activityAt:Date.now(),notes:String(message.notes ?? "").slice(0,2000),remindAt,reminded:job.remindAt===remindAt && !!job.reminded};
      });
      return {};
    case "undoArchive": {
      const entry=lastArchive;
      if (!entry || entry.token!==message.token || Date.now()>entry.until) throw Error("Undo expired.");
      lastArchive=undefined;
      const jobs=await getJobs();
      let changed=0;
      const restored=jobs.map(job=>{
        const row=entry.rows.get(job.id);
        if (!row || row.snapshot!==JSON.stringify(job) || activeFlows.has(job.id)) return job;
        changed++;
        const {status,scheduled,evidence,milestones}=row.previous;
        return {...job,status,scheduled,evidence,milestones,statusAt:Date.now()};
      });
      await saveJobs(restored,jobs);
      await undoReason(entry.reasonId,changed);
      if (changed) await record("Tracker",{undo:changed});
      return {changed};
    }
    case "bulk": {
      if (!["save","Skipped","Closed"].includes(message.action) || !Array.isArray(message.ids)) throw Error("Check your selection.");
      const jobs=await getJobs();
      const ids=new Set(message.ids);
      const updated=jobs.map(job=>{
        if (!ids.has(job.id)) return job;
        if (message.action==="save") return {...job,bookmark:true,activityAt:Date.now()};
        if (!reviewable(job) || activeFlows.has(job.id) || job.runs?.some(canInterrupt) || pendingAttempt(job)) return job;
        return {...job,status:message.action,statusAt:Date.now(),scheduled:false};
      });
      await saveJobs(updated,jobs);
      await record("Tracker",{["bulk "+message.action]:updated.filter((job,i)=>job!==jobs[i]).length});
      return {undo:rememberArchive(jobs,updated),changed:updated.filter((job,i)=>job!==jobs[i]).length};
    }
    case "bookmark":
      await editJob(message.jobId,()=>({activityAt:Date.now(),bookmark:message.enabled===true}));
      return {};
    case "copies":
      return (await copies()).map(({id,label,terms,resume})=>({id,label,terms,name:resume.name}));
    case "saveCopy": {
      const rows=await copies();
      const {resume,discovery}=await chrome.storage.local.get(["resume","discovery"]);
      const label=String(message.label ?? "").trim().slice(0,60);
      if (!resume || !label || rows.length>=4 || rows.some(row=>row.label===label)) throw Error("Save an active PDF under a unique name. Up to four copies are supported.");
      await saveCopies([...rows,{id:crypto.randomUUID(),label,resume,terms:discovery?.terms ?? []}]);
      return {};
    }
    case "deleteCopy":
      await saveCopies((await copies()).filter(row=>row.id!==message.id));
      return {};
    case "useCopy": {
      const row=(await copies()).find(row=>row.id===message.id);
      if (!row) throw Error("Saved PDF missing.");
      return saveResume(row.resume,row.terms);
    }
    case "exportBackup":
      return {file: await encryptBackup({...await getState(), copies:await copies()}, message.passphrase)};
    case "restoreBackup":
      return restoreTracker(message.file, message.passphrase);
    case "savePortals": {
      const sites=selectedPortals(message.hosts);
      const origins=sites.map(site=>"https://"+site.host+"/*");
      if (origins.length && !await chrome.permissions.contains({origins})) throw Error("Allow access to the selected job sites first.");
      cancelSearch();
      const {portalHosts=[],reviewLeads=[]}=await chrome.storage.local.get(["portalHosts","reviewLeads"]);
      const removed=selectedPortals(savedPortalHosts(portalHosts)).filter(site=>!sites.includes(site));
      const update={portalHosts:sites.map(s=>s.host),autoPortals:sites.length>0 && message.auto===true};
      if (removed.length) update.reviewLeads=reviewLeads.filter(row=>!removed.some(site=>site.name===row.site));
      await chrome.storage.local.set(update);
      await restoreSearchAlarm();
      return {};
    }
    case "reviewLead": {
      const {reviewLeads=[],dismissedReviews=[]}=await chrome.storage.local.get(["reviewLeads","dismissedReviews"]);
      const item=reviewLeads.find(row=>row.job.url===message.url);
      if (!item || !(item.at>Date.now()-7*86400000)) throw Error("This lead has expired. Run a new search.");
      const key=canonical(item.job.url);
      const update={reviewLeads:reviewLeads.filter(row=>canonical(row.job.url)!==key)};
      const applied=message.applied===true;
      if (message.track===true || applied) {
        const before=await getJobs();
        const now=Date.now();
        const batch=mergeJobs(before,[{...item.job,status:"Needs review",source:"manual",scheduled:false,
          applicationMethod:"manual",discoveredAt:foundAt(item),
          ...(applied ? {status:"Applied",appliedDate:todayLocal(),appliedAt:now,statusAt:now,
            milestones:["Applied"],evidence:"Manually recorded from Job sources."} : {})}]);
        if (batch.added) await saveJobs(batch.jobs,before);
        else if (applied) throw Error("Already tracked. Update the status in Applications.");
      } else if (message.track===false) {
        update.dismissedReviews=[...new Set([...dismissedReviews,key])];
      } else throw Error("Choose a review action.");
      await chrome.storage.local.set(update);
      return {};
    }
    case "saveBoards": {
      const origins = [...new Set(boardsFrom(message.value).map(board=>board.origin+"/*"))];
      if (!await chrome.permissions.contains({origins})) throw Error("Grant access to the selected board APIs first.");
      cancelSearch();
      await chrome.storage.local.set({boards:message.value});
      if (!(await preferences()).paused) await chrome.alarms.create(discoveryAlarm,{when:Date.now()+1000});
      return {};
    }
    case "saveProfile":
      await chrome.storage.local.set({profile: normalizeProfile(message.profile)});
      return publicState();
    case "saveResume":
      return saveResume(message.resume, message.terms);
    case "toggleDiscovery": {
      const {discovery} = await chrome.storage.local.get("discovery");
      if (!discovery?.terms?.length) throw new Error("Upload a readable résumé first.");
      const enabled = !discovery.enabled;
      if (!enabled) cancelSearch();
      await chrome.storage.local.set({discovery: {...discovery, enabled, status: enabled ? "Search queued." : "Résumé search paused."}});
      if (enabled && !(await preferences()).paused) await chrome.alarms.create(discoveryAlarm, {when: Date.now() + 1000});
      else await chrome.alarms.clear(discoveryAlarm);
      return {};
    }
    case "removeResume":
      cancelSearch();
      await chrome.storage.local.remove("reviewLeads");
      await chrome.storage.local.remove("resume");
      await chrome.storage.local.remove("discovery");
      await chrome.alarms.clear(discoveryAlarm);
      return publicState();
    case "pairBridge": {
      if (typeof message.token !== "string" || !/^[\da-f]{64}$/.test(message.token)) {
        throw new Error("Enter the 64-character pairing token printed by npm start.");
      }
      if (!await chrome.permissions.contains({origins: [feedOrigin]})) throw new Error("Allow access to the local bridge first.");
      await downloadFeed(message.token);
      await chrome.storage.local.set({pairingToken: message.token});
      await savePreferences({enabled: true, error: ""});
      await scheduleSync();
      return publicState();
    }
    case "disconnectBridge": {
      await chrome.storage.local.remove("pairingToken");
      const {libraryFeedId, chatUrl} = await preferences();
      if (!libraryFeedId && !chatUrl) await savePreferences({enabled: false, error: "", lastSync: null});
      await scheduleSync();
      return publicState();
    }
    case "connectWebChat": {
      const url = conversationUrl(message.url);
      const {setup} = await chrome.storage.local.get("setup");
      if (!setup?.complete && !scheduledConversation(setup?.provider, url.href)) {
        throw new Error("Paste the selected assistant’s job-search conversation link.");
      }
      if (!await chrome.permissions.contains({origins: [url.origin + "/*"]})) throw new Error("Grant access to the conversation site first.");
      const sync = await preferences();
      if (sync.chatUrl!==url.href) {
        const {sourceRevisions={}}=await chrome.storage.local.get("sourceRevisions");
        delete sourceRevisions["chatgpt-web"];
        delete sourceRevisions["claude-web"];
        await chrome.storage.local.set({sourceRevisions});
      }
      await savePreferences({chatUrl: url.href, enabled: true, error: "", ...(sync.chatUrl === url.href ? {} : {
        chatConfirmed: false, autoReopen: false, reopenAfter: 0, health: {...sync.health, chat: null}
      })});
      await scheduleSync();
      return publicState();
    }
    case "setAutoReopen": {
      const sync = await preferences();
      if (message.enabled && (!sync.chatConfirmed || !isProviderChat(sync.chatUrl) || message.url !== sync.chatUrl)) {
        throw new Error("Confirm this scheduled conversation under Manage connections first.");
      }
      await savePreferences({autoReopen: message.enabled === true});
      return preferences();
    }
    case "disconnectWebChat": {
      const otherSource = (await preferences()).libraryFeedId || await pairingToken();
      await savePreferences({chatUrl: "", chatConfirmed: false, autoReopen: false, error: "", ...(otherSource ? {} : {enabled: false, lastSync: null})});
      await scheduleSync();
      return publicState();
    }
    case "connectLibrary": {
      const id = libraryFeedId(message.id);
      if (!id) throw new Error("Enter the ChatGPT Library link or file ID for your scheduled JSON feed.");
      await readScheduledFeed(id);
      const sync = await preferences();
      if (sync.libraryFeedId!==id) {
        const {sourceRevisions={}}=await chrome.storage.local.get("sourceRevisions");
        delete sourceRevisions.chatgpt;
        await chrome.storage.local.set({sourceRevisions});
      }
      await savePreferences({libraryFeedId: id, enabled: true, error: "",
        ...(sync.libraryFeedId === id ? {} : {health: {...sync.health, library: null}})});
      await scheduleSync();
      return publicState();
    }
    case "disconnectLibrary": {
      const otherSource = (await preferences()).chatUrl || await pairingToken();
      await savePreferences({libraryFeedId: "", error: "", ...(otherSource ? {} : {enabled: false, lastSync: null})});
      await scheduleSync();
      return publicState();
    }
    case "setImportOnly":
      await savePreferences({importOnly: message.enabled === true});
      return preferences();
    case "saveSearchPreferences":
      cancelSearch();
      await chrome.storage.local.remove("reviewLeads");
      await chrome.storage.local.set({searchPreferences: normalizeSearchPreferences(message.values), searchRevision: crypto.randomUUID()});
      return {};
    case "confirmSearchUpdate": {
      const {searchRevision} = await chrome.storage.local.get("searchRevision");
      if (!message.revision || searchRevision !== message.revision) throw new Error("Search changed. Copy the latest update first.");
      const {provider,source}=message;
      const sync=await preferences();
      if (![...recurringSources,"mcp","claude"].includes(provider)) throw Error("Choose a saved search first.");
      if (recurringSources.includes(provider) && (!source || (provider==="chatgpt" ? source!==sync.libraryFeedId :
        source!==sync.chatUrl || !scheduledConversation(provider,source)))) throw Error("Results destination changed. Copy the update again.");
      const {sourceRevisions}=await chrome.storage.local.get("sourceRevisions");
      await chrome.storage.local.set({confirmedSearchRevision:searchRevision,sourceRevisions:{...sourceRevisions,[provider]:searchRevision}});
      return {};
    }
    case "getPause":
      return {paused: Boolean((await preferences()).paused)};
    case "setPause": {
      const paused = message.paused === true;
      if (paused) cancelSearch();
      await savePreferences({paused});
      await scheduleSync();
      if (paused) await chrome.alarms.clear(discoveryAlarm);
      else {
        await restoreSearchAlarm();
        await refreshObservers();
      }
      return {paused};
    }
    case "saveSetup": {
      const {provider, complete} = message;
      const {setup, resume, searchRevision} = await chrome.storage.local.get(["setup", "resume", "searchRevision"]);
      const first = !setup?.complete;
      const recurring = recurringSources.includes(provider);
      if (complete && !resume) throw new Error("Upload your résumé first.");
      if (first && !recurring) throw new Error("Set up a recurring ChatGPT or Claude task first.");
      if (!recurring && !["web", "claude", "mcp", "local"].includes(provider)) throw new Error("Select an assistant.");
      if (!first && !complete) throw new Error("Reopen the tracker to edit completed settings.");
      const next = {...setup, provider, complete: complete === true};
      const changes = {setup: next};
      if (complete) {
        const sync = await preferences();
        if (provider === "chatgpt" && !sync.libraryFeedId) throw new Error("Connect your scheduled feed first.");
        if (["claude", "mcp"].includes(provider) && !await pairingToken()) throw new Error("Pair your local bridge first.");
        if (recurring) {
          const feed = provider === "chatgpt";
          if (!feed && !scheduledConversation(provider, sync.chatUrl)) throw new Error("Connect the selected assistant’s conversation first.");
          const origin = feed ? libraryOrigin : new URL(sync.chatUrl).origin + "/*";
          if (!await chrome.permissions.contains({origins: [origin]})) throw new Error("Reconnect the source to grant site access.");
          if (message.scheduleConfirmed !== true || message.source !== (feed ? sync.libraryFeedId : sync.chatUrl)) {
            throw new Error("Check the next run in Scheduled and confirm the connected task.");
          }
          if (!feed) {
            const tabs = await chrome.tabs.query({url: origin});
            if (!tabs.some(tab => tab.url === sync.chatUrl && !tab.discarded)) {
              throw new Error("Open the connected conversation in this browser profile, then try again.");
            }
          }
          if (!feed) changes.sync = {...sync, chatConfirmed: true};
          next.confirmedProvider = provider;
          if (first && searchRevision) {
            changes.confirmedSearchRevision=searchRevision;
            changes.sourceRevisions={[provider]:searchRevision};
          }
        }
      }
      await chrome.storage.local.set(changes);
      if (complete) {
        await scheduleSync();
        await restoreSearchAlarm();
      }
      return next;
    }
    case "setSync": {
      const {chatUrl, libraryFeedId} = await preferences();
      if (message.enabled && !chatUrl && !libraryFeedId && !await pairingToken()) {
        throw new Error("Connect a scheduled feed, web conversation or local bridge first.");
      }
      await savePreferences({enabled: message.enabled === true, error: ""});
      await scheduleSync();
      return publicState();
    }
    case "syncFeed":
      return syncFeed();
    case "revokeEmployers":
      await chrome.storage.local.remove("approvedEmployers");
      return publicState();
    case "setResumeConsent":
      await savePreferences({resumeConsent: message.enabled === true});
      return publicState();
    case "setAutoAttachResume": {
      await savePreferences({autoAttachResume: message.enabled === true});
      const prepared = message.enabled ? await autofillOpenJobs() : 0;
      return {...await publicState(), prepared};
    }
    case "allowSite": {
      const site=webUrl(message.url);
      if (!site || (message.enabled && !await chrome.permissions.contains({origins:[site.origin+"/*"]}))) throw Error("Approve this site first.");
      const sites=new Set((await preferences()).sites ?? []);
      if (message.enabled) sites.add(site.origin); else sites.delete(site.origin);
      await savePreferences({sites:[...sites]});
      return {};
    }
    case "setQueuedAutofill": {
      if (message.enabled && !await chrome.permissions.contains({origins: [queuedAutofillOrigin]})) {
        throw new Error("Allow HTTPS site access in the browser to enable queued autofill.");
      }
      await savePreferences({queuedAutofill: message.enabled === true});
      const prepared = message.enabled ? await autofillOpenJobs() : 0;
      return {...await publicState(), prepared};
    }
    case "importJobs": {
      const jobs = await getJobs();
      const skipped = [];
      const report = reason => skipped.push(reason);
      const {jobs: merged, added, duplicates} = mergeJobs(jobs, parseBatch(message.batch, report).map(row => ({...row, source:"manual", scheduled: false})), report);
      await saveJobs(merged,jobs);
      return {jobs: merged, added, duplicates, skipped};
    }
    case "addListingUrl": {
      const url = webUrl(message.url);
      if (!url || url.href.length > 2000 || /\/careers\/success\//i.test(url.pathname)) {
        throw new Error("Enter the HTTPS URL for the original listing.");
      }
      await editJob(message.jobId, job => {
        if (job.url) throw new Error("This role already has a saved listing.");
        return {activityAt:Date.now(),url: url.href};
      });
      return {};
    }
    case "jobStatus":
      return changeStatus(message.jobId, message.status);
    case "setJobScheduled": {
      const {setup} = await chrome.storage.local.get("setup");
      if (!setup?.complete) throw new Error("Finish setup before scheduling applications.");
      const block = syncBlock(await preferences());
      if (message.enabled && block) throw new Error(block);
      await editJob(message.jobId, job => {
        if (!canScheduleJob(job) || activeFlows.has(job.id) || job.url !== message.url) {
          throw new Error("This listing changed or has already been opened or attempted. Check the role and Activity.");
        }
        return {activityAt:Date.now(),scheduled: message.enabled === true};
      });
      return {};
    }
    case "openJob": {
      const jobs = await getJobs();
      const job = jobs.find(item => item.id === message.jobId);
      const savedTabs = await chrome.storage.session.get(null);
      if (!reviewable(job)) throw new Error("Only queued or unfinished jobs can be opened.");
      for (const [key, context] of Object.entries(savedTabs)) {
        if (!key.startsWith("application:") || context.jobId !== job?.id) continue;
        try {
          const tab=await chrome.tabs.update(Number(key.split(":")[1]), {active: true});
          if (tab) await observeApplicationTab(tab.id,tab,context).catch(()=>{});
          return {};
        } catch {
          await chrome.storage.session.remove(key);
        }
      }
      await openJob(job, true);
      if (!job.launched) await editJob(job.id, () => ({launched: true,activityAt:Date.now()}));
      return {};
    }
    default:
      throw new Error("Unknown action.");
  }
}

function pendingAttempt(job) {
  return job?.runs?.some(run =>
    ["automatic_clicked", "manual_clicked", "submission_result_unknown", "submission_started"].some(code => run.events.some(event => event.code === code)) &&
    ["automatic_clicked", "manual_clicked", "submission_result_unknown", "submission_started", "confirmation_timeout", "confirmation_origin_changed", "tab_closed"].includes(lastEvent(run)?.code));
}

const activeFlows = new Set();

async function runApplication(message) {
  const {tabId, approvedUrl, approvedJob, digest, attach} = message;
  let runId, jobId, watch;
  const finish = async result => {
    if (result.blocked && runId) {
      await serial(() => pauseRun(jobId, runId, "validation", result.code || "flow_review", result.blocked, {fields: result.review}));
    }
    return result;
  };

  async function verify(start = false) {
    const {jobs, profile, resume} = await getState();
    const tab = await chrome.tabs.get(tabId);
    const url = webUrl(tab.url);
    const saved = await contextFor(tabId);
    const job = tabJob(jobs, saved, url);
    if (!reviewable(job) || job.id !== approvedJob || !flowDestination(job, url) || saved?.submitRequested ||
        (start && (url.href !== approvedUrl || message.approvedOrigin !== url.origin)) ||
        (!start && (job.id !== jobId || saved?.runId !== runId)) || pendingAttempt(job)) {
      throw new Error("Check the queued role and destination or verify an earlier submission before continuing.");
    }
    if (digest !== await profileDigest(profile, resume) || (attach && !resume)) throw new Error("Profile or PDF changed. Approve this application again.");
    const consent = message.allowConsent && (await preferences()).resumeConsent === true;
    return {job, tab, url, profile, pdf: attach ? resume : null, consent: Boolean(consent)};
  }

  try {
    await serial(async () => {
      const {job} = await verify(true);
      if (activeFlows.has(job.id)) throw new Error("This application is already running.");
      jobId = job.id;
      activeFlows.add(jobId);
      runId = await startRun(jobId, "Approved", "authorization", "flow_approved", "Approved a multi-step application for this role.", {status: "Needs review"});
      await saveContext(tabId, {jobId, runId});
    });
    const target = {tabId};
    const prepare = (seen, step) => serial(async () => {
      const {tab, url, profile, pdf, consent} = await verify();
      if (tab.status === "loading") return {waiting: true};
      await chrome.scripting.executeScript({target, files: ["content.js"]});
      const [response] = await chrome.scripting.executeScript({
        target, func: (...args) => globalThis.jobApplyForms.prepareStep(...args),
        args: [profile, pdf, consent, url.href, seen]
      });
      const result = response?.result;
      if (result?.attached && pdf) await editJob(jobId,()=>({resumeUsed:pdf.name}));
      if (!result) throw new Error("Unable to inspect the current application step.");
      if (!result.waiting && !result.blocked) {
        await logRun(jobId, runId, "autofill", "Running", "step_filled",
          `Step ${step} · ${result.filled} fields filled.${result.attached ? " PDF verified." : ""}${result.consentChecked ? " Data processing consent checked." : ""}`);
      }
      return {...result, url: url.href, attachApproved: attach};
    });

    const click = (prepared, step) => serial(async () => {
      const {url, profile, pdf, consent} = await verify();
      if (url.href !== prepared.url) throw new Error("The page changed. Review the new destination.");
      const final = prepared.kind === "submit";
      if (final) {
        watch = {jobId, runId, token: crypto.randomUUID(), platform: standardPlatform, origin: url.origin,
          standardUrl: url.href, submitRequested: true, didSubmit: false};
        await saveContext(tabId, watch);
        await installWatch(tabId, watch, false);
        await logRun(jobId, runId, "submission", "Awaiting confirmation", "submission_started", "Checking the final application before submission.");
      }
      let response;
      try {
        [response] = await chrome.scripting.executeScript({
          target, func: (...args) => globalThis.jobApplyForms.clickStep(...args),
          args: [profile, pdf, consent, url.href, prepared, watch?.token ?? ""]
        });
      } catch {
        // A navigation may destroy the old page before it returns. Do not retry a click.
      }
      const action = response?.result;
      if (!action && final) {
        await logRun(jobId, runId, "submission", "Awaiting confirmation", "submission_result_unknown", "Submission outcome unknown. Check the employer receipt.");
        return {uncertain: true};
      }
      if (action && !action.clicked) {
        await saveContext(tabId, {jobId, runId});
        return action;
      }
      if (final) {
        await saveContext(tabId, {...watch, didSubmit: true});
        await noteSubmission(watch, "automatic");
      } else {
        await logRun(jobId, runId, "form", "Running", "step_advanced", `Step ${step} · waiting for the next page.`);
      }
      return {clicked: true};
    });
    return await finish(await runSteps(prepare, click));
  } catch (error) {
    if (watch && (await contextFor(tabId))?.submitRequested) return {reason: "Check the employer page for confirmation. Do not retry yet."};
    return await finish({blocked: error.message || "Application stopped. Check this tab."});
  } finally {
    if (jobId) activeFlows.delete(jobId);
  }
}

async function popupState(tabId) {
  const [{jobs, profile, resume}, tab, saved] = await Promise.all([
    getState(), chrome.tabs.get(tabId), contextFor(tabId)
  ]);
  const url = webUrl(tab.url);
  const platform = portal(tab.url) || standardPlatform;
  const job = tabJob(jobs, saved, url);
  return {
    platform: job?.applicationMethod === "email" ? "Apply by email" : job?.applicationMethod === "manual" ? "Manual application" : platform, supported: Boolean(url) && job?.applicationMethod !== "email", resumeName: resume?.name ?? "",
    confirmationSupported: platform !== standardPlatform || exactPage(job, url),
    canFlow: Boolean(reviewable(job) && flowDestination(job, url) && !saved?.submitRequested && !pendingAttempt(job) && !activeFlows.has(job.id)),
    digest: await profileDigest(profile, resume),
    allowConsent: (await preferences()).resumeConsent === true,
    canSubmit: reviewable(job) && !activeFlows.has(job.id) && !pendingAttempt(job) && Boolean(resume) && submitDestination(job, url) && !saved?.submitRequested,
    origin: url?.origin ?? "",
    applicationUrl: pageUrl(url),
    requisition: portalJobId(tab.url),
    job: job ? {id: job.id, company: job.company, title: job.title, status: job.status} : null
  };
}

function compatibleJob(job, current) {
  if (!job?.url) return false;
  const expectedUrl = webUrl(job.url);
  const expected = portalJobId(job.url);
  const actual = portalJobId(current.href);
  if (!expectedUrl || expectedUrl.origin !== current.origin) return false;
  return !expected || !actual || expected.toLowerCase() === actual.toLowerCase();
}

const resumeReasons = {
  resume_ambiguous: "More than one résumé field was found. Select the file manually.",
  resume_field_not_found: "The browser found no accessible résumé input on this form.",
  resume_already_selected: "A résumé is already selected. Verify that file before submitting.",
  resume_pdf_not_accepted: "The résumé field does not accept PDF.",
  resume_rejected: "The form did not retain the selected PDF."
};

async function fillTab(tabId, options) {
  const tab = await chrome.tabs.get(tabId);
  const url = webUrl(tab.url);
  const knownPlatform = portal(tab.url);
  const {profile, resume, jobs} = await getState();
  const existing = await contextFor(tabId);
  const requisition = portalJobId(tab.url);
  if (!url) throw new Error("Open an employer application form.");
  const job = tabJob(jobs, existing, url);
  if (activeFlows.has(job?.id)) return {blocked: "This application is already running."};
  if (job?.applicationMethod === "manual" && (options.queuedUrl || options.runId)) return {blocked: "Open this form yourself to fill it."};
  if (options.expectedUrl && options.expectedUrl !== url.href) return {blocked: "The application changed. Reopen the extension on the correct step."};
  if (job && existing && (!compatibleJob(job, url) || (/^(?:.*\.)?(linkedin|naukri)\.com$/.test(url.hostname) && !flowDestination(job, url)))) return {blocked: "The tab changed employer or requisition. Open the correct application from the tracker."};
  if (job?.applicationMethod === "email") return {blocked: "Use the email recipient in the hiring invitation."};
  const settings = await preferences();
  const trustedApplication = reviewable(job) && exactPage(job, url);
  const autoAttach = Boolean(options.queuedUrl && options.fill && !options.attach && resume && settings.autoAttachResume && trustedApplication);
  const attachRequested = options.attach || autoAttach;
  const interactive = options.fill && !options.queuedUrl && !options.submit;
  const standard = !knownPlatform || Boolean(options.queuedUrl) || autoAttach || (options.submit && knownPlatform !== "Keka");
  const platform = standard ? standardPlatform : knownPlatform;
  if (options.queuedUrl && (options.queuedUrl !== pageUrl(url) || !reviewable(job) || !await canAutofill(job, url))) {
    const detail = "The tab moved away from the queued application or autofill access changed.";
    if (options.runId && job) await pauseRun(job.id, options.runId, "form", "queued_form_unavailable", detail);
    return {blocked: detail};
  }
  if (existing?.submitRequested && !options.submit) {
    return {blocked: "A submission was already attempted. Check the employer page before retrying."};
  }
  const pendingSubmission = standard && pendingAttempt(job);
  if ((options.submit || options.queuedUrl) && (existing?.submitRequested || pendingSubmission)) {
    if (options.runId) await pauseRun(job.id, options.runId, "confirmation", "previous_submission_unverified",
      "Check the employer page for the outcome of an earlier submission attempt.");
    return {blocked: "A submission was already attempted. Check the employer page before retrying."};
  }

  const runId = options.runId ?? (reviewable(job) ? await startRun(job.id, options.submit ? "Approved" : "Manual",
    "form", "reading_form", "Reading the employer’s application form.") : undefined);
  const update = (stage, state, code, detail, fields, changes) =>
    logRun(job?.id, runId, stage, state, code, detail, fields, changes);
  const stop = async (stage, code, detail, extra) => {
    await pauseRun(job?.id, runId, stage, code, detail, extra);
    return {blocked: detail};
  };
  if (options.attach && !resume) return stop("resume", "resume_not_saved", "Save a PDF résumé in the tracker first.");
  if (options.submit && (!options.fill || !options.attach || !reviewable(job) || !submitDestination(job, url) || options.approvedOrigin !== url.origin ||
      (standard ? options.approvedUrl !== pageUrl(url) : options.approvedRequisition !== requisition))) {
    return stop("authorization", "exact_requisition_not_approved", "Approve the exact role from its queued application tab.");
  }

  const allowConsent = trustedApplication && settings.resumeConsent === true;
  let result;
  try {
    await update("form", "Running", "reading_form", "Reading the employer’s application form.");
    const target = {tabId};
    await chrome.scripting.executeScript({target, files: ["content.js"]});
    const resumeToAttach = attachRequested ? resume : null;
    const [run] = interactive ? await chrome.scripting.executeScript({
      target,
      func: async (expectedUrl, profile, pdf, allowConsent) => {
        const forms = globalThis.jobApplyForms;
        await forms.waitForForm(forms.applicationStep);
        if (location.href !== expectedUrl) return {blocked: "The selected page changed. Reopen the extension.", code: "requisition_or_origin_changed"};
        return forms.fillStep(profile, pdf, allowConsent, undefined, true);
      },
      args: [pageUrl(url), profile, resumeToAttach, allowConsent]
    }) : standard ? await chrome.scripting.executeScript({
      target,
      func: async (expectedUrl, profile, pdf, fillRequested, autoSubmit, allowConsent) => {
        if (fillRequested && location.href === expectedUrl) await globalThis.jobApplyForms.waitForForm();
        if (location.href !== expectedUrl) {
          return {blocked: "The tab moved away from the selected application.", code: "requisition_or_origin_changed"};
        }
        if (!fillRequested) return {filled: 0, attached: false, review: []};
        return globalThis.jobApplyForms.fillStandard(profile, pdf, autoSubmit, allowConsent);
      },
      args: [pageUrl(url), profile, resumeToAttach, options.fill, Boolean(options.submit), allowConsent]
    }) : await chrome.scripting.executeScript({
      target,
      func: (expectedUrl, profile, resume, fillRequested, allowConsent) => {
        if (location.origin !== new URL(expectedUrl).origin) return {blocked: "The tab moved to a different website.", code: "employer_origin_changed"};
        if (!fillRequested) return {filled: 0, attached: false, review: []};
        const explicitApplyPath = /\/(?:applyjob|apply|application)(?:\/|$)/i.test(location.pathname);
        return globalThis.jobApplyForms.fillKnown(profile, resume, explicitApplyPath, allowConsent && location.href === expectedUrl);
      },
      args: [pageUrl(url), profile, resumeToAttach, options.fill, allowConsent]
    });
    result = run?.result;
  } catch {
    return stop("form", "form_read_failed", "The browser could not read or fill the form. Check whether the tab or site access changed.", {failed: true});
  }
  if (!result) return stop("form", "form_result_missing", "The application form stopped responding.", {failed: true});
  if (result.blocked) return stop("form", result.code ?? "form_blocked", result.blocked);

  if (attachRequested && !result.attached) result.attachmentMessage = resumeReasons[result.resumeIssue] ?? resumeReasons.resume_rejected;
  if (options.fill) {
    await update("autofill", "Running", "answers_filled", `Filled ${result.filled} saved fields.`, result.review);
  }
  if (result.consentChecked) await update("validation", "Running", "resume_processing_consented", "Checked the approved application data-processing consent.");
  if (attachRequested && result.attached) {
    if (job && resume) await editJob(job.id,()=>({resumeUsed:resume.name}));
    await update("resume", "Running", result.reused ? "resume_ready" : "resume_attached",
      result.reused ? "The saved PDF is already attached." : "The form accepted the saved PDF.");
  }

  if (!reviewable(job) || !(standard ? exactPage(job, url) : compatibleJob(job, url)) ||
      !["Keka", "Workday", "Greenhouse", "Lever", standardPlatform].includes(platform)
      || url.pathname.toLowerCase().includes("/careers/success/") || (platform === "Keka" && !portalJobId(url.href))) {
    const detail = "This application cannot be monitored automatically from this tab. Check the employer’s confirmation yourself.";
    await update("confirmation", "Needs review", "confirmation_monitor_unavailable", detail, [], {evidence: detail});
    return {...result, watching: false};
  }

  const watch = {
    jobId: job.id, runId, token: crypto.randomUUID(), origin: url.origin, platform,
    autoOpened: existing?.autoOpened, autoChecked: existing?.autoChecked,
    requisition: portalJobId(url.href), standardUrl: standard ? pageUrl(url) : undefined, didSubmit: false
  };
  await saveContext(tabId, watch);
  try {
    await installWatch(tabId, watch, false);
  } catch {
    return stop("confirmation", "watch_start_failed", "The browser could not start monitoring this tab.", {failed: true});
  }

  if (result.submissionIssue) {
    const {code, detail, fields} = result.submissionIssue;
    await pauseRun(job.id, runId, "validation", code, detail, {fields});
    return {...result, watching: true, reason: detail};
  }

  if (attachRequested && !result.attached) {
    const code = result.resumeIssue ?? "resume_rejected";
    const reason = resumeReasons[code] ?? resumeReasons.resume_rejected;
    await pauseRun(job.id, runId, "resume", code, reason);
    return {...result, watching: true, reason};
  }

  if (!options.submit || result.review.length) {
    const hasQuestions = result.review.length > 0;
    const reason = hasQuestions ? "The listed required fields need your review." : "The form is open for you to review and submit.";
    await pauseRun(job.id, runId, hasQuestions ? "validation" : "submission",
      hasQuestions ? "required_fields_unanswered" : "ready_for_manual_submission", reason, {fields: result.review});
    return {...result, watching: true, reason};
  }

  await saveContext(tabId, {...watch, submitRequested: true});
  await update("validation", "Running", "checking_final_form", "Checking the approved answers, documents and submit control.");
  if (standard) {
    await update("submission", "Awaiting confirmation", "submission_started", "Checking and submitting the approved form in the browser.");
  }
  let attempt;
  try {
    const [response] = standard ? await chrome.scripting.executeScript({
      target: {tabId},
      func: (expectedUrl, profile, token, allowConsent) => location.href === expectedUrl
        ? globalThis.jobApplyForms.submitStandard(profile, token, allowConsent)
        : {clicked: false, code: "requisition_or_origin_changed", detail: "The tab moved away from the selected application."},
      args: [pageUrl(url), profile, watch.token, allowConsent]
    }) : await chrome.scripting.executeScript({
      target: {tabId},
      func: (origin, profile, requisition, token, allowConsent) => location.origin === origin
        ? globalThis.jobApplyForms.submitKeka(profile, requisition, token, allowConsent)
        : {clicked: false, code: "employer_origin_changed", detail: "The application moved to a different website."},
      args: [url.origin, profile, watch.requisition, watch.token, allowConsent]
    });
    attempt = response?.result;
  } catch {
    // A navigation can interrupt script completion. Keep the watcher and do not retry the click.
  }

  if (!attempt) {
    const reason = "The browser could not verify whether Submit was clicked. Check the employer page before retrying.";
    await update("submission", "Awaiting confirmation", "submission_result_unknown", reason, [], {evidence: reason});
    return {...result, watching: true, reason};
  }
  if (attempt.consentChecked) await update("validation", "Running", "resume_processing_consented", "Checked the approved application data-processing consent.");
  if (!attempt.clicked) {
    await saveContext(tabId, watch);
    const stage = attempt.code === "submit_control_not_unique" || attempt.code === "submit_origin_mismatch" ? "submission" : "validation";
    await pauseRun(job.id, runId, stage, attempt.code, attempt.detail, {fields: attempt.fields});
    return {...result, watching: true, reason: attempt.detail};
  }
  await saveContext(tabId, {...watch, submitRequested: true, didSubmit: true});
  await noteSubmission(watch, "automatic");
  return {...result, watching: true, submitted: true};
}

async function installWatch(tabId, watch, loadFile = true) {
  const target = {tabId};
  if (loadFile) await chrome.scripting.executeScript({target, files: ["content.js"]});
  await chrome.scripting.executeScript({
    target,
    func: saved => {
      if (location.origin === saved.origin &&
          (!saved.standardUrl || saved.didSubmit || location.href === saved.standardUrl)) globalThis.jobApplyForms.watch(saved);
    },
    args: [watch]
  });
}

async function noteSubmission(watch, method) {
  const detail = method === "automatic"
    ? "The extension clicked Submit and is waiting for the employer’s confirmation."
    : "A manual submission was detected. Waiting for the employer’s confirmation.";
  await logRun(watch.jobId, watch.runId, "submission", "Awaiting confirmation",
    method === "automatic" ? "automatic_clicked" : "manual_clicked", detail, [], {status: "Needs review", evidence: detail});
}

const submissionProblems = {
  employer_reports_duplicate: ["confirmation", "The employer reports an existing submission. Verify it before updating the tracker.", false],
  employer_submission_failed: ["submission", "The employer’s form reported that the submission failed.", true],
  form_validation_error: ["validation", "The browser rejected a field after Submit.", false]
};

async function recordEvidence(message, sender) {
  if (!sender.tab || sender.frameId !== 0) return {};
  const tabId = sender.tab.id;
  const watch = await contextFor(tabId);
  if (!watch?.token || message.token !== watch.token || webUrl(sender.url)?.origin !== watch.origin) return {};
  if (watch.standardUrl && message.type === "submissionAttempt" && pageUrl(webUrl(sender.url)) !== watch.standardUrl) return {};
  const jobs = await getJobs();
  const job = jobs.find(item => item.id === watch.jobId);
  if (!reviewable(job)) return {};
  if (message.type === "submissionAttempt") {
    const method = message.method === "automatic" ? "automatic" : "manual";
    if (method === "automatic" && !watch.submitRequested) return {};
    await saveContext(tabId, {...watch, didSubmit: true, submitRequested: true});
    const previous = lastEvent(job.runs?.find(run => run.id === watch.runId));
    if (previous?.code !== "automatic_clicked" || method !== "automatic") await noteSubmission(watch, method);
  } else if (message.type === "submissionProblem") {
    if (!watch.didSubmit && !watch.submitRequested) return {};
    const issue = submissionProblems[message.code];
    if (issue) await pauseRun(watch.jobId, watch.runId, issue[0], message.code, issue[1], {fields: message.fields, failed: issue[2]});
  } else if (watch.platform === "Keka" || watch.didSubmit) {
    if (watch.platform === "Keka" &&
        !new RegExp(`^/careers/success/${watch.requisition}/?$`, "i").test(webUrl(sender.url)?.pathname ?? "")) return {};
    const run = job.runs?.find(item => item.id === watch.runId);
    const method = methodOf(run);
    const detail = `${watch.platform} confirmed receipt. Submission method: ${method.toLowerCase()}.`;
    await logRun(job.id, watch.runId, "confirmation", "Confirmed", "employer_confirmed", detail, [],
      {status: "Applied", appliedDate: job.appliedDate || todayLocal(), ...(!job.appliedDate ? {appliedAt:Date.now()} : {}), evidence: detail});
    if (!watch.runId) await changeStatus(job.id, "Applied", detail);
    await chrome.storage.session.remove(tabKey(tabId));
  }
  return {};
}

async function expireRuns(now = Date.now()) {
  const jobs = await getJobs();
  const due=dueReminders(jobs,now);
  if (due.length && await alertUser(due.length+" application reminder(s) due. Open Overview to review.")) {
    await saveJobs(jobs.map(job=>due.includes(job)?{...job,reminded:true}:job),jobs);
  }
  for (const job of jobs.filter(reviewable)) {
    for (const run of (job.runs ?? []).filter(canInterrupt)) {
      const event = lastEvent(run);
      if (now - Date.parse(event.at) < maxWait) continue;
      if (event.state === "Awaiting confirmation") {
        await pauseRun(job.id, run.id, "confirmation", "confirmation_timeout",
          "The employer did not show a recognized confirmation within two minutes. Check the open tab before retrying.");
      } else {
        await pauseRun(job.id, run.id, event.stage, "application_step_timeout",
          "This step did not finish within two minutes. Check the open browser tab.");
      }
    }
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const fromExtensionPage = !sender.tab || sender.url?.startsWith(chrome.runtime.getURL(""));
  // A scan only serializes its commit. Waiting for it inside serial() would
  // block the commit itself and prevent the user from pausing a slow scan.
  if (fromExtensionPage && ["scanSources","runApplication"].includes(message?.type)) {
    const work=message.type==="scanSources" ? runResumeSearch(true) : runApplication(message);
    work.then(result => respond({ok: true, result}), error => respond({ok: false, error: error.message}));
    return true;
  }
  serial(async () => {
    if (["fieldCounts","applicationAction"].includes(message?.type) && sender.tab && sender.frameId===0 && webUrl(sender.url)?.protocol==="https:") {
      if ((await preferences()).paused) return;
      const source=["Tracker","Daily run","Job site"].includes(message.source)?message.source:"Fill";
      const counts=message.type==="fieldCounts"?fieldCounts(message.items):actionCounts(message.name);
      if (!Object.keys(counts).length) return;
      let route=await routeFor(sender.tab.id);
      // A daily tab can sit untouched for hours before the first action.
      // Reestablish only the original listing or a recognized job page.
      if (!route && source!=="Fill") {
        const watch=await contextFor(sender.tab.id);
        const job=watch?.jobId && (await getJobs()).find(item=>item.id===watch.jobId);
        if ((source==="Job site" && jobSitePage(sender.url)) ||
            (reviewable(job) && flowDestination(job,webUrl(sender.url)) &&
             source===(watch.autoOpened?"Daily run":"Tracker")))
          route={source,start:site(sender.url)};
      }
      if (source!=="Fill" && route?.source!==source) return;
      const destination=site(sender.url);
      let group=destination+" · "+source;
      if (route && route.source===source) {
        if (!await chrome.permissions.contains({origins:[webUrl(sender.url).origin+"/*"]})) return;
        if (route.via) group+=" · "+route.via+" from "+route.start;
        await rememberRoute(sender.tab.id,source,route.start,route.via);
      }
      return record(group,counts);
    }
    if (["confirmed", "submissionAttempt", "submissionProblem"].includes(message?.type)) return recordEvidence(message, sender);
    if (!fromExtensionPage) throw new Error("This action belongs in the extension dashboard.");
    if (message.type === "popupState") return popupState(message.tabId);
    if (message.type === "fillTab") return fillTab(message.tabId, message);
    if (message.type === "allowEmployer") return allowEmployer(message);
    return changeState(message);
  }).then(result => respond({ok: true, result}), error => respond({ok: false, error: error.message}));
  return true;
});

// Session-only attribution. Never copy job IDs, watch tokens, permissions or
// automation state into a redirected tab. No browsing URLs are stored here.
const routeKey=id=>"observation:"+id;
const routeLifetime=30*60_000;
async function routeFor(id) {
  const key=routeKey(id);
  const route=(await chrome.storage.session.get(key))[key];
  if (route?.until>Date.now()) return route;
  if (route) await chrome.storage.session.remove(key);
}

async function rememberRoute(id,source,start,via="",until=Date.now()+routeLifetime) {
  await chrome.storage.session.set({[routeKey(id)]:{source,start,via,until}});
}

function inheritRoute(parentId,id) {
  if (!Number.isInteger(parentId) || parentId<0 || parentId===id) return;
  serial(async()=>{
    const route=await routeFor(parentId);
    if (!route || (await preferences()).paused || await contextFor(id)) return;
    const existing=await routeFor(id);
    if (existing?.via==="new tab") return;
    await rememberRoute(id,route.source,route.start,"new tab",route.until);
    const tab=await chrome.tabs.get(id);
    if (tab?.status==="complete") await observeApplicationTab(id,tab,null);
  }).catch(()=>{});
}
chrome.tabs.onCreated?.addListener(tab=>inheritRoute(tab.openerTabId,tab.id));
// Some target=_blank links omit openerTabId. The optional navigation event
// supplies the browser's source tab without correlating tabs by timing.
function registerTargets() {
  const event=chrome.webNavigation?.onCreatedNavigationTarget;
  if (event && !event.hasListener(createdTarget)) event.addListener(createdTarget);
}
function createdTarget({sourceTabId,tabId}) { inheritRoute(sourceTabId,tabId); }
registerTargets();
chrome.permissions.onAdded?.addListener(registerTargets);

async function observeApplicationTab(tabId,tab,watch,navigated=false) {
  const url=webUrl(tab.url);
  if (!url) return;
  const direct=jobSitePage(url.href);
  let route=await routeFor(tabId);
  if (!direct && !watch?.jobId && !route) return;
  if ((await preferences()).paused || !(await chrome.storage.local.get("setup")).setup?.complete ||
      !await chrome.permissions.contains({origins:[url.origin+"/*"]})) return;
  let matched=false;
  if (watch?.jobId) {
    const job=(await getJobs()).find(item=>item.id===watch.jobId);
    matched=reviewable(job) && job.applicationMethod!=="email" && flowDestination(job,url);
    if (matched && (!route || route.source==="Job site"))
      route={source:watch.autoOpened?"Daily run":"Tracker",start:site(job.url)};
  }
  if (!route && direct) {
    route={source:"Job site",start:site(url.href)};
    navigated=false;
  }
  if (!route) return;
  const via=route.via || (!matched && (navigated || !direct || route.start!==site(url.href)) ? "same tab" : "");
  const target={tabId};
  await chrome.scripting.executeScript({target,files:["content.js"]});
  await chrome.scripting.executeScript({target,func:(expected,source,formOnly)=>{
    if (location.href===expected) globalThis.jobApplyForms.observeActions(source,formOnly);
  },args:[url.href,route.source,!matched && !direct]});
  await rememberRoute(tabId,route.source,route.start,via,route.until);
}

async function refreshObservers() {
  for (const tab of await chrome.tabs.query({})) {
    if (tab.url) await observeApplicationTab(tab.id,tab,await contextFor(tab.id)).catch(()=>{});
  }
}

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status !== "complete" && !change.url) return;
  serial(async () => {
    const watch = await contextFor(tabId);
    if (change.url && tab.status==="loading" && jobSitePage(change.url) && !watch &&
        !await routeFor(tabId) && !(await preferences()).paused &&
        (await chrome.storage.local.get("setup")).setup?.complete &&
        await chrome.permissions.contains({origins:[webUrl(change.url).origin+"/*"]}))
      await rememberRoute(tabId,"Job site",site(change.url)).catch(()=>{});
    if (change.status==="complete" || tab.status==="complete")
      await observeApplicationTab(tabId,tab,watch,Boolean(change.url)).catch(()=>{});
    if (change.status!=="complete") return;
    if (!watch) return;
    try {
      if (watch.token && webUrl(tab.url)?.origin === watch.origin) {
        await installWatch(tabId, watch);
      } else if (watch.token && tab.url) {
        await pauseRun(watch.jobId, watch.runId, "confirmation", "confirmation_origin_changed",
          "The tab moved away from the employer’s website. Verify the outcome in the browser.");
      } else if (!watch.token) {
        await autoRunOnTab(tabId, tab, watch);
      }
    } catch {
      await pauseRun(watch.jobId, watch.runId, watch.token ? "confirmation" : "form", "brave_step_failed",
        "The browser could not complete this step. The application tab was left open.", {failed: true});
    }
  }).catch(() => {});
});

chrome.tabs.onRemoved.addListener(tabId => {
  serial(async () => {
    await chrome.storage.session.remove(routeKey(tabId)).catch(()=>{});
    const context = await contextFor(tabId);
    if (context?.runId) {
      const jobs = await getJobs();
      const job = jobs.find(item => item.id === context.jobId);
      const run = job?.runs?.find(item => item.id === context.runId);
      if (reviewable(job) && canInterrupt(run)) {
        await pauseRun(job.id, run.id, lastEvent(run).stage, "tab_closed",
          "The tab closed before this step finished.");
      }
    }
    await chrome.storage.session.remove(tabKey(tabId));
  }).catch(() => {});
});

if (chrome.alarms) {
  const scheduleReview = async () => {
    if (!(await chrome.alarms.get(reviewAlarm))) await chrome.alarms.create(reviewAlarm, {periodInMinutes: 1});
  };
  chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm.name === discoveryAlarm) return runResumeSearch().catch(() => {});
    if (alarm.name === feedAlarm) serial(async()=>{await scheduleSync(); await syncFeed();}).catch(() => {});
    if (alarm.name === reviewAlarm) serial(async()=>{await prune(); await expireRuns();}).catch(() => {});
  });
  async function migrateJobSites() {
    const {portalHosts=[]}=await chrome.storage.local.get("portalHosts");
    const hosts=savedPortalHosts(portalHosts);
    if (hosts.length!==portalHosts.length)
      await chrome.storage.local.set({portalHosts:hosts,...(!hosts.length && {autoPortals:false})});
  }
  chrome.runtime.onStartup.addListener(() => {
    serial(async () => {
      await prune();
      await migrateJobSites();
      await restoreSearchAlarm();
      await scheduleReview();
      await expireRuns();
      await scheduleSync();
      if ((await preferences()).enabled) await syncFeed();
    }).catch(() => {});
  });
  chrome.runtime.onInstalled.addListener(details => {
    if (details?.reason === "install") chrome.runtime.openOptionsPage();
    serial(async () => {
      if (buildDefaults.sync.libraryFeedId) {
        const {profile} = await getState();
        await chrome.storage.local.set({profile, sync: await preferences()});
      }
      await prune();
      await migrateJobSites();
      await restoreSearchAlarm();
      await scheduleReview();
      await chrome.alarms.clear("scheduled-shortlist");
      await scheduleSync();
    }).catch(() => {});
  });
}

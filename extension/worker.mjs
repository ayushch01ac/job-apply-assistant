import {addEvent, addRun, canInterrupt, lastEvent, methodOf} from "./runs.mjs";
import {downloadFeed, feedAlarm, feedOrigin} from "./feed.mjs";
import {cars24Origin, defaultProfile, mergeJobs, normalizeProfile, parseBatch, portal, portalJobId, statuses, todayLocal, webUrl} from "./model.mjs";

chrome.storage.local.setAccessLevel?.({accessLevel: "TRUSTED_CONTEXTS"}).catch(() => {});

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
  return (await chrome.storage.local.get("sync")).sync ?? {enabled: false};
}

async function savePreferences(next) {
  await chrome.storage.local.set({sync: {...await preferences(), ...next}});
}

async function scheduleSync() {
  if ((await preferences()).enabled && !(await chrome.alarms.get(feedAlarm))) {
    await chrome.alarms.create(feedAlarm, {periodInMinutes: 3});
  }
}

async function pairingToken() {
  return (await chrome.storage.local.get("pairingToken")).pairingToken;
}

async function syncFeed() {
  if (!(await preferences()).enabled) throw new Error("Connect the local bridge in the tracker first.");
  try {
    const token = await pairingToken();
    if (!token) throw new Error("Pair the extension with your local bridge first.");
    const incoming = await downloadFeed(token);
    const {jobs} = await getState();
    const batch = mergeJobs(jobs, incoming.map(job => ({...job, scheduled: true})));
    if (JSON.stringify(batch.jobs) !== JSON.stringify(jobs)) {
      await chrome.storage.local.set({jobs: batch.jobs});
    }
    let opened = 0;
    for (const job of batch.jobs.filter(job => job.scheduled && !job.launched && job.status === "Queued").slice(0, 3)) {
      const runId = await startRun(job.id, "Scheduled", "open", "tab_opening", "Opening a match from the local queue.", {launched: true, status: "Needs review"});
      let tab;
      try {
        tab = await openJob(job, false, runId);
      } catch {
        await pauseRun(job.id, runId, "open", "tab_open_failed", "Brave could not open the application tab.", {failed: true});
        continue;
      }
      opened++;
      await logRun(job.id, runId, "open", "Running", "tab_opened", "Application tab created in Brave.");
      const blocked = await approvalIssue(job, webUrl(job.url));
      if (blocked) {
        await pauseRun(job.id, runId, blocked.stage, blocked.code, blocked.detail);
      } else if (tab.status === "complete") {
        await autoRunOnTab(tab.id, tab, await contextFor(tab.id));
      }
    }
    await savePreferences({lastSync: new Date().toISOString(), error: "", added: batch.added, opened});
    return {added: batch.added, opened};
  } catch (error) {
    await savePreferences({error: error.message});
    throw error;
  }
}

async function editJob(id, transform) {
  const {jobs} = await getState();
  const index = jobs.findIndex(job => job.id === id);
  if (index < 0) throw new Error("The role was not found.");
  const changes = transform(jobs[index]);
  if (changes) {
    jobs[index] = {...jobs[index], ...changes};
    await chrome.storage.local.set({jobs});
  }
}

async function startRun(jobId, mode, stage, code, detail, changes = {}) {
  let runId;
  await editJob(jobId, job => {
    const started = addRun(job, mode, {stage, state: "Running", code, detail});
    runId = started.id;
    return {...started.change, ...changes};
  });
  return runId;
}

async function logRun(jobId, runId, stage, state, code, detail, fields, changes = {}) {
  if (!runId) return;
  await editJob(jobId, job => {
    if (!reviewable(job)) return null;
    const update = addEvent(job, runId, {stage, state, code, detail, fields});
    return update && {...update, ...changes};
  });
}

async function pauseRun(jobId, runId, stage, code, detail, {fields, failed = false} = {}) {
  await logRun(jobId, runId, stage, failed ? "Failed" : "Needs review", code, detail, fields,
    {status: "Needs review", evidence: detail});
}

async function openJob(job, active, runId) {
  const url = webUrl(job?.url);
  if (!url || !reviewable(job)) throw new Error("This role needs a queue or review status and an Apply link.");
  const tab = await chrome.tabs.create({url: url.href, active});
  await saveContext(tab.id, {jobId: job.id, runId, autoOpened: !active});
  return tab;
}

async function approvedEmployers() {
  return (await chrome.storage.local.get("approvedEmployers")).approvedEmployers ?? [];
}

async function profileDigest(profile, resume) {
  const bytes = new TextEncoder().encode(JSON.stringify({profile, resume}));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).join(".");
}

const standardPlatform = "Standard form";
const kekaApplyPath = /^\/careers\/applyjob\/\d+\/?$/i;

function pageUrl(url) {
  return url?.href.split("#")[0] ?? "";
}

function exactPage(job, url) {
  return Boolean(job?.url && url && pageUrl(webUrl(job.url)) === pageUrl(url));
}

function submitDestination(job, url) {
  if (!url || url.origin === cars24Origin) return false;
  return portal(url.href) === "Keka" ? kekaApplyPath.test(url.pathname) && compatibleJob(job, url) : exactPage(job, url);
}

function tabJob(jobs, saved, url) {
  if (saved) return jobs.find(job => job.id === saved.jobId);
  return jobs.find(job => exactPage(job, url) || (url?.origin === cars24Origin && compatibleJob(job, url)));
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
  if (url?.origin === cars24Origin) {
    if (!compatibleJob(job, url)) {
      return {stage: "form", code: "requisition_or_origin_changed", detail: "Open the exact CARS24 application from the queue."};
    }
    if (!(await preferences()).cars24Autofill || !await chrome.permissions.contains({origins: [cars24Origin + "/*"]})) {
      return {stage: "authorization", code: "cars24_autofill_not_enabled", detail: "Enable CARS24 autofill from the extension on this application tab."};
    }
    return null;
  }
  if (url && portal(url.href) === "Keka" && !kekaApplyPath.test(url.pathname)) {
    return {stage: "form", code: "direct_form_needed", detail: "This link opens a job listing. Open the employer’s application form to continue."};
  }
  if (!submitDestination(job, url)) {
    return {stage: "form", code: "requisition_or_origin_changed", detail: "The tab moved away from the queued application link. Check the destination in Brave."};
  }
  const approval = (await approvedEmployers()).find(row => row.origin === url.origin && row.company === job.company);
  if (!approval) return {stage: "authorization", code: "employer_not_approved", detail: "Approve this employer from its queued application tab."};
  const {profile, resume} = await getState();
  if (!resume) return {stage: "resume", code: "resume_not_saved", detail: "Save a résumé PDF in the tracker before applying."};
  if (approval.digest !== await profileDigest(profile, resume)) {
    return {stage: "authorization", code: "saved_profile_changed", detail: "The saved profile or résumé changed. Approve this employer again."};
  }
  if (!await chrome.permissions.contains({origins: [url.origin + "/*"]})) {
    return {stage: "authorization", code: "employer_access_missing", detail: "Brave site access for this employer needs approval."};
  }
  return null;
}

async function autoRunOnTab(tabId, tab, context) {
  if (!context?.autoOpened || context.autoChecked || !context.runId || !(await preferences()).enabled) return;
  const {jobs} = await getState();
  const job = jobs.find(item => item.id === context.jobId);
  if (!reviewable(job) || !canInterrupt(job.runs?.find(run => run.id === context.runId))) return;
  await saveContext(tabId, {...context, autoChecked: true});
  const url = webUrl(tab.url);
  if (!url) {
    await pauseRun(job.id, context.runId, "form", "tab_url_unavailable", "Brave could not read the final application URL. Check the open tab.");
    return;
  }
  const issue = await approvalIssue(job, url);
  if (issue) {
    await pauseRun(job.id, context.runId, issue.stage, issue.code, issue.detail);
    return;
  }
  if (url.origin === cars24Origin) {
    await logRun(job.id, context.runId, "authorization", "Running", "cars24_autofill_enabled", "CARS24 contact autofill is enabled.");
    await fillTab(tabId, {fill: true, runId: context.runId, cars24Requisition: portalJobId(url.href)});
    return;
  }
  await logRun(job.id, context.runId, "authorization", "Running", "employer_approved", "The saved employer approval and profile matched.");
  await fillTab(tabId, {
    fill: true, attach: true, submit: true, approvedOrigin: url.origin,
    approvedRequisition: portalJobId(tab.url), approvedUrl: pageUrl(url), runId: context.runId
  });
}

async function getState() {
  const state = await chrome.storage.local.get(["jobs", "profile", "resume"]);
  return {...state, jobs: state.jobs ?? [], profile: {...defaultProfile, ...state.profile}};
}

async function publicState() {
  const {jobs, profile, resume} = await getState();
  return {jobs, profile, resumeName: resume?.name ?? "", sync: {...await preferences(), paired: Boolean(await pairingToken())}, approvedEmployers: (await approvedEmployers()).map(({company, origin}) => ({company, origin}))};
}

async function saveResume(resume) {
  if (typeof resume?.name !== "string" || !/\.pdf$/i.test(resume.name) ||
      typeof resume.data !== "string" || resume.data.length > 4 * 1024 * 1024 ||
      !atob(resume.data.slice(0, 8)).startsWith("%PDF-")) {
    throw new Error("Choose a PDF résumé of 3 MB or less.");
  }
  await chrome.storage.local.set({resume: {name: resume.name.slice(0, 180), data: resume.data}});
  return publicState();
}

async function changeStatus(jobId, status, evidence = "Manually recorded in the tracker.") {
  if (!statuses.includes(status)) throw new Error("Unknown application status.");
  const {jobs} = await getState();
  const job = jobs.find(item => item.id === jobId);
  if (!job) throw new Error("The role was not found.");
  if (job.status === status) return publicState();
  const appliedDate = status === "Applied" ? todayLocal() : "";
  let updated = {...job, status, appliedDate, evidence};
  if (!reviewable(updated)) {
    for (const attempt of (job.runs ?? []).filter(canInterrupt)) {
      const stage = lastEvent(attempt).stage;
      const change = addEvent(updated, attempt.id, {stage, state: "Manually recorded",
        code: "manual_status_update", detail: `Tracker status changed manually to ${status.toLowerCase()}.`});
      if (change) updated = {...updated, ...change};
    }
  }
  await chrome.storage.local.set({jobs: jobs.map(item => item.id === jobId ? updated : item)});
  return publicState();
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
    case "state":
      return publicState();
    case "saveProfile":
      await chrome.storage.local.set({profile: normalizeProfile(message.profile)});
      return publicState();
    case "saveResume":
      return saveResume(message.resume);
    case "removeResume":
      await chrome.storage.local.remove("resume");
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
    case "disconnectBridge":
      await chrome.storage.local.remove("pairingToken");
      await savePreferences({enabled: false, error: "", lastSync: null});
      await chrome.alarms.clear(feedAlarm);
      return publicState();
    case "setSync": {
      if (message.enabled && (!await pairingToken() || !await chrome.permissions.contains({origins: [feedOrigin]}))) {
        throw new Error("Connect the local bridge first.");
      }
      await savePreferences({enabled: message.enabled === true, error: ""});
      if (message.enabled) await scheduleSync();
      else await chrome.alarms.clear(feedAlarm);
      return publicState();
    }
    case "syncFeed":
      return syncFeed();
    case "revokeEmployers":
      await chrome.storage.local.remove("approvedEmployers");
      return publicState();
    case "disableCars24":
      await savePreferences({cars24Autofill: false});
      return publicState();
    case "importJobs": {
      const {jobs} = await getState();
      const {jobs: merged, added, duplicates} = mergeJobs(jobs, parseBatch(message.batch));
      await chrome.storage.local.set({jobs: merged});
      return {jobs: merged, added, duplicates};
    }
    case "jobStatus":
      return changeStatus(message.jobId, message.status);
    case "openJob": {
      const {jobs} = await getState();
      const job = jobs.find(item => item.id === message.jobId);
      const savedTabs = await chrome.storage.session.get(null);
      if (!reviewable(job)) throw new Error("Only queued or unfinished jobs can be opened.");
      for (const [key, context] of Object.entries(savedTabs)) {
        if (!key.startsWith("application:") || context.jobId !== job?.id) continue;
        try {
          await chrome.tabs.update(Number(key.split(":")[1]), {active: true});
          return {};
        } catch {
          await chrome.storage.session.remove(key);
        }
      }
      await openJob(job, true);
      return {};
    }
    default:
      throw new Error("Unknown action.");
  }
}

async function popupState(tabId) {
  const [{jobs, resume}, tab, saved] = await Promise.all([
    getState(), chrome.tabs.get(tabId), contextFor(tabId)
  ]);
  const url = webUrl(tab.url);
  const platform = portal(tab.url) || standardPlatform;
  const cars24Form = platform === "CARS24" && Boolean(portalJobId(tab.url));
  const job = tabJob(jobs, saved, url);
  return {
    platform, supported: Boolean(url && (platform !== "CARS24" || cars24Form)), resumeName: resume?.name ?? "",
    confirmationSupported: platform !== "CARS24" && (platform !== standardPlatform || exactPage(job, url)),
    canEnableCars24: cars24Form && reviewable(job) && compatibleJob(job, url) &&
      (!(await preferences()).cars24Autofill || !await chrome.permissions.contains({origins: [cars24Origin + "/*"]})),
    canSubmit: reviewable(job) && Boolean(resume) && submitDestination(job, url) && !saved?.submitRequested,
    origin: url?.origin ?? "",
    applicationUrl: pageUrl(url),
    requisition: portalJobId(tab.url),
    job: job ? {company: job.company, title: job.title, status: job.status} : null
  };
}

function cars24Job(jobs, url) {
  return jobs.find(job => compatibleJob(job, url));
}

async function enableCars24(tabId) {
  const tab = await chrome.tabs.get(tabId);
  const url = webUrl(tab.url);
  const {jobs} = await getState();
  if (url?.origin !== cars24Origin || !reviewable(cars24Job(jobs, url)) ||
      !await chrome.permissions.contains({origins: [cars24Origin + "/*"]})) {
    throw new Error("Enable autofill from an exact CARS24 application in the tracker.");
  }
  await savePreferences({cars24Autofill: true});
  return fillTab(tabId, {fill: true, cars24Requisition: portalJobId(url.href)});
}

function compatibleJob(job, current) {
  if (!job?.url) return false;
  const expectedUrl = webUrl(job.url);
  const expected = portalJobId(job.url);
  const actual = portalJobId(current.href);
  if (!expectedUrl || expectedUrl.origin !== current.origin) return false;
  if (current.origin === cars24Origin) return Boolean(expected && expected === actual);
  return !expected || !actual || expected.toLowerCase() === actual.toLowerCase();
}

const resumeReasons = {
  resume_field_not_found: "Brave found no accessible résumé input on this form.",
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
  const cars24 = knownPlatform === "CARS24";
  const standard = !knownPlatform || (options.submit && knownPlatform !== "Keka" && !cars24);
  const platform = standard ? standardPlatform : knownPlatform;
  const requisition = portalJobId(tab.url);
  if (!url || (cars24 && !requisition)) throw new Error("Open a supported employer application form.");
  if (options.cars24Requisition && (!cars24 || options.cars24Requisition !== requisition)) {
    throw new Error("The tab moved away from the selected CARS24 application.");
  }
  const job = tabJob(jobs, existing, url);
  if (cars24 && job && !compatibleJob(job, url)) throw new Error("The tab moved to a different CARS24 requisition.");
  if (existing?.submitRequested && !options.submit) {
    return {blocked: "A submission was already attempted. Check the employer page before retrying."};
  }
  const pendingSubmission = standard && job?.runs?.some(run =>
    ["automatic_clicked", "manual_clicked", "submission_result_unknown", "submission_started"].some(code => run.events.some(event => event.code === code)) &&
    ["automatic_clicked", "manual_clicked", "submission_result_unknown", "submission_started", "confirmation_timeout", "confirmation_origin_changed", "tab_closed"].includes(lastEvent(run)?.code));
  if (options.submit && (existing?.submitRequested || pendingSubmission)) {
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

  let result;
  try {
    await update("form", "Running", "reading_form", "Reading the employer’s application form.");
    const target = {tabId};
    await chrome.scripting.executeScript({target, files: ["content.js"]});
    const resumeToAttach = options.attach ? resume : null;
    const [run] = cars24 && options.fill ? await chrome.scripting.executeScript({
      target,
      func: (path, id, contact, pdf, origin) => {
        const ids = new URLSearchParams(location.search).getAll("id");
        if (location.origin !== origin || location.pathname !== path || ids.length !== 1 || ids[0] !== id) {
          return {blocked: "The tab moved away from the selected CARS24 application.", code: "requisition_or_origin_changed"};
        }
        return globalThis.jobApplyForms.fillCars24(contact, pdf);
      },
      args: [url.pathname, requisition, {firstName: profile.firstName, lastName: profile.lastName,
        email: profile.email, phone: profile.phone, country: profile.country}, resumeToAttach, cars24Origin]
    }) : standard ? await chrome.scripting.executeScript({
      target,
      func: (expectedUrl, profile, pdf, fillRequested, autoSubmit) => {
        if (location.href.split("#")[0] !== expectedUrl) {
          return {blocked: "The tab moved away from the selected application.", code: "requisition_or_origin_changed"};
        }
        if (!fillRequested) return {filled: 0, attached: false, review: []};
        return globalThis.jobApplyForms.fillStandard(profile, pdf, autoSubmit);
      },
      args: [pageUrl(url), profile, resumeToAttach, options.fill, Boolean(options.submit)]
    }) : await chrome.scripting.executeScript({
      target,
      func: (origin, profile, resume, fillRequested) => {
        if (location.origin !== origin) return {blocked: "The tab moved to a different website.", code: "employer_origin_changed"};
        if (!fillRequested) return {filled: 0, attached: false, review: []};
        const explicitApplyPath = /\/(?:applyjob|apply|application)(?:\/|$)/i.test(location.pathname);
        return globalThis.jobApplyForms.fill(profile, resume, explicitApplyPath);
      },
      args: [url.origin, profile, resumeToAttach, options.fill]
    });
    result = run?.result;
  } catch {
    return stop("form", "form_read_failed", "Brave could not read or fill the form. Check whether the tab or site access changed.", {failed: true});
  }
  if (!result) return stop("form", "form_result_missing", "The application form stopped responding.", {failed: true});
  if (result.blocked) return stop("form", result.code ?? "form_blocked", result.blocked);

  if (options.fill) {
    await update("autofill", "Running", "answers_filled", `Filled ${result.filled} saved fields.`, result.review);
  }
  if (options.attach && result.attached) await update("resume", "Running", "resume_attached", "The form accepted the selected PDF.");

  if (cars24) {
    if (reviewable(job)) {
      await saveContext(tabId, {...existing, jobId: job.id, runId});
      const resumeIssue = options.attach && !result.attached ? result.resumeIssue : "";
      if (resumeIssue) await update("resume", "Needs review", resumeIssue, resumeReasons[resumeIssue]);
      const reason = result.review.length ? "Review the listed CARS24 fields before submitting."
        : "Review and submit the CARS24 form in Brave.";
      await pauseRun(job.id, runId, result.review.length ? "validation" : "submission",
        result.review.length ? "required_fields_unanswered" : "ready_for_manual_submission", reason, {fields: result.review});
    }
    return {...result, watching: false};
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
    return stop("confirmation", "watch_start_failed", "Brave could not start monitoring this tab.", {failed: true});
  }

  if (result.submissionIssue) {
    const {code, detail, fields} = result.submissionIssue;
    await pauseRun(job.id, runId, "validation", code, detail, {fields});
    return {...result, watching: true, reason: detail};
  }

  if (options.attach && !result.attached) {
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
    await update("submission", "Awaiting confirmation", "submission_started", "Checking and submitting the approved form in Brave.");
  }
  let attempt;
  try {
    const [response] = standard ? await chrome.scripting.executeScript({
      target: {tabId},
      func: (expectedUrl, profile, token) => location.href.split("#")[0] === expectedUrl
        ? globalThis.jobApplyForms.submitStandard(profile, token)
        : {clicked: false, code: "requisition_or_origin_changed", detail: "The tab moved away from the selected application."},
      args: [pageUrl(url), profile, watch.token]
    }) : await chrome.scripting.executeScript({
      target: {tabId},
      func: (origin, profile, requisition, token) => location.origin === origin
        ? globalThis.jobApplyForms.submitKeka(profile, requisition, token)
        : {clicked: false, code: "employer_origin_changed", detail: "The application moved to a different website."},
      args: [url.origin, profile, watch.requisition, watch.token]
    });
    attempt = response?.result;
  } catch {
    // A navigation can interrupt script completion. Keep the watcher and do not retry the click.
  }

  if (!attempt) {
    const reason = "Brave could not verify whether Submit was clicked. Check the employer page before retrying.";
    await update("submission", "Awaiting confirmation", "submission_result_unknown", reason, [], {evidence: reason});
    return {...result, watching: true, reason};
  }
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
          (!saved.standardUrl || saved.didSubmit || location.href.split("#")[0] === saved.standardUrl)) globalThis.jobApplyForms.watch(saved);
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
  const {jobs} = await getState();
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
      {status: "Applied", appliedDate: todayLocal(), evidence: detail});
    if (!watch.runId) await changeStatus(job.id, "Applied", detail);
    await chrome.storage.session.remove(tabKey(tabId));
  }
  return {};
}

async function expireRuns(now = Date.now()) {
  const {jobs} = await getState();
  for (const job of jobs.filter(reviewable)) {
    for (const run of (job.runs ?? []).filter(canInterrupt)) {
      const event = lastEvent(run);
      if (now - Date.parse(event.at) < maxWait) continue;
      if (event.state === "Awaiting confirmation") {
        await pauseRun(job.id, run.id, "confirmation", "confirmation_timeout",
          "The employer did not show a recognized confirmation within two minutes. Check the open tab before retrying.");
      } else {
        await pauseRun(job.id, run.id, event.stage, "application_step_timeout",
          "This step did not finish within two minutes. Check the open Brave tab.");
      }
    }
  }
}

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  const fromExtensionPage = !sender.tab || sender.url?.startsWith(chrome.runtime.getURL(""));
  serial(async () => {
    if (["confirmed", "submissionAttempt", "submissionProblem"].includes(message?.type)) return recordEvidence(message, sender);
    if (!fromExtensionPage) throw new Error("This action belongs in the extension dashboard.");
    if (message.type === "popupState") return popupState(message.tabId);
    if (message.type === "fillTab") return fillTab(message.tabId, message);
    if (message.type === "allowEmployer") return allowEmployer(message);
    if (message.type === "enableCars24") return enableCars24(message.tabId);
    return changeState(message);
  }).then(result => respond({ok: true, result}), error => respond({ok: false, error: error.message}));
  return true;
});

chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status !== "complete") return;
  serial(async () => {
    const watch = await contextFor(tabId);
    if (!watch) return;
    try {
      if (watch.token && webUrl(tab.url)?.origin === watch.origin) {
        await installWatch(tabId, watch);
      } else if (watch.token && tab.url) {
        await pauseRun(watch.jobId, watch.runId, "confirmation", "confirmation_origin_changed",
          "The tab moved away from the employer’s website. Verify the outcome in Brave.");
      } else if (!watch.token) {
        await autoRunOnTab(tabId, tab, watch);
      }
    } catch {
      await pauseRun(watch.jobId, watch.runId, watch.token ? "confirmation" : "form", "brave_step_failed",
        "Brave could not complete this step. The application tab was left open.", {failed: true});
    }
  }).catch(() => {});
});

chrome.tabs.onRemoved.addListener(tabId => {
  serial(async () => {
    const context = await contextFor(tabId);
    if (context?.runId) {
      const {jobs} = await getState();
      const job = jobs.find(item => item.id === context.jobId);
      const run = job?.runs?.find(item => item.id === context.runId);
      if (reviewable(job) && canInterrupt(run)) {
        await pauseRun(job.id, run.id, lastEvent(run).stage, "tab_closed",
          "The Brave tab closed before this step finished.");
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
    if (alarm.name === feedAlarm) serial(syncFeed).catch(() => {});
    if (alarm.name === reviewAlarm) serial(expireRuns).catch(() => {});
  });
  chrome.runtime.onStartup.addListener(() => {
    serial(async () => {
      await scheduleReview();
      await expireRuns();
      await scheduleSync();
      if ((await preferences()).enabled) await syncFeed();
    }).catch(() => {});
  });
  chrome.runtime.onInstalled.addListener(() => {
    serial(async () => {
      await scheduleReview();
      await scheduleSync();
    }).catch(() => {});
  });
}

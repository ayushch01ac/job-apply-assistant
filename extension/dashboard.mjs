import {reasons,jobSiteOrigins} from "./diagnostics.mjs";
import {bindDiscovery,showSource} from "./discovery-view.mjs";
import {roleGuides, matchingGuides, appendTerms, addAnswer} from "./roles.mjs";
import {localPreferences,skillSet} from "./matching.mjs";
import {jobExtras,renderInsights,visibleJobs,hiringStages,inApplied,appliedTime,latestEvent,trackerTime} from "./insights.mjs";
import {limits} from "./queue.mjs";
import {defaultBoards,boardsFrom} from "./boards.mjs";
import {isProviderChat, modelGuide, sourceHealth, conversationSources, recurringSources, scheduledConversation} from "./schedule.mjs";
import {bindPause} from "./pause.mjs";
import {readResumeText} from "./resume-text.mjs";
import {resumeTerms} from "./resume-discovery.mjs";
import {metadataPrompt, normalizeSearchPreferences, searchCriteria, searchPrompt} from "./search.mjs";
import {chatgptTask, conversationUrl, webSearchPrompt} from "./web-chat.mjs";
import {maxBackupSize} from "./backup.mjs";
import {request} from "./bridge.mjs";
import {canScheduleJob, syncBlock, queuedAutofillOrigin, statuses, webUrl} from "./model.mjs";
import {feedOrigin, libraryOrigin} from "./feed.mjs";
import {activityView} from "./activity-view.mjs";
import {activityCsv} from "./runs.mjs";

const find = id => document.getElementById(id);
const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
};
let savedSearch = normalizeSearchPreferences();
let jobs = [];
let pageSize=30;
let employer="";
let terms=[], copies=[], approvedSites=[], activePdf="";
function visibleRows() {
  return visibleJobs(jobs,filter,find("job-query").value,find("job-sort").value,find("bookmarks").checked,localPreferences(savedSearch,jobs,employer),terms,find("stage-filter").value)
    .filter(row=>!find("eligible").checked || !row.fit.reasons.length);
}
const defaultSort={"Queued":"added","Needs review":"attempt",Applied:"applied",All:"activity",Closed:"status",Skipped:"status"};
const savedTab=localStorage.getItem("applications.tab");
let filter=Object.hasOwn(defaultSort,savedTab) ? savedTab : "Queued";
let syncEnabled = false;
let latestSync = {};
let boardSearchEnabled = false;
let automationBlock = "";
let syncHasError = false;
let queuedAutofill = false;
let autofillAccess = false;
let resumeConsent = false;
let autoAttachResume = false;
let bridgePaired = false;
let connectedChat = "";
let connectedFeed = "";
let libraryAccess = false;

function show(message, error = false) {
  const output = find("message");
  output.hidden = false;
  output.textContent = message;
  output.classList.toggle("error", error);
}

function run(action) {
  return async event => {
    event.preventDefault();
    const control = event.submitter ?? event.currentTarget;
    control.disabled = true;
    try { await action(event); }
    catch (error) { show(error.message, true); }
    finally {
      control.disabled = false;
      if (control === find("scan-sources")) renderBoardState();
      if (control === find("finish-setup") || control === find("assistant-prompt")) updateReadiness();
      find("next").disabled = !visibleRows().some(({job}) => ["Queued", "Needs review"].includes(job.status) && job.url);
      if (jobs.length === 0) find("export").disabled = true;
    }
  };
}

async function openJob(job) {
  if (!job) return;
  const url=webUrl(job.url);
  if (url && job.applicationMethod!=="email") {
    // Permission is optional. Denial must not prevent manual applications.
    const allowed=await chrome.permissions.request({origins:[url.origin+"/*"]}).catch(()=>false);
    if (!allowed) show("Opening without site access. Application actions may be missing from the report.");
  }
  await request("openJob", {jobId: job.id});
}

function listingLink(job) {
  const url = webUrl(job.url);
  if (!url) {
    const details = element("details");
    details.append(element("summary", "Add missing listing link"));
    const form = element("form");
    const input = element("input");
    input.type = "url";
    input.required = true;
    input.placeholder = "https://…";
    input.setAttribute("aria-label", "Original job listing URL");
    form.append(input, element("button", "Save link", "secondary"));
    form.addEventListener("submit", run(async () => {
      await request("addListingUrl", {jobId: job.id, url: input.value.trim()});
      show("Listing link saved.");
    }));
    details.append(form);
    return details;
  }
  const link = element("a", "Visit listing · " + url.hostname);
  link.href = url.href;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}

function attemptInfo(job) {
  const line = element("p", "", "muted");
  if (job.runs?.length) {
    const count = job.runs.length;
    const history = element("a", count === 1 ? "View 1 attempt" : `View ${count} attempts`);
    history.href = "#history";
    history.addEventListener("click", () => {
      find("activity-filter").value = "all";
      renderActivity();
      const entry = find("activity").querySelector(`[data-job="${CSS.escape(job.id)}"]`);
      if (entry) {
        entry.open = true;
        window.addEventListener("hashchange", () => entry.scrollIntoView({block: "center"}), {once: true});
      }
    });
    line.append(history);
    if (job.status === "Queued") line.append(" · Check the outcome before retrying.");
    return line;
  }
  if (job.status !== "Queued") return null;

  line.append("No attempt recorded · ");
  if (!canScheduleJob(job)) {
    if (!webUrl(job.url)) line.append("Add the listing link to continue.");
    else if (job.applicationMethod === "manual") line.append("Manual only. Open the form and use the extension after signing in.");
    else if (job.applicationMethod === "email") line.append("Apply by email using the invitation.");
    else if (job.launched) line.append("Already opened or restored. Use Open to continue.");
    else line.append("Check the previous application before continuing.");
    return line;
  }

  if (!job.scheduled) line.append("Outside automatic sync. ");
  if (automationBlock || (job.scheduled && syncHasError)) {
    const settings = element("a", "Job sources");
    settings.href = "#sources";
    line.append(automationBlock || "A source reported a sync error.", " ", settings);
    if (!job.scheduled) return line;
  } else if (job.scheduled) {
    line.append("Waiting for sync and opening limits.");
  }

  const toggle = element("button", job.scheduled ? "Keep in queue" : "Automate on sync", "queue-action");
  toggle.type = "button";
  toggle.addEventListener("click", run(async () => {
    if (!job.scheduled && !confirm([
      `Include ${job.title} at ${job.company} in automatic sync?`,
      job.url,
      "The extension can open this role, fill answers and attach your PDF according to your permissions. A matching saved employer approval can also submit it. Multi-step applications need separate approval."
    ].join("\n\n"))) return;
    await request("setJobScheduled", {jobId: job.id, url: job.url, enabled: !job.scheduled});
    show(job.scheduled ? "Removed from automatic sync." : "Added to automatic sync. Check Needs review and Activity after it opens.");
  }));
  line.append(" ", toggle);
  return line;
}

const timeLabel = new Intl.DateTimeFormat("en-IN", {dateStyle:"medium",timeStyle:"short"});
const clock = new Intl.DateTimeFormat("en-IN", {timeStyle:"short"});
function dateLine(job) {
  const selected=find("job-sort").value;
  const order=["fit","queue"].includes(selected) ? defaultSort[filter] : selected;
  if (order==="new") return job.postedDate ? "Posted "+job.postedDate : "Posting date unknown";
  const applied=order==="applied";
  if (applied && !appliedTime(job)) return job.appliedDate ? "Applied "+job.appliedDate : "No application date";
  const recorded=trackerTime(job,order);
  const stamp=recorded || job.discoveredAt;
  if (!stamp || !Number.isFinite(+new Date(stamp))) return "";
  const label=!recorded ? "Added" : {added:"Added",attempt:"Attempt",status:"Status changed",activity:"Updated",applied:"Applied"}[order];
  const now=new Date(), yesterday=new Date(now);
  yesterday.setDate(now.getDate()-1);
  const date=new Date(stamp);
  const minutes=Math.floor((now-stamp)/60000);
  if (!applied && minutes>=0 && minutes<60) return label+(minutes ? " "+minutes+" min ago" : " just now");
  const day=date.toDateString();
  return label+" "+(day===now.toDateString() ? "today, "+clock.format(date) :
    day===yesterday.toDateString() ? "yesterday, "+clock.format(date) : timeLabel.format(date));
}

let toastTimeout;
const reason=find("skip-reason");
for (const [key,label] of Object.entries(reasons)) reason.append(new Option(label,key));
function offerUndo(result,message,skipped=false) {
  if (!result.undo) return show(message);
  clearTimeout(toastTimeout);
  const toast=find("undo-toast");
  find("undo-label").textContent=message;
  toast.hidden=false;
  toastTimeout=setTimeout(()=>toast.hidden=true,12000);
  const token=result.undo;
  reason.hidden=!skipped;
  reason.value="";
  reason.disabled=false;
  reason.onchange=async()=>{
    if (!reason.value) return;
    reason.disabled=true;
    await request("skipReason",{token,reason:reason.value}).catch(error=>show(error.message,true));
  };
  find("undo").onclick=run(async()=>{
    toast.hidden=true;
    const {changed}=await request("undoArchive",{token});
    show(changed+" restored. Later changes were kept.");
  });
}

function jobRow({job,fit}) {
  const row=element("article","","job-row");
  row.dataset.id=job.id;
  row.dataset.status=job.status;
  const select=element("input","","pick");
  select.type="checkbox";
  select.value=job.id;
  select.setAttribute("aria-label","Select "+job.title+" at "+job.company);
  const body=element("div","","job-body");
  const heading=element("h3");
  const link=listingLink(job);
  const linked=link.tagName==="A";
  if (linked) {
    link.textContent=job.title;
    link.title="Visit listing · "+link.hostname;
    heading.append(link);
  } else heading.textContent=job.title;
  body.append(heading,element("p",[job.company,job.location,job.workMode].filter(Boolean).join(" · "),"muted"));
  if (!linked) body.append(link);
  const extras=jobExtras(job,fit,{sync:latestSync,approved:approvedSites,resumeName:activePdf,copies,run,request,show});
  const details=extras.querySelector("details");
  const info=attemptInfo(job);
  const toggle=info?.querySelector(".queue-action");
  if (info) details.append(info);
  if (job.requisition) details.append(element("p","Requisition "+job.requisition));
  if (job.evidence || job.appliedDate) details.append(element("p",[job.appliedDate,job.evidence].filter(Boolean).join(" · "),"evidence"));
  const summary=details.querySelector("summary");
  const explanation=summary.textContent;
  summary.title=explanation;
  summary.after(element("p",explanation,"muted"));
  summary.textContent=inApplied(job) && find("job-sort").value!=="fit" ? "Details & follow-up" :
    (fit.score===null ? "Details" : fit.score+"/100 fit"+(fit.possible<50 ? " · Limited data" : ""));
  const event=latestEvent(job);
  const hint=job.status==="Needs review" ? (event?.state==="Awaiting confirmation" ? "Awaiting confirmation · Check before retrying" :
    event?.detail || job.evidence || "Review required") : job.status==="Queued" ?
    (job.runs?.length ? "Check previous attempt" : job.applicationMethod==="manual" ? "Manual only" :
      job.applicationMethod==="email" ? "Email invitation" : job.scheduled ? automationBlock || (syncHasError ? "Sync error" : "On sync") : "") : "";
  if (job.status==="Needs review" && event?.detail) details.append(element("p",event.detail,"evidence"));
  if (hint) {
    const line=element("p",hint,"job-hint");
    line.title=hint;
    body.append(line);
  }
  body.append(extras);
  body.onclick=event=>{
    if (!event.target.closest("a,details,button,input,select,textarea,label") && !window.getSelection().toString()) details.open=!details.open;
  };
  const date=element("span",dateLine(job),"job-time");
  const actions=element("div","","row-actions");
  const menu=element("details","","dropdown job-menu");
  const more=element("summary","⋮");
  more.setAttribute("aria-label","More actions for "+job.title+" at "+job.company);
  const panel=element("div","","panel");
  menu.append(more,panel);
  const status=element("select","","status-select");
  status.setAttribute("aria-label","Status for "+job.title+" at "+job.company);
  for (const value of statuses) status.append(new Option(value,value));
  status.value=job.status;
  async function change(value) {
    try {
      const result=await request("jobStatus",{jobId:job.id,status:value});
      setJobs(result.jobs);
      offerUndo(result,job.company+" marked "+value.toLowerCase()+".",value==="Skipped");
    } finally { status.value=job.status; }
  }
  status.onchange=run(()=>change(status.value));
  function action(parent,title,handler) {
    const button=element("button",title,"secondary");
    button.onclick=run(async()=>{menu.open=false;await handler();});
    parent.append(button);
  }
  const active=["Queued","Needs review"].includes(job.status);
  if (active && linked) {
    action(actions,job.applicationMethod==="email" ? "View invitation" : job.applicationMethod==="manual" ?
      "Apply manually" : job.status==="Queued" ? "Open" : "Review",()=>openJob(job));
    if (event?.state==="Failed" && !job.applicationMethod && !job.runs.some(run=>run.events.some(e=>
      ["submission_started","automatic_clicked","manual_clicked","submission_result_unknown"].includes(e.code))))
      action(panel,"Retry in browser",()=>openJob(job));
  } else if (job.status==="Skipped") action(actions,"Requeue",()=>change("Queued"));
  else if (linked) {
    const view=listingLink(job);
    view.className="view-listing";
    view.textContent="View listing";
    actions.append(view);
  }
  if (toggle) panel.append(toggle);
  action(panel,"Notes & follow-up",()=>{details.open=true;details.querySelector("textarea").focus();});
  if (active) {
    action(panel,"Mark applied",()=>change("Applied"));
    action(panel,"Skip",()=>change("Skipped"));
    action(panel,"Archive",()=>change("Closed"));
  } else if (job.status==="Closed") action(panel,"Requeue",()=>change("Queued"));
  if (job.status==="Skipped" && linked) panel.append(listingLink(job));
  const bookmark=element("button",job.bookmark?"★":"☆","text-button star");
  bookmark.title=job.bookmark?"Unsave":"Save";
  bookmark.setAttribute("aria-label",bookmark.title+" "+job.title);
  bookmark.setAttribute("aria-pressed",String(!!job.bookmark));
  bookmark.onclick=run(()=>request("bookmark",{jobId:job.id,enabled:!job.bookmark}));
  actions.append(bookmark,menu);
  row.append(select,body,date,status,actions);
  return row;
}

const renderActivity=activityView({getJobs:()=>jobs,element,find,listingLink,openJob,run,timeLabel});

function render() {
  const draft=new Map();
  for (const row of find("jobs").querySelectorAll("article[data-id]")) {
    const details=row.querySelector(".extras details");
    if (details?.open) draft.set(row.dataset.id,{notes:details.querySelector("textarea").value,
      time:details.querySelector("input[type=datetime-local]").value});
  }
  const visible=visibleRows();
  const counts = Object.fromEntries(statuses.map(status => [status, 0]));
  for (const job of jobs) counts[job.status]++;
  counts.Applied=jobs.filter(inApplied).length;
  find("next").hidden=!["Queued","Needs review"].includes(filter);
  const activeFilters=["eligible","bookmarks"].filter(id=>find(id).checked).length;
  const stage=find("stage-filter").value;
  find("filter-label").textContent=(stage || "Filters")+(activeFilters ? " ("+activeFilters+")" : "");
  find("summary").textContent = `${counts.Queued} queued · ${counts["Needs review"]} to review · ${counts.Applied} applied · ${counts.Closed} closed`;
  find("next").disabled = !visible.some(({job}) => ["Queued", "Needs review"].includes(job.status) && job.url);
  find("export").disabled = jobs.length === 0;
  renderActivity();
  for (const button of find("filters").querySelectorAll("[data-status]")) {
    const status = button.dataset.status;
    button.dataset.count = counts[status] ?? jobs.length;
  }
  const list = find("jobs");
  list.replaceChildren(...visible.slice(0,pageSize).map(jobRow));
  for (const row of list.querySelectorAll("article[data-id]")) {
    const pending=draft.get(row.dataset.id);
    if (!pending) continue;
    const details=row.querySelector(".extras details");
    details.open=true;
    details.querySelector("textarea").value=pending.notes;
    details.querySelector("input[type=datetime-local]").value=pending.time;
  }
  find("more").hidden=visible.length<=pageSize;
  updateSelection();
  renderInsights(jobs,latestSync);
  if (!visible.length) {
    const message = filter === "Queued" && !counts.Queued ? "Your queue is empty. Use Add jobs to import a shortlist or enter a listing." : "No applications in this view.";
    list.append(element("p", message, "empty muted"));
  }
}

let refreshReview;
function setJobs(value) {
  jobs = value;
  refreshReview?.();
  render();
}

function renderHealth(sync) {
  const panel = find("account-health");
  panel.replaceChildren();
  const chatName = scheduledConversation("claude-web", connectedChat) ? "Claude" :
    scheduledConversation("chatgpt-web", connectedChat) ? "ChatGPT" : "Browser chat";
  for (const [key, label, connected] of [["chat", chatName, connectedChat], ["library", "ChatGPT Library", connectedFeed]]) {
    if (!connected) continue;
    const state = sourceHealth(sync, key);
    const health = sync.health?.[key];
    const report = element("div", "", "source-report");
    const ok = ["Receiving results", "Paused", "Awaiting sync"].includes(state);
    report.append(element("strong", label), element("span", state, ok ? "source-tag" : "source-tag source-warning"));
    const result = health?.resultAt ? timeLabel.format(health.resultAt) : "None seen";
    const checked = health?.checkedAt ? timeLabel.format(health.checkedAt) : "Pending";
    report.append(element("p", `Latest search result · ${result}   /   Last successful check · ${checked}`, "muted"));
    if (!ok) {
      const help = key === "chat" ? "Check Scheduled. If results moved, connect the new tab or paste JSON under Add jobs."
        : "Check Scheduled and confirm the task updates the same Library file.";
      report.append(element("p", [health?.error, help].filter(Boolean).join(" ")));
    }
    panel.append(report);
  }
  if (!connectedChat && !connectedFeed) panel.append(element("p", "No browser source connected. Use Manage connections to connect results."));
  find("overlap-warning").hidden = !connectedChat || !connectedFeed;
  const eligible = isProviderChat(connectedChat);
  find("reopen-setting").hidden = !eligible || !sync.chatConfirmed;
  find("auto-reopen").checked = Boolean(sync.autoReopen);
  find("reopen-help").hidden = !eligible;
  find("reopen-help").textContent = sync.chatConfirmed
    ? "At most once between local search times. Pausing imports stops reopening."
    : "To enable automatic reopening, confirm this conversation under Manage connections.";
  const link = find("open-results");
  link.hidden = !webUrl(connectedChat);
  if (!link.hidden) link.href = connectedChat;
  else link.removeAttribute("href");
}

function setSync(sync = {}) {
  const refresh=JSON.stringify(latestSync.sites)!==JSON.stringify(sync.sites) || latestSync.queuedAutofill!==sync.queuedAutofill;
  latestSync = sync;
  if (refresh) render();
  renderInsights(jobs,sync);
  if (!find("limits").contains(document.activeElement)) for (const [key,value] of Object.entries(limits(sync))) {
    const field=find("limits").elements[key];
    if (key==="notify") field.checked=value;
    else field.value=value;
  }
  find("allowed-sites").replaceChildren(...(sync.sites??[]).map(url=>{
    const button=element("button","Remove autofill for "+url,"text-button");
    button.onclick=run(()=>request("allowSite",{url,enabled:false}));
    return button;
  }));
  renderBoardState();
  const block = syncBlock(sync);
  if (automationBlock !== block || syncHasError !== Boolean(sync.error)) {
    syncHasError = Boolean(sync.error);
    automationBlock = block;
    render();
  }
  syncEnabled = sync.enabled;
  find("import-only").checked = sync.importOnly === true;
  bridgePaired = sync.paired ?? bridgePaired;
  libraryAccess = sync.libraryAccess ?? libraryAccess;
  autofillAccess = sync.autofillAccess ?? autofillAccess;
  if (connectedChat !== (sync.chatUrl || "") || connectedFeed !== (sync.libraryFeedId || "")) {
    find("schedule-confirmed").checked = false;
    find("confirm-update").hidden=true;
  }
  connectedChat = sync.chatUrl || "";
  connectedFeed = sync.libraryFeedId || "";
  renderHealth(sync);
  const hasLibrary = Boolean(connectedFeed);
  find("pair-bridge").hidden = bridgePaired;
  find("bridge-state").textContent = bridgePaired ? "· Connected" : "";
  find("library-state").textContent = hasLibrary ? (libraryAccess ? "· Connected" : "· Site access needed") : "";
  const feed = find("library-feed");
  if (document.activeElement !== feed) feed.value = sync.libraryFeedId ?? "";
  find("disconnect-library").hidden = !hasLibrary;
  const chatInput = find("chat-url");
  if (document.activeElement !== chatInput) chatInput.value = sync.chatUrl || "";
  const connectedUrl = webUrl(sync.chatUrl);
  const reopen = find("reopen-chat");
  reopen.hidden = !connectedUrl;
  if (connectedUrl) reopen.href = connectedUrl.href;
  else reopen.removeAttribute("href");
  find("disconnect-chat").hidden = !sync.chatUrl;
  find("sync-toggle").hidden = !bridgePaired && !hasLibrary && !sync.chatUrl;
  find("disconnect-bridge").hidden = !bridgePaired;
  find("sync-toggle").textContent = syncEnabled ? "Pause imports" : "Enable imports";
  find("sync-now").disabled = !syncEnabled || sync.paused === true;
  const when = sync.lastSync
    ? timeLabel.format(new Date(sync.lastSync)) : "";
  const summary = when ? `Last sync ${when} · ${sync.added} added · ${sync.opened} tabs opened.`
    : sync.chatUrl || bridgePaired || (hasLibrary && libraryAccess) ? "Ready to sync." : "";
  updateReadiness();
  const imported = sync.lastImport ? "Last import with new jobs · " + timeLabel.format(sync.lastImport) + "." : "";
  find("sync-status").textContent = [summary, imported, sync.error, ...(sync.skipped ?? [])].filter(Boolean).join(" ");
  resumeConsent = sync.resumeConsent === true;
  find("resume-consent").textContent = resumeConsent ? "Turn off application data-processing consent" : "Allow application data-processing consent";
  find("resume-consent").setAttribute("aria-pressed", String(resumeConsent));
  autoAttachResume = sync.autoAttachResume === true;
  find("auto-attach").textContent = autoAttachResume ? "Turn off automatic résumé attachment" : "Enable automatic résumé attachment";
  find("auto-attach").setAttribute("aria-pressed", String(autoAttachResume));
  queuedAutofill = sync.queuedAutofill === true && autofillAccess;
  find("queued-autofill").textContent = queuedAutofill ? "Turn off queued autofill" : "Enable queued autofill";
  find("queued-autofill").setAttribute("aria-pressed", String(queuedAutofill));
}

const guides = {
  "chatgpt-web": "Copy the prompt below. Open ChatGPT and paste it in a dedicated chat. Approve the task, then check Scheduled for the next run. Connect the conversation that receives the results.",
  "claude-web": "Copy the prompt below. Open Claude → Scheduled → New task → Create with Claude, or paste it into a new conversation. Review the times, click Schedule and check the next run. Connect the results conversation or task detail page.",
  web: "Open a dedicated chat in your signed-in assistant, copy the search prompt with your résumé text, and paste it there. Your assistant can run the search on demand or on a schedule if your account supports it.",
  chatgpt: "Paste the setup prompt into your signed-in ChatGPT account with scheduled tasks and Library access. Confirm the schedule there, then paste the returned private feed link below.",
  claude: "In a terminal in the project folder, run npm start. In a second terminal run npm run --silent claude-config. Merge its job-apply-queue entry into Claude Desktop’s Developer settings (mcpServers) and restart Claude. Pair below, then paste the prompt into your signed-in desktop assistant.",
  mcp: "Start npm start in the project folder. Run npm run --silent claude-config in another terminal for the local MCP server command and arguments. Register them in your signed-in assistant, enable queue_jobs, then pair below and paste the prompt there.",
  local: "Your résumé starts matching on public employer boards after setup, then at 12:30 PM and 6 PM local time while the browser runs. Your existing assistant tasks continue independently."
};

function updateReadiness() {
  const provider = find("setup-provider").value;
  const recurring = recurringSources.includes(provider);
  const missing = find("remove-resume").hidden ? "Upload your résumé to continue."
    : !setupComplete && !recurring ? "Choose ChatGPT or Claude."
    : provider === "chatgpt" && (!connectedFeed || !libraryAccess) ? "Connect your scheduled feed to continue."
    : recurring && provider !== "chatgpt" && !scheduledConversation(provider, connectedChat) ? "Connect the selected assistant’s job-search conversation."
    : recurring && !find("schedule-confirmed").checked ? "Verify the next run in Scheduled, then check the box above."
    : ["claude", "mcp"].includes(provider) && !bridgePaired ? "Pair the local bridge to continue." : "";
  find("setup-ready").textContent = missing || (setupComplete ? "Ready to save." : "Ready to finish setup.");
  find("finish-setup").disabled = Boolean(missing);
  find("assistant-prompt").disabled = find("remove-resume").hidden;
}

function setupView(provider) {
  find("setup-copy-fallback").hidden = true;
  find("setup-copy-fallback").value = "";
  const recurring = recurringSources.includes(provider);
  const claude = provider === "claude-web";
  find("schedule-confirmed").checked = false;
  find("schedule-check").hidden = !recurring;
  find("schedule-docs").hidden = !recurring;
  find("schedule-docs").href = claude
    ? "https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork"
    : "https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt";
  find("model-guide").hidden = !recurring;
  find("model-guide").textContent = recurring ? modelGuide(provider) : "";
  find("schedule-help").hidden = !recurring;
  find("chatgpt-options").hidden = !recurring || claude;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  find("schedule-help").textContent = (claude ? "Daily at 12:30 PM and 6 PM in " : "Time zone: ") + zone +
    ". Review the résumé text before sending. Reuse your existing search. The tracker follows one results conversation at a time.";
  find("open-chatgpt").hidden = !["web", "chatgpt", "chatgpt-web"].includes(provider);
  find("open-claude").hidden = !claude && provider !== "web";
  find("open-claude").href = claude ? "https://claude.ai/scheduled-task" : "https://claude.ai/new";
  find("chat-url").placeholder = claude ? "https://claude.ai/chat/…" : provider === "chatgpt-web" ? "https://chatgpt.com/c/…" : "Paste the address from the chat tab";
  find("web-source").hidden = !conversationSources.includes(provider);
  find("setup-provider").value = provider;
  find("setup-guide").textContent = guides[provider];
  find("assistant-prompt").hidden = provider === "local";
  find("scheduled-source").hidden = provider !== "chatgpt";
  find("desktop-source").hidden = !["claude", "mcp"].includes(provider);
  updateReadiness();
}

let setupComplete = false;
find("task-times").addEventListener("change", () => setupView(find("setup-provider").value));
find("schedule-confirmed").addEventListener("change", updateReadiness);
function showSection() {
  const sections = [...document.querySelectorAll("[data-view]")];
  const selected = sections.find(section => section.dataset.view === location.hash.slice(1)) ?? sections[0];
  find("views").hidden = !setupComplete;
  for (const section of sections) section.hidden = !setupComplete || section !== selected;
  for (const link of find("views").querySelectorAll("a")) {
    if (link.hash === "#" + selected.dataset.view) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
}
window.addEventListener("hashchange", () => {
  find("message").hidden = true;
  showSection();
  if (location.hash==="#sources") showSource("overview");
  window.scrollTo(0, 0);
});

function renderSetup(setup) {
  setupComplete = setup.complete;
  find("extra-sources").hidden = find("extra-sources").disabled = !setupComplete;
  find("setup-step").hidden = find("connect-step").hidden = setupComplete;
  find(setupComplete ? "saved-import" : "setup-import").append(find("import-setting"));
  showSection();
  find("review-search").hidden = !setupComplete;
  find("setup-panel").hidden = setupComplete;
  find("manage-connections").hidden = !setupComplete;
  const review = find("search-review");
  const preferencesTarget = find(setupComplete ? "saved-preferences" : "setup-preferences");
  if (review.parentElement !== preferencesTarget) {
    preferencesTarget.append(review);
    review.open = false;
  }
  find("preferences-heading").textContent = setupComplete ? "Job-search preferences" : "Customize your search (optional)";
  find("assistant-updates").hidden = !setupComplete;
  const controls = find("connection-controls");
  const target = find(setupComplete ? "manage-connections" : "setup-connections");
  if (controls.parentElement !== target) target.append(controls);
  find(setupComplete ? "profile-resume" : "setup-resume").append(find("resume-controls"));
  find("finish-setup").textContent = setupComplete ? "Save connection settings" : "Finish setup";
  setupView(setup.provider);
  find("browser-model").textContent = (recurringSources.includes(setup.provider) ? modelGuide(setup.provider)
    : "Choose the model in your assistant.") + " CLI model and fallback choices only apply to local searches.";
  find("source-summary").textContent = "Saved method · " + find("setup-provider").selectedOptions[0].textContent +
    ". Changing the method keeps other connections active until you disconnect them.";
  void renderUpdateStatus();
}

find("setup-provider").addEventListener("change", run(async () => {
  const provider = find("setup-provider").value;
  setupView(provider);
  await renderUpdateStatus();
  if (!setupComplete) await request("saveSetup", {provider, complete: false});
}));

let copiedRevision, copiedProvider, copiedSource;
async function copySearch(update) {
  const {resume, searchRevision} = await chrome.storage.local.get(["resume", "searchRevision"]);
  if (!resume && !update) throw new Error("Upload your résumé first.");
  let text = "";
  if (resume) {
    const bytes = Uint8Array.from(atob(resume.data), c => c.charCodeAt(0));
    try { text = (await readResumeText(new Blob([bytes]))).trim(); }
    catch (error) { if (!update) throw error; }
  }
  if (!text && !update) throw new Error("Choose a PDF with selectable text.");
  const provider = find("setup-provider").value;
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const criteria = searchCriteria(savedSearch);
  let instructions;
  if (conversationSources.includes(provider)) {
    instructions = webSearchPrompt(criteria, timezone, update, recurringSources.includes(provider),
      provider === "chatgpt-web" ? find("task-times").value : undefined);
  } else {
    let task;
    if (update) {
      task = "Edit the existing job-search task. Use the reviewed preferences below. When new résumé text is supplied, replace superseded résumé references and skill summaries. Preserve schedule, feed, ledger and application history. Summarize what changed and confirm the edit.";
    } else if (provider === "chatgpt") {
      task = chatgptTask(timezone, find("task-times").value) + " Reuse my existing private feed if already configured. Infer target roles and skills from the résumé below and save those criteria in the task. Create or reuse a private Library JSON file, initialize it now, and give me its Library link to connect once. On each run update that same file with format job-apply-assistant/v1 and a batches array. Each batch has a unique id, ISO publishedAt timestamp, and up to six verified jobs with company, title, location, requisition and HTTPS url. For email invitations include applicationMethod=email. Keep the latest seven days and at most 40 batches. Keep personal information out of the feed. Confirm the next runs and timezone. If scheduling or Library updates are unavailable, report the limitation explicitly.";
    } else {
      task = "Use my signed-in assistant and the Job Apply Queue (queue_jobs) connector. If you support recurring local MCP tasks, set up the search once daily at each of 12:30 PM and 6:00 PM in " + timezone + ". Otherwise explain how to run it on demand.";
    }
    instructions = [task, criteria, metadataPrompt,
      provider === "chatgpt" && "Split up to 20 verified jobs per run into uniquely numbered parts of at most six jobs each. Publish a single empty batch for a successful empty run only. Retain the newest 40 batches within seven days under 450,000 characters.", "Use only public listings. Do not send emails or submit applications.",
      provider !== "chatgpt" && "Call queue_jobs in groups of up to three."].filter(Boolean).join("\n\n");
  }
  const prompt = [instructions, text && "Résumé supplied for matching:", text].filter(Boolean).join("\n\n");
  if (update && provider !== "web") {
    copiedRevision = searchRevision;
    copiedProvider = provider;
    copiedSource = provider==="chatgpt" ? connectedFeed : connectedChat;
    find("confirm-update").hidden = !searchRevision;
    find("update-fallback").hidden = true;
  }
  try {
    await navigator.clipboard.writeText(prompt);
  } catch {
    const fallback = find(update ? "update-fallback" : "setup-copy-fallback");
    fallback.hidden = false;
    fallback.value = prompt;
    fallback.focus();
    fallback.select();
    show("Copy the selected setup text and paste it into your assistant.");
    return;
  }
  show("Copied. Paste into your assistant to share the résumé text and search instructions.");
}
async function saveReviewedPreferences() {
  const form = find("search-preferences");
  if (!form.checkValidity()) {
    find("search-review").open = true;
    form.reportValidity();
    return false;
  }
  try { await saveSearchForm(); }
  catch (error) { find("search-review").open = true; throw error; }
  return true;
}
find("assistant-prompt").addEventListener("click", run(async () => {
  if (await saveReviewedPreferences()) await copySearch(false);
}));
find("copy-update").addEventListener("click", run(async () => {
  if (!find("search-preferences").reportValidity()) return;
  await saveSearchForm();
  await copySearch(true);
}));
find("confirm-update").addEventListener("click", run(async () => {
  await request("confirmSearchUpdate", {revision: copiedRevision,provider:copiedProvider,source:copiedSource});
  find("confirm-update").hidden = true;
}));
function openSearchReview() {
  if (location.hash !== "#sources") history.pushState(null, "", "#sources");
  showSection();
  showSource("settings");
  find("search-review").open = true;
  find("search-preferences").elements.role.focus();
}

find("manage-bridge").addEventListener("click", () => {
  showSource("connections");
  find("manage-connections").open = true;
  const bridge = find("desktop-source");
  bridge.hidden = false;
  bridge.open = true;
  bridge.scrollIntoView({block: "center"});
  find(bridgePaired ? "disconnect-bridge" : "pairing-token").focus();
});
find("review-search").addEventListener("click", openSearchReview);
async function renderUpdateStatus() {
  const {searchRevision, sourceRevisions, discovery} = await chrome.storage.local.get(["searchRevision", "sourceRevisions", "discovery"]);
  const provider = find("setup-provider").value;
  const confirmedSearchRevision=sourceRevisions?.[provider];
  const hosted = recurringSources.includes(provider) || ["claude", "mcp"].includes(provider);
  find("copy-update").hidden = provider === "local";
  find("copy-update").textContent = provider === "web" ? "Copy updated browser-chat search" : "Copy update for existing task";
  if (!hosted || copiedProvider!==provider) find("confirm-update").hidden = true;
  find("update-status").textContent = hosted && searchRevision ? (confirmedSearchRevision === searchRevision ? "Assistant update confirmed." : "Assistant update pending. Copy the update and paste it into your existing task.") : "";
  find("skill-changes").textContent = discovery?.skillChanges || "";
}

find("finish-setup").addEventListener("click", run(async () => {
  const wasComplete = setupComplete;
  if (!wasComplete && !await saveReviewedPreferences()) return;
  if (recurringSources.includes(find("setup-provider").value) && !find("schedule-confirmed").checked) {
    throw new Error("Review your latest changes with the assistant and confirm its next run.");
  }
  const setup = {provider: find("setup-provider").value, complete: true};
  const saved = await request("saveSetup", {...setup, scheduleConfirmed: find("schedule-confirmed").checked,
    source: setup.provider === "chatgpt" ? connectedFeed : connectedChat});
  renderSetup(saved);
  find("manage-connections").open = false;
  show(wasComplete ? "Connection settings saved." : "Setup complete. Imports check for results every 3–12 minutes while enabled. Review them under Applications.");
}));

function setEmployers(approved = []) {
  approvedSites=approved;
  render();
  find("employer-count").textContent = approved.length
    ? `Automatic submission approved for ${approved.map(item => item.company).join(", ")}.`
    : "Approve an employer from its queued application using the extension button.";
  find("revoke-employers").hidden = !approved.length;
}

find("pair-bridge").addEventListener("submit", run(async () => {
  if (!await chrome.permissions.request({origins: [feedOrigin]})) throw new Error("Allow local access to pair the bridge.");
  const field = find("pairing-token");
  const result = await request("pairBridge", {token: field.value.trim()});
  field.value = "";
  setSync(result.sync);
  show("Bridge paired. Open Advanced · Daily search model to manage its schedule.");
  if (!result.sync.paused) await request("syncFeed");
}));
find("disconnect-bridge").addEventListener("click", run(async () => {
  const result = await request("disconnectBridge");
  setSync(result.sync);
  await chrome.permissions.remove({origins: [feedOrigin]});
  show("Local bridge disconnected.");
}));
find("connect-library").addEventListener("submit", run(async () => {
  if (!await chrome.permissions.request({origins: [libraryOrigin]})) throw new Error("Allow ChatGPT access to connect the scheduled feed.");
  const result = await request("connectLibrary", {id: find("library-feed").value});
  setSync(result.sync);
  show("Scheduled feed connected. Check the next run in ChatGPT.");
  if (setupComplete && !result.sync.paused) await request("syncFeed");
}));
find("connect-chat").addEventListener("submit", run(async () => {
  const url = conversationUrl(find("chat-url").value.trim());
  const provider = find("setup-provider").value;
  if (recurringSources.includes(provider) && !scheduledConversation(provider, url.href)) {
    throw new Error("Open the dedicated results conversation or Claude task, then paste its full URL instead of the home or Scheduled list page.");
  }
  if (!await chrome.permissions.request({origins: [url.origin + "/*"]})) {
    show("Allow access to the conversation site to connect it. You can retry here.", true);
    return;
  }
  const {sync} = await request("connectWebChat", {url: url.href});
  setSync(sync);
  show("Conversation connected. Keep the job-search tab open for imports.");
  if (setupComplete && !sync.paused) await request("syncFeed");
}));
find("disconnect-chat").addEventListener("click", run(async () => {
  setSync((await request("disconnectWebChat")).sync);
  show("Conversation disconnected.");
}));
find("disconnect-library").addEventListener("click", run(async () => {
  const result = await request("disconnectLibrary");
  setSync(result.sync);
  show("Scheduled feed disconnected.");
}));
find("import-only").addEventListener("change", run(async () => {
  try {
    setSync(await request("setImportOnly", {enabled: find("import-only").checked}));
  } catch (error) {
    setSync((await request("state")).sync);
    throw error;
  }
}));

const rolePicker = find("suggested-role");
for (const guide of roleGuides) rolePicker.add(new Option(guide.titles[0], guide.titles[0]));

function previewRole() {
  find("suggested-skills").textContent = roleGuides[rolePicker.selectedIndex].skills.join(", ");
}
rolePicker.addEventListener("change", previewRole);

function refreshSuggestions() {
  const guides = matchingGuides(savedSearch.role, new Set(terms));
  if (!find("role-guide").open) {
    rolePicker.selectedIndex = guides.length ? roleGuides.indexOf(guides[0]) : 0;
    previewRole();
  }
  const options = find("question-examples");
  const topics = [...new Set([...guides, ...roleGuides].flatMap(guide => guide.topics))];
  options.replaceChildren(...topics.map(topic => new Option("", "Years of experience in " + topic)));
  const fields = find("profile").elements;
  find("java-answers").open = Boolean(fields.javaYears.value || fields.springYears.value ||
    /\b(?:java|spring boot)\b/i.test(savedSearch.role + " " + savedSearch.skills) ||
    terms.includes("java") || terms.includes("spring boot"));
}

find("append-role").addEventListener("click", run(() => {
  const guide = roleGuides[rolePicker.selectedIndex];
  const fields = find("search-preferences").elements;
  const role = appendTerms(fields.role.value, [guide.titles[0]]);
  const skills = appendTerms(fields.skills.value, guide.skills);
  fields.role.value = role;
  fields.skills.value = skills;
  fields.role.focus();
  show("Review the suggested role and skills before saving.");
}));

find("append-answer").addEventListener("click", run(() => {
  const bank = find("profile").elements.answerBank;
  bank.value = addAnswer(bank.value, find("question-label").value, find("question-value").value);
  find("question-label").value = "";
  find("question-value").value = "";
  bank.focus();
  show("Review the answer, then save your profile.");
}));

function showProfileTargets(profile) {
  find("use-profile-targets").hidden = !(profile.expectedCtcLpa && profile.joiningDate);
}

find("use-profile-targets").addEventListener("click", run(async () => {
  const {profile} = await request("state");
  const fields = find("search-preferences").elements;
  const date = new Date(profile.joiningDate + "T00:00:00Z");
  if (!/^\d+(?:\.\d+)?$/.test(profile.expectedCtcLpa) || !Number.isFinite(date.getTime()) ||
      date.toISOString().slice(0, 10) !== profile.joiningDate) throw Error("Check your saved CTC and joining date.");
  fields.compensation.value = "₹" + profile.expectedCtcLpa + " LPA+ annual CTC";
  fields.joining.value = date.toLocaleDateString("en-GB", {day:"numeric", month:"long", year:"numeric", timeZone:"UTC"});
  show("Only your search draft changed. Review the pay target and date before saving.");
}));

function setSearch(values) {
  savedSearch = normalizeSearchPreferences(values);
  refreshSuggestions();
  render();
  if (!find("guided-search").hidden) find("once-prompt").value = webSearchPrompt(searchCriteria(savedSearch));
  const fields = find("search-preferences").elements;
  for (const [key, value] of Object.entries(savedSearch)) {
    if (["includeUnlisted","excludeCurrent"].includes(key)) fields[key].checked = value;
    else fields[key].value = value;
  }
}

async function saveSearchForm() {
  const form = find("search-preferences");
  const values = {...Object.fromEntries(new FormData(form)), includeUnlisted: form.elements.includeUnlisted.checked};
  values.excludeCurrent=form.elements.excludeCurrent.checked;
  const weights=values.weights.split(",").map(s=>s.trim()?Number(s):NaN);
  if (weights.length!==6 || weights.some(n=>!Number.isInteger(n)||n<0) || weights.reduce((a,b)=>a+b,0)!==100)
    throw Error("Use six non-negative whole numbers adding up to 100 for match weights.");
  if (Boolean(values.relocation.trim()) !== Boolean(values.relocationMin)) throw new Error("Enter both relocation cities and their minimum budget.");
  if (JSON.stringify(normalizeSearchPreferences(values)) !== JSON.stringify(savedSearch)) await request("saveSearchPreferences", {values});
  setSearch(values);
}
find("search-preferences").addEventListener("submit", run(async () => {
  await saveSearchForm();
  show("Search preferences saved.");
}));

find("auto-reopen").addEventListener("change", run(async () => {
  const input = find("auto-reopen");
  try {
    setSync(await request("setAutoReopen", {enabled: input.checked, url: connectedChat}));
  } catch (error) {
    setSync((await request("state")).sync);
    throw error;
  }
}));
find("search-now").addEventListener("click", () => {
  const panel = find("guided-search");
  panel.hidden = !panel.hidden;
  find("search-now").setAttribute("aria-expanded", String(!panel.hidden));
  if (!panel.hidden) {
    find("once-prompt").value = webSearchPrompt(searchCriteria(savedSearch));
    find("once-prompt").focus();
  }
});
find("copy-once").addEventListener("click", run(async () => {
  const prompt = find("once-prompt");
  try {
    await navigator.clipboard.writeText(prompt.value);
    show("Prompt copied. Paste it into your assistant and send it once.");
  } catch {
    prompt.select();
    show("Copy the selected text and paste it into your assistant.");
  }
}));

find("copy-prompt").addEventListener("click", run(async () => {
  if (!await saveReviewedPreferences()) return;
  const prompt = conversationSources.includes(find("setup-provider").value) ? webSearchPrompt(searchCriteria(savedSearch)) : searchPrompt(savedSearch);
  await navigator.clipboard.writeText(prompt);
  show("Job-search prompt copied.");
}));

find("sync-toggle").addEventListener("click", async () => {
  find("sync-toggle").disabled = true;
  try {
    const result = await request("setSync", {enabled: !syncEnabled});
    setSync(result.sync);
    if (result.sync.enabled && !result.sync.paused) await request("syncFeed");
  } catch (error) {
    show(error.message, true);
  } finally {
    find("sync-toggle").disabled = false;
  }
});
find("sync-now").addEventListener("click", run(async () => {
  const result = await request("syncFeed");
  show(`Synced · ${result.added} added · ${result.opened} tabs opened. ${result.sourceError ?? ""}`.trim());
}));
find("revoke-employers").addEventListener("click", run(async () => {
  const result = await request("revokeEmployers");
  setEmployers(result.approvedEmployers);
  setSync(result.sync);
  show("Employer submission approvals cleared.");
}));
find("queued-autofill").addEventListener("click", run(async () => {
  const enabled = !queuedAutofill;
  if (enabled && !await chrome.permissions.request({origins: [queuedAutofillOrigin]})) return;
  const result = await request("setQueuedAutofill", {enabled});
  setSync(result.sync);
  const filled = result.prepared;
  show(enabled ? (filled ? `Queued autofill enabled. Filled ${filled} open application(s).`
    : "Queued autofill enabled for new matches.") : "Queued autofill turned off.");
}));


find("resume-consent").addEventListener("click", run(async () => {
  const result = await request("setResumeConsent", {enabled: !resumeConsent});
  setSync(result.sync);
  show(result.sync.resumeConsent ? "Application data-processing consent enabled." : "Application data-processing consent turned off.");
}));
find("auto-attach").addEventListener("click", run(async () => {
  const result = await request("setAutoAttachResume", {enabled: !autoAttachResume});
  setSync(result.sync);
  show(result.sync.autoAttachResume ? "Automatic résumé attachment enabled." : "Automatic résumé attachment turned off.");
}));

function setProfile(profile) {
  employer=profile.employer ?? "";
  for (const [key, value] of Object.entries(profile)) find("profile").elements.namedItem(key).value = value;
  refreshSuggestions();
  showProfileTargets(profile);
}

find("board-defaults").onclick = () => { find("board-config").value=defaultBoards; };
find("boards").addEventListener("submit",run(async()=>{
  const value = find("board-config").value;
  const origins = [...new Set(boardsFrom(value).map(board=>board.origin+"/*"))];
  if (!await chrome.permissions.request({origins})) throw Error("Grant access to the selected board APIs first.");
  await request("saveBoards",{value});
  show("Board list saved. Active board searches will check the new list.");
}));

function renderBoardState() {
  const scan=find("scan-sources");
  scan.disabled = !boardSearchEnabled || Boolean(latestSync.paused) || scan.getAttribute("aria-busy")==="true";
  find("board-state").textContent = boardSearchEnabled
    ? (latestSync.paused ? "Globally paused" : "Enabled")
    : find("board-toggle").hidden ? "Needs résumé" : "Paused";
}

function setDiscovery(discovery) {
  terms=discovery?.terms ?? [];
  refreshSuggestions();
  render();
  boardSearchEnabled = Boolean(discovery?.enabled);
  find("board-status").textContent = discovery?.status || "Upload a readable PDF under Autofill profile.";
  find("board-toggle").hidden = !discovery?.terms?.length;
  renderBoardState();
  find("board-toggle").textContent = discovery?.enabled ? "Pause local search" : "Resume local search";
  find("discovery-status").textContent = discovery?.status ?? "";
  find("toggle-discovery").hidden = !discovery?.terms?.length;
  find("toggle-discovery").textContent = discovery?.enabled ? "Pause résumé search" : "Resume job search";
}

find("board-toggle").addEventListener("click", run(() => request("toggleDiscovery")));
find("toggle-discovery").addEventListener("click", run(() => request("toggleDiscovery")));

function setResume(name) {
  activePdf=name;
  render();
  find("resume-upload-label").textContent = name ? "Replace résumé PDF" : "Upload résumé PDF";
  find("resume-label").textContent = name || "No PDF saved.";
  find("remove-resume").hidden = !name;
  updateReadiness();
}

async function importBatch(batch) {
  const result = await request("importJobs", {batch});
  setJobs(result.jobs);
  show([`Added ${result.added} · ${result.duplicates} already tracked.`, ...result.skipped].join(" "));
}

function selectTab(value) {
  filter=value;
  localStorage.setItem("applications.tab",filter);
  pageSize=30;
  const sort=find("job-sort");
  sort.value=localStorage.getItem("applications.sort."+filter) || defaultSort[filter];
  if (!sort.value) sort.value=defaultSort[filter];
  for (const choice of find("filters").querySelectorAll("[data-status]"))
    choice.setAttribute("aria-pressed",String(choice.dataset.status===filter));
  find("other-label").textContent=["Closed","Skipped"].includes(filter) ? filter : "More";
}
function density(compact) {
  find("jobs").classList.toggle("compact",compact);
  find("density").setAttribute("aria-pressed",String(compact));
  find("density").title=compact ? "Switch to comfortable spacing" : "Switch to compact spacing";
}
density(localStorage.getItem("applications.compact")==="true");
find("density").onclick=()=>{
  const compact=!find("jobs").classList.contains("compact");
  density(compact);
  localStorage.setItem("applications.compact",String(compact));
};
selectTab(filter);
document.addEventListener("click",event=>{
  for (const menu of document.querySelectorAll(".dropdown[open]")) if (!menu.contains(event.target)) menu.open=false;
});
document.addEventListener("keydown",event=>{
  if (event.key==="Escape") for (const menu of document.querySelectorAll(".dropdown[open]")) {
    menu.open=false;
    menu.querySelector("summary").focus();
  }
});
find("filters").addEventListener("click",event=>{
  const button=event.target.closest("button[data-status]");
  if (!button) return;
  find("other-label").parentElement.open=false;
  find("stage-filter").value="";
  selectTab(button.dataset.status);
  render();
});
for (const stage of hiringStages) find("stage-filter").append(new Option(stage,stage));
for (const control of ["stage-filter","job-query","bookmarks","job-sort","eligible"])
  find(control).addEventListener("change",()=>request("filterUse",{control}).catch(()=>{}));
find("stage-filter").onchange=()=>{
  if (find("stage-filter").value && filter!=="All") selectTab("Applied");
  find("filter-label").parentElement.open=false;
  pageSize=30;
  render();
};
for (const id of ["job-query","bookmarks","job-sort","eligible"]) find(id).oninput=()=>{
  if (id==="job-sort") localStorage.setItem("applications.sort."+filter,find(id).value);
  pageSize=30;
  render();
};
find("more").onclick=()=>{pageSize+=30;render();};
function updateSelection() {
  const picks=[...find("jobs").querySelectorAll(".pick:checked")];
  const count=picks.length;
  const total=find("jobs").querySelectorAll(".pick").length;
  find("select-page").checked=count>0 && count===total;
  find("select-page").indeterminate=count>0 && count<total;
  find("bulk-actions").hidden=!count;
  find("selected-count").textContent=count+" selected";
  const eligible=picks.some(box=>["Queued","Needs review"].includes(box.parentElement.dataset.status));
  find("skip-many").hidden=find("close-many").hidden=!eligible;
}
find("jobs").addEventListener("change",event=>{if (event.target.matches(".pick")) updateSelection();});
find("select-page").onchange=event=>{
  for (const box of document.querySelectorAll(".pick")) box.checked=event.target.checked;
  updateSelection();
};
for (const [id,action] of [["shortlist","save"],["skip-many","Skipped"],["close-many","Closed"]]) {
  find(id).onclick=run(async()=>{
    const ids=Array.from(document.querySelectorAll(".pick:checked"),box=>box.value);
    if (!ids.length) throw Error("Select one or more applications first.");
    if (action!=="save" && !confirm("Mark eligible queued and review jobs as "+action+"?")) return;
    const result=await request("bulk",{ids,action});
    offerUndo(result,result.changed+" jobs updated.",action==="Skipped");
  });
}
find("limits").onsubmit=run(async event=>{
  const values=Object.fromEntries(new FormData(event.target));
  if (!!values.startTime!==!!values.endTime || values.startTime && values.startTime===values.endTime) throw Error("Choose two different times or leave both blank.");
  values.notify=!!values.notify;
  if (values.notify && !await chrome.permissions.request({permissions:["notifications"]})) throw Error("Allow notifications or turn off alerts.");
  await request("limits",{values});
  show("Automatic opening limits and alerts saved.");
});
async function refreshCopies(){
  copies=(await request("copies")).map(copy=>({...copy,skills:skillSet(copy.terms)}));
  find("copies").replaceChildren(...copies.map(copy=>{
    const row=element("div",null,"data-line");
    const use=element("button","Use PDF","secondary");
    const remove=element("button","Delete copy","text-button");
    use.onclick=run(async()=>{
      if (!confirm("Replace the active PDF with "+copy.label+"? Save a copy of your current PDF first if needed.")) return;
      await request("useCopy",{id:copy.id});
      openSearchReview();
    });
    remove.onclick=run(async()=>{
      if (confirm("Delete the saved copy "+copy.label+"?")) await request("deleteCopy",{id:copy.id});
    });
    row.append(element("strong",copy.label+" · "+copy.name),use,remove);
    return row;
  }));
  render();
}
find("save-copy").onsubmit=run(async()=>{
  await request("saveCopy",{label:find("copy-name").value});
  find("copy-name").value="";
  show("Saved a résumé version.");
});
let lastOpened;
find("next").addEventListener("click", run(async () => {
  const queue = visibleRows().map(row=>row.job).filter(job => ["Queued", "Needs review"].includes(job.status) && job.url);
  if (!queue.length) return;
  const next = queue[(queue.findIndex(job => job.id === lastOpened) + 1) % queue.length];
  await openJob(next);
  lastOpened = next.id;
}));
find("import").addEventListener("submit", run(async event => {
  await importBatch(find("batch").value);
  event.target.reset();
}));
find("single").addEventListener("submit", run(async event => {
  await importBatch(JSON.stringify([Object.fromEntries(new FormData(event.target))]));
  event.target.reset();
}));
find("profile").addEventListener("submit", run(async event => {
  await request("saveProfile", {profile: Object.fromEntries(new FormData(event.target))});
  show("Autofill profile saved.");
}));
find("resume").addEventListener("change", run(async event => {
  const file = event.target.files[0];
  if (!file) return;
  if (file.size > 3 * 1024 * 1024 || !/\.pdf$/i.test(file.name)) throw new Error("Choose a PDF résumé of 3 MB or less.");
  const data = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result.split(",")[1]));
    reader.addEventListener("error", () => reject(reader.error));
    reader.readAsDataURL(file);
  });
  let terms = [];
  try { terms = resumeTerms(await readResumeText(file)); }
  catch { /* Keep password-protected and unreadable PDFs usable for attachment. */ }
  setResume((await request("saveResume", {resume: {name: file.name, data}, terms})).resumeName);
  if (setupComplete) openSearchReview();
  show("PDF saved in this browser profile.");
}));
find("remove-resume").addEventListener("click", run(async () => {
  setResume((await request("removeResume")).resumeName);
  find("resume").value = "";
  show("Saved PDF removed.");
}));
async function showObservationAccess() {
  const all=await chrome.permissions.contains({origins:[queuedAutofillOrigin]});
  const supported=all || await chrome.permissions.contains({origins:jobSiteOrigins});
  find("observe-sites").hidden=supported;
  const navigation=await chrome.permissions.contains({permissions:["webNavigation"]});
  find("observe-employers").hidden=all && navigation;
  find("observe-employers").textContent=all?"Allow new tab detection":"Allow HTTPS redirects and new tabs";
  find("observation-access").textContent=all?(navigation?"HTTPS and new tab access granted.":"HTTPS access granted. Some new tabs may be missed."):
    supported?"Supported job sites allowed. Other employers need individual access.":
    "Only sites with existing browser access are covered. You can grant access when opening a tracked role.";
}
for (const [id,origins] of [["observe-sites",jobSiteOrigins],["observe-employers",[queuedAutofillOrigin]]]) {
  find(id).onclick=run(async()=>{
    const permissions=id==="observe-employers"?["webNavigation"]:[];
    if (!await chrome.permissions.request({origins,permissions})) return;
    await request("refreshObservers");
    await showObservationAccess();
    show("Application tracking access updated.");
  });
}
showObservationAccess();
chrome.permissions.onAdded.addListener(showObservationAccess);
chrome.permissions.onRemoved.addListener(showObservationAccess);

find("generate-report").onclick=run(async()=>{
  find("improvement").value=await request("diagnostics");
  find("report-panel").hidden=false;
  downloadFile(find("improvement").value,"text/plain","improvement-report.txt");
});
find("clear-report").onclick=run(async()=>{
  if (!confirm("Delete local diagnostics? Your jobs and application history will stay. New activity will start a fresh report.")) return;
  await request("clearDiagnostics");
  find("improvement").value="";
  find("report-panel").hidden=true;
  show("Local diagnostics cleared.");
});

function downloadFile(data, contentType, name) {
  const url = URL.createObjectURL(new Blob([data], {type: contentType}));
  const link = element("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

find("export-backup").addEventListener("click", run(async () => {
  const input = find("backup-passphrase");
  const {file} = await request("exportBackup", {passphrase: input.value});
  input.value = "";
  downloadFile(file, "application/json", "job-apply-assistant.ja-backup");
  show("Encrypted backup downloaded.");
}));
find("restore-backup").addEventListener("click", run(async () => {
  const input = find("backup-passphrase");
  const picker = find("backup-file");
  const file = picker.files[0];
  if (!file || file.size > maxBackupSize) throw new Error("Select a supported encrypted backup file.");
  const result = await request("restoreBackup", {file: await file.text(), passphrase: input.value});
  input.value = "";
  picker.value = "";
  setJobs(result.jobs);
  setProfile(result.profile);
  setResume(result.resumeName);
  show(`Backup restored. ${result.added} jobs added · ${result.duplicates} existing jobs merged.`);
}));

find("activity-filter").addEventListener("change", renderActivity);
find("export-activity").addEventListener("click", () => downloadFile(activityCsv(jobs), "text/csv;charset=utf-8", "job-apply-activity.csv"));
find("export").addEventListener("click", () => downloadFile(
  JSON.stringify({version: 2, jobs: jobs.map(({notes,resumeUsed,...row})=>row)}, null, 2), "application/json", "job-apply-tracker.json"
));

try {
  const {jobs: initial, profile, resumeName, sync, approvedEmployers, searchPreferences, setup} = await request("state");
  find("board-config").value = (await chrome.storage.local.get("boards")).boards ?? defaultBoards;
  setDiscovery((await chrome.storage.local.get("discovery")).discovery);
  setSearch(searchPreferences);
  setJobs(initial);
  setProfile(profile);
  setResume(resumeName);
  setSync(sync);
  renderSetup(setup);
  setEmployers(approvedEmployers);
  await refreshCopies();
  refreshReview=await bindDiscovery({getJobs:()=>jobs,element,listingLink,run,show,renderBoardState});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.searchRevision || changes.sourceRevisions || changes.confirmedSearchRevision || changes.discovery) void renderUpdateStatus();
    if (changes.setup?.newValue) renderSetup(changes.setup.newValue);
    if (changes.resume || changes.searchRevision) {
      find("schedule-confirmed").checked = false;
      updateReadiness();
    }
    if (changes.resume) setResume(changes.resume.newValue?.name);
    if (changes.discovery) setDiscovery(changes.discovery.newValue);
    if (changes.searchPreferences) setSearch(changes.searchPreferences.newValue);
    if (changes.copiesRevision) refreshCopies().catch(error=>show(error.message,true));
    if (changes.profile) { showProfileTargets(changes.profile.newValue ?? {}); employer=changes.profile.newValue?.employer ?? ""; render(); }
    if (changes.jobsRevision) request("jobs").then(setJobs).catch(error=>show(error.message,true));
    if (changes.jobs) setJobs(changes.jobs.newValue ?? []);
    if (changes.sync) setSync(changes.sync.newValue);
    if (changes.approvedEmployers) setEmployers(changes.approvedEmployers.newValue);
  });
} catch (error) {
  show(error.message, true);
}

// The clock also advances when alarms stop or the computer sleeps.
function refreshHealth() {
  if (!document.hidden && !find("source-overview").hidden && !find("source-overview").closest("[data-view]").hidden) renderHealth(latestSync);
}
window.addEventListener("focus", refreshHealth);
window.addEventListener("hashchange", refreshHealth);
window.setInterval(refreshHealth, 60_000);
// Refresh relative times without replacing controls or discarding selections.
function refreshJobTimes() {
  if (document.hidden || find("jobs").closest("[data-view]").hidden) return;
  const byId=new Map(jobs.map(job=>[job.id,job]));
  for (const row of find("jobs").querySelectorAll(".job-row")) {
    const job=byId.get(row.dataset.id);
    if (job) row.querySelector(".job-time").textContent=dateLine(job);
  }
}
window.setInterval(refreshJobTimes,60_000);
window.addEventListener("hashchange",refreshJobTimes);
document.addEventListener("visibilitychange",refreshJobTimes);

void bindPause(find("global-pause"), message => show(message, true));

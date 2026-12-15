import {normalizeSearchPreferences, searchPrompt} from "./search.mjs";
import {maxBackupSize} from "./backup.mjs";
import {request} from "./bridge.mjs";
import {queuedAutofillOrigin, statuses} from "./model.mjs";
import {feedOrigin, libraryOrigin} from "./feed.mjs";
import {activityCsv, applicationActivity, lastEvent, methodOf, stages, reviewGroups, reviewText} from "./runs.mjs";

const find = id => document.getElementById(id);
const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
};
let savedSearch = normalizeSearchPreferences();
let jobs = [];
let filter = "Queued";
let syncEnabled = false;
let queuedAutofill = false;
let autofillAccess = false;
let resumeConsent = false;
let autoAttachResume = false;
let bridgePaired = false;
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
      find("next").disabled = !jobs.some(job => ["Queued", "Needs review"].includes(job.status) && job.url);
      if (jobs.length === 0) find("export").disabled = true;
    }
  };
}

async function openJob(job) {
  if (job) await request("openJob", {jobId: job.id});
}

function jobRow(job) {
  const row = element("article", "", "job-row");
  const body = element("div");
  body.append(element("h3", job.title), element("p", [job.company, job.location, job.requisition].filter(Boolean).join(" · "), "muted"));
  if (job.applicationMethod === "email") body.append(element("p", "Apply by email · see the invitation for the recipient."));
  if (job.appliedDate || job.evidence) {
    const details = [job.appliedDate && `Applied ${job.appliedDate}`, job.evidence].filter(Boolean);
    body.append(element("p", details.join(" · "), "evidence"));
  }
  const actions = element("div", "", "row-actions");
  if (["Queued", "Needs review"].includes(job.status) && job.url) {
    const open = element("button", job.applicationMethod === "email" ? "View invitation" : "Open", "secondary");
    open.type = "button";
    open.addEventListener("click", run(() => openJob(job)));
    actions.append(open);
  }
  const status = element("select", "", "status-select");
  status.setAttribute("aria-label", `Status for ${job.title} at ${job.company}`);
  for (const value of statuses) {
    const option = element("option", value);
    option.value = value;
    status.append(option);
  }
  status.value = job.status;
  status.addEventListener("change", run(async () => {
    try {
      const update = await request("jobStatus", {jobId: job.id, status: status.value});
      setJobs(update.jobs);
      show(`${job.company} marked ${status.value.toLowerCase()}.`);
    } catch (error) {
      status.value = job.status;
      throw error;
    }
  }));
  actions.append(status);
  row.append(body, actions);
  return row;
}

const timeLabel = new Intl.DateTimeFormat("en-IN", {
  dateStyle: "medium", timeStyle: "short"
});

function attemptRow(attempt, expanded) {
  const last = lastEvent(attempt);
  const isAutomatic = last.state === "Confirmed" && methodOf(attempt) === "Automatic";
  const outcome = isAutomatic ? "Automatically applied" : last.state;
  const row = element("details", "", "activity-attempt");
  row.dataset.run = attempt.id;
  row.open = expanded.has(attempt.id);
  const header = element("summary");
  const label = element("span", "", "activity-role");
  label.append(element("strong", [attempt.mode + " attempt", timeLabel.format(new Date(last.at))].join(" · ")),
    element("span", stages[last.stage], "muted"));
  header.append(label, element("span", outcome, isAutomatic ? "activity-result applied-result" : "activity-result"));
  row.append(header);
  const events = element("ol", "", "activity-events");
  for (const event of attempt.events) {
    const item = element("li");
    item.append(element("strong", timeLabel.format(new Date(event.at)) + " · " + stages[event.stage]),
      element("span", event.detail, "event-text"),
      element("code", event.code));
    if (event.fields.length) item.append(element("span", "Fields: " + event.fields.join(", "), "event-text muted"));
    events.append(item);
  }
  row.append(events);
  return row;
}

function activityRow({job, attempts, status}, expandedJobs, expandedAttempts) {
  const row = element("details", "", "activity-row");
  row.dataset.job = job.id;
  row.open = expandedJobs.has(job.id);
  const header = element("summary");
  const label = element("span", "", "activity-role");
  const count = `${attempts.length} ${attempts.length === 1 ? "attempt" : "attempts"}`;
  const latest = lastEvent(attempts[0]);
  label.append(element("strong", [job.company, job.title].join(" · ")),
    element("span", [job.requisition, count, `Last activity ${timeLabel.format(new Date(latest.at))}`].filter(Boolean).join(" · "), "muted"));
  const submitted = ["Applied", "Automatically applied"].includes(status);
  header.append(label, element("span", status, submitted ? "activity-result applied-result" : "activity-result"));
  row.append(header, element("p", latest.detail, "activity-detail"));
  if (latest.fields.length) row.append(element("p", "Fields: " + latest.fields.join(", "), "activity-detail muted"));
  const list = element("div", "", "activity-attempts");
  list.append(...attempts.map(attempt => attemptRow(attempt, expandedAttempts)));
  row.append(list);
  if (["Queued", "Needs review"].includes(job.status) && job.url) {
    const resume = element("button", "Open in Brave", "secondary activity-open");
    resume.type = "button";
    resume.addEventListener("click", run(() => openJob(job)));
    row.append(resume);
  }
  return row;
}

function renderReview() {
  if (!find("run-review").open) return;
  const groups = reviewGroups(jobs);
  const scope = find("review-scope");
  const previous = scope.value || "latest";
  const options = [new Option("Latest run", "latest"), new Option("All runs", "all")];
  for (const group of groups) {
    options.push(new Option(group.label + " · " + timeLabel.format(new Date(group.at)) + " · " + group.entries[0].job.company, group.key));
  }
  scope.replaceChildren(...options);
  scope.value = options.some(option => option.value === previous) ? previous : "latest";
  const group = groups.find(item => item.key === scope.value) ?? groups[0];
  const entries = scope.value === "all" ? groups.flatMap(item => item.entries) : group?.entries ?? [];
  find("review-report").textContent = entries.length ? reviewText(entries) : "No application attempt has been recorded yet.";
  find("copy-review").disabled = !entries.length;
}

find("review-scope").addEventListener("change", renderReview);
find("run-review").addEventListener("toggle", renderReview);
find("copy-review").addEventListener("click", run(async () => {
  await navigator.clipboard.writeText(find("review-report").textContent);
  show("Diagnostic report copied.");
}));

function renderActivity() {
  renderReview();
  const container = find("activity");
  const expandedJobs = new Set([...container.querySelectorAll("details[data-job][open]")].map(row => row.dataset.job));
  const expandedAttempts = new Set([...container.querySelectorAll("details[data-run][open]")].map(row => row.dataset.run));
  const applications = applicationActivity(jobs);
  const total = `${applications.length} ${applications.length === 1 ? "application" : "applications"} with activity`;
  const counts = ["Automatically applied", "Needs review", "Failed", "Awaiting confirmation"].flatMap(status => {
    const count = applications.filter(application => application.status === status).length;
    return count ? [`${count} ${status.toLowerCase()}`] : [];
  });
  find("activity-summary").textContent = [total, ...counts].join(" · ");
  find("export-activity").disabled = !applications.length;
  const selection = find("activity-filter").value;
  const visible = selection === "all" ? applications : applications.filter(application => application.status === selection);
  container.replaceChildren(...visible.map(application => activityRow(application, expandedJobs, expandedAttempts)));
  if (!visible.length) container.append(element("p", "No activity in this view.", "empty muted"));
}

function render() {
  const counts = Object.fromEntries(statuses.map(status => [status, 0]));
  for (const job of jobs) counts[job.status]++;
  find("summary").textContent = `${counts.Queued} queued · ${counts["Needs review"]} to review · ${counts.Applied} applied · ${counts.Closed} closed`;
  find("next").disabled = !jobs.some(job => ["Queued", "Needs review"].includes(job.status) && job.url);
  find("export").disabled = jobs.length === 0;
  renderActivity();
  const list = find("jobs");
  const visible = filter === "All" ? jobs : jobs.filter(job => job.status === filter);
  list.replaceChildren(...visible.map(jobRow));
  if (!visible.length) {
    const message = filter === "Queued" ? "Your queue is empty. Import the next shortlist or add a job below." : "No applications in this view.";
    list.append(element("p", message, "empty muted"));
  }
}

function setJobs(value) {
  jobs = value;
  render();
}

function setSync(sync = {}) {
  syncEnabled = sync.enabled;
  find("import-only").checked = sync.importOnly === true;
  bridgePaired = sync.paired ?? bridgePaired;
  libraryAccess = sync.libraryAccess ?? libraryAccess;
  autofillAccess = sync.autofillAccess ?? autofillAccess;
  const hasLibrary = Boolean(sync.libraryFeedId);
  find("pair-bridge").hidden = bridgePaired;
  find("bridge-state").textContent = bridgePaired ? "· Connected" : "";
  find("library-state").textContent = hasLibrary ? (libraryAccess ? "· Connected" : "· Site access needed") : "";
  const feed = find("library-feed");
  if (document.activeElement !== feed) feed.value = sync.libraryFeedId ?? "";
  find("disconnect-library").hidden = !hasLibrary;
  find("sync-toggle").hidden = !bridgePaired && !hasLibrary;
  find("disconnect-bridge").hidden = !bridgePaired;
  find("sync-toggle").textContent = syncEnabled ? "Pause imports" : "Enable imports";
  find("sync-now").disabled = !syncEnabled;
  const when = sync.lastSync
    ? timeLabel.format(new Date(sync.lastSync)) : "";
  const summary = when ? `Last sync ${when} · ${sync.added} added · ${sync.opened} tabs opened.`
    : bridgePaired || (hasLibrary && libraryAccess) ? "Ready to sync." : "";
  find("sync-status").textContent = [summary, sync.error, ...(sync.skipped ?? [])].filter(Boolean).join(" ");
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

function setEmployers(approved = []) {
  find("employer-count").textContent = approved.length
    ? `Automatic submission approved for ${approved.map(item => item.company).join(", ")}.`
    : "Approve an employer from its queued application using the extension button.";
  find("revoke-employers").hidden = !approved.length;
}

find("pair-bridge").addEventListener("submit", run(async () => {
  if (!await chrome.permissions.request({origins: [feedOrigin]})) return;
  const field = find("pairing-token");
  const result = await request("pairBridge", {token: field.value.trim()});
  field.value = "";
  setSync(result.sync);
  await request("syncFeed");
}));
find("disconnect-bridge").addEventListener("click", run(async () => {
  const result = await request("disconnectBridge");
  setSync(result.sync);
  await chrome.permissions.remove({origins: [feedOrigin]});
  show("Local bridge disconnected.");
}));
find("connect-library").addEventListener("submit", run(async () => {
  if (!await chrome.permissions.request({origins: [libraryOrigin]})) return;
  const result = await request("connectLibrary", {id: find("library-feed").value});
  setSync(result.sync);
  await request("syncFeed");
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

function setSearch(values) {
  savedSearch = normalizeSearchPreferences(values);
  const fields = find("search-preferences").elements;
  for (const [key, value] of Object.entries(savedSearch)) {
    if (key === "includeUnlisted") fields[key].checked = value;
    else fields[key].value = value;
  }
}

find("search-preferences").addEventListener("submit", run(async event => {
  const form = event.target;
  const values = {...Object.fromEntries(new FormData(form)), includeUnlisted: form.elements.includeUnlisted.checked};
  await request("saveSearchPreferences", {values});
  setSearch(values);
  show("Preferences saved for the copied search prompt.");
}));

find("copy-prompt").addEventListener("click", run(async () => {
  await navigator.clipboard.writeText(searchPrompt(savedSearch));
  show("Job-search prompt copied.");
}));

find("sync-toggle").addEventListener("click", async () => {
  find("sync-toggle").disabled = true;
  try {
    const result = await request("setSync", {enabled: !syncEnabled});
    setSync(result.sync);
    if (result.sync.enabled) await request("syncFeed");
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
  for (const [key, value] of Object.entries(profile)) find("profile").elements.namedItem(key).value = value;
}

function setResume(name) {
  find("resume-label").textContent = name || "No PDF saved.";
  find("remove-resume").hidden = !name;
}

async function importBatch(batch) {
  const result = await request("importJobs", {batch});
  setJobs(result.jobs);
  show([`Added ${result.added} · ${result.duplicates} already tracked.`, ...result.skipped].join(" "));
}

find("filters").addEventListener("click", event => {
  const button = event.target.closest("button[data-status]");
  if (!button) return;
  filter = button.dataset.status;
  for (const choice of find("filters").querySelectorAll("button")) {
    choice.setAttribute("aria-pressed", String(choice === button));
  }
  render();
});

find("next").addEventListener("click", run(() => openJob(jobs.find(job => ["Queued", "Needs review"].includes(job.status) && job.url))));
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
  setResume((await request("saveResume", {resume: {name: file.name, data}})).resumeName);
  show("PDF saved in this browser profile.");
}));
find("remove-resume").addEventListener("click", run(async () => {
  setResume((await request("removeResume")).resumeName);
  find("resume").value = "";
  show("Saved PDF removed.");
}));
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
  JSON.stringify({version: 2, jobs}, null, 2), "application/json", "job-apply-tracker.json"
));

try {
  const {jobs: initial, profile, resumeName, sync, approvedEmployers, searchPreferences} = await request("state");
  setSearch(searchPreferences);
  setJobs(initial);
  setProfile(profile);
  setResume(resumeName);
  setSync(sync);
  find("scheduled-source").open = Boolean(sync.libraryFeedId);
  setEmployers(approvedEmployers);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.searchPreferences) setSearch(changes.searchPreferences.newValue);
    if (changes.jobs) setJobs(changes.jobs.newValue ?? []);
    if (changes.sync) setSync(changes.sync.newValue);
    if (changes.approvedEmployers) setEmployers(changes.approvedEmployers.newValue);
  });
} catch (error) {
  show(error.message, true);
}

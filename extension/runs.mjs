export const stages = {
  open: "Open in browser",
  authorization: "Employer approval",
  form: "Load form",
  autofill: "Fill answers",
  resume: "Attach résumé",
  validation: "Validate form",
  submission: "Submit",
  confirmation: "Verify confirmation"
};

export const runStates = ["Running", "Needs review", "Failed", "Awaiting confirmation", "Confirmed", "Manually recorded"];
const modes = ["Scheduled", "Approved", "Manual"];
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export const lastEvent = run => run?.events?.at(-1);

export function methodOf(run) {
  for (const event of [...(run?.events ?? [])].reverse()) {
    if (event.code === "automatic_clicked") return "Automatic";
    if (event.code === "manual_clicked") return "Manual";
  }
  return "Unverified";
}

export function applicationActivity(jobs) {
  const byActivity = (a, b) => Date.parse(lastEvent(b).at) - Date.parse(lastEvent(a).at)
    || Date.parse(b.startedAt) - Date.parse(a.startedAt);
  return jobs.flatMap(job => {
    const attempts = (job.runs ?? []).filter(lastEvent).sort(byActivity);
    if (!attempts.length) return [];
    const latest = lastEvent(attempts[0]);
    let status = job.status;
    if (status === "Applied" && attempts.some(run => lastEvent(run).state === "Confirmed" && methodOf(run) === "Automatic")) {
      status = "Automatically applied";
    } else if (status === "Needs review" && ["Failed", "Running", "Awaiting confirmation"].includes(latest.state)) {
      status = latest.state;
    }
    return [{job, attempts, status}];
  }).sort((a, b) => byActivity(a.attempts[0], b.attempts[0]));
}

export function canInterrupt(run) {
  return ["Running", "Awaiting confirmation"].includes(lastEvent(run)?.state);
}

function date(value) {
  return typeof value === "string" && value.length <= 32 && Number.isFinite(Date.parse(value));
}

export function safeFieldNames(items) {
  return [...new Set((Array.isArray(items) ? items : [])
    .filter(item => typeof item === "string")
    .map(item => item.replace(/[\w.+-]+@[\w.-]+\.[a-z]+/gi, "[email]")
      .replace(/https?:\/\/\S+/gi, "[link]")
      .replace(/(?:\+?\d[\d\s().-]{6,}\d)/g, "[number]")
      .replace(/\s+/g, " ").trim().slice(0, 90))
    .filter(Boolean))].slice(0, 8);
}

function normalizeEvent(event) {
  if (!event || !Object.hasOwn(stages, event.stage) || !runStates.includes(event.state) ||
      !/^[a-z0-9_]{1,64}$/.test(event.code) || !date(event.at) || typeof event.detail !== "string") return null;
  return {at: event.at, stage: event.stage, state: event.state, code: event.code,
    detail: event.detail.trim().slice(0, 250), fields: safeFieldNames(event.fields)};
}

export function normalizeRuns(value) {
  if (!Array.isArray(value)) return [];
  const runs = new Map();
  for (const run of value) {
    if (!run || !uuid.test(run.id) || !modes.includes(run.mode) || !date(run.startedAt) ||
        !Array.isArray(run.events)) continue;
    const events = run.events.map(normalizeEvent).filter(Boolean);
    if (events.length) runs.set(run.id, {id: run.id, mode: run.mode, startedAt: run.startedAt, ...(uuid.test(run.batchId) ? {batchId: run.batchId} : {}), events});
  }
  return [...runs.values()];
}

export function addRun(job, mode, first, now = new Date().toISOString(), batchId) {
  const id = crypto.randomUUID();
  const event = normalizeEvent({...first, at: now});
  if (!event || !modes.includes(mode)) throw new Error("Invalid application run.");
  return {change: {runs: [...(job.runs ?? []), {id, mode, startedAt: now, ...(batchId ? {batchId} : {}), events: [event]}]}, id};
}

export function addEvent(job, runId, next, now = new Date().toISOString()) {
  const runs = job.runs ?? [];
  const run = runs.find(item => item.id === runId);
  const event = normalizeEvent({...next, at: now});
  const last = lastEvent(run);
  if (!last || !event || ["Confirmed", "Manually recorded"].includes(last.state)) return null;
  if (last.stage === event.stage && last.state === event.state && last.code === event.code &&
      last.detail === event.detail && last.fields.join() === event.fields.join()) return null;
  return {runs: runs.map(item => item.id === runId ? {...item, events: [...item.events, event]} : item)};
}

export function combineRuns(existing = [], incoming = []) {
  const runs = new Map(existing.map(run => [run.id, run]));
  for (const run of incoming) {
    if (!runs.has(run.id)) runs.set(run.id, run);
  }
  return [...runs.values()];
}

function csvCell(value) {
  const text = String(value ?? "");
  const prepared = /^[\s]*[=+\-@]/.test(text) ? "'" + text : text;
  return '"' + prepared.replaceAll('"', '""') + '"';
}

export function activityCsv(jobs) {
  const rows = [["Company", "Role", "Requisition", "Run ID", "Run start (UTC)", "Run mode",
    "Submission method", "Event time (UTC)", "Stage", "Status", "Code", "Details", "Fields"]];
  for (const job of jobs) {
    for (const run of job.runs ?? []) {
      const method = methodOf(run);
      for (const event of run.events) {
        rows.push([job.company, job.title, job.requisition, run.id, run.startedAt, run.mode, method,
          event.at, stages[event.stage], event.state, event.code, event.detail, event.fields.join(" | ")]);
      }
    }
  }
  return rows.map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

export function reviewGroups(jobs) {
  const groups = new Map();
  for (const job of jobs) {
    for (const run of job.runs ?? []) {
      if (!lastEvent(run)) continue;
      const key = run.batchId ?? run.id;
      const group = groups.get(key) ?? {key, label: run.batchId ? "Scheduled sync" : run.mode + " attempt", at: run.startedAt, entries: []};
      group.entries.push({job, run});
      if (Date.parse(run.startedAt) < Date.parse(group.at)) group.at = run.startedAt;
      groups.set(key, group);
    }
  }
  return [...groups.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}

export function reviewText(entries) {
  const counts = new Map();
  const rows = entries.map(({job, run}) => {
    const last = lastEvent(run);
    const stops = run.events.filter(event => ["Failed", "Needs review"].includes(event.state) || event.code === "submission_result_unknown");
    for (const code of new Set(stops.map(event => event.code))) counts.set(code, (counts.get(code) ?? 0) + 1);
    const lines = [`${job.company} · ${job.title} · ${job.requisition || job.id}`,
      `${run.mode} · ${run.startedAt} · latest outcome: ${last.state} (${last.code})`];
    for (const event of stops) {
      const fields = event.fields?.length ? " · Fields: " + safeFieldNames(event.fields).join(", ") : "";
      lines.push(`  ${stages[event.stage]} · ${event.code} · ${event.detail}${fields}`);
    }
    return lines.join("\n");
  });
  const reasons = [...counts].sort((a, b) => b[1] - a[1]).map(([code, n]) => `${code} (${n})`);
  return [`Application review · ${entries.length} attempt(s)`,
    reasons.length ? "Recorded stops by attempt: " + reasons.join(", ") : "No stop recorded.",
    ...rows].join("\n\n");
}

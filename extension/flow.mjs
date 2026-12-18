import {portalJobId, webUrl} from "./model.mjs";

function boardId(url) {
  if (/(^|\.)linkedin\.com$/.test(url.hostname)) {
    const id = url.pathname.match(/^\/jobs\/view\/(?:[^/]+-)?(\d+)\/?$/)?.[1];
    const selected = url.searchParams.get("currentJobId");
    return id && (!selected || selected === id) ? id : "";
  }
  if (/(^|\.)naukri\.com$/.test(url.hostname)) return url.pathname.match(/\/job-listings-.*-(\d+)\/?$/)?.[1] ?? "";
  return portalJobId(url.href);
}

export function flowDestination(job, current) {
  const listing = webUrl(job?.url);
  if (!listing || !current || listing.origin !== current.origin || job.applicationMethod === "email") return false;
  const id = boardId(listing);
  if (/(^|\.)(linkedin\.com|naukri\.com|myworkdayjobs\.com)$/.test(listing.hostname)) {
    if (!id || id !== boardId(current)) return false;
  }
  if (listing.href === current.href) return true;
  // Plain multi-page forms often change only a numbered step parameter.
  if (listing.pathname === current.pathname && /\/(apply|application)\b/i.test(listing.pathname)) {
    const withoutStep = url => {
      const copy = new URL(url);
      if (/^\d{1,2}$/.test(copy.searchParams.get("step"))) copy.searchParams.delete("step");
      if (/^#step[-=]?\d{1,2}$/i.test(copy.hash)) copy.hash = "";
      return copy.href;
    };
    if (withoutStep(listing) === withoutStep(current)) return true;
  }
  if (id && boardId(current) === id) {
    // A shared ATS can serve many employers. Keep the tenant and job path.
    const base = listing.pathname.replace(/\/(?:apply|application)(?:\/.*)?$/i, "").replace(/\/$/, "");
    return current.pathname.replace(/\/$/, "") === base ||
      (current.pathname.startsWith(base + "/") && /^\/(apply|application)(\/|$)/i.test(current.pathname.slice(base.length)));
  }
  return false;
}

export function readyToSubmit(identity, attached, attachApproved) {
  const named = identity.has("fullName") || (identity.has("firstName") && identity.has("lastName"));
  return named && identity.has("email") && (!attachApproved || attached);
}

// The worker rechecks the tab, job and profile under its write lock for each
// action. Poll outside that lock so another tab, a status edit or a profile
// change can interrupt the run. A click is never repeated on timeout.
export async function runSteps(prepare, click, wait = () => new Promise(resolve => setTimeout(resolve, 350))) {
  const seen = [];
  const identity = new Set();
  let attached = false;
  for (let step = 1; step <= 10; step++) {
    let result;
    for (let poll = 0; poll < 16; poll++) {
      result = await prepare(seen, step);
      if (!result.waiting) break;
      await wait();
    }
    if (result.waiting) return {blocked: "No new application step appeared. Check the page before continuing.", code: "step_timeout"};
    if (result.blocked) return result;
    if (!["next", "submit"].includes(result.kind) || !result.signature || seen.includes(result.signature)) {
      return {blocked: "The next step could not be verified.", code: "step_repeated"};
    }
    seen.push(result.signature);
    for (const key of result.identity) identity.add(key);
    attached ||= result.attached;
    if (result.kind === "submit" && !readyToSubmit(identity, attached, result.attachApproved)) {
      return {blocked: "Review the final page. Your name, email or requested PDF could not be verified in this run.", code: "identity_unverified"};
    }
    if (step === 10 && result.kind === "next") break;
    const action = await click(result, step);
    if (action.uncertain) return {reason: "Check the employer page for confirmation. Do not retry yet."};
    if (!action.clicked) return {blocked: action.detail, code: action.code};
    if (result.kind === "submit") return {submitted: true};
    await wait();
  }
  return {blocked: "Reached the ten-step limit. Check the current page.", code: "step_limit"};
}

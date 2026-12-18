import {bindPause} from "./pause.mjs";
import {request} from "./bridge.mjs";

const find = id => document.getElementById(id);
const tab = (await chrome.tabs.query({active: true, currentWindow: true}))[0];
let state;

function show(message, error = false) {
  const output = find("result");
  output.textContent = message;
  output.hidden = false;
  output.classList.toggle("error", error);
}

function controls(enabled) {
  find("fill").disabled = !enabled;
  find("attach").disabled = !enabled || !state?.resumeName;
  find("track").hidden = state?.confirmationSupported === false;
  find("track").disabled = !enabled || !["Queued", "Needs review"].includes(state?.job?.status);
  find("review-submit").hidden = !state?.canSubmit;
  find("review-submit").disabled = !enabled;
  find("flow").hidden = !state?.canFlow;
  find("flow").disabled = !enabled;
}

find("dashboard").addEventListener("click", () => chrome.runtime.openOptionsPage());

function showFill(outcome, action) {
  if (outcome.blocked) {
    show(outcome.blocked, true);
    return;
  }
  const status = [];
  if (action !== "track") status.push(`Filled ${outcome.filled} fields.`);
  if (outcome.consentChecked) status.push("Application data-processing consent checked.");
  if (action === "attach") status.push(outcome.attached ? "PDF attached." : outcome.attachmentMessage || "Check the résumé field.");
  if (outcome.review.length) status.push(`Needs review: ${outcome.review.join(", ")}.`);
  status.push(outcome.watching ? "Watching for employer confirmation." : "Record the submission in the tracker after you apply.");
  show(status.join(" "));
}

for (const id of ["fill", "attach", "track"]) {
  find(id).addEventListener("click", async () => {
    controls(false);
    try {
      const outcome = await request("fillTab", {tabId: tab.id, fill: id !== "track", attach: id === "attach", expectedUrl: state.applicationUrl});
      showFill(outcome, id);
    } catch (error) {
      show(error.message, true);
    } finally {
      controls(state?.supported);
    }
  });
}

find("flow").addEventListener("click", () => {
  find("flow-destination").textContent = [state.job.company, state.job.title, state.requisition, state.origin].filter(Boolean).join(" · ");
  find("flow-pdf").checked = false;
  find("flow-pdf").disabled = !state.resumeName;
  find("flow-consent").hidden = !state.allowConsent;
  find("flow-approval").showModal();
});
find("cancel-flow").addEventListener("click", () => find("flow-approval").close());
find("approve-flow").addEventListener("click", async () => {
  find("flow-approval").close();
  controls(false);
  show("Checking application steps. You can follow progress in Activity.");
  try {
    const outcome = await request("runApplication", {
      tabId: tab.id, approvedJob: state.job.id, approvedOrigin: state.origin, approvedUrl: state.applicationUrl,
      digest: state.digest, attach: find("flow-pdf").checked, allowConsent: state.allowConsent
    });
    show([outcome.blocked || outcome.reason || "Submitted once. Waiting for the employer’s confirmation.",
      ...(outcome.review ?? [])].join(" "), Boolean(outcome.blocked));
    state = await request("popupState", {tabId: tab.id});
  } catch (error) {
    show(error.message, true);
  } finally {
    controls(state?.supported);
  }
});

find("review-submit").addEventListener("click", () => {
  find("destination").textContent = [state.job.company, state.job.title, state.requisition, state.origin].filter(Boolean).join(" · ");
  find("approval").showModal();
});
find("cancel-submit").addEventListener("click", () => find("approval").close());
find("confirm-submit").addEventListener("click", async () => {
  const button = find("confirm-submit");
  button.disabled = true;
  try {
    if (find("remember-employer").checked) {
      if (!await chrome.permissions.request({origins: [state.origin + "/*"]})) {
        show("This employer was not granted access for future applications.", true);
        find("approval").close();
        return;
      }
      await request("allowEmployer", {tabId: tab.id, approvedOrigin: state.origin, approvedCompany: state.job.company});
    }
    find("approval").close();
    const outcome = await request("fillTab", {
      tabId: tab.id, fill: true, attach: true, submit: true,
      approvedOrigin: state.origin, approvedRequisition: state.requisition, approvedUrl: state.applicationUrl
    });
    show(outcome.blocked || outcome.reason || (outcome.submitted
      ? "Submit selected. The tracker is waiting for the employer’s confirmation."
      : "Finish the remaining steps in this tab."), Boolean(outcome.blocked));
    state = await request("popupState", {tabId: tab.id});
    controls(state.supported);
  } catch (error) {
    find("approval").close();
    show(error.message, true);
  } finally {
    button.disabled = false;
  }
});

try {
  const {setup} = await chrome.storage.local.get("setup");
  if (!setup?.complete) {
    find("dashboard").textContent = "Finish setup";
    find("context").textContent = "Connect a recurring ChatGPT or Claude search to get started.";
    document.querySelector(".popup-actions").hidden = true;
  } else {
    await showTab();
  }
} catch (error) {
  show(error.message, true);
}

async function showTab() {
  state = await request("popupState", {tabId: tab?.id});
  const context = find("context");
  context.textContent = state.job
    ? `${state.job.company} · ${state.job.title}`
    : state.supported ? `${state.platform} · Open from your queue to track it.` : "Open a supported employer application form.";
  controls(state.supported);
}

void bindPause(find("global-pause"), message => show(message, true));

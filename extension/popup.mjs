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
  find("cars24-autofill").hidden = !state?.canEnableCars24;
  find("enable-cars24").disabled = !enabled;
  find("review-submit").hidden = !state?.canSubmit;
}

find("dashboard").addEventListener("click", () => chrome.runtime.openOptionsPage());

function showFill(outcome, action) {
  if (outcome.blocked) {
    show(outcome.blocked, true);
    return;
  }
  const status = [];
  if (action !== "track") status.push(`Filled ${outcome.filled} fields.`);
  if (action === "attach") status.push(outcome.attached ? "PDF attached." : "Check the résumé field.");
  if (outcome.review.length) status.push(`Needs review: ${outcome.review.join(", ")}.`);
  status.push(outcome.watching ? "Watching for employer confirmation." : "Record the submission in the tracker after you apply.");
  show(status.join(" "));
}

for (const id of ["fill", "attach", "track"]) {
  find(id).addEventListener("click", async () => {
    controls(false);
    try {
      const outcome = await request("fillTab", {tabId: tab.id, fill: id !== "track", attach: id === "attach"});
      showFill(outcome, id);
    } catch (error) {
      show(error.message, true);
    } finally {
      controls(state?.supported);
    }
  });
}

find("enable-cars24").addEventListener("click", async () => {
  controls(false);
  try {
    if (!await chrome.permissions.request({origins: [state.origin + "/*"]})) return;
    showFill(await request("enableCars24", {tabId: tab.id}), "fill");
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
  state = await request("popupState", {tabId: tab?.id});
  const context = find("context");
  context.textContent = state.job
    ? `${state.job.company} · ${state.job.title}`
    : state.supported ? `${state.platform} · Open from your queue to track it.` : "Open a supported employer application form.";
  controls(state.supported);
} catch (error) {
  show(error.message, true);
}

import {request} from "./bridge.mjs";

export async function bindPause(button, reportError) {
  let paused;
  function render(value) {
    paused = Boolean(value);
    button.textContent = paused ? "Resume searches and imports" : "Pause searches and imports";
    button.setAttribute("aria-pressed", String(paused));
  }
  button.disabled = true;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.sync) render(changes.sync.newValue?.paused);
  });
  try {
    render((await request("getPause")).paused);
    button.disabled = false;
  } catch (error) { reportError(error.message); }
  button.addEventListener("click", async () => {
    button.disabled = true;
    try { render((await request("setPause", {paused: !paused})).paused); }
    catch (error) { reportError(error.message); }
    finally { button.disabled = false; }
  });
}

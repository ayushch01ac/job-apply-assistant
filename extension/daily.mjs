import {feedUrl} from "./feed.mjs";
import {searchCriteria} from "./search.mjs";

const panel = document.querySelector("#daily-search");
const form=panel.querySelector("form");
const {provider,model,backups,effort,times,brief,enabled}=form.elements;
const status=panel.querySelector('[role="status"]');
const presets={codex:["gpt-6.2-astra","auto"],claude:["opus","sonnet","haiku","auto"]};
const fallbacks=()=>backups.value.split(",").map(s=>s.trim()).filter(Boolean);
function describe() {
  panel.querySelector("datalist").replaceChildren(...presets[provider.value].map(id=>new Option(id,id)));
  panel.querySelector("#chain").textContent="On model unavailability: "+
    [...new Set([model.value,...fallbacks(),...(provider.value==="claude"?presets.claude:["auto"])])].join(" → ")+
    ". Auto uses the CLI default. Unsupported effort retries at default. You can type another model ID.";
}
provider.onchange=()=>{backups.value="";model.value=presets[provider.value][0];describe();};
model.oninput=backups.oninput=describe;
provider.onchange();
async function sync(save=false) {
  if (form.inert) return;
  form.inert = true;
  status.textContent = save ? "Saving…" : "Loading…";
  try {
    const {pairingToken, searchPreferences} = await chrome.storage.local.get(["pairingToken", "searchPreferences"]);
    if (!pairingToken) throw Error("Connect the local bridge first.");
    const response=await fetch(new URL("daily-search", feedUrl),{
      method:save?"POST":"GET",headers:{Authorization:"Bearer "+pairingToken,"Content-Type":"application/json"},
      signal:AbortSignal.timeout(5000),redirect:"error",
      body:save?JSON.stringify({provider:provider.value,model:model.value.trim(),backups:fallbacks(),effort:effort.value,
        times:times.value.split(",").map(s=>s.trim()),brief:brief.value,enabled:enabled.checked}):undefined
    });
    const data=await response.json();
    if (!response.ok) throw Error(data.error || "Update and restart the bridge.");
    if (data.config) {
      for (const field of [provider,model,effort,brief]) field.value=data.config[field.name];
      backups.value=(data.config.backups||[]).join(", ");
      times.value=data.config.times.join(", ");
      enabled.checked=data.config.enabled;
      describe();
    } else {
      enabled.checked = false;
      if (!brief.value && searchPreferences?.role) brief.value = searchCriteria(searchPreferences, true);
    }
    status.textContent=(enabled.checked?"Enabled":"Off")+" · "+(data.status||"No runs yet");
  } catch(error) { status.textContent=error.message; }
  finally {form.inert = false;}
}
panel.addEventListener("toggle",()=>{if(panel.open) sync();});
form.onsubmit=e=>{e.preventDefault();sync(true);};
form.querySelector('[type="button"]').onclick=()=>sync();

import {metadataPrompt} from "./search.mjs";
import {feedJobs} from "./feed.mjs";
import {webUrl} from "./model.mjs";

export const chatFormat = "job-apply-assistant/web-v1";

export function conversationUrl(value) {
  const url = webUrl(value);
  if (!url || url.hostname.includes("*") || url.href.length > 2000 || (url.pathname === "/" && !url.search && !url.hash)) {
    throw new Error("Paste the HTTPS address of your dedicated job-search conversation.");
  }
  return url;
}

export function chatgptTask(timezone, slot = "both") {
  const times = slot === "midday" ? "12:30 PM" : slot === "evening" ? "6 PM" : "12:30 PM and 6 PM";
  return `Create or update one recurring job search. Reuse my existing job-search task to avoid duplicate runs. Schedule it daily at ${times} in ${timezone}. Use a time-based task with an eligible ChatGPT model and live web search. If scheduling, web search or the requested timing is unavailable, explain the limitation before creating or changing anything. Do not split the schedule into separate tasks or modify unrelated tasks. Confirm the next runs, timezone and results location.`;
}

export function webSearchPrompt(criteria, timezone, update = false, recurring = false, chatgptSlot) {
  const task = !timezone ? "Run this job search now using the résumé or skills summary in this conversation."
    : update ? "Use the updated résumé and preferences for future searches in this conversation. Update the existing schedule if you created one."
      : recurring && chatgptSlot ? chatgptTask(timezone, chatgptSlot) + " Save the matching criteria in the task. Run an initial search now and post each shortlist in this conversation when possible."
      : recurring ? `Create or update a recurring job search. Reuse any existing job-search task and avoid duplicate runs. Run now and repeat it daily at 12:30 PM and 6 PM in ${timezone}. If necessary create one daily task per time. Save the matching criteria in the task. Return the shortlist in this conversation when possible. Confirm the next runs, timezone and results location. If scheduling is unavailable, say so explicitly. A one-time search is insufficient.`
      : `Run this job search now. If your account supports scheduled searches, repeat it daily at 12:30 PM and 6 PM in ${timezone}. Post each shortlist in this conversation when possible. Confirm whether you scheduled it and where future results will appear. Otherwise run it again when I ask.`;
  return [task, criteria,
    `In each reply put the verified listings in fenced JSON code blocks, up to 20 total listings per run. Split after 12 jobs and label each part outside the JSON. Each block must be one object with format "${chatFormat}", publishedAt (the current ISO timestamp with timezone) and a jobs array of up to twelve items. Return an empty jobs array when there are no matches. ${metadataPrompt} Keep résumé text and personal data out of the JSON. Do not send messages or submit applications.`
  ].join("\n\n");
}

// Chrome serializes this function into the top frame. Check the address again after tab selection.
export function readChatBlocks(expectedHref, format) {
  if (location.href !== expectedHref) return null;
  const batches = [];
  const blocks = [...document.querySelectorAll("pre, .cm-content")].filter(node => !node.parentElement?.closest("pre, .cm-content"));
  for (const block of blocks.slice(-40)) {
    const source = (block.querySelector("code, .cm-content") ?? block).textContent.trim();
    if (source.length > 64000 || !source.startsWith("{") || !source.includes(format)) continue;
    try {
      const data = JSON.parse(source);
      if (data.format !== format || typeof data.publishedAt !== "string" || !Array.isArray(data.jobs) || data.jobs.length > 12) continue;
      const fields = ["company", "title", "location", "requisition", "url", "applicationMethod","experienceMin","experienceMax",
        "salaryMinLpa","salaryMaxLpa","salaryType","requiredSkills","preferredSkills","budgetDate","budgetUrl","postedDate","expiresOn","workMode"];
      const jobs = data.jobs.map(row => Object.fromEntries(fields.filter(key => typeof row?.[key] === "string" || typeof row?.[key] === "number" || (["requiredSkills","preferredSkills"].includes(key) && Array.isArray(row?.[key]) && row[key].every(v=>typeof v==="string"))).map(key => [key, row[key]])));
      batches.push({publishedAt: data.publishedAt, jobs});
    } catch { /* A streaming reply may still be incomplete. */ }
  }
  return batches;
}

export async function readWebChat(value, onInvalid, onBatch, onMissing) {
  const url = conversationUrl(value);
  const origin = url.origin + "/*";
  if (!await chrome.permissions.contains({origins: [origin]})) throw new Error("Reconnect the conversation to grant site access.");
  const tabs = await chrome.tabs.query({url: origin});
  const tab = tabs.find(item => item.url === url.href && !item.discarded);
  if (!tab) {
    const discarded = tabs.find(item => item.url === url.href && item.discarded);
    if (await onMissing?.(discarded)) {
      throw new Error("Reopening the results tab. The next sync will check for replies.");
    }
    throw new Error("Open the connected conversation in this browser profile to sync its replies.");
  }
  const [frame] = await chrome.scripting.executeScript({target: {tabId: tab.id}, func: readChatBlocks, args: [url.href, chatFormat]});
  if (!frame?.result) throw new Error("Reopen the connected conversation and sync again.");
  if (!frame.result.length) throw new Error("Waiting for a formatted job-search reply in the connected conversation.");
  return feedJobs({format: "job-apply-assistant/v1", batches: frame.result}, Date.now(), 12, onInvalid, onBatch);
}

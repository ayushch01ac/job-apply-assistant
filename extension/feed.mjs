import {publicDetails} from "./matching.mjs";
import {normalizeJob, webUrl} from "./model.mjs";

export const feedOrigin = "http://127.0.0.1/*";
export const feedUrl = "http://127.0.0.1:43117/v1/shortlist";
export const feedAlarm = "local-shortlist";
export const libraryOrigin = "https://chatgpt.com/*";
const weekMs = 7 * 24 * 60 * 60 * 1000;

export function feedJobs(feed, now = Date.now(), maxJobs = 3, onInvalid = () => {}, onBatch) {
  if (feed?.format !== "job-apply-assistant/v1" || !Array.isArray(feed.batches) || feed.batches.length > 40) {
    throw new Error("The local bridge did not return a valid shortlist.");
  }
  return feed.batches.flatMap((batch, batchIndex) => {
    const createdAt = Date.parse(batch?.publishedAt);
    if (!Number.isFinite(createdAt) || now - createdAt > weekMs || createdAt - now > 5 * 60_000 ||
        !Array.isArray(batch.jobs) || batch.jobs.length > maxJobs) return [];
    const jobs = batch.jobs.flatMap((raw, index) => {
      try {
        if (!webUrl(raw?.url)) throw new Error("Missing or invalid HTTPS application URL.");
        const {company, title, location, requisition, url} = raw;
        const job = {...publicDetails(raw),company, title, location, requisition, url};
        if (["email", "manual"].includes(raw.applicationMethod)) job.applicationMethod = raw.applicationMethod;
        normalizeJob(job);
        return [job];
      } catch (error) {
        onInvalid(`Batch ${batchIndex + 1}, row ${index + 1}: ${error.message}`);
        return [];
      }
    });
    // A valid empty report is a search result. An entirely malformed batch isn't.
    if (jobs.length || !batch.jobs.length) onBatch?.(createdAt);
    return jobs;
  });
}

export function libraryFeedId(value) {
  const input = typeof value === "string" ? value.trim() : "";
  const match = input.match(/^(?:https:\/\/chatgpt\.com\/library\?file_id=)?(libfile_[a-f\d]{32})(?:&account_id=personal)?$/i);
  return match?.[1] ?? "";
}

export async function downloadLibraryFeed(fileId, fetcher = fetch, onInvalid, onBatch) {
  const id = libraryFeedId(fileId);
  if (!id) throw new Error("Enter the private ChatGPT Library feed link or file ID.");
  const response = await fetcher(`https://chatgpt.com/api/library/files/${id}/download`, {
    credentials: "include", cache: "no-store", signal: AbortSignal.timeout(15000)
  });
  if (!response.ok) throw new Error("The private search feed is unavailable. Check your ChatGPT sign-in in this browser profile.");
  const body = await response.text();
  if (body.length > 450_000) throw new Error("The private search feed is larger than expected.");
  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    throw new Error("ChatGPT did not return the feed JSON. Check your ChatGPT sign-in in this browser profile.");
  }
  return feedJobs(payload, Date.now(), 6, onInvalid, onBatch);
}

export async function downloadFeed(token, fetcher = fetch, onInvalid, onBatch) {
  let response;
  try {
    response = await fetcher(feedUrl, {
      headers: {Authorization: "Bearer " + token}, credentials: "omit", cache: "no-store",
      redirect: "error", signal: AbortSignal.timeout(5000)
    });
  } catch {
    throw new Error("Start the local bridge with npm start, then sync again.");
  }
  if (response.status === 401) throw new Error("Pair again with the token printed by the local bridge.");
  if (!response.ok) throw new Error("The local bridge could not return the shortlist.");
  const body = await response.text();
  if (body.length > 450_000) throw new Error("The local shortlist is larger than expected.");
  let payload;
  try {
    payload = JSON.parse(body);
  } catch {
    throw new Error("The local bridge returned an invalid response.");
  }
  return feedJobs(payload, Date.now(), 3, onInvalid, onBatch);
}

import {publicDetails} from "../extension/matching.mjs";
import {scheduler} from "./search.mjs";
import {createServer} from "node:http";
import {randomBytes, randomUUID, timingSafeEqual} from "node:crypto";
import {isIP} from "node:net";
import {mkdirSync, readFileSync, renameSync, writeFileSync} from "node:fs";
import {join} from "node:path";
import {bridgeHost, bridgePort, dataDir, shortlistPath, tokenPath} from "../plugins/job-apply-queue/settings.mjs";

const week = 7 * 24 * 60 * 60 * 1000;
const maxBodyBytes = 16000;
const format = "job-apply-assistant/v1";
const queuePath = join(dataDir, "shortlist.json");

function fileOrDefault(path, fallback) {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return fallback;
    throw error;
  }
}

function openToken() {
  const generated = randomBytes(32).toString("hex");
  try {
    writeFileSync(tokenPath, generated + "\n", {mode: 0o600, flag: "wx"});
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
  }
  const token = readFileSync(tokenPath, "utf8").trim();
  if (!/^[\da-f]{64}$/.test(token)) throw new Error("The local pairing token file is invalid.");
  return token;
}

function cleanJob(job) {
  if (!job || typeof job !== "object" || Array.isArray(job)) throw new Error("Each job must be an object.");
  const {company, title, location = "", requisition = "", url} = job;
  if (![company, title].every(value => typeof value === "string" && value.trim() && value.length <= 250) ||
      ![location, requisition].every(value => typeof value === "string" && value.length <= 250) ||
      typeof url !== "string" || url.length > 2000) throw new Error("Use a company, title, and direct application URL for each job.");
  const apply = URL.parse(url);
  const hostname = apply?.hostname ?? "";
  const publicHost = /\.[a-z]{2,}$/i.test(hostname) && !/\.(?:local|internal|localhost)$/i.test(hostname) && !isIP(hostname);
  if (!apply || apply.protocol !== "https:" || !publicHost || apply.username || apply.password || apply.port) {
    throw new Error("Use an HTTPS application URL on a public employer or job board domain.");
  }
  return {...publicDetails(job), company: company.trim(), title: title.trim(), location: location.trim(), requisition: requisition.trim(), url: apply.href,
    ...(["email", "manual"].includes(job.applicationMethod) ? {applicationMethod: job.applicationMethod} : {})};
}

function jobKey(job) {
  if (job.requisition) return JSON.stringify([job.company.toLowerCase(), job.requisition.toLowerCase()]);
  const url = new URL(job.url);
  url.hash = "";
  url.searchParams.sort();
  return url.href;
}

function readBatches() {
  const batches = JSON.parse(fileOrDefault(queuePath, "[]"));
  return batches.filter(batch => Date.now() - Date.parse(batch.publishedAt) < week).slice(-40);
}

function queueJobs(payload) {
  if (!Array.isArray(payload?.jobs) || payload.jobs.length < 1 || payload.jobs.length > 3) {
    throw new Error("Queue one to three jobs at a time.");
  }
  const jobs = payload.jobs.map(cleanJob);
  const batches = readBatches();
  const seen = new Set(batches.flatMap(batch => batch.jobs.map(jobKey)));
  const fresh = jobs.filter(job => {
    const key = jobKey(job);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  if (fresh.length) {
    batches.push({id: randomUUID(), publishedAt: new Date().toISOString(), jobs: fresh});
    const temporary = queuePath + ".tmp";
    writeFileSync(temporary, JSON.stringify(batches.slice(-40)), {mode: 0o600});
    renameSync(temporary, queuePath);
  }
  return {queued: fresh.length, duplicates: jobs.length - fresh.length};
}

async function requestBody(request) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request) {
    bytes += chunk.length;
    if (bytes > maxBodyBytes) throw new Error("The shortlist is too large.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function matchingToken(header, token) {
  const credentials = typeof header === "string" && /^Bearer ([\da-f]{64})$/.exec(header);
  return credentials && timingSafeEqual(Buffer.from(credentials[1], "hex"), token);
}

mkdirSync(dataDir, {recursive: true, mode: 0o700});
const pairingToken = openToken();
const token = Buffer.from(pairingToken, "hex");

const daily = scheduler(dataDir, queueJobs);
const server = createServer(async (request, response) => {
  const origin = request.headers.origin;
  const extensionOrigin = typeof origin === "string" && /^chrome-extension:\/\/[a-p]{32}$/.test(origin);
  const send = (status, value) => {
    response.writeHead(status, {
      "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
      ...(extensionOrigin ? {"Access-Control-Allow-Origin": origin, Vary: "Origin"} : {})
    });
    response.end(JSON.stringify(value));
  };
  if (request.headers.host !== bridgeHost + ":" + bridgePort || (origin && !extensionOrigin)) {
    return send(403, {error: "This bridge accepts local clients only."});
  }
  const dailyRoute = request.url === "/v1/daily-search";
  if (!dailyRoute && request.url !== shortlistPath) return send(404, {error: "Unknown route."});
  if (request.method === "OPTIONS" && extensionOrigin && (request.headers["access-control-request-method"] === "GET" || (dailyRoute && request.headers["access-control-request-method"] === "POST"))) {
    response.writeHead(204, {"Access-Control-Allow-Origin": origin, "Access-Control-Allow-Methods": dailyRoute ? "GET, POST" : "GET",
      "Access-Control-Allow-Headers": "Authorization, Content-Type", Vary: "Origin"});
    return response.end();
  }
  if (!matchingToken(request.headers.authorization, token)) return send(401, {error: "Pairing token required."});
  try {
    if (dailyRoute) {
      if (request.method === "GET") return send(200, daily.read());
      if (request.method === "POST" && extensionOrigin && request.headers["content-type"] === "application/json")
        return send(200, daily.configure(await requestBody(request)));
      return send(405, {error:"Use the paired tracker."});
    }
    if (request.method === "GET") return send(200, {format, batches: readBatches()});
    if (request.method === "POST" && !origin) {
      if (request.headers["content-type"] !== "application/json") return send(415, {error: "Expected JSON."});
      return send(200, queueJobs(await requestBody(request)));
    }
    return send(405, {error: "Unsupported method."});
  } catch (error) {
    if (error.code) {
      console.error("Local queue I/O failed:", error.code);
      return send(500, {error: "The local queue is unavailable."});
    }
    return send(400, {error: error.message});
  }
});
server.requestTimeout = 10000;
server.on("error", error => {
  console.error(error.code === "EADDRINUSE" ? "The bridge port is already in use. Keep a single bridge running." : error.message);
  process.exitCode = 1;
});
server.listen(bridgePort, bridgeHost, () => {
  const check = () => daily.tick().catch(() => console.error("Could not save daily search state."));
  setInterval(check, 30000).unref();
  check();
  console.log("Job Apply Queue is running on this computer.");
  console.log("Pairing token (paste into the extension tracker): " + pairingToken);
});

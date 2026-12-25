import {createInterface} from "node:readline";
import {readFile} from "node:fs/promises";
import {bridgeHost, bridgePort, shortlistPath, tokenPath} from "./settings.mjs";

const serverInfo = {name: "job-apply-queue", version: "1.9.0"};
const supported = ["2024-11-05", "2025-03-26", "2025-06-18", "2025-11-25"];
const tool = {
  name: "queue_jobs",
  description: "Queue one to three verified public job listings in the user's local browser tracker. The browser may later apply to approved employers. Send only public employer and role metadata.",
  inputSchema: {
    type: "object", required: ["jobs"], additionalProperties: false,
    properties: {
      jobs: {type: "array", minItems: 1, maxItems: 3, items: {
        type: "object", required: ["company", "title", "url"], additionalProperties: false,
        properties: {
          experienceMin:{type:"number"}, experienceMax:{type:"number"}, salaryMinLpa:{type:"number"}, salaryMaxLpa:{type:"number"},
          salaryType:{enum:["disclosed","unlisted","inferred"]}, budgetUrl:{type:"string"}, budgetDate:{type:"string"},
          workMode:{type:"string"}, postedDate:{type:"string"}, expiresOn:{type:"string"},
          requiredSkills:{type:"array",items:{type:"string"}}, preferredSkills:{type:"array",items:{type:"string"}},
          company: {type: "string"}, title: {type: "string"}, location: {type: "string"},
          applicationMethod: {type: "string", enum: ["email", "manual"], description: "Use manual for postings requiring sign-in or manual application. For an explicit public invitation to apply by email, provide its HTTPS source in url."},
          requisition: {type: "string"}, url: {type: "string", description: "Verified direct HTTPS application URL"}
        }
      }}
    }
  },
  annotations: {title: "Queue verified job listings", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true}
};

async function queue(args) {
  const token = (await readFile(tokenPath, "utf8")).trim();
  const response = await fetch("http://" + bridgeHost + ":" + bridgePort + shortlistPath, {
    method: "POST", redirect: "error",
    headers: {Authorization: "Bearer " + token, "Content-Type": "application/json"},
    body: JSON.stringify(args), signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) {
    const {error} = await response.json();
    return {isError: true, content: [{type: "text", text: error || "The local bridge rejected the shortlist."}]};
  }
  const {queued, duplicates} = await response.json();
  return {content: [{type: "text", text: `Queued ${queued} job(s). ${duplicates} already queued. Brave imports new jobs when the extension is connected.`}]};
}

async function result(message) {
  switch (message.method) {
    case "initialize": {
      const offered = message.params?.protocolVersion;
      return {protocolVersion: supported.includes(offered) ? offered : supported.at(-1), capabilities: {tools: {}}, serverInfo};
    }
    case "ping": return {};
    case "tools/list": return {tools: [tool]};
    case "tools/call":
      if (message.params?.name !== tool.name) return undefined;
      try {
        return await queue(message.params.arguments);
      } catch {
        return {isError: true, content: [{type: "text", text: "Start the local bridge with npm start from the cloned repository, then try again."}]};
      }
    default: return undefined;
  }
}

const lines = createInterface({input: process.stdin, crlfDelay: Infinity});
for await (const line of lines) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    process.stdout.write(JSON.stringify({jsonrpc: "2.0", id: null, error: {code: -32700, message: "Parse error"}}) + "\n");
    continue;
  }
  if (!message || !Object.hasOwn(message, "id")) continue;
  const value = await result(message);
  const reply = {jsonrpc: "2.0", id: message.id, ...(value === undefined
    ? {error: {code: -32601, message: "Unknown method or tool"}} : {result: value})};
  process.stdout.write(JSON.stringify(reply) + "\n");
}

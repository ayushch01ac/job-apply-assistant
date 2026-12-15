import {fileURLToPath} from "node:url";

console.log(JSON.stringify({
  mcpServers: {
    "job-apply-queue": {
      command: process.execPath,
      args: [fileURLToPath(new URL("../plugins/job-apply-queue/server.mjs", import.meta.url))]
    }
  }
}, null, 2));

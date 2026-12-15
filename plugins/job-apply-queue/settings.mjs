import {homedir} from "node:os";
import {join} from "node:path";

export const bridgeHost = "127.0.0.1";
export const bridgePort = Number(process.env.JOB_APPLY_BRIDGE_PORT || 43117);
export const shortlistPath = "/v1/shortlist";
export const dataDir = process.env.JOB_APPLY_DATA_DIR || join(homedir(), ".job-apply-assistant");
export const tokenPath = join(dataDir, "pairing-token");

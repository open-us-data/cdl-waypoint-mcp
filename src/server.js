// Builds the CDL Waypoint MCP server. Transport is chosen in bin/.

import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { CdlApi, API_BASE } from "./cdl/api.js";
import { registerTools } from "./cdl/tools.js";
import { registerResources } from "./cdl/resources.js";
import { NOT_AFFILIATED } from "./cdl/format.js";

export const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

const INSTRUCTIONS = [
  "Read-only data from CDL Waypoint (https://cdldotguide.com): state DOT medical card rules, state CDL fees,",
  "clinics for the DOT physical, public CDL training locations, and calculators for the medical card expiry and hours of service.",
  "Start with list_states if the state is unclear. Quote the Source line of each answer when you pass facts on.",
  "Clinic listings do not confirm DOT certification; rules answers are not legal advice.",
  NOT_AFFILIATED,
].join(" ");

/**
 * @param {{ api?: CdlApi, fetch?: typeof fetch, baseUrl?: string, ttlMs?: number }} [opts]
 */
export function createServer(opts = {}) {
  const api =
    opts.api ??
    CdlApi.create({ version: VERSION, baseUrl: opts.baseUrl ?? API_BASE, fetch: opts.fetch, ttlMs: opts.ttlMs });
  const server = new McpServer({ name: "cdl-waypoint-mcp", version: VERSION }, { instructions: INSTRUCTIONS });
  registerTools(server, api);
  registerResources(server, api);
  return server;
}

export { CdlApi };

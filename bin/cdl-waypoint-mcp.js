#!/usr/bin/env node
// stdio by default; --http [--port N] [--host H] for Streamable HTTP.

import { parseArgs } from "node:util";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer, CdlApi, VERSION } from "../src/server.js";
import { API_BASE } from "../src/cdl/api.js";
import { serveHttp } from "../src/lib/http-transport.js";

const { values } = parseArgs({
  options: {
    http: { type: "boolean", default: false },
    port: { type: "string" },
    host: { type: "string" },
    version: { type: "boolean", default: false },
    help: { type: "boolean", default: false },
  },
});

if (values.help) {
  process.stdout.write(
    `cdl-waypoint-mcp ${VERSION}\n\n` +
      "  (no flags)        run over stdio (for Claude Desktop, Cursor, VS Code)\n" +
      "  --http            run over Streamable HTTP at /mcp\n" +
      "  --port N          HTTP port (default 3000 or $PORT)\n" +
      "  --host H          HTTP host (default 127.0.0.1)\n" +
      "  --version         print the version\n\n" +
      "Environment: CDL_WAYPOINT_API_BASE, CDL_WAYPOINT_CACHE_TTL_SECONDS\n",
  );
  process.exit(0);
}
if (values.version) {
  process.stdout.write(VERSION + "\n");
  process.exit(0);
}

const ttl = Number(process.env.CDL_WAYPOINT_CACHE_TTL_SECONDS);
// one API object for the process, so the cache is shared across HTTP requests
const api = CdlApi.create({
  version: VERSION,
  baseUrl: process.env.CDL_WAYPOINT_API_BASE || API_BASE,
  ttlMs: Number.isFinite(ttl) && ttl >= 0 ? ttl * 1000 : undefined,
});
const log = (m) => process.stderr.write(`[cdl-waypoint-mcp] ${m}\n`);

if (values.http) {
  const port = Number(values.port ?? process.env.PORT ?? 3000);
  await serveHttp(() => createServer({ api }), { host: values.host ?? "127.0.0.1", port, log });
} else {
  const server = createServer({ api });
  await server.connect(new StdioServerTransport());
}

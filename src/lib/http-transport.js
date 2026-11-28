// Serve any McpServer factory over Streamable HTTP (stateless: a fresh server
// per request). Generic: give it a function that returns a connected-ready McpServer.

import { createServer } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";

const MAX_BODY = 1024 * 1024;

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch (e) {
        reject(e);
      }
    });
    req.on("error", reject);
  });
}

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

/**
 * @param {() => import("@modelcontextprotocol/sdk/server/mcp.js").McpServer} makeServer
 * @param {{ host?: string, port?: number, path?: string, log?: (msg: string) => void }} [opts]
 * @returns {Promise<import("node:http").Server>}
 */
export function serveHttp(makeServer, opts = {}) {
  const host = opts.host ?? "127.0.0.1";
  const port = opts.port ?? 3000;
  const path = opts.path ?? "/mcp";
  const log = opts.log ?? (() => {});

  const http = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    if (url.pathname === "/healthz") return send(res, 200, { ok: true });
    if (url.pathname !== path) return send(res, 404, { error: "not found" });
    if (req.method !== "POST") {
      // stateless server: no SSE stream to resume, no session to delete
      res.setHeader("Allow", "POST");
      return send(res, 405, { jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null });
    }
    let body;
    try {
      body = await readJson(req);
    } catch {
      return send(res, 400, { jsonrpc: "2.0", error: { code: -32700, message: "Parse error" }, id: null });
    }
    const server = makeServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close", () => {
      transport.close().catch(() => {});
      server.close().catch(() => {});
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (err) {
      log(`request failed: ${err?.message ?? err}`);
      if (!res.headersSent) {
        send(res, 500, { jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null });
      }
    }
  });

  return new Promise((resolve) => {
    http.listen(port, host, () => {
      log(`listening on http://${host}:${port}${path}`);
      resolve(http);
    });
  });
}

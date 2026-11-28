import { test } from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { serveHttp } from "../src/lib/http-transport.js";
import { createServer, CdlApi, VERSION } from "../src/server.js";
import { fixtureFetch } from "./support/harness.js";

test("streamable HTTP: list tools and call one, cache shared across requests", async () => {
  const f = fixtureFetch();
  const api = CdlApi.create({ version: VERSION, fetch: f });
  const http = await serveHttp(() => createServer({ api }), { port: 0 });
  const { port } = http.address();
  try {
    const health = await fetch(`http://127.0.0.1:${port}/healthz`);
    assert.equal(health.status, 200);
    assert.equal((await fetch(`http://127.0.0.1:${port}/mcp`)).status, 405);

    const client = new Client({ name: "http-test", version: "0.0.0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
    const { tools } = await client.listTools();
    assert.ok(tools.some((t) => t.name === "find_cdl_schools"));
    const a = await client.callTool({ name: "list_states", arguments: {} });
    assert.match(a.content[0].text, /states and DC\./);
    const before = f.calls.length;
    await client.callTool({ name: "list_states", arguments: {} });
    assert.equal(f.calls.length, before, "second call is served from the cache");
    await client.close();
  } finally {
    await new Promise((r) => http.close(r));
  }
});

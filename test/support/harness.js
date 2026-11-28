// Generic test helpers: a fetch that serves recorded files, and an in-memory MCP client.

import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

export const FIXTURES = fileURLToPath(new URL("../fixtures/", import.meta.url));

/**
 * fetch() that answers from test/fixtures/<url path>; anything else is a 404.
 * `calls` records every URL and the headers sent.
 */
export function fixtureFetch(root = FIXTURES) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url: String(url), headers: init.headers ?? {} });
    const path = new URL(url).pathname.replace(/^\//, "");
    try {
      const body = await readFile(join(root, path), "utf8");
      return new Response(body, { status: 200, headers: { "Content-Type": "application/json" } });
    } catch {
      return new Response("not found", { status: 404 });
    }
  };
  fn.calls = calls;
  return fn;
}

/** Connect an MCP client to a server over an in-memory pair. */
export async function connect(server) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}

/** Call a tool and return { text, isError }. */
export async function call(client, name, args = {}) {
  const r = await client.callTool({ name, arguments: args });
  return { text: r.content.map((c) => c.text ?? "").join("\n"), isError: r.isError === true };
}

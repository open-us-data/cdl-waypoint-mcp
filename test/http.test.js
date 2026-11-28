import { test } from "node:test";
import assert from "node:assert/strict";
import { JsonClient, NotFoundError, UpstreamError } from "../src/lib/http.js";
import { fixtureFetch } from "./support/harness.js";

const base = "https://cdldotguide.com/api/v1/";

test("sends the User-Agent and caches within the TTL", async () => {
  const f = fixtureFetch();
  let t = 0;
  const c = new JsonClient({ baseUrl: base, userAgent: "cdl-waypoint-mcp/9.9.9 (+https://cdldotguide.com/developers/)", fetch: f, ttlMs: 1000, now: () => t });
  const a = await c.get("index.json");
  const b = await c.get("/index.json");
  assert.equal(a, b);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].headers["User-Agent"], "cdl-waypoint-mcp/9.9.9 (+https://cdldotguide.com/developers/)");
  t = 1001;
  await c.get("index.json");
  assert.equal(f.calls.length, 2);
});

test("concurrent gets share one request", async () => {
  const f = fixtureFetch();
  const c = new JsonClient({ baseUrl: base, userAgent: "x", fetch: f });
  await Promise.all([c.get("states.json"), c.get("states.json"), c.get("states.json")]);
  assert.equal(f.calls.length, 1);
});

test("404 is NotFoundError, other failures are UpstreamError", async () => {
  const c = new JsonClient({ baseUrl: base, userAgent: "x", fetch: fixtureFetch() });
  await assert.rejects(c.get("states/zz.json"), NotFoundError);
  const broken = new JsonClient({
    baseUrl: base,
    userAgent: "x",
    fetch: async () => new Response("oops", { status: 503 }),
  });
  await assert.rejects(broken.get("index.json"), UpstreamError);
  const offline = new JsonClient({
    baseUrl: base,
    userAgent: "x",
    fetch: async () => {
      throw new TypeError("fetch failed");
    },
  });
  await assert.rejects(offline.get("index.json"), UpstreamError);
});

test("cache keeps at most maxEntries files", async () => {
  const f = fixtureFetch();
  const c = new JsonClient({ baseUrl: base, userAgent: "x", fetch: f, maxEntries: 2 });
  await c.get("index.json");
  await c.get("states.json");
  await c.get("tools.json");
  assert.equal(c.cache.size, 2);
  await c.get("index.json"); // was dropped, fetched again
  assert.equal(f.calls.length, 4);
});

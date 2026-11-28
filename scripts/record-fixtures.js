#!/usr/bin/env node
// Re-record the test fixtures from the live API (12 small files, one per second).
// Usage: node scripts/record-fixtures.js
// After recording, run `npm test`: the tests read expected counts from the fixtures,
// so they keep passing when the data changes.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { API_BASE, userAgent } from "../src/cdl/api.js";
import { VERSION } from "../src/server.js";

const FILES = [
  "index.json",
  "states.json",
  "tools.json",
  "openapi.json",
  // small states: VT and DC (rules, fees, schools), WY (has a clinic-network location)
  "states/vt.json",
  "states/vt/clinics.json",
  "states/vt/schools.json",
  "states/dc.json",
  "states/dc/clinics.json",
  "states/dc/schools.json",
  "states/wy.json",
  "states/wy/clinics.json",
];

const root = fileURLToPath(new URL("../test/fixtures/api/v1/", import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (const path of FILES) {
  const url = new URL(path, API_BASE).toString();
  const res = await fetch(url, { headers: { "User-Agent": userAgent(VERSION), Accept: "application/json" } });
  if (!res.ok) {
    console.error(`${url}: HTTP ${res.status}`);
    process.exit(1);
  }
  const body = JSON.stringify(await res.json(), null, 4) + "\n";
  const out = join(root, path);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, body);
  console.log(`${path}  ${body.length} bytes`);
  await sleep(1000);
}

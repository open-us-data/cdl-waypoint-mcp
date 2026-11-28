// Live smoke test against https://cdldotguide.com/api/v1/. Off by default.
// Run: CDL_WAYPOINT_LIVE=1 node --test test/live.test.js   (about 5 requests)

import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "../src/server.js";
import { connect, call } from "./support/harness.js";

const live = process.env.CDL_WAYPOINT_LIVE === "1";

test("live API answers through the server", { skip: !live && "set CDL_WAYPOINT_LIVE=1 to run" }, async () => {
  const client = await connect(createServer());
  const states = await call(client, "list_states");
  assert.equal(states.isError, false, states.text);
  assert.match(states.text, /^\d+ states and DC\./);
  const rules = await call(client, "get_state_medical_card_rules", { state: "VT" });
  assert.equal(rules.isError, false, rules.text);
  assert.match(rules.text, /Source: CDL Waypoint \(cdldotguide\.com\), data as of \d{4}-\d{2}-\d{2}/);
  const schools = await call(client, "find_cdl_schools", { state: "VT", limit: 3 });
  assert.equal(schools.isError, false, schools.text);
});

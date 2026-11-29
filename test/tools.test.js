import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer, VERSION } from "../src/server.js";
import { fixtureFetch, connect, call, FIXTURES } from "./support/harness.js";

const fx = (p) => JSON.parse(readFileSync(FIXTURES + "api/v1/" + p, "utf8"));
const SOURCE_RE = /Source: CDL Waypoint \(cdldotguide\.com\), data as of \d{4}-\d{2}-\d{2}; official sources?: https?:\/\//;

let client;
let fetchFn;
before(async () => {
  fetchFn = fixtureFetch();
  client = await connect(createServer({ fetch: fetchFn }));
});

test("lists the expected tools and resources", async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    "find_cdl_schools",
    "find_dot_physical_clinics",
    "get_state_cdl_costs",
    "get_state_medical_card_rules",
    "hours_of_service_check",
    "list_states",
    "medical_card_expiration",
  ]);
  for (const t of tools) {
    assert.equal(t.inputSchema.type, "object");
    assert.equal(t.annotations.readOnlyHint, true);
  }
  const { resources } = await client.listResources();
  assert.deepEqual(resources.map((r) => r.uri).sort(), [
    "cdl-waypoint://data-dates.json",
    "cdl-waypoint://openapi.json",
    "cdl-waypoint://terms.json",
  ]);
});

test("every request carries the polite User-Agent", async () => {
  await call(client, "list_states");
  assert.ok(fetchFn.calls.length > 0);
  for (const c of fetchFn.calls) {
    assert.equal(c.headers["User-Agent"], `cdl-waypoint-mcp/${VERSION} (+https://cdldotguide.com/developers/)`);
    assert.ok(c.url.startsWith("https://cdldotguide.com/api/v1/"));
  }
});

test("list_states: one line per state, counts from the data", async () => {
  const states = fx("states.json");
  const { text, isError } = await call(client, "list_states");
  assert.equal(isError, false);
  assert.ok(text.startsWith(`${states.states.length - 1} states and DC.`));
  const vt = states.states.find((s) => s.code === "VT");
  assert.match(text, new RegExp(`VT  Vermont: ${vt.counts.clinics} clinics, ${vt.counts.cdl_training_locations} CDL training`));
  assert.match(text, SOURCE_RE);
  assert.ok(text.includes(`data as of ${states.meta.data_as_of}`));
});

test("get_state_medical_card_rules: facts with sources, not-legal-advice note", async () => {
  const dc = fx("states/dc.json");
  for (const input of ["dc", "DC", "District of Columbia", "Washington DC"]) {
    const { text, isError } = await call(client, "get_state_medical_card_rules", { state: input });
    assert.equal(isError, false, input);
    assert.ok(text.includes(dc.medical_card_rules.agency));
    for (const f of dc.medical_card_rules.facts) assert.ok(text.includes(f.text), f.id);
    assert.match(text, /Not legal advice/);
    assert.match(text, SOURCE_RE);
    assert.ok(text.includes(dc.medical_card_rules.facts[0].source.url));
  }
});

test("unknown state is a readable error", async () => {
  const { text, isError } = await call(client, "get_state_medical_card_rules", { state: "Atlantis" });
  assert.equal(isError, true);
  assert.match(text, /Unknown state/);
});

test("get_state_cdl_costs: same sum as the site's estimator", async () => {
  const dc = fx("states/dc.json");
  const nat = fx("tools.json").national_figures;
  const s = dc.fees.summary;
  const school = dc.cost_estimate_inputs.school_median_usd ?? nat.school_class_a_median_usd;
  const base = s.clp.usd + s.cdl_initial.usd + s.knowledge_test.usd + s.skills_test.usd + school + nat.dot_physical_median_usd;
  let { text } = await call(client, "get_state_cdl_costs", { state: "dc" });
  assert.ok(text.includes(`about $${Math.round(base).toLocaleString("en-US")}`), text);
  assert.match(text, /national median/);
  ({ text } = await call(client, "get_state_cdl_costs", { state: "dc", hazmat: true, school_price_usd: 3000 }));
  const withOwn = base - school + 3000 + nat.tsa_hazmat_fee_usd;
  assert.ok(text.includes(`about $${Math.round(withOwn).toLocaleString("en-US")}`), text);
  assert.match(text, /CDL school \(your price\): \$3,000/);
  assert.match(text, /TSA hazmat threat assessment: \$88\.25/);
  assert.ok(text.includes("https://dmv.dc.gov/"));
  assert.match(text, SOURCE_RE);
});

test("get_state_cdl_costs: state median and unpublished fees", async () => {
  const vt = fx("states/vt.json");
  const { text } = await call(client, "get_state_cdl_costs", { state: "Vermont" });
  if (vt.cost_estimate_inputs?.school_median_usd) assert.match(text, /median in Vermont/);
  const missing = ["clp", "cdl_initial", "knowledge_test", "skills_test"].filter((k) => vt.fees.summary[k] == null);
  if (missing.length) assert.match(text, /does not publish online/);
  assert.match(text, SOURCE_RE);
});

test("find_dot_physical_clinics: state, city, filters, registry warning", async () => {
  const vt = fx("states/vt/clinics.json");
  let { text } = await call(client, "find_dot_physical_clinics", { state: "vt", limit: 100 });
  assert.ok(text.includes(`${vt.count} clinics listed in ${vt.cities.length} cities`));
  assert.equal(text.split("\n").filter((l) => l.startsWith("- ")).length, vt.count);
  assert.ok(text.includes("https://nationalregistry.fmcsa.dot.gov/search-medical-examiners"));
  assert.match(text, SOURCE_RE);

  const barre = vt.cities.find((c) => c.slug === "barre");
  ({ text } = await call(client, "find_dot_physical_clinics", { state: "vt", city: "barre" }));
  assert.ok(text.startsWith(`Barre, Vermont: ${barre.count} clinics`));
  for (const c of barre.clinics) assert.ok(text.includes(c.name));

  ({ text } = await call(client, "find_dot_physical_clinics", { state: "vt", clinic_type: "occupational_medicine", limit: 100 }));
  const occ = vt.cities.flatMap((c) => c.clinics).filter((c) => c.types.some((t) => /occupational/i.test(t)));
  assert.ok(text.includes(`${occ.length} match clinic_type=occupational_medicine`));

  ({ text } = await call(client, "find_dot_physical_clinics", { state: "vt", limit: 3 }));
  assert.match(text, /more; raise limit or pass city/);
});

test("find_dot_physical_clinics: network location with its statement", async () => {
  const { text } = await call(client, "find_dot_physical_clinics", {
    state: "WY",
    city: "Cheyenne",
    clinic_type: "network_dot_physicals",
  });
  assert.match(text, /network: NextCare/);
  assert.match(text, /network says it offers DOT physicals \(checked \d{4}-\d{2}-\d{2}\)/);
  assert.ok(text.includes("https://nextcare.com/occupational-health/dot-physicals/"));
});

test("find_dot_physical_clinics: unknown city suggests names", async () => {
  const { text, isError } = await call(client, "find_dot_physical_clinics", { state: "vt", city: "Barr" });
  assert.equal(isError, true);
  assert.match(text, /Closest names: Barre/);
});

test("find_cdl_schools: fixed sites, traveling trainers, filters", async () => {
  const vt = fx("states/vt/schools.json");
  let { text } = await call(client, "find_cdl_schools", { state: "vt", limit: 100 });
  assert.ok(text.includes(`${vt.count} public CDL training locations`));
  assert.ok(text.includes(`Traveling trainers registered in Vermont (${vt.traveling.length})`));
  assert.ok(text.includes(`${vt.private_enrollment_only_not_listed} more providers`));
  assert.ok(text.includes("https://tpr.fmcsa.dot.gov/Search"));
  assert.match(text, SOURCE_RE);

  ({ text } = await call(client, "find_cdl_schools", { state: "vt", priced_only: true, include_traveling: false }));
  const priced = vt.cities.flatMap((c) => c.schools).filter((s) => s.published_price);
  assert.ok(text.includes(`${priced.length} match priced_only`));
  assert.match(text, /published price \$7,500 for Class A/);
  assert.ok(!text.includes("Traveling trainers"));

  ({ text } = await call(client, "find_cdl_schools", { state: "vt", city: "Barre", training_class: "A" }));
  assert.match(text, /RPR Driving School/);
  assert.match(text, /registered training: Class A \(theory, range, road\)/);
});

test("medical_card_expiration tool", async () => {
  const { text, isError } = await call(client, "medical_card_expiration", {
    exam_date: "2025-08-31",
    certificate_months: 6,
    today: "2026-01-01",
  });
  assert.equal(isError, false);
  assert.match(text, /Estimated expiry: February 28, 2026 \(2026-02-28\)\./);
  assert.match(text, /58 days left\. Book your next exam by about January 29, 2026/);
  assert.match(text, /49 CFR 391\.45/);
  assert.match(text, /Not legal advice/);
  assert.match(text, SOURCE_RE);
  const bad = await call(client, "medical_card_expiration", { exam_date: "2025-02-30" });
  assert.equal(bad.isError, true);
});

test("hours_of_service_check tool", async () => {
  const { text } = await call(client, "hours_of_service_check", {
    on_duty_start: "06:00",
    current_time: "13:30",
    hours_driven: 5,
    driving_hours_since_break: 5,
    cycle_hours_used: 40,
  });
  assert.match(text, /^6 h 00 min of driving left, set by the 11-hour driving limit\./);
  assert.match(text, /window closes at 8:00 PM/);
  assert.match(text, /49 CFR 395\.3/);
  assert.match(text, SOURCE_RE);
  const bad = await call(client, "hours_of_service_check", { on_duty_start: "06:15", current_time: "13:30" });
  assert.equal(bad.isError, true);
});

test("resources: openapi, data dates, terms", async () => {
  const idx = fx("index.json");
  const oa = await client.readResource({ uri: "cdl-waypoint://openapi.json" });
  assert.equal(JSON.parse(oa.contents[0].text).openapi, fx("openapi.json").openapi);
  const dd = JSON.parse((await client.readResource({ uri: "cdl-waypoint://data-dates.json" })).contents[0].text);
  assert.equal(dd.data_as_of, idx.meta.data_as_of);
  assert.equal(dd.sources.length, idx.sources.length);
  assert.deepEqual(dd.counts, idx.counts);
  const terms = JSON.parse((await client.readResource({ uri: "cdl-waypoint://terms.json" })).contents[0].text);
  assert.equal(terms.attribution, idx.meta.terms.attribution);
});

test("a free fee reads No fee and is not missing; a missing count never prints a number", async () => {
  // the API marks a step the state publishes as free with no_fee: true and usd 0 (e.g. the Wisconsin knowledge test)
  const base = fixtureFetch();
  const patched = async (url, init) => {
    const path = new URL(url).pathname;
    const res = await base(url, init);
    if (path.endsWith("/states/dc.json")) {
      const st = await res.json();
      const free = { label: "Knowledge test", usd: 0, no_fee: true, as_published: "Knowledge test", note: "" };
      st.fees.summary.knowledge_test = free;
      st.fees.items = [...(st.fees.items ?? []), { item: "knowledge_test", label: "Knowledge test", usd: 0, no_fee: true, note: "", source: { title: "t", url: "https://dmv.dc.gov/" } }];
      return new Response(JSON.stringify(st), { status: 200 });
    }
    if (path.endsWith("/states.json")) {
      const list = await res.json();
      delete list.states[0].counts.clinics;
      return new Response(JSON.stringify(list), { status: 200 });
    }
    return res;
  };
  const c = await connect(createServer({ fetch: patched }));
  let { text } = await call(c, "get_state_cdl_costs", { state: "dc" });
  assert.match(text, /- Knowledge test: No fee/);
  assert.doesNotMatch(text, /\$0(?![\d.,])/);
  assert.doesNotMatch(text, /does not publish online:[^\n]*knowledge test/);
  ({ text } = await call(c, "list_states"));
  const first = fx("states.json").states[0];
  assert.ok(text.includes(`${first.code}  ${first.name}: no clinics listed, `), text);
});

// MCP tools backed by the CDL Waypoint data API.

import { z } from "zod";
import { UnknownStateError, NATIONAL_REGISTRY, TRAINING_REGISTRY } from "./api.js";
import {
  medicalCardExpiration,
  hoursOfService,
  cdlCostEstimate,
  CERTIFICATE_MONTHS,
  HALF_HOURS,
  EXAM_DATE_MIN,
  EXAM_DATE_MAX,
} from "./calc.js";
import { NOT_LEGAL_ADVICE, sourceLine, latestDate, addressText, plural } from "./format.js";
import { fold, usd, suggest, unique, textResult, errorResult } from "../lib/text.js";
import { NotFoundError, UpstreamError } from "../lib/http.js";

/** Text for a fee the state publishes as free (the API marks it no_fee); never "$0". */
const NO_FEE = "No fee";

/** "$25", or "No fee" when the API marks the fee as free. */
function feeText(fee) {
  return fee.no_fee ? NO_FEE : usd(fee.usd);
}

/** "1,234 clinics"; "no clinics listed" when the count is missing or zero (never "0"). */
function countPhrase(counts, key, noun) {
  const n = counts?.[key];
  return n ? `${n.toLocaleString("en-US")} ${noun}` : `no ${noun} listed`;
}

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const PURE = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };

const ECFR_391_45 = "https://www.ecfr.gov/current/title-49/section-391.45";
const ECFR_395_3 = "https://www.ecfr.gov/current/title-49/section-395.3";

const stateArg = z
  .string()
  .min(2)
  .max(40)
  .describe("Two-letter state code (TX, DC) or state name (Texas, New York).");
const cityArg = z.string().min(1).max(80).optional().describe("City name, e.g. Cheyenne. Leave out for the whole state.");
const limitArg = z.number().int().min(1).max(100).default(20).describe("Most results to return (1-100).");

function headerLine(states) {
  const dc = states.some((s) => s.code === "DC");
  return dc ? `${states.length - 1} states and DC.` : `${states.length} states.`;
}

/** Run a handler and turn known failures into readable tool errors. */
function guarded(fn) {
  return async (args) => {
    try {
      return await fn(args);
    } catch (e) {
      if (e instanceof UnknownStateError) return errorResult(e.message);
      if (e instanceof NotFoundError || e instanceof UpstreamError) {
        return errorResult(`The CDL Waypoint API could not be read right now (${e.message}). Try again later.`);
      }
      throw e;
    }
  };
}

function findCity(cities, query) {
  const q = fold(query);
  return cities.find((c) => fold(c.name) === q || fold(c.slug) === q) ?? null;
}

function cityMiss(kind, stateName, cities, query) {
  const near = suggest(cities, query, (c) => c.name, 6);
  const top = [...cities].sort((a, b) => b.count - a.count).slice(0, 10);
  const list = (near.length ? near : top).map((c) => `${c.name} (${c.count})`).join(", ");
  return `No ${kind} listed for "${query}" in ${stateName}. ${near.length ? "Closest names" : "Cities with the most listings"}: ${list}.`;
}

function trainingText(training) {
  return Object.values(training ?? {})
    .filter((t) => t.registered)
    .map((t) => `${t.label}${t.parts?.length ? ` (${t.parts.join(", ")})` : ""}`)
    .join("; ");
}

function schoolLine(s) {
  const parts = [s.name];
  if (s.provider && fold(s.provider) !== fold(s.name)) parts[0] += ` (${s.provider})`;
  const addr = s.location_type === "traveling" ? "traveling trainer, no fixed site" : addressText(s.address);
  if (addr) parts.push(addr);
  if (s.phone) parts.push(s.phone);
  const tr = trainingText(s.training);
  if (tr) parts.push(`registered training: ${tr}`);
  if (s.published_price?.usd != null) {
    parts.push(
      `published price ${usd(s.published_price.usd)}${s.published_price.program ? ` for ${s.published_price.program}` : ""}` +
        (s.published_price.read_on ? ` (read ${s.published_price.read_on})` : ""),
    );
  }
  if (s.website) parts.push(s.website);
  parts.push(s.page);
  return `- ${parts.join(" | ")}`;
}

function clinicLine(c) {
  const parts = [c.name];
  const addr = addressText(c.address);
  if (addr) parts.push(addr);
  if (c.phone) parts.push(c.phone);
  if (c.types?.length) parts.push(c.types.join(", "));
  if (c.source === "networks") {
    if (c.network) parts.push(`network: ${c.network}`);
    if (c.dot_physicals_offered_per_network) {
      parts.push(
        `network says it offers DOT physicals${c.checked ? ` (checked ${c.checked})` : ""}` +
          (c.network_statement?.url ? `: ${c.network_statement.url}` : ""),
      );
    }
    if (c.hours) parts.push(`hours: ${c.hours}`);
    if (c.open === false) parts.push(`status: ${c.status_note || "not open"}`);
    if (c.location_page) parts.push(c.location_page);
  }
  if (c.note) parts.push(c.note);
  if (c.npi) parts.push(`NPI ${c.npi}`);
  return `- ${parts.join(" | ")}`;
}

function matchesClinicType(c, type) {
  if (!type) return true;
  if (type === "occupational_medicine") return (c.types ?? []).some((t) => /occupational/i.test(t));
  if (type === "network_dot_physicals") return c.source === "networks" && c.dot_physicals_offered_per_network === true;
  return true;
}

function matchesTraining(s, cls) {
  if (!cls) return true;
  return s.training?.[cls.toLowerCase()]?.registered === true;
}

/**
 * @param {import("@modelcontextprotocol/sdk/server/mcp.js").McpServer} server
 * @param {import("./api.js").CdlApi} api
 */
export function registerTools(server, api) {
  // ---------------------------------------------------------------- list_states
  server.registerTool(
    "list_states",
    {
      title: "List states",
      description:
        "Every state and DC covered by CDL Waypoint, with the number of DOT physical clinics and public CDL training locations in each.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    guarded(async () => {
      const [list, nppes, tpr] = await Promise.all([api.states(), api.source("nppes"), api.source("tpr")]);
      const lines = list.states.map(
        (s) =>
          `${s.code}  ${s.name}: ${countPhrase(s.counts, "clinics", "clinics")}, ${countPhrase(s.counts, "cdl_training_locations", "CDL training locations")} - ${s.pages.hub}`,
      );
      return textResult(
        [
          headerLine(list.states),
          ...lines,
          "",
          sourceLine(list.meta?.data_as_of, [nppes?.url, tpr?.url]),
        ].join("\n"),
      );
    }),
  );

  // ------------------------------------------------- get_state_medical_card_rules
  server.registerTool(
    "get_state_medical_card_rules",
    {
      title: "State DOT medical card rules",
      description:
        "How a state handles the DOT medical examiner's certificate for CDL holders: how results reach the state, deadlines, self-certification, expiry and whom to contact. Each fact links its official page.",
      inputSchema: { state: stateArg },
      annotations: READ_ONLY,
    },
    guarded(async ({ state }) => {
      const st = await api.state(state);
      const rules = st.medical_card_rules;
      if (!rules?.facts?.length) {
        return textResult(
          [
            `${st.name}: no checked medical card rules yet. Federal rules: ${st.federal_rules_page}`,
            `State agency: ${st.motor_vehicle_agency?.url ?? "n/a"}`,
            "",
            NOT_LEGAL_ADVICE,
            sourceLine(st.meta?.data_as_of, st.motor_vehicle_agency?.url),
          ].join("\n"),
        );
      }
      const byTopic = new Map();
      for (const f of rules.facts) {
        if (!byTopic.has(f.topic)) byTopic.set(f.topic, []);
        byTopic.get(f.topic).push(f);
      }
      const out = [
        `${st.name}: DOT medical card rules`,
        `Agency: ${rules.agency}. Checked ${rules.checked}. Page: ${rules.page}`,
      ];
      for (const [topic, facts] of byTopic) {
        out.push("", `[${topic}]`);
        for (const f of facts) {
          out.push(`- ${f.text} (${f.source?.title ?? "source"}: ${f.source?.url ?? "n/a"}; checked ${f.checked ?? rules.checked})`);
        }
      }
      out.push("", `Federal rules for every state: ${st.federal_rules_page}`, "", NOT_LEGAL_ADVICE);
      out.push(
        sourceLine(
          latestDate(rules.checked, rules.facts.map((f) => f.checked)),
          rules.facts.map((f) => f.source?.url),
        ),
      );
      return textResult(out.join("\n"));
    }),
  );

  // ---------------------------------------------------------- get_state_cdl_costs
  server.registerTool(
    "get_state_cdl_costs",
    {
      title: "State CDL fees and first Class A cost",
      description:
        "A state's published CDL fees (learner's permit, license, tests, endorsements, renewal) with their official pages, published Class A school prices, and an estimate of what a first Class A CDL costs, summed the same way as the site's cost estimator.",
      inputSchema: {
        state: stateArg,
        school_price_usd: z
          .number()
          .min(0)
          .optional()
          .describe("Price of your CDL school in dollars; leave out to use the state's (or the national) median."),
        hazmat: z.boolean().default(false).describe("Add the TSA security threat assessment fee for the hazmat endorsement."),
      },
      annotations: READ_ONLY,
    },
    guarded(async ({ state, school_price_usd, hazmat }) => {
      const [st, tools] = await Promise.all([api.state(state), api.tools()]);
      const fees = st.fees ?? {};
      const out = [`${st.name}: CDL costs`];
      if (fees.published_online === false) out.push(`${st.name} does not publish its CDL fees online.`);
      const summary = Object.values(fees.summary ?? {}).filter(Boolean);
      if (summary.length) {
        out.push("", "Fees (summary):");
        for (const f of summary) out.push(`- ${f.label}: ${feeText(f)}${f.note ? ` (${f.note})` : ""} - as published: "${f.as_published}"`);
      }
      if (fees.items?.length) {
        out.push("", "All published fee items:");
        const seen = new Set();
        for (const it of fees.items) {
          const key = `${it.label}|${it.usd}|${it.source?.url}`;
          if (seen.has(key)) continue; // the same fee can be filed under two items
          seen.add(key);
          out.push(`- ${it.label}: ${feeText(it)}${it.note ? ` (${it.note})` : ""} - ${it.source?.url ?? ""}`);
        }
      }
      const tu = st.class_a_tuition;
      if (tu?.median_usd) {
        out.push(
          "",
          `Class A school prices published in ${st.name}: median ${usd(tu.median_usd)}, lowest ${usd(tu.lowest_usd)}, highest ${usd(tu.highest_usd)} (${tu.prices_found} prices, checked ${tu.checked}).`,
        );
      } else {
        out.push("", `Too few published Class A school prices in ${st.name} for a state median.`);
      }
      const est = cdlCostEstimate(st, tools.national_figures, { school_price_usd, hazmat });
      out.push("", `Estimated first Class A CDL: about ${usd(est.total)}`);
      for (const r of est.rows) out.push(`- ${r.label}: ${r.noFee ? NO_FEE : usd(r.usd)}`);
      if (est.missing.length) out.push(`${st.name} does not publish online: ${est.missing.join(", ")}.`);
      out.push(
        `Estimate method: ${st.cost_estimate_inputs?.tool ?? "https://cdldotguide.com/tools/cdl-cost-estimator/"} ; national figures: ${tools.national_figures?.page ?? ""}`,
        "",
        "Fees change; confirm with the state agency before you pay.",
        sourceLine(
          latestDate(fees.checked, tu?.checked),
          (fees.items ?? []).map((i) => i.source?.url).concat(fees.items?.length ? [] : [st.motor_vehicle_agency?.url]),
        ),
      );
      return textResult(out.join("\n"));
    }),
  );

  // ----------------------------------------------------- find_dot_physical_clinics
  server.registerTool(
    "find_dot_physical_clinics",
    {
      title: "Find clinics for a DOT physical",
      description:
        "Occupational medicine and urgent care clinics, plus clinic-network locations whose network says it offers DOT physicals, in a state or city. A listing does not prove the clinic has a certified medical examiner: check the FMCSA National Registry.",
      inputSchema: {
        state: stateArg,
        city: cityArg,
        clinic_type: z
          .enum(["occupational_medicine", "network_dot_physicals"])
          .optional()
          .describe("Only occupational medicine clinics, or only network locations whose network says they offer DOT physicals."),
        limit: limitArg,
      },
      annotations: READ_ONLY,
    },
    guarded(async ({ state, city, clinic_type, limit }) => {
      const [st, file, nppes, networks] = await Promise.all([
        api.resolveState(state),
        api.clinics(state),
        api.source("nppes"),
        api.source("networks"),
      ]);
      const out = [];
      let pool;
      if (city) {
        const c = findCity(file.cities, city);
        if (!c) return errorResult(cityMiss("clinics", st.name, file.cities, city));
        pool = c.clinics;
        out.push(`${c.name}, ${st.name}: ${c.count} clinics listed. Page: ${c.page}`);
      } else {
        pool = file.cities.flatMap((c) => c.clinics);
        out.push(`${st.name}: ${file.count} clinics listed in ${plural(file.cities.length, "city", "cities")}. Page: ${st.pages.dot_physical}`);
      }
      const hits = pool.filter((c) => matchesClinicType(c, clinic_type));
      if (clinic_type) out.push(`${hits.length} match clinic_type=${clinic_type}.`);
      if (!city && hits.length > limit) {
        const top = [...file.cities].sort((a, b) => b.count - a.count).slice(0, 15);
        out.push(`Cities with the most clinics: ${top.map((c) => `${c.name} (${c.count})`).join(", ")}. Pass city to narrow down.`);
      }
      out.push("");
      for (const c of hits.slice(0, limit)) out.push(clinicLine(c));
      if (hits.length > limit) out.push(`... ${hits.length - limit} more; raise limit or pass city.`);
      if (!hits.length) out.push("No clinics match.");
      const usedNetworks = hits.some((c) => c.source === "networks");
      out.push(
        "",
        `Check the examiner before you book: only an examiner on the FMCSA National Registry can do a DOT physical (${file.national_registry ?? NATIONAL_REGISTRY}). Listings come from public data and can be out of date.`,
        sourceLine(latestDate(nppes?.as_of, usedNetworks ? networks?.as_of : null), [nppes?.url, file.national_registry ?? NATIONAL_REGISTRY]),
      );
      return textResult(out.join("\n"));
    }),
  );

  // ------------------------------------------------------------- find_cdl_schools
  server.registerTool(
    "find_cdl_schools",
    {
      title: "Find CDL schools",
      description:
        "Public CDL training locations from the FMCSA Training Provider Registry in a state or city, with the training each is registered for and the price where the school publishes one. Traveling trainers that come to the student are listed separately.",
      inputSchema: {
        state: stateArg,
        city: cityArg,
        training_class: z
          .enum(["A", "B", "P", "S", "H"])
          .optional()
          .describe("Only schools registered for Class A, Class B, passenger (P), school bus (S) or hazmat (H) training."),
        priced_only: z.boolean().default(false).describe("Only schools that publish a price."),
        include_traveling: z.boolean().default(true).describe("Also list traveling trainers registered in the state."),
        limit: limitArg,
      },
      annotations: READ_ONLY,
    },
    guarded(async ({ state, city, training_class, priced_only, include_traveling, limit }) => {
      const [st, file, tpr, prices] = await Promise.all([
        api.resolveState(state),
        api.schools(state),
        api.source("tpr"),
        api.source("school_prices"),
      ]);
      const keep = (s) => matchesTraining(s, training_class) && (!priced_only || s.published_price?.usd != null);
      const out = [];
      let pool;
      if (city) {
        const c = findCity(file.cities, city);
        if (!c) return errorResult(cityMiss("CDL training locations", st.name, file.cities, city));
        pool = c.schools;
        out.push(`${c.name}, ${st.name}: ${c.count} CDL training locations. Page: ${c.page}`);
      } else {
        pool = file.cities.flatMap((c) => c.schools);
        out.push(
          `${st.name}: ${file.count} public CDL training locations (${pool.length} in ${plural(file.cities.length, "city", "cities")}, ${file.traveling.length} traveling). Page: ${st.pages.cdl_schools}`,
        );
      }
      if (file.private_enrollment_only_not_listed) {
        out.push(`${file.private_enrollment_only_not_listed} more providers train only their own employees and are not listed.`);
      }
      const hits = pool.filter(keep);
      const filters = [training_class && `training_class=${training_class}`, priced_only && "priced_only"].filter(Boolean);
      if (filters.length) out.push(`${hits.length} match ${filters.join(", ")}.`);
      out.push("");
      for (const s of hits.slice(0, limit)) out.push(schoolLine(s));
      if (hits.length > limit) out.push(`... ${hits.length - limit} more; raise limit or pass city.`);
      if (!hits.length) out.push("No fixed-site schools match.");
      let anyPrice = hits.some((s) => s.published_price);
      if (include_traveling) {
        const trav = file.traveling.filter(keep);
        if (trav.length) {
          out.push("", `Traveling trainers registered in ${st.name} (${trav.length}):`);
          for (const s of trav.slice(0, limit)) out.push(schoolLine(s));
          if (trav.length > limit) out.push(`... ${trav.length - limit} more.`);
          anyPrice ||= trav.some((s) => s.published_price);
        }
      }
      out.push(
        "",
        `Entry-level driver training must come from a provider on the FMCSA Training Provider Registry; check the provider there before you pay (${file.registry ?? TRAINING_REGISTRY}). Prices are as each school publishes them.`,
        sourceLine(latestDate(tpr?.as_of, anyPrice ? prices?.as_of : null), file.registry ?? tpr?.url ?? TRAINING_REGISTRY),
      );
      return textResult(out.join("\n"));
    }),
  );

  // ------------------------------------------------------- medical_card_expiration
  server.registerTool(
    "medical_card_expiration",
    {
      title: "Medical card expiration",
      description:
        "Estimated expiry of a DOT medical examiner's certificate from the exam date and the period on the certificate, days left and when to book the next exam (30 days before). The date printed on the certificate is the one that counts.",
      inputSchema: {
        exam_date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .describe(`Exam date, YYYY-MM-DD, between ${EXAM_DATE_MIN} and ${EXAM_DATE_MAX}.`),
        certificate_months: z
          .union(CERTIFICATE_MONTHS.map((m) => z.literal(m)))
          .default(24)
          .describe("Period on the certificate in months: 24 (the maximum), 12, 6, 3 or 1."),
        today: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .optional()
          .describe("Count days left from this date, YYYY-MM-DD. Default: today (UTC)."),
      },
      annotations: PURE,
    },
    async ({ exam_date, certificate_months, today }) => {
      const r = medicalCardExpiration({ exam_date, certificate_months, today });
      if (!r.ok) return errorResult(r.error);
      const meta = await toolMeta(api, "medical_card_expiration", ECFR_391_45);
      return textResult(
        [
          `Estimated expiry: ${r.expires_long} (${r.expires}).`,
          `${r.status} Book your next exam by about ${r.book_by_long} (${r.book_by}). Days counted from ${r.today}.`,
          "The date printed on your certificate is the one that counts.",
          `Rule: ${meta.ruleText}. Calculator: ${meta.page}`,
          "",
          NOT_LEGAL_ADVICE,
          sourceLine(meta.asOf, meta.ruleUrls),
        ].join("\n"),
      );
    },
  );

  // --------------------------------------------------------- hours_of_service_check
  server.registerTool(
    "hours_of_service_check",
    {
      title: "Hours of service check",
      description:
        "Driving time left today for a property-carrying truck driver under the federal 11-hour, 14-hour, 30-minute break and 60/70-hour rules, and when the 14-hour window closes. Times are 24-hour HH:MM on the half hour.",
      inputSchema: {
        on_duty_start: z.enum(HALF_HOURS).describe("When the driver came on duty after 10 hours off, e.g. 06:00."),
        current_time: z.enum(HALF_HOURS).describe("Time now, e.g. 13:30."),
        hours_driven: z.number().min(0).max(11).multipleOf(0.25).default(0).describe("Hours driven since coming on duty."),
        driving_hours_since_break: z
          .number()
          .min(0)
          .max(11)
          .multipleOf(0.25)
          .default(0)
          .describe("Driving hours since the last 30-minute break."),
        cycle: z
          .union([z.literal(70), z.literal(60)])
          .default(70)
          .describe("70 hours in 8 days (carrier runs every day) or 60 hours in 7 days."),
        cycle_hours_used: z
          .number()
          .min(0)
          .max(70)
          .multipleOf(0.25)
          .default(0)
          .describe("On-duty hours already used in the cycle, today included."),
      },
      annotations: PURE,
    },
    async (args) => {
      const r = hoursOfService(args);
      const meta = await toolMeta(api, "hours_of_service", ECFR_395_3);
      return textResult(
        [
          `${r.driving_left} of driving left, set by ${r.set_by}.`,
          `The 14-hour window closes at ${r.window_closes}.`,
          r.break_due_now
            ? "A 30-minute break is due now before you drive on."
            : `Take a 30-minute break within the next ${r.break_within} of driving.`,
          `Cycle hours left: ${r.cycle_left}. 34 hours off restart the cycle.`,
          "Applies the basic federal limits only; exceptions such as the sleeper berth split, adverse driving conditions or short-haul are not applied.",
          `Rule: ${meta.ruleText}. Calculator: ${meta.page}`,
          "",
          NOT_LEGAL_ADVICE,
          sourceLine(meta.asOf, meta.ruleUrls),
        ].join("\n"),
      );
    },
  );
}

/** Rule links and data date of a calculator from tools.json; falls back to the eCFR link offline. */
async function toolMeta(api, name, fallbackRule) {
  try {
    const t = await api.tools();
    const tool = t.tools.find((x) => x.name === name);
    const rules = tool?.rules?.length ? tool.rules : [{ label: "eCFR", url: fallbackRule }];
    return {
      asOf: t.meta?.data_as_of,
      page: tool?.page ?? "https://cdldotguide.com/tools/",
      ruleText: rules.map((r) => `${r.label} (${r.url})`).join(", "),
      ruleUrls: unique(rules.map((r) => r.url)),
    };
  } catch {
    return { asOf: null, page: "https://cdldotguide.com/tools/", ruleText: fallbackRule, ruleUrls: [fallbackRule] };
  }
}

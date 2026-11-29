import { test } from "node:test";
import assert from "node:assert/strict";
import { medicalCardExpiration, hoursOfService, addMonthsClamped, parseIsoDate, hoursText, cdlCostEstimate } from "../src/cdl/calc.js";

test("addMonthsClamped keeps the day or clamps to month end", () => {
  const iso = (s, n) => addMonthsClamped(parseIsoDate(s), n).toISOString().slice(0, 10);
  assert.equal(iso("2025-03-15", 24), "2027-03-15");
  assert.equal(iso("2025-08-31", 6), "2026-02-28");
  assert.equal(iso("2024-02-29", 24), "2026-02-28");
  assert.equal(iso("2026-01-31", 1), "2026-02-28");
  assert.equal(iso("2027-11-30", 3), "2028-02-29");
});

test("medical card: expiry, book-by 30 days earlier, days left", () => {
  const r = medicalCardExpiration({ exam_date: "2025-08-31", certificate_months: 6, today: "2026-01-01" });
  assert.equal(r.ok, true);
  assert.equal(r.expires, "2026-02-28");
  assert.equal(r.expires_long, "February 28, 2026");
  assert.equal(r.book_by, "2026-01-29");
  assert.equal(r.days_left, 58);
  assert.equal(r.status, "58 days left.");
});

test("medical card: default 24 months, ends today, expired", () => {
  assert.equal(medicalCardExpiration({ exam_date: "2024-11-28", today: "2026-11-28" }).status, "This certificate ends today.");
  const old = medicalCardExpiration({ exam_date: "2023-01-10", certificate_months: 24, today: "2026-11-28" });
  assert.equal(old.expires, "2025-01-10");
  assert.equal(old.status, "This certificate has expired.");
});

test("medical card: rejects bad input", () => {
  assert.equal(medicalCardExpiration({ exam_date: "2025-02-30" }).ok, false);
  assert.equal(medicalCardExpiration({ exam_date: "2019-12-31" }).ok, false);
  assert.equal(medicalCardExpiration({ exam_date: "2028-01-01" }).ok, false);
  assert.equal(medicalCardExpiration({ exam_date: "2025-01-01", certificate_months: 18 }).ok, false);
});

test("hours of service: 11-hour limit sets the time left", () => {
  const r = hoursOfService({
    on_duty_start: "06:00",
    current_time: "13:30",
    hours_driven: 5,
    driving_hours_since_break: 5,
    cycle: 70,
    cycle_hours_used: 40,
  });
  assert.equal(r.driving_left, "6 h 00 min");
  assert.equal(r.set_by, "the 11-hour driving limit");
  assert.equal(r.window_closes, "8:00 PM");
  assert.equal(r.break_within, "3 h 00 min");
  assert.equal(r.cycle_left, "30 h 00 min");
});

test("hours of service: 14-hour window and a shift past midnight", () => {
  const r = hoursOfService({ on_duty_start: "22:00", current_time: "07:30", hours_driven: 4 });
  assert.equal(r.driving_left, "4 h 30 min");
  assert.equal(r.set_by, "the 14-hour window");
  assert.equal(r.window_closes, "12:00 PM (next day)");
});

test("hours of service: cycle wins ties and break due now", () => {
  const r = hoursOfService({
    on_duty_start: "05:00",
    current_time: "09:00",
    hours_driven: 9,
    driving_hours_since_break: 8,
    cycle: 60,
    cycle_hours_used: 58,
  });
  assert.equal(r.driving_left, "2 h 00 min");
  assert.equal(r.set_by, "your 60-hour cycle");
  assert.equal(r.break_due_now, true);
});

test("hoursText rounds to minutes", () => {
  assert.equal(hoursText(0), "0 h 00 min");
  assert.equal(hoursText(2.25), "2 h 15 min");
  assert.equal(hoursText(10 + 1 / 60), "10 h 01 min");
});

test("cost estimate: a no_fee fee is a row that adds nothing, not a missing fee", () => {
  const state = {
    name: "Test",
    fees: { summary: { clp: { usd: 30 }, cdl_initial: { usd: 74 }, knowledge_test: { usd: 0, no_fee: true }, skills_test: null } },
  };
  const r = cdlCostEstimate(state, { school_class_a_median_usd: 5000, dot_physical_median_usd: 100 });
  assert.deepEqual(r.missing, ["skills test"]);
  assert.deepEqual(r.rows[2], { label: "Knowledge test", usd: 0, noFee: true });
  assert.equal(r.total, 30 + 74 + 5000 + 100);
});

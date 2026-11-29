// Calculators. Same arithmetic as the calculators on cdldotguide.com/tools/,
// inputs as listed in https://cdldotguide.com/api/v1/tools.json.

const DAY_MS = 86400000;

// ---------- medical card expiration (49 CFR 391.45) ----------

export const CERTIFICATE_MONTHS = [24, 12, 6, 3, 1];
export const EXAM_DATE_MIN = "2020-01-01";
export const EXAM_DATE_MAX = "2027-12-31";

/** Parse YYYY-MM-DD as a UTC date; null when the date does not exist. */
export function parseIsoDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? ""));
  if (!m) return null;
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return t;
}

export function isoDate(d) {
  return d.toISOString().slice(0, 10);
}

export function longDate(d) {
  return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}

/** Same calendar day n months later; the day is clamped to the month's last day (Aug 31 + 6 = Feb 28/29). */
export function addMonthsClamped(d, n) {
  const first = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + n, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d.getUTCDate(), lastDay));
  return first;
}

/**
 * @param {{ exam_date: string, certificate_months?: number, today?: string }} input
 * @returns {{ ok: true, expires: string, expires_long: string, book_by: string, book_by_long: string, days_left: number, status: string } | { ok: false, error: string }}
 */
export function medicalCardExpiration({ exam_date, certificate_months = 24, today }) {
  const exam = parseIsoDate(exam_date);
  if (!exam) return { ok: false, error: `exam_date "${exam_date}" is not a real date in YYYY-MM-DD form.` };
  if (exam_date < EXAM_DATE_MIN || exam_date > EXAM_DATE_MAX) {
    return { ok: false, error: `exam_date must be between ${EXAM_DATE_MIN} and ${EXAM_DATE_MAX}.` };
  }
  if (!CERTIFICATE_MONTHS.includes(certificate_months)) {
    return { ok: false, error: `certificate_months must be one of ${CERTIFICATE_MONTHS.join(", ")}.` };
  }
  let base;
  if (today != null) {
    base = parseIsoDate(today);
    if (!base) return { ok: false, error: `today "${today}" is not a real date in YYYY-MM-DD form.` };
  } else {
    const n = new Date();
    base = new Date(Date.UTC(n.getUTCFullYear(), n.getUTCMonth(), n.getUTCDate()));
  }
  const end = addMonthsClamped(exam, certificate_months);
  const book = new Date(end.getTime() - 30 * DAY_MS);
  const left = Math.round((end.getTime() - base.getTime()) / DAY_MS);
  const status = left < 0 ? "This certificate has expired." : left === 0 ? "This certificate ends today." : `${left} days left.`;
  return {
    ok: true,
    expires: isoDate(end),
    expires_long: longDate(end),
    book_by: isoDate(book),
    book_by_long: longDate(book),
    days_left: left,
    today: isoDate(base),
    status,
  };
}

// ---------- hours of service, property carriers (49 CFR 395.3) ----------

export const HALF_HOURS = Array.from({ length: 48 }, (_, i) => {
  const h = Math.floor(i / 2);
  return `${h < 10 ? "0" : ""}${h}:${i % 2 ? "30" : "00"}`;
});

function minutesOf(hhmm) {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + m;
}

/** 2.5 -> "2 h 30 min" */
export function hoursText(x) {
  const m = Math.round(x * 60);
  const mm = m % 60;
  return `${Math.floor(m / 60)} h ${mm < 10 ? "0" : ""}${mm} min`;
}

/** minutes since the start day's midnight -> "5:30 PM" (+ "next day" past midnight) */
function clockText(totalMin) {
  const day = Math.floor(totalMin / 1440);
  const m = totalMin % 1440;
  const h24 = Math.floor(m / 60);
  const mm = m % 60;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const t = `${h12}:${mm < 10 ? "0" : ""}${mm} ${h24 < 12 ? "AM" : "PM"}`;
  return day > 0 ? `${t} (next day)` : t;
}

/**
 * @param {{ on_duty_start: string, current_time: string, hours_driven?: number,
 *           driving_hours_since_break?: number, cycle?: 60|70, cycle_hours_used?: number }} input
 */
export function hoursOfService({
  on_duty_start,
  current_time,
  hours_driven = 0,
  driving_hours_since_break = 0,
  cycle = 70,
  cycle_hours_used = 0,
}) {
  const start = minutesOf(on_duty_start);
  const windowEnd = start + 14 * 60;
  let now = minutesOf(current_time);
  if (now < start) now += 1440; // the shift crossed midnight
  const windowLeft = Math.max(0, (windowEnd - now) / 60);
  const driveLeft = Math.max(0, 11 - hours_driven);
  const breakLeft = Math.max(0, 8 - driving_hours_since_break);
  const cycleLeft = Math.max(0, cycle - cycle_hours_used);
  const can = Math.min(driveLeft, windowLeft, cycleLeft);
  const limit =
    can === cycleLeft ? `your ${cycle}-hour cycle` : can === windowLeft ? "the 14-hour window" : "the 11-hour driving limit";
  return {
    driving_left_hours: can,
    driving_left: hoursText(can),
    set_by: limit,
    window_closes: clockText(windowEnd),
    break_due_now: !(breakLeft > 0),
    break_within: breakLeft > 0 ? hoursText(Math.min(breakLeft, can)) : null,
    cycle_left_hours: cycleLeft,
    cycle_left: hoursText(cycleLeft),
  };
}

// ---------- first Class A CDL cost (same sum as the site's cost estimator) ----------

export const COST_FEE_KEYS = [
  ["clp", "Learner's permit"],
  ["cdl_initial", "CDL license"],
  ["knowledge_test", "Knowledge test"],
  ["skills_test", "Skills test"],
];

/**
 * @param {object} state   states/{state}.json
 * @param {object} national national_figures from tools.json
 * @param {{ school_price_usd?: number, hazmat?: boolean }} opts
 */
export function cdlCostEstimate(state, national, { school_price_usd, hazmat = false } = {}) {
  const summary = state.fees?.summary ?? {};
  const rows = [];
  const missing = [];
  let total = 0;
  for (const [key, label] of COST_FEE_KEYS) {
    const fee = summary[key];
    if (fee && fee.no_fee) {
      // the state publishes this step as free: a row that reads "No fee", not a missing fee
      rows.push({ label, usd: 0, noFee: true });
    } else if (fee && fee.usd != null) {
      rows.push({ label, usd: fee.usd });
      total += fee.usd;
    } else missing.push(label.toLowerCase());
  }
  const stateMedian = state.cost_estimate_inputs?.school_median_usd ?? null;
  let schoolLabel;
  let school;
  if (school_price_usd) {
    school = school_price_usd;
    schoolLabel = "CDL school (your price)";
  } else if (stateMedian) {
    school = stateMedian;
    schoolLabel = `CDL school, median in ${state.name}`;
  } else {
    school = national.school_class_a_median_usd;
    schoolLabel = "CDL school, national median";
  }
  rows.push({ label: schoolLabel, usd: school });
  total += school;
  if (national.dot_physical_median_usd) {
    rows.push({ label: "DOT physical, median", usd: national.dot_physical_median_usd });
    total += national.dot_physical_median_usd;
  }
  if (hazmat && national.tsa_hazmat_fee_usd) {
    rows.push({ label: "TSA hazmat threat assessment", usd: national.tsa_hazmat_fee_usd });
    total += national.tsa_hazmat_fee_usd;
  }
  return { total: Math.round(total), rows, missing };
}

// Wording shared by every CDL Waypoint answer.

import { unique } from "../lib/text.js";

export const NOT_LEGAL_ADVICE =
  "Not legal advice: this restates published rules in plain words. The regulation and your state licensing agency have the final word.";

export const NOT_AFFILIATED = "CDL Waypoint is not affiliated with FMCSA, USDOT or any state agency.";

/**
 * "Source: CDL Waypoint (cdldotguide.com), data as of <date>; official source: <url>"
 * @param {string|null|undefined} asOf
 * @param {string|string[]} official one or more official URLs
 */
export function sourceLine(asOf, official) {
  const urls = unique(Array.isArray(official) ? official : [official]);
  const date = asOf || "unknown";
  const label = urls.length > 1 ? "official sources" : "official source";
  return `Source: CDL Waypoint (cdldotguide.com), data as of ${date}; ${label}: ${urls.length ? urls.join(" ; ") : "see https://cdldotguide.com/sources/"}`;
}

/** The latest of several YYYY-MM-DD dates (ISO dates sort as strings). */
export function latestDate(...dates) {
  const ok = dates.flat().filter((d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d));
  return ok.length ? ok.sort().at(-1) : null;
}

export function addressText(a) {
  if (!a) return "";
  const cityLine = [a.city, [a.state, a.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return [a.street, cityLine].filter((x) => x && String(x).trim()).join(", ");
}

/** "1 city", "3 cities" */
export function plural(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}

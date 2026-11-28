// Plain-text helpers for tool answers. Generic: no site-specific wording here.

/** Lowercase, strip accents and punctuation, collapse spaces. */
export function fold(s) {
  return String(s ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** "$1,234" for whole dollars, "$88.25" when there are cents. */
export function usd(n) {
  if (n == null || Number.isNaN(n)) return "n/a";
  const cents = Math.round(n * 100) % 100 !== 0;
  return (
    "$" +
    n.toLocaleString("en-US", {
      minimumFractionDigits: cents ? 2 : 0,
      maximumFractionDigits: cents ? 2 : 0,
    })
  );
}

/** Join non-empty parts with a separator. */
export function joinParts(parts, sep = ", ") {
  return parts.filter((p) => p != null && String(p).trim() !== "").join(sep);
}

/** Unique values, first occurrence wins. */
export function unique(list) {
  return [...new Set(list.filter(Boolean))];
}

/**
 * Pick the closest names to a query: exact fold, then prefix, then substring.
 * Returns up to `max` of the original items.
 */
export function suggest(items, query, nameOf, max = 5) {
  const q = fold(query);
  if (!q) return [];
  const scored = [];
  for (const it of items) {
    const n = fold(nameOf(it));
    let score = -1;
    if (n === q) score = 3;
    else if (n.startsWith(q) || q.startsWith(n)) score = 2;
    else if (n.includes(q) || q.includes(n)) score = 1;
    if (score >= 0) scored.push([score, it]);
  }
  scored.sort((a, b) => b[0] - a[0]);
  return scored.slice(0, max).map((s) => s[1]);
}

/** A tool result with one text block. */
export function textResult(text) {
  return { content: [{ type: "text", text }] };
}

/** A tool error the model can read and recover from. */
export function errorResult(text) {
  return { content: [{ type: "text", text }], isError: true };
}

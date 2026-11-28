# Decisions

Settled by the owner. Change only with the owner's agreement, and record the change here.

- 2026-11-28 — The server is written from scratch for CDL Waypoint; README, names and structure are specific to this project.
- 2026-11-28 — Data comes only from the public static API `https://cdldotguide.com/api/v1/` (index, states, state files, clinics, schools, tools, openapi). No HTML scraping. Polite User-Agent with the developers page, in-memory cache.
- 2026-11-28 — Published on GitHub under `open-us-data`; run with `npx -y github:open-us-data/cdl-waypoint-mcp`. No npm package yet. Keep `src/lib/` generic so sibling servers can reuse it.
- 2026-11-28 — Code licence MIT. Data terms are the API's own terms and are quoted, not relicensed.
- 2026-11-28 — Plain JavaScript (ESM), no build step, exact dependency versions at least two weeks old: `@modelcontextprotocol/sdk` 1.32.2, `zod` 4.6.7 (4.1.12 was dropped for advisory GHSA-mrhx-c7xc-m3w5).
- 2026-11-28 — Calculators mirror the site's tools: medical card expiry (`certificate_months`, day clamped to month end, book-by 30 days before), hours of service (same limit order: cycle, 14-hour window, 11-hour), cost estimate (permit + license + knowledge + skills test + school price or state/national median + national DOT physical median + optional TSA fee).
- 2026-11-28 — Listed in the official MCP Registry as `io.github.open-us-data/cdl-waypoint-mcp` through an OCI image `ghcr.io/open-us-data/cdl-waypoint-mcp:<version>` (public GHCR package). The release workflow `.github/workflows/publish.yml` runs on a `v<version>` tag: offline tests, image build and push with `GITHUB_TOKEN`, then `mcp-publisher` with GitHub OIDC. No npm package.

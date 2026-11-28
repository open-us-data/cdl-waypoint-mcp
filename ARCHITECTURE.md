# Architecture

Plain Node.js ESM (no build step), official MCP SDK, `zod` for tool input schemas.

```
bin/cdl-waypoint-mcp.js   CLI: stdio by default, --http for Streamable HTTP
src/server.js             createServer(): McpServer + tools + resources
src/lib/                  generic pieces, no site-specific wording
  http.js                 JsonClient: GET JSON, User-Agent, timeout, TTL cache, request sharing, 404 -> NotFoundError
  text.js                 folding/matching, money formatting, tool result helpers
  http-transport.js       stateless Streamable HTTP server for any McpServer factory
src/cdl/                  CDL Waypoint specifics
  api.js                  file paths of the data API, state lookup (code/name/slug)
  calc.js                 medical card expiry, hours of service, cost estimate (pure functions)
  format.js               Source line, not-legal-advice note, address formatting
  tools.js                the seven MCP tools
  resources.js            openapi.json, data-dates.json, terms.json resources
test/support/harness.js   generic: fixture-backed fetch, in-memory MCP client
test/fixtures/api/v1/     recorded API files (VT, DC, WY + index, states, tools, openapi)
scripts/record-fixtures.js  re-records the fixtures
scripts/test.sh           syntax check + node:test (+ --live)
```

## Data flow

Tool call -> `CdlApi` -> `JsonClient.get(path)` -> cache hit or one fetch of `https://cdldotguide.com/api/v1/<path>` -> the tool formats a short text answer with source URLs and the data date.

Data dates: `meta.data_as_of` of the file, `checked` dates of rules and fees, and `as_of` of the upstream sources in `index.json` (NPPES for clinics, TPR for schools).

The HTTP mode creates a fresh `McpServer` per request but shares one `CdlApi`, so the cache works across requests.

## Release

`server.json` points the MCP Registry at the OCI image `ghcr.io/open-us-data/cdl-waypoint-mcp:<version>`; the `Dockerfile` label `io.modelcontextprotocol.server.name` proves ownership. On a `v<version>` tag, `.github/workflows/publish.yml` checks that tag, `package.json` and `server.json` agree, runs the offline tests, pushes the image to GHCR and publishes `server.json` with `mcp-publisher login github-oidc`.

## Reuse for a sibling server

`src/lib/` and `test/support/` know nothing about CDL Waypoint. A server for another static JSON API can copy them unchanged and add its own `src/<site>/` folder with `api.js`, `tools.js`, `resources.js` and `format.js`.

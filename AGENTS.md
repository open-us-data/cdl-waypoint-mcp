# AGENTS.md

Notes for anyone (people or coding assistants) changing this repository.

Read first: `ARCHITECTURE.md` (how it is built) and `DECISIONS.md` (settled choices; do not reopen them without the owner).

## Commands

| What | Command |
|---|---|
| Install | `npm ci` |
| Tests (offline) | `scripts/test.sh` |
| Tests + live smoke test | `scripts/test.sh --live` |
| Run over stdio | `node bin/cdl-waypoint-mcp.js` |
| Run over HTTP | `node bin/cdl-waypoint-mcp.js --http --port 3000` |
| Release | bump `version` in `package.json` and `server.json` (both places, incl. the image tag), commit, push tag `v<version>` |
| Re-record fixtures | `npm run record-fixtures` (12 requests, one per second) |

## Rules

- The server reads only `https://cdldotguide.com/api/v1/` JSON files. Never fetch or parse HTML pages.
- Keep the User-Agent `cdl-waypoint-mcp/<version> (+https://cdldotguide.com/developers/)` and the in-memory cache.
- Every tool answer ends with the `Source: CDL Waypoint (cdldotguide.com), data as of ...; official source: ...` line. Rules and calculators also carry the not-legal-advice note.
- No counts typed into code, docs or tests: take them from the data (tests read the fixtures).
- Calculators must give the same result as the calculators on cdldotguide.com/tools. Change both or neither.
- Dependencies are pinned to exact versions. Add one only when there is no small way around it.
- Find the cause before changing code; smallest fix; one meaning per commit; tests green before committing.
- Nothing is pushed or published without the owner's explicit go-ahead.

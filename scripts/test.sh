#!/bin/sh
# Offline tests against the recorded fixtures. Add --live for the live smoke test too.
set -e
cd "$(dirname "$0")/.."
for f in bin/*.js src/*.js src/*/*.js scripts/*.js test/*.js test/*/*.js; do
  node --check "$f"
done
node --test test/*.test.js
if [ "$1" = "--live" ]; then
  CDL_WAYPOINT_LIVE=1 node --test test/live.test.js
fi

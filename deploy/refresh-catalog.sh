#!/usr/bin/env bash
# Refreshes the live job catalog. Run weekly by daari-catalog.timer.
#
# Searches JSearch again for every kind of work (32 searches), translates and scam-checks the new
# listings, drops any posted more than 30 days ago, and replaces $ROOT/shared/jobs.json, which the
# app reads through CATALOG_PATH and picks up without a restart. It runs the live release's code in
# its own folder, so translations of listings seen before are reused. If anything fails, or too few
# listings come back, the current catalog stays. A catalog refreshed in the last 6 days is left
# alone, so a refresh run by hand isn't repeated by the timer; FORCE=1 refreshes anyway.
set -euo pipefail

ROOT="$HOME/daari"
WORK="$ROOT/catalog"
OUT="$ROOT/shared/jobs.json"
LOG="$ROOT/catalog.log"
MIN_JOBS=100

log() { echo "=== $(date -u +%Y-%m-%dT%H:%M:%SZ) $*" >> "$LOG"; }

if [ "${FORCE:-0}" != 1 ] && [ -n "$(find "$OUT" -mtime -6 2>/dev/null)" ]; then
  log "the catalog is less than 6 days old, skipping"
  exit 0
fi

mkdir -p "$WORK/data"
cd "$WORK"
log "refresh starting"
if ! "$ROOT/current/node_modules/.bin/tsx" --env-file="$ROOT/shared/.env" "$ROOT/current/scripts/build-catalog.ts" --fresh >> "$LOG" 2>&1; then
  log "refresh failed, keeping the current catalog"
  exit 1
fi

count=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("data/jobs.json", "utf8")).length)')
if [ "$count" -lt "$MIN_JOBS" ]; then
  log "only $count listings came back, keeping the current catalog"
  exit 1
fi
cp data/jobs.json "$OUT.tmp"
mv "$OUT.tmp" "$OUT"

# Listings are at most 30 days old, so translations and searches older than 60 days are not needed.
find data/raw/enrich -name '*.json' -mtime +60 -delete
find data/raw -maxdepth 1 -type d -name 'jsearch-*' -mtime +60 -exec rm -rf {} +
log "the live catalog now has $count listings"

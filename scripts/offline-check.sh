#!/usr/bin/env bash
# Verifies AlgoVault works with NO network: runs everything inside a new network namespace that only has loopback.
# Usage: scripts/offline-check.sh   (needs unprivileged user namespaces; no sudo)
set -u
if [ -z "${ALGOVAULT_NETNS:-}" ]; then
  exec env ALGOVAULT_NETNS=1 unshare --user --map-root-user --net bash "$0" "$@"
fi
cd "$(dirname "$0")/.."
ip link set lo up 2>/dev/null || true
DATA=$(mktemp -d); PORT=4890; export ALGOVAULT_DATA_DIR=$DATA ALGOVAULT_PORT=$PORT
NODE="node --experimental-strip-types --disable-warning=ExperimentalWarning"
fail() { echo "FAIL: $*"; kill -9 "${PID:-0}" 2>/dev/null; rm -rf "$DATA"; exit 1; }
start() { $NODE server/main.ts --serve-ui > "$DATA/server.log" 2>&1 & PID=$!; for i in $(seq 50); do curl -s -m1 localhost:$PORT/api/status >/dev/null && return 0; sleep 0.2; done; fail "server did not start"; }
call() { curl -s -m 30 -H 'X-AlgoVault: 1' -H 'Content-Type: application/json' "$@"; }

echo "1. network is really off:"
if curl -s -m 3 -o /dev/null https://registry.npmjs.org; then fail "network is reachable"; else echo "   external HTTPS unreachable (expected)"; fi
ip -brief addr 2>/dev/null | sed 's/^/   /'

start; echo "2. server started offline"
curl -s localhost:$PORT/api/status | grep -q '"isolated":true' || fail "sandbox not active offline"; echo "   sandbox active"
curl -s localhost:$PORT/ | grep -q '<div id="root">' || fail "UI not served"; echo "   UI served"
for f in $(grep -o 'assets/[^"]*' dist/index.html); do curl -s -o /dev/null -w '%{http_code}' localhost:$PORT/$f | grep -q 200 || fail "asset $f"; done; echo "   built assets load"
grep -rEl 'https?://(fonts\.googleapis|cdn\.|unpkg|cdnjs|jsdelivr)' dist/index.html dist/assets/*.css 2>/dev/null && fail "remote asset reference found"; echo "   no CDN/font references in index.html or CSS"

CODE='function twoSum(nums: number[], target: number): number[] { const m = new Map<number, number>(); for (let i = 0; i < nums.length; i++) { const j = m.get(target - nums[i]); if (j !== undefined) return [j, i]; m.set(nums[i], i); } return []; }'
echo "3. solve Two Sum offline"
call -X PUT localhost:$PORT/api/problems/1/draft -d "{\"language\":\"typescript\",\"mode\":\"practice\",\"code\":\"// draft before crash\"}" >/dev/null
R=$(call -X POST localhost:$PORT/api/problems/1/submit -d "{\"language\":\"typescript\",\"mode\":\"practice\",\"usedHints\":false,\"code\":\"$CODE\"}")
echo "$R" | grep -q '"status":"ACCEPTED"' || fail "not accepted: $R"; echo "   ACCEPTED"
call -X PUT localhost:$PORT/api/problems/1/draft -d "{\"language\":\"typescript\",\"mode\":\"practice\",\"code\":\"// edit written just before kill -9\"}" >/dev/null

echo "4. kill -9 and restart"
kill -9 $PID; wait $PID 2>/dev/null; start
P=$(curl -s localhost:$PORT/api/problems/1)
echo "$P" | grep -q 'edit written just before kill -9' || fail "draft lost"; echo "   draft recovered"
echo "$P" | grep -q '"status":"solved_independent"' || fail "progress lost"; echo "   progress recovered"

echo "5. backup, wipe, restore"
call localhost:$PORT/api/export > "$DATA/export.json"
call -X POST localhost:$PORT/api/backups -d '{}' | grep -q path || fail "backup"
$NODE -e "const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('$DATA/algovault.db');d.exec('DELETE FROM submissions; DELETE FROM drafts; DELETE FROM reviews')"
curl -s localhost:$PORT/api/dashboard | grep -q '"solvedUnique":0' || fail "wipe did not take"
call -X POST localhost:$PORT/api/restore --data-binary @"$DATA/export.json" | grep -q safetyBackup || fail "restore"
curl -s localhost:$PORT/api/dashboard | grep -q '"solvedUnique":1' || fail "restore lost progress"; echo "   restored"
kill $PID; rm -rf "$DATA"
echo "ALL OFFLINE CHECKS PASSED"

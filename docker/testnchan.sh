#!/bin/bash
# Nchan integration test script
set -uo pipefail

PROD_BASE_URL="https://billiards-network.onrender.com"
BASE_URL="http://localhost:80"
PRODUCTION=false

SCRIPT_DIR="$(dirname "${BASH_SOURCE[0]}")"
DOCKER_NCHAN="$(realpath "$SCRIPT_DIR/../scripts/docker-nchan.sh")"

usage() {
	echo "Usage: $0 [-p]"
	echo "  -p: Production mode (skip Docker, use $PROD_BASE_URL)"
	exit 1
}

while getopts "p" opt; do
	case "$opt" in
	p) PRODUCTION=true ;;
	*) usage ;;
	esac
done

if [[ "$PRODUCTION" == "true" ]]; then
	BASE_URL="$PROD_BASE_URL"
fi

total=0
failed=0

run_test() {
	local name="$1"
	shift
	total=$((total + 1))
	if "$@"; then
		echo "PASS: $name"
	else
		echo "FAIL: $name"
		failed=$((failed + 1))
	fi
}

cleanup() {
	if [[ "$PRODUCTION" == "false" ]]; then
		"$DOCKER_NCHAN" stop >/dev/null 2>&1 || true
	fi
}

trap cleanup EXIT

if [[ "$PRODUCTION" == "false" ]]; then
	echo "--- Starting Nchan ---"
	"$DOCKER_NCHAN" start
fi

echo ""
echo "--- Testing: $BASE_URL ---"
echo ""

run_test "Health Check" curl -fsS --max-time 5 "$BASE_URL/basic_status"
run_test "Stats" curl -fsS --max-time 5 "$BASE_URL/nchan_stats"
run_test "Index" curl -fsS --max-time 5 "$BASE_URL/index.html"

run_test "Pub/Sub Demo" bash -c '
	# Presence retention is 0, so subscribe first and publish while subscribed.
	curl -fsS --max-time 8 "http://localhost/subscribe/presence/lobby" >/tmp/nchan-sub.out &
	SUB_PID=$!
	sleep 1
	curl -fsS --max-time 5 -X POST -d "{\"messageType\":\"presence\",\"type\":\"join\",\"userId\":\"demo-probe\",\"userName\":\"Hello from test\"}" "http://localhost/publish/presence/lobby" >/dev/null
	wait $SUB_PID
	grep -q "Hello from test" /tmp/nchan-sub.out
'

# The upgrade is answered with 101 and then the socket stays open, so curl always
# ends on its timeout; the body is captured and grepped so the pipeline does not
# depend on curl's exit status.
run_test "WebSocket Handshake" bash -c '
	curl -sS -i -N --http1.1 --max-time 3 \
		-H "Connection: Upgrade" -H "Upgrade: websocket" -H "Host: localhost" \
		-H "Origin: http://localhost" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" \
		-H "Sec-WebSocket-Version: 13" "http://localhost/subscribe/presence/lobby" >/tmp/nchan-ws.out 2>/dev/null
	grep -qm1 "HTTP/1.1 101" /tmp/nchan-ws.out
'

run_test "Publish to Presence" curl -fsS --max-time 5 -X POST \
	-d '{"userId":"user1","userName":"Alice","type":"join"}' "http://localhost/publish/presence/lobby"

run_test "Presence Pub/Sub" bash -c '
	# Retention is 0, so subscribe first and publish while subscribed
	curl -fsS --max-time 8 "http://localhost/subscribe/presence/lobby" >/tmp/nchan-presence-sub.out &
	SUB_PID=$!
	sleep 1
	curl -fsS --max-time 5 -X POST -d "{\"userId\":\"user1\",\"userName\":\"Alice\",\"type\":\"join\"}" "http://localhost/publish/presence/lobby" >/dev/null
	wait $SUB_PID
	grep -q "userId" /tmp/nchan-presence-sub.out
'

# Presence retention is 0: a late subscriber must NOT receive buffered frames.
# Initial state comes from GET /api/online/presence instead. Uses a WebSocket
# because a long-poll GET would hide buffered messages.
run_test "Presence: channel does not replay to a late subscriber" node "$SCRIPT_DIR/replay-check.mjs"

run_test "API: online presence snapshot lists published users with full details" bash -c '
	curl -fsS --max-time 5 -X POST -d "{\"m\":\"p\",\"t\":\"j\",\"u\":\"reg-probe-a\",\"n\":\"Reg A\",\"meta\":{\"version\":\"1.0\"}}" "http://localhost/publish/presence/lobby" >/dev/null
	curl -fsS --max-time 5 -X POST -d "{\"m\":\"p\",\"t\":\"h\",\"u\":\"reg-probe-b\",\"n\":\"Reg B\",\"T\":\"table-9\",\"r\":\"nineball\"}" "http://localhost/publish/presence/lobby" >/dev/null
	curl -fsS --max-time 5 -X POST -d "{\"messageType\":\"presence\",\"type\":\"join\",\"userId\":\"reg-probe-canon\",\"userName\":\"Reg Canon\"}" "http://localhost/publish/presence/lobby" >/dev/null
	out=$(curl -fsS --max-time 5 "http://localhost/api/online/presence")
	printf "%s\n" "$out" | grep -q "\"u\":\"reg-probe-a\""
	printf "%s\n" "$out" | grep -q "\"u\":\"reg-probe-b\""
	printf "%s\n" "$out" | grep -q "\"n\":\"Reg A\""
	printf "%s\n" "$out" | grep -q "\"T\":\"table-9\""
	printf "%s\n" "$out" | grep -q "\"v\":\"1.0\""
	printf "%s\n" "$out" | grep -q "\"userId\":\"reg-probe-canon\""
'

run_test "API: online presence snapshot drops a user on leave" bash -c '
	curl -fsS --max-time 5 -X POST -d "{\"m\":\"p\",\"t\":\"j\",\"u\":\"reg-probe-c\",\"n\":\"Reg C\"}" "http://localhost/publish/presence/lobby" >/dev/null
	curl -fsS --max-time 5 -X POST -d "{\"m\":\"p\",\"t\":\"l\",\"u\":\"reg-probe-c\"}" "http://localhost/publish/presence/lobby" >/dev/null
	! curl -fsS --max-time 5 "http://localhost/api/online/presence" | grep -q "\"u\":\"reg-probe-c\""
'

run_test "API: online presence snapshot revalidates with ETag" bash -c '
	first=$(curl -sS --max-time 5 -D - -o /dev/null "http://localhost/api/online/presence")
	printf "%s\n" "$first" | grep -qi "^cache-control: private, no-cache"
	tag=$(printf "%s\n" "$first" | grep -i "^etag:" | tr -d "\r" | cut -d" " -f2-)
	if [ -z "$tag" ]; then echo "no ETag on the presence snapshot"; exit 1; fi
	body=$(mktemp)
	code=$(curl -sS --max-time 5 -o "$body" -w "%{http_code}" -H "If-None-Match: $tag" "http://localhost/api/online/presence")
	bytes=$(wc -c < "$body" | tr -d "[:space:]")
	rm -f "$body"
	echo "tag=$tag status=$code body_bytes=$bytes"
	[ "$code" = "304" ] || exit 1
	[ "$bytes" = "0" ] || { echo "304 carried a body"; exit 1; }
	code=$(curl -sS --max-time 5 -o /dev/null -w "%{http_code}" -H "If-None-Match: W/\"0\"" "http://localhost/api/online/presence")
	[ "$code" = "200" ]
'

run_test "API: online presence slim snapshot (?s=1) returns names pairs without users" bash -c '
	curl -fsS --max-time 5 -X POST -d "{\"m\":\"p\",\"t\":\"j\",\"u\":\"reg-probe-a\",\"n\":\"Reg A\"}" "http://localhost/publish/presence/lobby" >/dev/null
	curl -fsS --max-time 5 -X POST -d "{\"m\":\"p\",\"t\":\"h\",\"u\":\"reg-probe-b\",\"n\":\"Reg B\"}" "http://localhost/publish/presence/lobby" >/dev/null
	slim=$(curl -fsS --max-time 5 "http://localhost/api/online/presence?s=1")
	printf "%s\n" "$slim" | grep -q "\"names\":\[.*\"Reg A\",\"reg-probe-a\""
	! printf "%s\n" "$slim" | grep -q "\"users\":"
	plain=$(curl -fsS --max-time 5 "http://localhost/api/online/presence")
	printf "%s\n" "$plain" | grep -q "\"users\":\["
	curl -sS -i --max-time 5 "http://localhost/api/online/presence?s=1" | grep -qi "^cache-control: private, no-cache"
'

run_test "Publish to Table" curl -fsS --max-time 5 -X POST \
	-d '{"type": "accept", "tableId": "testtable", "userId": "player1", "userName": "Alice"}' "http://localhost/publish/table/testtable"

run_test "Table Pub/Sub" bash -c '
	curl -fsS --max-time 5 -X POST -d "{\"type\": \"accept\", \"tableId\": \"tabletest\", \"userId\": \"player1\", \"userName\": \"Alice\"}" "http://localhost/publish/table/tabletest" >/dev/null
	curl -fsS --max-time 5 "http://localhost/subscribe/table/tabletest" | grep -q "tableId"
'

run_test "Publish response: 2xx, empty body, CORS header" bash -c '
	tmp=$(mktemp)
	resp=$(curl -sS --max-time 5 -D - -o "$tmp" -w "%{http_code}" -X POST -H "Origin: http://localhost" -H "User-Agent: test-agent" -d "{\"messageType\":\"presence\",\"type\":\"leave\",\"userId\":\"probe\"}" "http://localhost/publish/presence/lobby")
	status=$(printf "%s\n" "$resp" | tail -n 1)
	bytes=$(wc -c < "$tmp" | tr -d "[:space:]")
	rm -f "$tmp"
	echo "status=$status body_bytes=$bytes"
	case "$status" in 2??) ;; *) echo "expected 2xx status"; exit 1 ;; esac
	[ "$bytes" = "0" ] || { echo "publish response body not empty ($bytes bytes)"; exit 1; }
	printf "%s\n" "$resp" | grep -qi "^access-control-allow-origin:"
'

run_test "Counters: compact presence leave increments presence_leave_total" bash -c '
	count() { curl -fsS --max-time 5 "http://localhost/api/stats" | grep -o "\"presence_leave_total\":[0-9]*" | cut -d: -f2; }
	before=$(count)
	curl -fsS --max-time 5 -X POST -d "{\"m\":\"p\",\"t\":\"l\",\"u\":\"probe\"}" "http://localhost/publish/presence/lobby" >/dev/null
	after=$(count)
	echo "presence_leave_total before=$before after=$after"
	[ -n "$before" ] && [ -n "$after" ] && [ "$after" -gt "$before" ]
'

# Server-generated leave on unsubscribe must use the slim form too: no message
# type (the channel implies presence) and no meta.origin.
# Uses a WebSocket: nchan fires nchan_unsubscribe_request (-> presence_unsub) on WebSocket close, not on long-poll drop.
run_test "Auto-leave on disconnect is compact" node "$SCRIPT_DIR/autoleave-check.mjs"

run_test "Meta: Subscribe receives meta in published message" bash -c '
	curl -fsS --max-time 5 "http://localhost/subscribe/presence/lobby" >/tmp/nchan-meta-sub.out &
	SUB_PID=$!
	sleep 1
	curl -fsS --max-time 5 -X POST -d "{\"messageType\":\"presence\",\"type\":\"join\",\"userId\":\"meta-probe\",\"userName\":\"Meta\"}" "http://localhost/publish/presence/lobby" >/dev/null
	wait $SUB_PID
	grep -q "\"meta\":" /tmp/nchan-meta-sub.out
'

# Compact wire form (payload.md P1): server meta uses short keys, so ts is "t" inside meta.
run_test "Meta: Subscribe receives compact ts in published message" bash -c '
	curl -fsS --max-time 5 "http://localhost/subscribe/presence/lobby" >/tmp/nchan-meta-ts.out &
	SUB_PID=$!
	sleep 1
	curl -fsS --max-time 5 -X POST -d "{\"messageType\":\"presence\",\"type\":\"join\",\"userId\":\"meta-probe\",\"userName\":\"Meta\"}" "http://localhost/publish/presence/lobby" >/dev/null
	wait $SUB_PID
	grep -q "\"meta\":{\"t\":" /tmp/nchan-meta-ts.out
'

run_test "API: Stats endpoint returns JSON" bash -c '
	curl -fsS --max-time 5 "http://localhost/api/stats" | grep -q "\"nginx\":"
'

run_test "API: Stats endpoint contains nchan data" bash -c '
	curl -fsS --max-time 5 "http://localhost/api/stats" | grep -q "\"nchan\":"
'

run_test "API: Stats endpoint contains ip_cache" bash -c '
	curl -fsS --max-time 5 "http://localhost/api/stats" | grep -q "\"ip_cache\":"
'

# An unclassified user agent is kept verbatim in the ip_cache os/browser fields
# instead of the "Unknown" keyword, so the parseUA() regexes can be improved from
# real traffic. X-Forwarded-For gives the probe its own cache entry (a PlayStation
# has no OS token the parser knows, while Safari/ is recognised).
run_test "API: ip_cache keeps the raw user agent when the OS is unclassified" bash -c '
	ua="Mozilla/5.0 (PlayStation; PlayStation 5/2.26) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/13.0 Safari/605.1.15"
	curl -fsS --max-time 5 -X POST -H "X-Forwarded-For: 203.0.113.9" -H "User-Agent: $ua" -d "{\"messageType\":\"presence\",\"type\":\"join\",\"userId\":\"ua-probe\"}" "http://localhost/publish/presence/lobby" >/dev/null
	curl -fsS --max-time 5 "http://localhost/api/stats" | grep -qF "PlayStation 5/2.26"
'

# ChromeOS was previously unclassified because its user agent has no Linux token;
# it is now read from the X11 platform comment and stored as Chr. The probe needs
# its own masked block: obfuscateIp drops the last octet, so 203.0.113.10 would
# reuse the PlayStation entry the test above seeded for 203.0.113.9.
run_test "API: ip_cache classifies ChromeOS from the X11 platform token" bash -c '
	ua="Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0.0.0 Safari/537.36"
	curl -fsS --max-time 5 -X POST -H "X-Forwarded-For: 198.51.100.10" -H "User-Agent: $ua" -d "{\"messageType\":\"presence\",\"type\":\"join\",\"userId\":\"ua-probe-cros\"}" "http://localhost/publish/presence/lobby" >/dev/null
	curl -fsS --max-time 5 "http://localhost/api/stats" | grep -qF "|Chr|Chr"
'

run_test "API: Stats endpoint contains system_stats" bash -c '
	curl -fsS --max-time 5 "http://localhost/api/stats" | grep -q "\"system_stats\":"
'

# Presence heartbeat refreshes the snapshot registry without publishing to Nchan.
run_test "API: Presence heartbeat refreshes snapshot" bash -c '
	code=$(curl -sS -o /dev/null -w "%{http_code}" --max-time 5 -X POST -H "Content-Type: application/json" -d "{\"messageType\":\"presence\",\"type\":\"heartbeat\",\"userId\":\"hb-probe\",\"userName\":\"Heartbeat Probe\"}" "http://localhost/api/presence/heartbeat")
	[[ "$code" == "204" ]]
	curl -fsS --max-time 5 "http://localhost/api/online/presence" | grep -q "hb-probe"
	bad=$(curl -sS -o /dev/null -w "%{http_code}" --max-time 5 -X POST -H "Content-Type: application/json" -d "{}" "http://localhost/api/presence/heartbeat")
	[[ "$bad" == "400" ]]
'

run_test "API: Presence heartbeat publishes meaningful updates" bash -c '
	curl -fsS --max-time 5 -X POST -H "Content-Type: application/json" -d "{\"messageType\":\"presence\",\"type\":\"join\",\"userId\":\"hb-publish-probe\",\"userName\":\"Before Heartbeat\"}" "http://localhost/publish/presence/lobby" >/dev/null
	curl -fsS --max-time 8 "http://localhost/subscribe/presence/lobby" >/tmp/nchan-heartbeat-sub.out &
	SUB_PID=$!
	sleep 1
	code=$(curl -sS -o /dev/null -w "%{http_code}" --max-time 5 -X POST -H "Content-Type: application/json" -d "{\"messageType\":\"presence\",\"type\":\"heartbeat\",\"userId\":\"hb-publish-probe\",\"userName\":\"After Heartbeat\"}" "http://localhost/api/presence/heartbeat")
	wait $SUB_PID || true
	[[ "$code" == "204" ]] && grep -q "After Heartbeat" /tmp/nchan-heartbeat-sub.out
'

# The summary body carries a weak tag derived from its length, so a returning
# client revalidates after max-age with headers only. Takes the tag from the
# response rather than hardcoding it: the value moves whenever the lobby data
# does. Uses $BASE_URL so -p checks the deployed service too.
run_test "API: summary answers a conditional GET with 304" bash -c '
	first=$(curl -sS --max-time 10 -D - -o /dev/null "$1/api/summary")
	tag=$(printf "%s\n" "$first" | grep -i "^etag:" | tr -d "\r" | cut -d" " -f2-)
	if [ -z "$tag" ]; then echo "no ETag on the summary response"; exit 1; fi
	body=$(mktemp)
	code=$(curl -sS --max-time 10 -o "$body" -w "%{http_code}" -H "If-None-Match: $tag" "$1/api/summary")
	bytes=$(wc -c < "$body" | tr -d "[:space:]")
	rm -f "$body"
	echo "tag=$tag status=$code body_bytes=$bytes"
	[ "$code" = "304" ] || exit 1
	[ "$bytes" = "0" ] || { echo "304 carried a body"; exit 1; }
	# A tag the server did not issue must still get the full response.
	code=$(curl -sS --max-time 10 -o /dev/null -w "%{http_code}" -H "If-None-Match: W/\"0\"" "$1/api/summary")
	echo "unmatched tag status=$code"
	[ "$code" = "200" ]
' _ "$BASE_URL"

# CORS Tests
run_test "CORS: Health check contains Allow-Origin" bash -c '
	curl -sS -i --max-time 5 "http://localhost/health" | grep -qi "access-control-allow-origin: \*"
'

# cors.conf answers with the wildcard instead of echoing the request Origin,
# and no longer sends credentials or Vary: Origin with it.
run_test "CORS: Publisher OPTIONS contains Allow-Origin" bash -c '
	curl -sS -i --max-time 5 -X OPTIONS -H "Origin: http://test.com" -H "Access-Control-Request-Method: POST" "http://localhost/publish/presence/lobby" | grep -qi "access-control-allow-origin: \*"
'

run_test "CORS: Publisher POST contains Allow-Origin" bash -c '
	curl -sS -i --max-time 5 -X POST -H "Origin: http://test.com" -d "{\"messageType\":\"presence\",\"type\":\"join\",\"userId\":\"cors-probe\"}" "http://localhost/publish/presence/lobby" | grep -qi "access-control-allow-origin: \*"
'

run_test "CORS: Publisher response carries no credentials or Vary" bash -c '
	headers=$(curl -sS -i --max-time 5 -X POST -H "Origin: http://test.com" -d "{\"messageType\":\"presence\",\"type\":\"join\",\"userId\":\"cors-probe\"}" "http://localhost/publish/presence/lobby")
	! grep -qi "access-control-allow-credentials" <<<"$headers" && ! grep -qi "^vary: origin" <<<"$headers"
'

# nchan-owned locations (/subscribe/*, /publish/arena/*) take their CORS from
# nchan itself, with the policy pinned in nginx.conf to the same wildcard,
# no-credentials set as cors.conf. nchan does not answer HEAD on a subscriber,
# so the long-poll GET is captured while a frame is published.
run_test "CORS: Subscriber GET contains Allow-Origin" bash -c '
	curl -sS -i --max-time 5 -H "Origin: http://test.com" "http://localhost/subscribe/presence/lobby" >/tmp/nchan-cors-sub.out &
	SUB_PID=$!
	sleep 1
	curl -sS --max-time 5 -X POST -d "{\"messageType\":\"presence\",\"type\":\"join\",\"userId\":\"cors-probe\"}" "http://localhost/publish/presence/lobby" >/dev/null
	wait $SUB_PID
	grep -qi "access-control-allow-origin: \*" /tmp/nchan-cors-sub.out && ! grep -qi "access-control-allow-credentials" /tmp/nchan-cors-sub.out
'

run_test "CORS: Subscriber OPTIONS contains Allow-Origin" bash -c '
	curl -sS -i --max-time 5 -X OPTIONS -H "Origin: http://test.com" -H "Access-Control-Request-Method: GET" "http://localhost/subscribe/presence/lobby" | grep -qi "access-control-allow-origin: \*"
'

# Arena publishers send JSON, so the browser preflights them: nchan has to answer
# that itself now that the location carries no nginx CORS include.
run_test "CORS: Arena publisher OPTIONS contains Allow-Origin" bash -c '
	curl -sS -i --max-time 5 -X OPTIONS -H "Origin: http://test.com" -H "Access-Control-Request-Method: POST" -H "Access-Control-Request-Headers: content-type" "http://localhost/publish/arena/cors-arena" | grep -qi "access-control-allow-origin: \*"
'

run_test "CORS: Stats endpoint contains Allow-Origin" bash -c '
	curl -sS -I --max-time 5 "http://localhost/api/stats" | grep -qi "access-control-allow-origin: \*"
'

echo ""
echo "--- Result: $((total - failed))/$total passed ---"
[[ $failed -eq 0 ]]

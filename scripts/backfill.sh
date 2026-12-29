#!/usr/bin/env bash
# Loads patients from earlier days' IV schedules, one day at a time (three columns together).
#   scripts/backfill.sh 1 30      # yesterday back to 30 days ago
#   READ_SINCE=2026-12-22T17:00:00Z scripts/backfill.sh 1 30   # read again anyone not read since then
#   SKIP_SUNDAYS=1 scripts/backfill.sh 38 730                  # far back, to find patients who no longer come
# Visits of days more than 45 back are not kept on the site (KEEP_VISITS_DAYS): only the patients' prescriptions are.
set -euo pipefail
export AWS_DEFAULT_REGION="${REGION:-us-west-2}"
FN="$(aws cloudformation describe-stack-resource --stack-name "${STACK:-helixona-ivs}" --logical-resource-id SyncFunction \
  --query StackResourceDetail.PhysicalResourceId --output text)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
for d in $(seq "$1" "$2"); do
  if [ -n "${SKIP_SUNDAYS:-}" ] && [ "$(TZ=America/Los_Angeles date -d "-$d days" +%u)" = 7 ]; then continue; fi
  start="$(date +%s000)"
  for c in 1 2 3; do
    echo "{\"column\":$c,\"daysBack\":$d,\"readSince\":\"${READ_SINCE:-}\"}" > "$T/e.json"
    aws lambda invoke --function-name "$FN" --invocation-type Event --payload "fileb://$T/e.json" "$T/o" >/dev/null
  done
  for _ in $(seq 1 180); do
    sleep 6
    aws logs filter-log-events --log-group-name "/aws/lambda/$FN" --start-time "$start" --query 'events[].message' --output text > "$T/log"
    [ "$(grep -o 'platform.report' "$T/log" | wc -l)" -ge 3 ] && break
  done
  # Counts only.
  echo "day -$d: visits $(grep -o 'apptUpserted[^,]*' "$T/log" | grep -o '[0-9]*' | paste -sd+ | sed 's/$/+0/' | bc)," \
    "prescriptions $(grep -o 'rxUpserted[^,]*' "$T/log" | grep -o '[0-9]*' | paste -sd+ | sed 's/$/+0/' | bc)," \
    "unread $(grep -o 'unreadPatients[^,]*' "$T/log" | grep -o '[0-9]*' | paste -sd+ | sed 's/$/+0/' | bc), failed runs $(grep -c '"errorType"' "$T/log" || true)," \
    "left for lack of time $(grep -o 'out-of-time[^,}]*' "$T/log" | grep -o '[0-9]*' | paste -sd+ | sed 's/$/+0/' | bc)," \
    "day reached the slow way $(grep -o 'day-not-reached-directly[^,}]*' "$T/log" | grep -o '[0-9]*' | paste -sd+ | sed 's/$/+0/' | bc)"
done

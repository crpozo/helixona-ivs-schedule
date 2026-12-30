#!/usr/bin/env bash
# Loads patients from earlier days' IV schedules. Each day is three robot runs, one per IV column, started
# together; the script waits for their answers (a run takes up to 15 minutes) and prints counts only.
#   scripts/backfill.sh 1 30                                    # yesterday back to 30 days ago
#   READ_SINCE=2026-12-22T17:00:00Z scripts/backfill.sh 1 30   # read again anyone not read in full since then
#   SKIP_SUNDAYS=1 DAYS_AT_ONCE=2 scripts/backfill.sh 38 730    # far back, to find patients who no longer come
# Visits of days more than 45 back are not kept on the site (KEEP_VISITS_DAYS): only the patients' prescriptions are.
# DAYS_AT_ONCE: how many days are read at the same time (each is three eCW sessions). Default 1.
set -euo pipefail
export AWS_DEFAULT_REGION="${REGION:-us-west-2}"
export AWS_MAX_ATTEMPTS=1   # a run that is slow to answer must not be started a second time
FN="$(aws cloudformation describe-stack-resource --stack-name "${STACK:-helixona-ivs}" --logical-resource-id SyncFunction \
  --query StackResourceDetail.PhysicalResourceId --output text)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT

one_day() {
  local d="$1" c
  for c in 1 2 3; do
    echo "{\"column\":$c,\"daysBack\":$d,\"readSince\":\"${READ_SINCE:-}\"}" > "$T/$d-$c.in"
    { aws lambda invoke --function-name "$FN" --cli-read-timeout 960 --cli-connect-timeout 30 \
        --payload "fileb://$T/$d-$c.in" "$T/$d-$c.out" > "$T/$d-$c.status" 2>/dev/null || echo '{"FunctionError":"no answer"}' > "$T/$d-$c.status"; } &
  done
  wait
  # Counts only: nothing else of what the runs answered is printed.
  python3 -I - "$T" "$d" "$(TZ=America/Los_Angeles date -d "-$d days" +%F)" <<'PY'
import json, sys
folder, day, date = sys.argv[1:4]
total = {'visits': 0, 'prescriptions': 0, 'unread': 0, 'failed runs': 0, 'left for lack of time': 0, 'day reached the slow way': 0}
for column in '123':
    try:
        status = json.load(open(f'{folder}/{day}-{column}.status'))
        answer = json.load(open(f'{folder}/{day}-{column}.out'))
    except Exception:
        status, answer = {'FunctionError': 'no answer'}, {}
    result = answer.get('result') or {}
    if status.get('FunctionError') or not answer.get('ok'):
        total['failed runs'] += 1
        continue
    problems = result.get('problems') or {}
    total['visits'] += result.get('apptUpserted', 0)
    total['prescriptions'] += result.get('rxUpserted', 0)
    total['unread'] += result.get('unreadPatients', 0)
    total['left for lack of time'] += problems.get('out-of-time', 0) + problems.get('stopped-at-deadline', 0)
    total['day reached the slow way'] += problems.get('day-not-reached-directly', 0)
print(f'day -{day} ({date}): ' + ', '.join(f'{k} {v}' for k, v in total.items()), flush=True)
PY
  rm -f "$T/$d-"*
}

running=0
for d in $(seq "$1" "$2"); do
  if [ -n "${SKIP_SUNDAYS:-}" ] && [ "$(TZ=America/Los_Angeles date -d "-$d days" +%u)" = 7 ]; then continue; fi
  one_day "$d" &
  running=$((running + 1))
  if [ "$running" -ge "${DAYS_AT_ONCE:-1}" ]; then wait; running=0; fi
done
wait

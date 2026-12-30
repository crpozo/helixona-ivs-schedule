#!/usr/bin/env bash
# Loads patients from earlier days' IV schedules. Each day is three robot runs, one per IV column, started
# together. A run takes up to 15 minutes, longer than a waiting connection is sure to last, so the runs are
# started without waiting and their answers are read from the robot's log. Counts only are printed.
#   scripts/backfill.sh 1 30                                    # yesterday back to 30 days ago
#   READ_SINCE=2026-12-22T17:00:00Z scripts/backfill.sh 1 30   # read again anyone not read in full since then
#   SKIP_SUNDAYS=1 DAYS_AT_ONCE=2 scripts/backfill.sh 38 730    # far back, to find patients who no longer come
# Visits of days more than 75 back are not kept on the site (KEEP_VISITS_DAYS): only the patients' prescriptions are.
# DAYS_AT_ONCE: how many days are read at the same time (each is three eCW sessions). Default 1.
set -euo pipefail
export AWS_DEFAULT_REGION="${REGION:-us-west-2}"
export AWS_MAX_ATTEMPTS=1   # a run must not be started a second time
FN="$(aws cloudformation describe-stack-resource --stack-name "${STACK:-helixona-ivs}" --logical-resource-id SyncFunction \
  --query StackResourceDetail.PhysicalResourceId --output text)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT

exec python3 -I - "$FN" "$1" "$2" "$T" <<'PY'
import datetime, json, os, re, subprocess, sys, threading, time
from zoneinfo import ZoneInfo

fn, first, last, tmp = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
read_since = os.environ.get('READ_SINCE', '')
at_once = max(1, int(os.environ.get('DAYS_AT_ONCE') or 1))
skip_sundays = bool(os.environ.get('SKIP_SUNDAYS'))
group = f'/aws/lambda/{fn}'
WAIT_S = 18 * 60          # a run is cut by AWS at 15 minutes
today = datetime.datetime.now(ZoneInfo('America/Los_Angeles')).date()

def aws(*args):
    return subprocess.run(['aws', *args], capture_output=True, text=True, timeout=180)

def start(day, column):
    """Starts one run and gives back the id its log lines carry, or '' if it could not be started."""
    payload = f'{tmp}/{day}-{column}.in'
    with open(payload, 'w') as f:
        json.dump({'column': column, 'daysBack': day, 'readSince': read_since}, f)
    # The id is only in the answer's headers, which the CLI shows with --debug. Nothing of that output is printed.
    out = aws('lambda', 'invoke', '--function-name', fn, '--invocation-type', 'Event', '--payload', f'fileb://{payload}', '--debug', os.devnull)
    ids = re.findall(r"x-amzn-requestid['\"]?\s*:\s*['\"]?([0-9a-f-]{36})", out.stderr, re.I)
    return ids[-1] if out.returncode == 0 and ids else ''

def answer(run_id, since_ms):
    """What the run answered: its result, {} if it ended without one (it failed), None if nothing came in time."""
    ended, deadline = False, time.time() + WAIT_S
    while time.time() < deadline:
        time.sleep(5 if ended else 20)
        out = aws('logs', 'filter-log-events', '--log-group-name', group, '--start-time', str(since_ms),
                  '--filter-pattern', f'"{run_id}"', '--query', 'events[].message', '--output', 'json')
        try:
            lines = json.loads(out.stdout or '[]') if out.returncode == 0 else []
        except ValueError:
            lines = []
        report = False
        for text in lines:
            try:
                line = json.loads(text)
            except ValueError:
                continue
            report = report or line.get('type') == 'platform.report'
            said = line.get('message')
            if isinstance(said, str) and '"sync complete"' in said:
                try:
                    return json.loads(said)
                except ValueError:
                    pass
        if report and ended:
            return {}          # it ended, and one more look found no answer
        ended = report
    return None

def one_day(day):
    since_ms = int(time.time() * 1000) - 60_000
    answers = {}
    def run(column):
        run_id = start(day, column)
        answers[column] = answer(run_id, since_ms) if run_id else None
    threads = [threading.Thread(target=run, args=(c,)) for c in (1, 2, 3)]
    for t in threads: t.start()
    for t in threads: t.join()
    total = {'visits': 0, 'prescriptions': 0, 'named now': 0, 'unread': 0, 'failed runs': 0, 'left for lack of time': 0,
             'day reached the slow way': 0, 'recipe book not read': 0}
    for column in (1, 2, 3):
        got = answers.get(column)
        result = (got or {}).get('result') or {}
        if not got or not got.get('ok'):
            total['failed runs'] += 1
            continue
        problems = result.get('problems') or {}
        total['visits'] += result.get('apptUpserted', 0)
        total['prescriptions'] += result.get('rxUpserted', 0)
        total['named now'] += result.get('rxRenamed', 0)
        total['unread'] += result.get('unreadPatients', 0)
        total['left for lack of time'] += problems.get('out-of-time', 0) + problems.get('stopped-at-deadline', 0) + problems.get('full-read-left-for-later', 0)
        total['day reached the slow way'] += problems.get('day-not-reached-directly', 0)
        total['recipe book not read'] += problems.get('recipe-book-not-read', 0)
    # Counts only: nothing else of what the runs answered is printed.
    date = today - datetime.timedelta(days=day)
    print(f'day -{day} ({date}): ' + ', '.join(f'{k} {v}' for k, v in total.items()), flush=True)

days = [d for d in range(first, last + 1) if not (skip_sundays and (today - datetime.timedelta(days=d)).isoweekday() == 7)]
for i in range(0, len(days), at_once):
    batch = [threading.Thread(target=one_day, args=(d,)) for d in days[i:i + at_once]]
    for t in batch: t.start()
    for t in batch: t.join()
PY

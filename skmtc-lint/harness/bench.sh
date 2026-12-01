#!/bin/sh
# Times `skmtc-lint lint` on each spec: best of 3 runs per rule step, and
# the total. usage: harness/bench.sh <spec.json> [...]
set -eu
bin="$(dirname "$0")/../target/release/skmtc-lint"
timings="${TMPDIR:-/tmp}/skmtc-lint-bench.$$"
for spec in "$@"; do
  for run in 1 2 3; do
    SKMTC_LINT_TIMINGS=1 "$bin" lint "$spec" 2> "$timings.$run" > /dev/null || true
  done
  echo "== $(basename "$spec")"
  # Per step, the smallest of the three runs.
  cat "$timings.1" "$timings.2" "$timings.3" \
    | awk '{ ms = $1; $1 = ""; $2 = ""; step = substr($0, 3); if (!(step in best) || ms < best[step]) best[step] = ms }
           END { for (s in best) { total += best[s]; printf "%9.1f ms  %s\n", best[s], s } printf "%9.1f ms  TOTAL\n", total }' \
    | sort -rn | head -6
  rm -f "$timings.1" "$timings.2" "$timings.3"
done

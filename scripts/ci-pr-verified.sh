#!/usr/bin/env bash
set -euo pipefail

suite="$1"
app="$2"
shift 2
REQUIRED="$(printf '%s\n' "$@")" awk -F'\t' -v suite="$suite" -v app="$app" '
BEGIN {
  count = split(ENVIRON["REQUIRED"], names, "\n")
  for (i = 1; i <= count; i++) if (names[i] != "") need[names[i]] = 1
}
!($1 in need) || $4 == suite || $5 != app { next }
!($1 in newest) || $6 > newest[$1] { newest[$1] = $6; status[$1] = $2; conclusion[$1] = $3 }
END {
  verified = 1
  for (name in need) {
    if (!(name in newest)) {
      print name ": no run outside this one" > "/dev/stderr"
      verified = 0
    } else if (status[name] != "completed" || conclusion[name] != "success") {
      print name ": newest run outside this one is " status[name] "/" conclusion[name] > "/dev/stderr"
      verified = 0
    }
  }
  print (verified ? "true" : "false")
}'

#!/usr/bin/env bash
# Usage: post-deploy-check.sh <base-url>
#
# Live check after a deploy: each page below must answer 200. Retries cover
# the short delay before a fresh deployment is served everywhere.
#
# Env: CHECK_ATTEMPTS (default 12), CHECK_DELAY seconds (default 5).
# Exit: 0 all pass, 1 a page failed after retries, 2 bad usage.
set -euo pipefail

if [ "$#" -ne 1 ] || [ -z "$1" ]; then
    echo "usage: $0 <base-url>" >&2
    exit 2
fi

base="${1%/}"
attempts="${CHECK_ATTEMPTS:-12}"
delay="${CHECK_DELAY:-5}"
paths=(/ /about/ /contact/ /privacy/)

attempt=1
while [ "$attempt" -le "$attempts" ]; do
    failed=()
    for path in "${paths[@]}"; do
        code="$(curl -s -o /dev/null -w '%{http_code}' "$base$path" || true)"
        if [ "$code" = "200" ]; then
            echo "PASS $base$path -> 200"
        else
            failed+=("FAIL $base$path got '$code' wanted '200'")
        fi
    done
    if [ "${#failed[@]}" -eq 0 ]; then
        exit 0
    fi
    if [ "$attempt" -lt "$attempts" ]; then
        sleep "$delay"
    fi
    attempt=$((attempt + 1))
done

printf '%s\n' "${failed[@]}"
exit 1

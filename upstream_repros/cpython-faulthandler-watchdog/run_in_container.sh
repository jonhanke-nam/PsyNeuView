#!/bin/sh
# Runs the repro in Linux containers, never on the host: on a Mac a crash
# makes macOS write a crash report and show "Python quit unexpectedly" (#684).
# Needs podman (or docker as $ENGINE). Exit 139 = crashed (SIGSEGV);
# 137 = still running when stopped after 20 s (no crash).
set -u
ENGINE=${ENGINE:-podman}
HERE=$(cd "$(dirname "$0")" && pwd)
$ENGINE run --rm --user root -v "$HERE":/r:ro docker.io/library/python:3.13-slim sh -c '
  pip -q install uv >/dev/null 2>&1 && uv python install 3.12 3.13 3.14 >/dev/null 2>&1
  ulimit -c 0
  for v in 3.12 3.13 3.14; do  # uv builds: see the README, most of these do not crash
    p=$(uv python find $v); $p -V
    for i in 1 2 3; do timeout -s KILL 20 $p /r/repro_minimal.py 0.0005 5 >/dev/null 2>&1; echo "  watchdog dump: exit=$?"; done
    timeout -s KILL 20 $p /r/control_gil_dump.py >/dev/null 2>&1; echo "  dump holding the GIL: exit=$?"
  done'

#!/bin/bash
set -euo pipefail
umask 077
test "$PWD" = /lab
test "$(ip -o link show | wc -l)" = 1
ip -o link show lo | grep -q UP
test -z "$(ip route show)"
test ! -e /home
test ! -e /data
test ! -e /run/dbus/system_bus_socket
test ! -e /tmp/.X11-unix
test "$HOME" = /lab/browser-home
test "$PASEO_RELAY_ENABLED" = 0
test ! -e hosts.json
touch /lab/.isolated-sidebar-test
echo "PASS isolated mount, PID and loopback namespace"
ip -brief address
mkdir -p /lab/browser-home

function stopTestDaemons() {
  for h in A B; do
    if test -e "/lab/home-$h/paseo/paseo.pid"; then ./cmd "$h" daemon stop --force || true; fi
  done
}
trap stopTestDaemons EXIT
for h in A B; do
  mkdir -p "home-$h/paseo"
  printf '{"version":1,"daemon":{"relay":{"enabled":false}},"pluginsEnabled":true}\n' > "home-$h/paseo/config.json"
  ./cmd "$h" daemon run > "$h.log" 2>&1 &
done
for port in 44173 44174; do
  curl --retry 30 --retry-delay 1 --retry-connrefused -fs "http://127.0.0.1:$port/api/status" -o /dev/null
done
for h in A B; do
  for ((i=0; i<40; i++)); do
    if ./cmd "$h" --json daemon status 2>/dev/null | grep -q '"connectedDaemon": "reachable"'; then break; fi
    sleep .5
  done
  if [[ $i == 40 ]]; then echo "Isolated daemon $h never became ready" >&2; exit 1; fi
done
node seed.mjs
for h in A B; do
  if [[ "$1" == baseline ]]; then
    cp -r baseline "subject-$h"
    cp probe.tsx.in "subject-$h/index.client.tsx"
  else
    cp -r current "subject-$h"
  fi
  ./cmd "$h" plugin install "/lab/subject-$h" --id sidebar-plus-dev --json > "$h-install.json"
  ./cmd "$h" plugin ls sidebar-plus-dev --json | node -e '
    const [p]=JSON.parse(require("fs").readFileSync(0,"utf8"));
    if (p.id !== "sidebar-plus-dev" || p.status !== "running") throw Error(p.status);
    console.log("PASS",p.id,p.path,p.status);'
done
if [[ "$1" == baseline ]]; then
  node p0.mjs
  for h in A B; do
    mv "subject-$h" "probe-$h"
    cp -r current "subject-$h"
    ./cmd "$h" plugin reload sidebar-plus-dev >/dev/null
  done
fi
for testCase in browse mobile edits faults device guard variants preferences foreground icons rollback; do
  echo "Testing $testCase"
  node "$testCase.mjs"
done
if [[ "$1" == latest ]]; then node projectless.mjs; fi
if [[ -e next/node_modules/@getpaseo/cli/package.json ]]; then node upgrade.mjs; fi
SIDEBAR_TERMINAL_CASE=disposable node empty.mjs
echo "PASS $1 isolated integration suite"

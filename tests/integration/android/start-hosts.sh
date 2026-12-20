#!/bin/bash
set -euo pipefail
test "$(ip -o link show | wc -l)" = 1
ip -o link show lo | grep -q UP
test "$(hostname)" = sidebar-native-lab
test "$HOME" = /android-lab/home
test ! -e /home
test ! -e /data
test ! -e /dev/bus/usb
test -z "$(ip route show)"
cd /lab
touch .isolated-sidebar-test
export PATH=/lab/bin:/usr/bin:/usr/sbin HOME=/lab/browser-home PASEO_HOME=/lab/browser-home/paseo
export PASEO_RELAY_ENABLED=0 PASEO_DICTATION_ENABLED=0 PASEO_VOICE_MODE_ENABLED=0
umask 077
mkdir -p browser-home
for h in A B; do
  mkdir -p home-$h/paseo
  if [[ ! -e home-$h/paseo/config.json ]]; then
    printf '{"version":1,"daemon":{"relay":{"enabled":false}},"pluginsEnabled":true}\n' > "home-$h/paseo/config.json"
  fi
  if [[ ! -e subject-$h ]]; then cp -r current subject-$h; fi
  ./cmd "$h" daemon run > "$h.log" 2>&1 &
done
stopHosts() {
  ./cmd A daemon stop --force || true
  ./cmd B daemon stop --force || true
}
trap stopHosts EXIT
for h in A B; do
  for ((i=0; i<40; i++)); do
    if ./cmd "$h" --json daemon status 2>/dev/null | grep -q '"connectedDaemon": "reachable"'; then break; fi
    sleep .5
  done
  if [[ $i == 40 ]]; then echo "Isolated daemon $h never became ready" >&2; exit 1; fi
done
if [[ ! -e hosts.json ]]; then node seed.mjs; fi
for h in A B; do
  installed=$(./cmd "$h" plugin ls --json | node -e '
    const plugins = JSON.parse(require("fs").readFileSync(0, "utf8"));
    console.log(plugins.some((p) => p.id === "sidebar-plus-dev"));')
  if [[ "$installed" == false ]]; then
    ./cmd "$h" plugin install "/lab/subject-$h" --id sidebar-plus-dev >/dev/null
  fi
  ./cmd "$h" plugin ls sidebar-plus-dev --json | node -e '
    const [p] = JSON.parse(require("fs").readFileSync(0, "utf8"));
    if (p.id !== "sidebar-plus-dev" || p.status !== "running") throw Error(p.status);
    console.log("PASS", p.id, p.path, p.status);'
done
echo 'READY on 10.0.2.2:44173 and 10.0.2.2:44174 from guest'
wait

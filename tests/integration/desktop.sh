#!/bin/bash
# Pass a "baseline" or "latest" suite directory, an extracted app directory, its version,
# and optionally a directory containing an extracted Ubuntu Xvfb package tree.
set -euo pipefail
umask 077
if [[ "${1:-}" == --inside ]]; then
  test "$PWD" = /lab
  test ! -e /home
  test ! -e /data
  test ! -e /run/dbus/system_bus_socket
  test ! -e /tmp/.X11-unix
  test "$(ip -o link show | wc -l)" = 1
  test -z "$(ip route show)"
  ip -o link show lo | grep -q UP
  test ! -w /lab/app/Paseo.bin
  touch .isolated-sidebar-test
  mkdir -p /tmp/.X11-unix /run/user
  chmod 1777 /tmp/.X11-unix
  export DISPLAY=:93 XDG_RUNTIME_DIR=/run/user LIBGL_ALWAYS_SOFTWARE=1
  export __EGL_VENDOR_LIBRARY_FILENAMES=/usr/share/glvnd/egl_vendor.d/50_mesa.json
  export LD_LIBRARY_PATH=/lab/xvfb/usr/lib/x86_64-linux-gnu
  export PATH="/lab/xvfb/usr/bin:$PATH"
  Xvfb "$DISPLAY" -screen 0 1440x1000x24 -nolisten tcp -noreset -extension GLX > evidence/xvfb.log 2>&1 &
  displayPid=$!
  trap 'kill "$displayPid" 2>/dev/null || true' EXIT
  for ((i=0; i<80; i++)); do
    if xdpyinfo -display "$DISPLAY" >/dev/null 2>&1; then break; fi
    sleep .1
  done
  xdpyinfo -display "$DISPLAY" >/dev/null
  node desktop.mjs "$2" "$3"
  exit 0
fi
suite=$(realpath "$1")
app=$(realpath "$2")
version=$3
test -x "$app/Paseo.bin"
test -e "$suite/node_modules/@getpaseo/cli/package.json"
root=$(realpath "$(dirname "$0")/../..")
for source in client server shared assets index.client.tsx index.server.ts paseo-plugin.json package.json; do
  diff -qr "$root/$source" "$suite/current/$source"
done
dir=$(mktemp -d /tmp/sidebar-plus-desktop.XXXXXXXX)
echo "Desktop review directory $dir"
mkdir -p "$dir"/{evidence,e2e-profiles,user-data,home,paseo-home,xvfb}
xvfb=$(realpath "${4:-$dir/xvfb}")
cp "$(dirname "$0")"/{cmd,desktop.mjs,desktop.sh,seed.mjs,browser.mjs,checks.mjs} "$dir/"
printf '%s\n' '{"version":1,"settings":{"updates":{"mode":"off"},"notifications":{"playSound":false},"daemon":{"manageBuiltInDaemon":false,"keepRunningAfterQuit":false}},"migrations":{"legacyRendererSettingsImported":true,"daemonStopOnQuitDefaultApplied":true}}' > "$dir/user-data/desktop-settings.json"
printf '%s\n' '{"version":1,"daemon":{"relay":{"enabled":false}},"pluginsEnabled":false}' > "$dir/paseo-home/config.json"
for h in A B; do
  mkdir -p "$dir/home-$h/paseo"
  printf '%s\n' '{"version":1,"daemon":{"relay":{"enabled":false}},"pluginsEnabled":true}' > "$dir/home-$h/paseo/config.json"
  cp -r "$suite/current" "$dir/subject-$h"
done
for action in --new --cold-only; do
  bwrap --die-with-parent --unshare-user --unshare-net --unshare-pid --unshare-ipc --unshare-uts \
    --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64 --symlink usr/sbin /sbin \
    --ro-bind /etc /etc --dev /dev --proc /proc --tmpfs /tmp --tmpfs /run --bind "$dir" /lab --chdir /lab \
    --ro-bind "$suite/node_modules" /lab/node_modules --ro-bind "$suite/bin" /lab/bin \
    --ro-bind "$app" /lab/app --ro-bind "$xvfb" /lab/xvfb --clearenv --setenv PATH /lab/bin:/usr/bin:/usr/sbin \
    --setenv HOME /lab/home --setenv SHELL /bin/bash --setenv LANG C.UTF-8 --setenv USER lab \
    --setenv PASEO_HOME /lab/paseo-home --setenv PASEO_ELECTRON_USER_DATA_DIR /lab/user-data \
    --setenv PASEO_LISTEN 127.0.0.1:45173 --setenv PASEO_RELAY_ENABLED 0 \
    --setenv PASEO_DICTATION_ENABLED 0 --setenv PASEO_VOICE_MODE_ENABLED 0 \
    -- /bin/bash /lab/desktop.sh --inside "$version" "$action"
done

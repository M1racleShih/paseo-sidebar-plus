#!/bin/bash
set -eu
test "$(hostname)" = sidebar-native-lab
test "$HOME" = /android-lab/home
test ! -e /home
test ! -e /data
test ! -e /dev/bus/usb
test -z "$(ip route show)"
export LD_LIBRARY_PATH=/android-lab/qemu-root/usr/lib/x86_64-linux-gnu:/android-lab/qemu-root/usr/lib/x86_64-linux-gnu/android
exec /android-lab/qemu-root/usr/bin/adb -s 127.0.0.1:45555 "$@"

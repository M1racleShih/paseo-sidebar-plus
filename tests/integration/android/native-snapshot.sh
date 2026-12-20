#!/bin/bash
set -eu
test "$(hostname)" = sidebar-native-lab
test "$HOME" = /android-lab/home
test ! -e /home
test ! -e /data
test ! -e /dev/bus/usb
test -z "$(ip route show)"
cd /android-lab
name=${1:-current}
[[ "$name" =~ ^[A-Za-z0-9_-]+$ ]]
./native-commands.sh shell uiautomator dump /sdcard/sidebar-lab-ui.xml >/dev/null
./native-commands.sh exec-out cat /sdcard/sidebar-lab-ui.xml > "runtime/$name.xml"
cp "runtime/$name.xml" runtime/ui.xml
./native-commands.sh exec-out screencap -p > "runtime/$name.png"
python3 - <<'PY'
import xml.etree.ElementTree as E
for e in E.parse('runtime/ui.xml').iter('node'):
 if e.get('text') or e.get('content-desc'):
  print(e.get('resource-id'),repr(e.get('text')),repr(e.get('content-desc')),e.get('bounds'))
PY

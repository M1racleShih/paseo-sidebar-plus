#!/bin/bash
set -euo pipefail
test "$(hostname)" = sidebar-native-lab
test "$HOME" = /android-lab/home
test ! -e /home
test ! -e /data
test ! -e /dev/bus/usb
test -z "$(ip route show)"
cd /android-lab
prefix=${1:-native-smoke}
[[ "$prefix" =~ ^[A-Za-z0-9_-]+$ ]]
./native-snapshot.sh "$prefix-start" > "runtime/$prefix-start.txt"
python3 - <<'PY'
import subprocess
import xml.etree.ElementTree as E
nodes=list(E.parse('runtime/ui.xml').iter('node'))
menu=next((n for n in nodes if n.get('resource-id')=='menu-button'),None)
if menu is not None and menu.get('content-desc')=='Open menu':
 subprocess.run(['python3','native-ui.py','id','menu-button'],check=True)
PY
./native-snapshot.sh "$prefix-open" > "runtime/$prefix-open.txt"
for scope in A B A all; do
  target=$(python3 - "$scope" <<'PY'
import json,sys
scope=sys.argv[1]
print('sidebar-host-all' if scope=='all' else 'sidebar-host-'+json.load(open('/lab/hosts.json'))[scope]['serverId'])
PY
)
  python3 native-ui.py id "$target"
  ./native-snapshot.sh "$prefix-$scope" > "runtime/$prefix-$scope.txt"
  python3 - "$scope" <<'PY'
import json,sys
import xml.etree.ElementTree as E
scope=sys.argv[1]
nodes=list(E.parse('runtime/ui.xml').iter('node'))
ids=json.load(open('/lab/hosts.json'))
target='sidebar-host-all' if scope=='all' else 'sidebar-host-'+ids[scope]['serverId']
tab=next(n for n in nodes if n.get('resource-id')==target)
assert tab.get('selected')=='true'
for key in ('AB' if scope=='all' else scope):
 assert any(n.get('text')==key+' studio' for n in nodes)
if scope=='all':
 assert not any(n.get('content-desc','').startswith('Group ') and n.get('content-desc','').endswith(' actions') for n in nodes)
else:
 other='B' if scope=='A' else 'A'
 assert not any(n.get('text')==other+' studio' for n in nodes)
print('PASS actual native UI',scope)
PY
done

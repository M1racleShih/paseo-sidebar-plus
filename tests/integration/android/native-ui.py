import re
import subprocess
import sys
import xml.etree.ElementTree as E
from pathlib import Path
root=Path(__file__).resolve().parent
kind,value=sys.argv[1:3]
attr={'id':'resource-id','text':'text','desc':'content-desc'}[kind]
found=[e for e in E.parse(root/'runtime/ui.xml').iter('node') if e.get(attr)==value and e.get('enabled')=='true']
assert len(found)==1,[(e.get('text'),e.get('content-desc'),e.get('bounds')) for e in found]
coords=[int(n) for n in re.findall(r'\d+',found[0].get('bounds'))]
left,top,right,bottom=coords
assert right>left and bottom>top
subprocess.run([str(root/'native-commands.sh'),'shell','input','tap',str((left+right)//2),str((top+bottom)//2)],check=True)
print('Tapped',kind,value)

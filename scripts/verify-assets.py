from pathlib import Path
import hashlib, json, sys
destination,bcdice,*deps=map(Path,sys.argv[1:])
version=json.loads((destination/'index.json').read_bytes())
common=json.loads((destination/'core.json').read_bytes())
assert not set(common)&set(version['features'])
actual={key:value.encode('utf8') for key,value in common.items()}
for path,h in version['features'].items():
 b=(destination/path).read_bytes()
 assert hashlib.sha256(b).hexdigest()==h
 actual[path]=b
expected={}
for gem in (bcdice,*deps):
 for area in ('lib','i18n'):
  for p in (gem/area).rglob('*'):
   if p.is_file() and p.suffix in ('.rb','.yml','.yaml','.json'):
    n='app/'+p.relative_to(gem).as_posix()
    if n!='app/lib/bcdice/game_system.rb':
     assert n not in expected
     expected[n]=p.read_bytes()
assert actual.keys()==expected.keys()
assert all(actual[k]==v for k,v in expected.items())
print(version['version'],len(actual),'upstream-loaded files byte-for-byte identical; tests and bulk index intentionally not shipped')

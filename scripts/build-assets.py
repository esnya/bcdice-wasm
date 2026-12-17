"""Run from a dry extraction of pinned upstream gems, not from the JS port."""
from pathlib import Path
import hashlib, json, os, shutil, subprocess, sys
bcdice,*args=map(Path,sys.argv[1:])
dest,*gems=args
if dest.exists():raise ValueError("output must be a new directory")
files={}
for p in [bcdice,*gems]:
 for area in ('lib','i18n'):
  for f in sorted((p/area).rglob('*')):
   if not f.is_file():continue
   if f.suffix not in ('.rb','.yml','.yaml','.json'):continue
   n='app/'+f.relative_to(p).as_posix()
   assert n not in files,n
   data=f.read_bytes()
   # In-memory WASI UTF-8 roundtrip must preserve upstream bytes, not rewrite lines or encoding.
   assert data.decode('utf8').encode('utf8')==data,n
   files[n]=data
lib=[str(p.resolve()/'lib') for p in (bcdice,*gems)]
lib+=[str(p.resolve()/'lib/concurrent-ruby') for p in gems if (p/'lib/concurrent-ruby').is_dir()]
env=os.environ.copy(); env['RUBYLIB']=os.pathsep.join([*lib,env.get('RUBYLIB','')])
authority=json.loads(subprocess.check_output(['ruby',str(Path(__file__).with_name('index.rb'))],env=env))
prefix='app/lib/bcdice/game_system/'
children={n:v for n,v in files.items() if n.startswith(prefix) and n!=prefix+'DiceBot.rb'}
core={n:v.decode('utf8') for n,v in files.items() if n not in children and n!='app/lib/bcdice/game_system.rb'}
games={i:prefix+r+'.rb' for i,r in sorted(authority['games'].items())}
assert all(n in children or n in core for n in games.values())
dest.mkdir(parents=True)
hashes={}
for n,v in children.items():
 assert n.endswith('.rb'),f"non-Ruby game asset needs loader review: {n}"
 target=dest/n;target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(v)
 hashes[n]=hashlib.sha256(v).hexdigest()
def emit(n,data):
 (dest/n).write_bytes(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode('utf8'))
emit('core.json',core)
emit('index.json',dict(version=authority['version'],games=games,features=hashes,implicit=dict(sorted(authority['implicit'].items()))))
wasm=Path('node_modules/@ruby/3.4-wasm-wasi/dist/ruby+stdlib.wasm');shutil.copyfile(wasm,dest/'ruby.wasm')
print(json.dumps(dict(version=authority['version'],games=len(games),gameAssets=len(hashes),gameBytes=sum(map(len,children.values())),initialBytes={n:(dest/n).stat().st_size for n in ('ruby.wasm','core.json','index.json')},implicit=dict(sorted(authority['implicit'].items())))))

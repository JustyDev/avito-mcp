import json,zipfile,pathlib,sys
root=pathlib.Path(__file__).resolve().parents[1]
out=pathlib.Path(sys.argv[1]).resolve()
out.mkdir(exist_ok=True,parents=True)
ext=root/'extension'
files=[ext/p for p in ['manifest.json','popup.html','popup.js','worker.js','page.js']]+sorted((ext/'icons').glob('*.png'))
with zipfile.ZipFile(out/'avito-mcp-chrome.zip','w',8) as z:
 for p in files:
  if p.name=='manifest.json':
   m=json.loads(p.read_text())
   m.pop('key',None)
   z.writestr(p.name,json.dumps(m,ensure_ascii=False,indent=2))
  else:z.write(p,p.relative_to(ext))
with zipfile.ZipFile(out/'avito-mcp-source.zip','w',8) as z:
 for p in files+[root/n for n in ('README.md','.gitignore','package.json','package-lock.json','setup.js','integration.test.js','bridge.js','host.js','server.js')]+sorted((root/'store').glob('*')):
  if p.is_file() and not p.name.startswith('.'):z.write(p,'avito-mcp/'+str(p.relative_to(root)))

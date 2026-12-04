from pathlib import Path
import zipfile,hashlib,json,sys
root=Path(__file__).resolve().parents[1]; h=lambda x:hashlib.sha256(x).hexdigest();checks=[];modified=[]
if len(sys.argv)<2:raise SystemExit('Usage: python scripts/audit-realtime-113.py /path/to/v1.1.2.zip')
baseline=Path(sys.argv[1]);
with zipfile.ZipFile(baseline) as z:
 prefix=next(n[:n.index('packages/navigation/index.ts')] for n in z.namelist() if n.endswith('/packages/navigation/index.ts'))
 for f in sorted((root/'packages').rglob('*.ts')):
  rel=f.relative_to(root).as_posix();old=z.read(prefix+rel);new=f.read_bytes()
  if old!=new:modified.append(rel)
  if rel.startswith(('packages/navigation/','packages/storage/','packages/export/','packages/search/','packages/scan/')) or rel in ['packages/adapters/navigation.ts','packages/adapters/native-navigation.ts','packages/adapters/bridge.ts','packages/adapters/page-world.ts','packages/ui/workspace-styles.ts','packages/ui/final-presentation.ts','packages/ui/styles.ts','packages/core/views.ts']:
   checks.append({'path':rel,'baseline':h(old),'current':h(new),'unchanged':old==new})
 for name,rel,start,end in [('runtime-navigation-action','packages/ui/runtime.ts',"  if(name==='navigate'||name==='navigate-detail'){","  if(name==='resync')"),('runtime-native-start','packages/ui/runtime.ts',"   this.nav=new NavigationEngine(","  }\n  this.ui="),('modal-api','packages/ui/index.ts',' private dialog(', ' closeModal('),('timeline-layout','packages/ui/workspace-presentation.ts','  private layout()','  private marker('),('timeline-fisheye','packages/ui/workspace-presentation.ts','  private point(','  private hover('),('timeline-jump','packages/ui/workspace-presentation.ts','  private jump(','  private cancelHide(')]:
  old=z.read(prefix+rel).decode();new=(root/rel).read_text();a=old[old.index(start):old.index(end,old.index(start))];b=new[new.index(start):new.index(end,new.index(start))];checks.append({'path':rel,'block':name,'baseline':h(a.encode()),'current':h(b.encode()),'unchanged':a==b})
 report={'version':'1.1.3','baseline':'1.1.2','baselineArchiveSha256':h(baseline.read_bytes()),'modifiedSourceModules':modified,'protectedChecks':checks,'passed':all(c['unchanged'] for c in checks)}
out=root/'evidence/v113';out.mkdir(parents=True,exist_ok=True);(out/'protected-audit.json').write_text(json.dumps(report,indent=2));print('Protected checks:',len(checks),'passed:',sum(c['unchanged'] for c in checks),'modified:',modified);sys.exit(0 if report['passed'] else 1)

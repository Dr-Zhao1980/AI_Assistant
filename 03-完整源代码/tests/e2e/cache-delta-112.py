from pathlib import Path
from playwright.sync_api import sync_playwright
import json,os,sys
root=Path(__file__).resolve().parents[2];out=root/'evidence/v112';out.mkdir(exist_ok=True,parents=True)
s=(root/'dist/edge-extension/background.js').read_text();stop=s.index('var wt=new Me("ccn-extension-v1")');s=s[:stop]+'window.ccnDelta=nt;'
with sync_playwright() as pw:
 b=pw.chromium.launch(executable_path=os.environ.get('CCN_CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox']);p=b.new_page();p.set_content('<main></main>');p.add_script_tag(content=s)
 v=p.evaluate('''()=>{const a='old',q='new-q',r='new-a';const n={id:r,messageId:r,parentId:null,children:[],role:'assistant',content:'Latest response',contentType:'text',source:'dom',confidence:'observed',relation:'unknown',status:'streaming',createdAt:1,updatedAt:2,revision:1,attachments:[]};const delta={id:'fixture',scope:'account:synthetic',title:'Fixture',nodes:{[r]:n},currentNodeId:r,activePath:[a,q,r],livePendingIds:[q,r],livePendingAt:2,completeness:'complete',source:'network',updatedAt:2,lastRequestAt:1};const out=ccnDelta(delta,{scope:delta.scope,source:'network',requestStartedAt:1});return {path:out.activePath,head:out.currentNodeId,pending:out.livePendingIds,status:out.nodes[r].status,confidence:out.nodes[r].confidence,hash:out.nodes[r].contentHash,complete:out.completeness}}''');assert v['path']==['old','new-q','new-a'] and v['pending']==['new-q','new-a'] and v['status']=='streaming' and v['confidence']=='observed' and v['hash'] and v['complete']=='complete',v;print('PASS background sparse validation',v);b.close()
(out/'cache-delta-results.json').write_text(json.dumps({'scope':'Actual background bundle parser, synthetic sparse delta; database not opened','passed':True,'evidence':v},indent=2))

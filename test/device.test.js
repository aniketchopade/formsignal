// Device option: off by default, complete when on, stable per device.
const {chromium}=require('playwright');const http=require('http'),fs=require('fs');
const js=fs.readFileSync(__dirname+'/../formsignal.js');let beacons=[];
http.createServer((q,r)=>{let b='';q.on('data',x=>b+=x).on('end',()=>{
 if(q.url=='/js')return r.writeHead(200,{'content-type':'text/javascript'}),r.end(js);
 if(q.method=='POST'){if(q.url=='/s')beacons.push(JSON.parse(b));r.writeHead(200,{'content-type':'text/html'});return r.end('ok')}
 r.writeHead(200,{'content-type':'text/html','content-security-policy':"default-src 'none'; script-src 'self'; connect-src 'self'"});
 r.end(`<!DOCTYPE html><form id=f method=post action=/go><input name=a><button>Go</button></form><script src=/js data-endpoint=/s data-forms=form ${q.url=='/on'?'data-device data-terminal=store-12-till-3':''}></script>`)})}).listen(7050);
(async()=>{let bad=0;const check=(n,ok,x='')=>{if(!ok)bad++;console.log(ok?'ok  ':'FAIL',n,x)};
 const br=await chromium.launch({channel:'chromium',args:['--host-resolver-rules=MAP pos.test 127.0.0.1']});
 async function visit(url,opts={},init){const cx=await br.newContext(opts);if(init)await cx.addInitScript(init);const p=await cx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>['error','warning'].includes(m.type())&&!/favicon/.test(m.location().url)&&errs.push(m.text()));
  let field;p.on('request',r=>{if(r.url().endsWith('/go'))field=JSON.parse(new URLSearchParams(r.postData()).get('form_signal'))});
  await p.goto(url);const t=Date.now();const d=await p.evaluate(()=>FormSignal.getDevice());const ms=Date.now()-t;
  await p.fill('input','secretword');const n=beacons.length;await Promise.all([p.waitForURL('**/go'),p.click('button')]);for(let i=0;i<20&&beacons.length==n;i++)await p.waitForTimeout(50);
  const cookies=await cx.cookies();await cx.close();return{d,ms,errs,field,beacon:beacons[n],cookies}}
 const off=await visit('http://127.0.0.1:7050/off');
 check('off: nothing collected',off.d===null&&!('device'in off.beacon)&&!('terminal'in off.beacon)&&!('device'in off.field)&&!off.errs.length,off.errs);
 const a=await visit('http://127.0.0.1:7050/on'),b=await visit('http://127.0.0.1:7050/on');
 check('on: beacon and form field carry it',a.beacon.device.complete&&a.beacon.terminal=='store-12-till-3'&&a.field.device.deviceId==a.d.deviceId&&!a.errs.length&&!a.cookies.length,JSON.stringify(a.errs));
 check('typed text absent',!JSON.stringify([a.beacon,a.field]).includes('secretword'));
 check('same score with and without',off.beacon.score==a.beacon.score,off.beacon.score+' '+a.beacon.score);
 check('same device, new visit: same ID',a.d.deviceId&&a.d.deviceId==b.d.deviceId,a.d.deviceId);
 const rot=await visit('http://127.0.0.1:7050/on',{screen:{width:720,height:1280},viewport:{width:720,height:1200}});
 const dark=await visit('http://127.0.0.1:7050/on',{colorScheme:'dark',locale:'fr-FR',timezoneId:'Asia/Tokyo'});
 check('rotated screen: same ID',rot.d.screen.width==720&&rot.d.deviceId==a.d.deviceId);
 check('settings changed: same ID',dark.d.deviceId==a.d.deviceId&&dark.d.locale.timeZone=='Asia/Tokyo'&&dark.d.screen.darkMode);
 const other=await visit('http://127.0.0.1:7050/on',{screen:{width:1920,height:1080},viewport:{width:1000,height:700}});
 check('different screen: different ID',other.d.deviceId!=a.d.deviceId);
 const plain=await visit('http://pos.test:7050/on');
 check('plain http page still works',plain.d.complete&&plain.d.deviceId&&plain.d.browser.secureContext===false&&!plain.errs.length,JSON.stringify(plain.errs));
 check('unmanaged device: null',a.d.hardware.managed===null);
 const mg=await visit('http://127.0.0.1:7050/on',{},()=>Object.defineProperty(navigator,'managed',{value:{getSerialNumber:async()=>'SN1',getAnnotatedAssetId:async()=>'T-3',getAnnotatedLocation:async()=>{throw new Error('no')},getHostname:async()=>null}}));
 check('managed device (simulated)',mg.d.hardware.managed.serialNumber=='SN1'&&mg.d.hardware.managed.location===null&&mg.d.complete,JSON.stringify(mg.d.hardware.managed));
 console.log('ready in ms',a.ms,b.ms,plain.ms,'beacon bytes',JSON.stringify(a.beacon).length,'http id same as secure:',plain.d.deviceId==a.d.deviceId);
 console.log(JSON.stringify(a.d));
 const p=await br.newPage({viewport:{width:900,height:900}});const e=[];p.on('pageerror',x=>e.push(x.message));await p.goto('file://'+__dirname+'/../demo.html');await p.waitForTimeout(2500);check('demo',!e.length&&await p.locator('#d tr').count()>30,e);if(process.env.SHOT)await p.screenshot({path:process.env.SHOT,fullPage:true});
 console.log('failed',bad);await br.close();process.exit(bad?1:0)})().catch(e=>{console.log(e);process.exit(1)});

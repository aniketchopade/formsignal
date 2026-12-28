const P=+(process.env.PORT_OFFSET||0);
const {chromium}=require('playwright');const http=require('http'),fs=require('fs'),assert=require('assert');
const js=fs.readFileSync(process.env.LIB||__dirname+'/../formsignal.js');let beacons=[],posts=[];
const body=r=>new Promise(d=>{let b='';r.on('data',x=>b+=x).on('end',()=>d(b))});
http.createServer(async(q,r)=>{ if(q.method=='POST'){beacons.push({ct:q.headers['content-type'],b:JSON.parse(await body(q))});r.writeHead(204);return r.end()} r.writeHead(200,{'content-type':'text/javascript'});r.end(js)}).listen(7002+P);
const form=`<form id=f method=post action=/go style="margin:80px;width:400px"><p><input name=a style="width:300px;height:30px"><p style="margin-top:120px"><input name=b style="width:300px;height:30px"><p style="margin-top:120px"><button style="width:120px;height:36px">Go</button></form>`;
http.createServer(async(q,r)=>{ if(q.method=='POST'){posts.push(new URLSearchParams(await body(q)));return r.end('ok')}
 r.writeHead(200,{'content-type':'text/html','content-security-policy':`default-src 'none'; script-src http://127.0.0.1:${7002+P}; connect-src http://127.0.0.1:${7002+P}; style-src 'unsafe-inline'; form-action 'self'`});
 r.end(`<!DOCTYPE html><script src="http://127.0.0.1:${7002+P}/formsignal.js" data-endpoint="http://127.0.0.1:${7002+P}/s" data-site=t data-forms="#f"></script>${markup_(q.url)}`)}).listen(7001+P);
const markup_=u=>{const m=new URL(u,'http://x').searchParams.get('m');return m=='pw'?form.replace('name=b','name=b type=password'):m=='pre'?form.replace('name=a','name=a value=saved').replace('name=b','name=b value=saved'):m=='multi'?form.replace('<p style="margin-top:120px"><button','<p><input name=c><p><input name=d><p style="margin-top:120px"><button'):m=='preone'?form.replace('name=a','name=a value=US'):m=='signup'?form.replace('name=b','name=b type=password').replace('<p style="margin-top:120px"><button','<p><input name=c><p><input name=d><p style="margin-top:120px"><button'):m=='mark'?form.replace('<form','<form data-formsignal-prefilled'):form};
const R=(a,b)=>a+Math.random()*(b-a),sl=ms=>new Promise(r=>setTimeout(r,ms));
async function hmove(p,sel){const b=await p.locator(sel).boundingBox();const t={x:b.x+b.width*R(.2,.8),y:b.y+b.height*R(.25,.75)};const f=p.pos||{x:600,y:50},c={x:(f.x+t.x)/2+R(40,90),y:(f.y+t.y)/2+R(-60,60)};
 for(let i=1;i<=25;i++){const k=i/25,u=k*k*(3-2*k);await p.mouse.move((1-u)**2*f.x+2*u*(1-u)*c.x+u*u*t.x+R(-1,1),(1-u)**2*f.y+2*u*(1-u)*c.y+u*u*t.y+R(-1,1));await sl(R(6,16))}
 p.pos=t;await p.mouse.move(t.x,t.y);await sl(80);await p.mouse.down();await sl(R(60,110));await p.mouse.up()}
async function htype(p,t){for(const c of t){await p.keyboard.down(c);await sl(R(50,100));await p.keyboard.up(c);await sl(R(30,180))}}
const cases={
 fill:async p=>{await p.fill('[name=a]','Alice Smith');await p.fill('[name=b]','a@example.com');await p.click('button')},
 clickType:async p=>{await sl(1600);await p.click('[name=a]');await p.keyboard.type('Alice Smith');await p.click('[name=b]');await p.keyboard.type('a@example.com');await p.click('button')},
 clickTypeDelay:async p=>{await sl(1600);await p.click('[name=a]');await p.keyboard.type('Alice Smith',{delay:60});await p.click('[name=b]');await p.keyboard.type('a@example.com',{delay:60});await p.click('button')},
 linearMouse:async p=>{await sl(1600);await p.mouse.move(700,20);for(const q of['[name=a]','[name=b]','button']){const b=await p.locator(q).boundingBox();await p.mouse.move(b.x+20,b.y+9,{steps:25});await p.mouse.down();await sl(70);await p.mouse.up();if(q!='button')await htype(p,'hello')}},
 domOnly:async p=>{await p.evaluate(()=>{f.a.value='x';f.b.value='y';f.requestSubmit()})},
 HUMANLIKE_mouse:async p=>{await sl(1600);await hmove(p,'[name=a]');await htype(p,'Alice Smith');await hmove(p,'[name=b]');await htype(p,'a@example.com');await hmove(p,'button')},
 HUMANLIKE_keyboardOnly:async p=>{await sl(1600);await p.keyboard.down('Tab');await sl(70);await p.keyboard.up('Tab');await htype(p,'Alice Smith');await p.keyboard.down('Tab');await sl(70);await p.keyboard.up('Tab');await htype(p,'a@example.com');await p.keyboard.press('Enter')},
 HUMANLIKE_paste:async p=>{await sl(1600);await hmove(p,'[name=a]');await htype(p,'Alice');await p.keyboard.down('Shift');await sl(60);await p.keyboard.press('Home',{delay:70});await p.keyboard.up('Shift');await sl(150);await p.keyboard.press('Control+c',{delay:70});await hmove(p,'[name=b]');await p.keyboard.press('Control+v',{delay:70});await hmove(p,'button')},
};

cases.nativeSubmitCall=async p=>{await p.evaluate(()=>{f.a.value='x';f.submit()})};
cases.HUMANLIKE_touch=async p=>{await sl(1600);const c=await p.context().newCDPSession(p);for(const q of['[name=a]','[name=b]','button']){const b=await p.locator(q).boundingBox();const pt={x:b.x+b.width*R(.2,.8),y:b.y+b.height*R(.25,.75)};await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]});await sl(80);await c.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});if(q!='button'){await sl(200);await p.keyboard.insertText('hello there')}}};

const quiet=async(p,q='button')=>{await sl(1600);await hmove(p,q)};
const setAll=(p,ev)=>p.evaluate(ev=>{for(const e of[f.a,f.b]){e.value='zz9 injected';if(ev)for(const t of['input','change'])e.dispatchEvent(new Event(t,{bubbles:true}))}},ev);
// [run, options]; expected verdict with a clean browser environment
const N='nothing_suspicious',S='suspicious',B='bot';
const plan={fill:B,clickType:B,clickTypeDelay:B,linearMouse:S,domOnly:B,nativeSubmitCall:B,HUMANLIKE_mouse:N,HUMANLIKE_keyboardOnly:N,HUMANLIKE_paste:N,HUMANLIKE_touch:N};
Object.assign(cases,{
 injectSilent:async p=>{await sl(300);await setAll(p,false);await quiet(p)},
 injectWithEvents:async p=>{await sl(300);await setAll(p,true);await quiet(p)},
 injectReactStyle:async p=>{await sl(300);await setAll(p,true);await p.evaluate(()=>{for(const e of[f.a,f.b])e.setAttribute('value',e.value)});await quiet(p)},
 passwordManager:async p=>{await sl(300);await setAll(p,true);await quiet(p,'[name=a]');await hmove(p,'button')},
 passwordManagerUntouched:async p=>{await sl(300);await setAll(p,true);await quiet(p)},
 serverPrefilled:async p=>{await quiet(p,'[name=a]');await htype(p,'more');await hmove(p,'button')},
 serverPrefilledConfirmOnly:async p=>{await quiet(p)},
 latePrefillMarked:async p=>{await sl(300);await setAll(p,false);await quiet(p)},
 datePicker:async p=>{await quiet(p,'[name=a]');await htype(p,'Alice Smith');await hmove(p,'[name=b]');await p.evaluate(()=>{f.b.value='2026-12-27'});await hmove(p,'button')},
 zipLookup:async p=>{await quiet(p,'[name=a]');await htype(p,'10001');await p.evaluate(()=>{f.b.value='New York'});await hmove(p,'button')},
 dictation:async p=>{await quiet(p,'[name=a]');await sl(1200);await p.keyboard.insertText('hello there');await hmove(p,'[name=b]');await sl(1200);await p.keyboard.insertText('hello again');await hmove(p,'button')},
 electronHuman:cases.HUMANLIKE_mouse,
});
Object.assign(plan,{injectSilent:B,injectWithEvents:S,injectReactStyle:S,passwordManager:N,passwordManagerUntouched:'not_enough_data',serverPrefilled:N,serverPrefilledConfirmOnly:'not_enough_data',latePrefillMarked:'not_enough_data',datePicker:N,zipLookup:N,dictation:N,electronHuman:N});
const set=(p,names,ev)=>p.evaluate(([ns,ev])=>{for(const n of ns){f[n].value='zz9';if(ev)for(const t of['input','change'])f[n].dispatchEvent(new Event(t,{bubbles:true}))}},[names,ev]);
Object.assign(cases,{
 clickThenInject:async p=>{await quiet(p,'[name=a]');await hmove(p,'[name=b]');await setAll(p,false);await hmove(p,'button')},
 clickThenInjectEvents:async p=>{await quiet(p,'[name=a]');await hmove(p,'[name=b]');await setAll(p,true);await hmove(p,'button')},
 injectWhileFocused:async p=>{await quiet(p,'[name=a]');await set(p,['a']);await hmove(p,'[name=b]');await set(p,['b']);await hmove(p,'button')},
 tabThenInject:async p=>{await sl(1600);for(const n of['a','b']){await p.keyboard.press('Tab',{delay:70});await set(p,[n]);await sl(150)}await p.keyboard.press('Tab',{delay:70});await hmove(p,'button')},
 clickSomeInjectAll:async p=>{await quiet(p,'[name=a]');await hmove(p,'[name=b]');await set(p,['a','b','c','d']);await hmove(p,'button')},
 injectAllFour:async p=>{await set(p,['a','b','c','d']);await quiet(p)},
 addressLookup:async p=>{await quiet(p,'[name=a]');await htype(p,'10 Main St');await set(p,['b','c','d']);await hmove(p,'button')},
 defaultPlusInject:async p=>{await sl(300);await set(p,['b']);await quiet(p)},
 signupInject:async p=>{await sl(300);await set(p,['a','b'],true);await set(p,['c','d']);await quiet(p)},
 fakeLoadEvent:async p=>{await sl(300);await setAll(p,false);await p.evaluate(()=>{window.dispatchEvent(new Event('load'));document.dispatchEvent(new Event('DOMContentLoaded'))});await quiet(p)},
});
Object.assign(plan,{clickThenInject:S,clickThenInjectEvents:S,injectWhileFocused:S,tabThenInject:S,clickSomeInjectAll:S,injectAllFour:B,addressLookup:N,defaultPlusInject:B,signupInject:B,fakeLoadEvent:B});
const spoof={
 envPatchedGetter:()=>Object.defineProperty(Navigator.prototype,'webdriver',{get:()=>false}),
 envOwnProperty:()=>Object.defineProperty(navigator,'webdriver',{get:()=>undefined}),
 envDeleted:()=>{delete Navigator.prototype.webdriver},
 envProxiedGetter:()=>{const d=Object.getOwnPropertyDescriptor(Navigator.prototype,'webdriver');Object.defineProperty(Navigator.prototype,'webdriver',{...d,get:new Proxy(d.get,{apply:()=>false})})},
 envPatchedPlatform:()=>Object.defineProperty(Navigator.prototype,'platform',{get:()=>'Linux x86_64'}),
};
for(const n of[...Object.keys(spoof),'envWindowsUA','envSoftwareGraphics'])cases[n]=cases.HUMANLIKE_mouse;
cases.fixedDelayWithPauses=async p=>{await quiet(p,'[name=a]');for(const c of['Alice',' Smith']){await p.keyboard.type(c,{delay:60});await sl(700)}await hmove(p,'[name=b]');await sl(900);await p.keyboard.type('a@example.com',{delay:60});await hmove(p,'button')};
Object.assign(plan,{envPatchedGetter:B,envOwnProperty:B,envDeleted:B,envProxiedGetter:B,envPatchedPlatform:S,envWindowsUA:S,envSoftwareGraphics:N,fixedDelayWithPauses:S});
const markup={clickSomeInjectAll:'multi',injectAllFour:'multi',addressLookup:'multi',defaultPlusInject:'preone',signupInject:'signup',passwordManager:'pw',passwordManagerUntouched:'pw',serverPrefilled:'pre',serverPrefilledConfirmOnly:'pre',latePrefillMarked:'mark'};
(async()=>{const br=await chromium.launch(),cleanBr=await chromium.launch({args:['--disable-blink-features=AutomationControlled']});let bad=0;
 const UA=(await (await br.newPage()).evaluate(()=>navigator.userAgent)).replace('Headless','');
 async function one(n,clean){const cx=await (clean?cleanBr:br).newContext({hasTouch:n.includes('touch'),...(clean?{userAgent:n=='envWindowsUA'?UA.replace('X11; Linux x86_64','Windows NT 10.0; Win64; x64'):UA+(n=='electronHuman'?' Electron/33.0.0':'')}:{})});
  if(clean&&n!='envSoftwareGraphics')await cx.addInitScript(()=>{const g=WebGLRenderingContext.prototype.getParameter;WebGLRenderingContext.prototype.getParameter=function(p){return p===37446?'ANGLE (Intel, UHD Graphics 630)':g.call(this,p)}}); // this machine has no GPU
  if(clean&&spoof[n])await cx.addInitScript(spoof[n]);
  const p=await cx.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));p.on('console',m=>m.type()=='error'&&!/favicon/.test(m.text()+m.location().url)&&errs.push(m.text()));
  let b;p.on('request',r=>{if(r.url().endsWith('/go'))b=JSON.parse(new URLSearchParams(r.postData()).get('form_signal'))});
  await p.goto('http://127.0.0.1:'+(7001+P)+'/secretpath?secret=1&m='+(markup[n]||''));await Promise.all([p.waitForURL('**/go'),cases[n](p)]);await sl(300);
  const bs=beacons.filter(x=>x.b.id==b?.id);
  const ok=b&&bs.length==(n=='nativeSubmitCall'?0:1)&&!errs.length&&!/secret|Alice|example|hello|zz9|York/.test(JSON.stringify([b,bs]))&&b.score<=.95&&Math.abs(Math.min(b.behaviourScore*b.environmentScore,.95)-b.score)<.0006&&b.score>0&&b.verdict==(clean?plan[n]:'bot');
  if(!ok)bad++;console.log(ok?'ok  ':'FAIL',n.padEnd(28),clean?'clean  ':'default',b?.score,b?.verdict,b?.reasons.join(),errs.join('|'),ok?'':JSON.stringify(b?.features));await cx.close()}
 const q=Object.keys(plan).filter(n=>!process.env.ONLY||new RegExp(process.env.ONLY).test(n)).flatMap(n=>process.env.REPEAT?Array(+process.env.REPEAT).fill([n,true]):[[n,true],[n,true],[n,false]]);
 await Promise.all([...Array(14)].map(async()=>{let x;while(x=q.shift())await one(...x)}));
 const p=await br.newPage({viewport:{width:900,height:900}});const e=[];p.on('pageerror',x=>e.push(x.message));await p.goto('file://'+__dirname+'/../demo.html');
 const v0=await p.evaluate(()=>FormSignal.getResult().score);
 await hmove(p,'[name=name]');await htype(p,'Test Person');await p.evaluate(()=>FormSignal.reset());const rs=await p.evaluate(()=>FormSignal.getResult().features);
 if(rs.fieldsPrefilled!=1||rs.fieldsSilent)bad++;await hmove(p,'button');await sl(300);console.log('demo errs',e,'untouched score',v0,await p.textContent('#done'));
 const m=require('../formsignal.js').FormSignal;assert(m.init()&&m.getResult()===null);console.log('bad',bad);await br.close();await cleanBr.close();process.exit(bad?1:0)})();

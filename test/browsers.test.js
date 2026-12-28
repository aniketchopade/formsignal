// What real browsers report about themselves must not count as a mismatch.
const {chromium}=require('playwright');const fs=require('fs');
const M='Mozilla/5.0 ',W=M+'(Windows NT 10.0; Win64; x64) ',K='AppleWebKit/537.36 (KHTML, like Gecko) ',A=' AppleWebKit/605.1.15 (KHTML, like Gecko) ';
const h=(platform,v,b='Google Chrome')=>({platform,mobile:false,brands:[{brand:'Chromium',version:v},{brand:b,version:v}]});
const list={ // ua, navigator.platform, userAgentData, expected mismatch
 'iPad Safari (desktop mode)':[M+'(Macintosh; Intel Mac OS X 10_15_7)'+A+'Version/18.5 Safari/605.1.15','MacIntel',undefined,0],
 'iPad app web view':[M+'(iPad; CPU OS 18_5 like Mac OS X)'+A+'Mobile/15E148','iPad',undefined,0],
 'iPad app web view, Mac platform':[M+'(iPad; CPU OS 18_5 like Mac OS X)'+A+'Mobile/15E148','MacIntel',undefined,0],
 'iPad Chrome':[M+'(iPad; CPU OS 18_5 like Mac OS X)'+A+'CriOS/140.0.0.0 Mobile/15E148 Safari/604.1','iPad',undefined,0],
 'Windows Chrome':[W+K+'Chrome/140.0.0.0 Safari/537.36','Win32',h('Windows','140'),0],
 'Windows Edge':[W+K+'Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0','Win32',h('Windows','140','Microsoft Edge'),0],
 'Windows Chrome over http':[W+K+'Chrome/140.0.0.0 Safari/537.36','Win32',undefined,0],
 'Windows Firefox':[M+'(Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0','Win32',undefined,0],
 'Windows Electron app':[W+K+'pos/2.1 Chrome/138.0.7204.35 Electron/37.1.0 Safari/537.36','Win32',h('Windows','138'),0],
 'Android Chrome':[M+'(Linux; Android 10; K) '+K+'Chrome/140.0.0.0 Mobile Safari/537.36','Linux armv81',h('Android','140'),0],
 'Android desktop site':[M+'(X11; Linux x86_64) '+K+'Chrome/140.0.0.0 Safari/537.36','Linux armv81',h('Android','140'),0],
 'ChromeOS':[M+'(X11; CrOS x86_64 14541.0.0) '+K+'Chrome/140.0.0.0 Safari/537.36','Linux x86_64',h('Chrome OS','140'),0],
 'SPOOF Windows on Linux':[W+K+'Chrome/140.0.0.0 Safari/537.36','Linux x86_64',h('Linux','140'),1],
 'SPOOF iPad on Linux':[M+'(iPad; CPU OS 18_5 like Mac OS X)'+A+'Mobile/15E148','Linux x86_64',undefined,1],
 'SPOOF old version':[W+K+'Chrome/120.0.0.0 Safari/537.36','Win32',h('Windows','140'),1]};
const Mac=M+'(Macintosh; Intel Mac OS X 10_15_7)'+A,Pad=M+'(iPad; CPU OS 18_5 like Mac OS X)'+A;
const where={ // ua, platform, touch points, standalone, message handlers, expected
 'iPad Safari':[Mac+'Version/18.5 Safari/605.1.15','MacIntel',5,false,false,'safari'],
 'iPad Safari, mobile site':[Pad+'Version/18.5 Mobile/15E148 Safari/604.1','iPad',5,false,false,'safari'],
 'iPad home-screen app':[Mac.trim(),'MacIntel',5,true,false,'home_screen_app'],
 'iPad app web view':[Pad+'Mobile/15E148','iPad',5,undefined,false,'app_web_view'],
 'iPad app web view, desktop mode':[Mac.trim(),'MacIntel',5,undefined,false,'app_web_view'],
 'iPad app copying Safari name':[Mac+'Version/18.5 Safari/605.1.15','MacIntel',5,false,true,'app_web_view'],
 'iPad Chrome':[Pad+'CriOS/140.0.0.0 Mobile/15E148 Safari/604.1','iPad',5,false,true,'other_browser'],
 'iPad Edge':[Pad+'Version/18.0 EdgiOS/140.0.0.0 Mobile/15E148 Safari/605.1.15','iPad',5,false,true,'other_browser'],
 'iPhone Safari':[M+'(iPhone; CPU iPhone OS 18_5 like Mac OS X)'+A+'Version/18.5 Mobile/15E148 Safari/604.1','iPhone',5,false,false,'safari'],
 'Mac Safari':[Mac+'Version/18.5 Safari/605.1.15','MacIntel',0,undefined,false,null],
 'Windows touch till':[W+K+'Chrome/140.0.0.0 Safari/537.36','Win32',10,undefined,false,null]};
(async()=>{const br=await chromium.launch();let bad=0;for(const[n,[ua,pl,d,want]]of Object.entries(list)){const p=await br.newPage();await p.evaluate(([ua,pl,d])=>{for(const[k,v]of[['userAgent',ua],['platform',pl],['userAgentData',d]])Object.defineProperty(navigator,k,{value:v})},[ua,pl,d]);await p.addScriptTag({content:fs.readFileSync(__dirname+'/../formsignal.js','utf8')+';FormSignal.init({})'});const r=await p.evaluate(()=>FormSignal.getResult().reasons);const ok=r.includes('user_agent_mismatch')==!!want;if(!ok)bad++;console.log(ok?'ok  ':'FAIL',n);await p.close()}for(const[n,[ua,pl,tp,sa,mh,want]]of Object.entries(where)){const p=await br.newPage();await p.evaluate(([ua,pl,tp,sa,mh])=>{for(const[k,v]of[['userAgent',ua],['platform',pl],['maxTouchPoints',tp],['standalone',sa],['userAgentData',undefined]])Object.defineProperty(navigator,k,{value:v});if(mh)window.webkit={messageHandlers:{}}},[ua,pl,tp,sa,mh]);await p.addScriptTag({content:fs.readFileSync(__dirname+'/../formsignal.js','utf8')+';FormSignal.init({})'});const r=await p.evaluate(()=>FormSignal.getResult());const ok=r.openedIn===want&&!r.reasons.includes('user_agent_mismatch');if(!ok)bad++;console.log(ok?'ok  ':'FAIL','opened in:',n,r.openedIn);await p.close()}console.log('failed',bad);await br.close()})();

// The main road of the desktop app against a made-up mail server on this computer (test/e2e/run.sh starts it): an account,
// a mail with a file, a reply, delete, undo, archive, star, new mail, close and open again. No real account is touched.
const {_electron}=require(process.env.PLAYWRIGHT || 'playwright'),fs=require('fs');const path=require('path'),A=path.resolve(process.env.APP||path.join(__dirname,'../..')),T=process.env.E2E_DIR,X=path.resolve(__dirname,'../../node_modules/electron/dist/electron'),D=T+'/data';fs.rmSync(D,{recursive:true,force:true});fs.mkdirSync(D);
const go=()=>_electron.launch({executablePath:X,args:['-r',__dirname+'/plain-keys.cjs','--no-sandbox','--password-store=basic','--lang=en-GB',A,'--user-data-dir='+D],env:{...process.env,NODE_EXTRA_CA_CERTS:T+'/ca.crt'}});
const bad=[],ok=(n,v,x='')=>{if(!v)bad.push(n);console.log(v?'OK  ':'FAIL',n,x)};const zz=ms=>new Promise(r=>setTimeout(r,ms));
const until=async(f,ms=9000)=>{const t=Date.now();let v;while(Date.now()-t<ms){v=await f().catch(()=>0);if(v)return [v,Date.now()-t];await zz(120)}return [v,ms]};
const {ImapFlow}=require('module').createRequire(A+'/dist/main.js')('imapflow');
const srv=async(u,f)=>{const c=new ImapFlow({host:'localhost',port:4993,secure:true,auth:{user:u,pass:u==='alex'?'pw1':'pw2'},logger:false,tls:{rejectUnauthorized:false}});await c.connect();const r=await f(c);await c.logout();return r};
const subj=(u,b)=>srv(u,async c=>{await c.mailboxOpen(b);const o=[];if(c.mailbox.exists)for await(const m of c.fetch('1:*',{envelope:true,flags:true}))o.push([m.envelope.subject,[...m.flags].join(' ')]);return o});
(async()=>{let app=await go();const er=[];const hook=(a)=>{a.on('window',w=>w.on('pageerror',e=>er.push(e.message)))};hook(app);let p=await app.firstWindow();p.on('pageerror',e=>er.push(e.message));
await p.waitForLoadState();await p.evaluate(v=>localStorage.setItem('roarmail-news-seen',v),require(A+'/package.json').version);
ok('version',true,await app.evaluate(({app})=>app.getVersion()));
const cfg={email:'alex@test.example',displayName:'Alex',username:'alex',imapHost:'localhost',imapPort:4993,imapTls:'tls',smtpHost:'localhost',smtpPort:4465,smtpTls:'tls',provider:'imap'};
await p.evaluate(()=>window.roarmail.setSetting?.('shareBlocks','false')).catch(()=>{});
const wrong=await p.evaluate(c=>window.roarmail.testAccount(c,'wrong'),cfg);ok('wrong password is said',!wrong.ok,wrong.error);
const good=await p.evaluate(c=>window.roarmail.testAccount(c,'pw1'),cfg);ok('test account',good.ok,good.error||'');
await p.evaluate(c=>window.roarmail.addAccount(c,'pw1'),cfg);await p.reload();
let [n,t]=await until(()=>p.locator('.rows .swipe').count());ok('mail arrives',n>0,t+' ms');
[n,t]=await until(async()=>{const r=await p.evaluate(()=>window.roarmail.search('Mail number 5'));return r.length});ok('all in',n>0,t+'ms');
const row=s=>p.locator('.rows .swipe',{hasText:s}).first();
await row('Γύρισμα Παρασκευής').click();let [b]=await until(async()=>(await Promise.all(p.frames().map(f=>f.evaluate(()=>document.body.innerText).catch(()=>'')))).join(' ').includes('έρχεσαι στις'));ok('opens and shows its words',b);
ok('its script did not run',!(await Promise.all(p.frames().map(f=>f.evaluate(()=>window.HACK).catch(()=>0)))).some(Boolean));
[b]=await until(async()=>(await subj('alex','INBOX')).some(([s,f])=>s==='Γύρισμα Παρασκευής'&&f.includes('Seen')));ok('read on the server',b);
await p.screenshot({path:T+'/e1.png'});
const file=D+'/συμβόλαιο.pdf';fs.writeFileSync(file,'%PDF test attachment');
await p.evaluate(async f=>{const a=(await window.roarmail.accounts())[0];await window.roarmail.send({accountId:a.id,to:'maria@test.example',bcc:'hidden@else.example',subject:'Με συνημμένο',html:'<p>Καλημέρα Μαρία</p>',text:'Καλημέρα Μαρία',attachments:[f]})},file);
[b,t]=await until(async()=>(await subj('maria','INBOX')).some(x=>x[0]==='Με συνημμένο'),20000);ok('sent, reached the other side',b,t+' ms');
const eml=fs.existsSync(T+'/last.eml')?fs.readFileSync(T+'/last.eml','utf8'):'';ok('attachment in it, Bcc hidden',/attachment/.test(eml)&&!/hidden@else/.test(eml));
[b]=await until(async()=>(await subj('alex','Sent')).some(x=>x[0]==='Με συνημμένο'));ok('copy in Sent',b);
// a reply through the window
await row('Γύρισμα Παρασκευής').click();await zz(400);await p.keyboard.press('r');let cw=p;let [c]=await until(async()=>{for(const w of app.windows())if(await w.locator('.composer [contenteditable=true]').count()){cw=w;return 1}},7000);ok('reply opens',c,app.windows().length+' windows');
if(c){await cw.locator('.composer [contenteditable=true]').first().click();await cw.keyboard.type('Ναι, στις 08:00.');await zz(300);await cw.screenshot({path:T+'/e2.png'});ok('reply subject',/Re: Γύρισμα/.test(await cw.locator('input').evaluateAll(a=>a.map(x=>x.value).join('|'))+await cw.locator('.composer').innerText()));await cw.keyboard.press('Control+Enter');[b,t]=await until(async()=>(await fs.promises.readFile(T+'/smtp.log','utf8')).includes('p2@north.example'),15000);ok('reply sent',b,t+' ms');}
await p.bringToFront();
// delete + undo, archive
await row('Mail number 297').click();await zz(300);await p.keyboard.press('#');await zz(500);ok('delete: off the list',!(await row('Mail number 297').count()));await p.keyboard.press('z');[b]=await until(()=>row('Mail number 297').count());ok('undo brings it back',b);
await row('Mail number 296').click();await zz(300);await p.keyboard.press('#');[b,t]=await until(async()=>(await subj('alex','Trash')).some(x=>x[0]==='Mail number 296'),20000);ok('delete reaches the server Trash',b,t+' ms');
await row('Mail number 295').click();await zz(300);await p.keyboard.press('e');[b,t]=await until(async()=>(await subj('alex','Archive')).some(x=>x[0]==='Mail number 295'),20000);ok('archive reaches the server',b,t+' ms');
await row('Mail number 294').click();await zz(300);await p.keyboard.press('s');[b]=await until(async()=>(await subj('alex','INBOX')).some(([s,f])=>s==='Mail number 294'&&f.includes('Flagged')));ok('star reaches the server',b);
// new mail lands by itself
const t0=Date.now();await srv('alex',c=>c.append('INBOX','From: New <new@x.example>\r\nTo: alex@test.example\r\nSubject: Just landed\r\nDate: '+new Date().toUTCString()+'\r\nMessage-ID: <n1@x>\r\n\r\nHi'));[b]=await until(()=>row('Just landed').count(),15000);ok('new mail shows by itself',b,(Date.now()-t0)+' ms');
await app.close();ok('safety copy at quit',fs.existsSync(D+'/safety.json'));
app=await go();hook(app);p=await app.firstWindow();const t1=Date.now();await p.waitForSelector('.rows .swipe',{timeout:9000}).catch(()=>{});ok('opens again with its mail',await row('Just landed').count(),(Date.now()-t1)+' ms');await p.screenshot({path:T+'/e3.png'});await app.close();ok('no page errors',!er.length,er.join(' | ').slice(0,300))})().catch(e=>{bad.push('stop');console.log('STOP',e.message.slice(0,400))}).finally(()=>process.exit(bad.length?1:0))

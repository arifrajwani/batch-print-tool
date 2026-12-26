'use strict';
const get=id=>document.getElementById(id);
const GATE='m2-batch-r1-rc01-dummy-pass';
const JOURNAL='m2-batch-r1-physical-check-v1';
const DEMO_IDS=['DEMO-01','DEMO-02','DEMO-03','DEMO-04','DEMO-05'];
const model=Object.freeze({name_prefixes:['M2'],task:'b1',density:4,label_type:1,speed:1});
const size=Object.freeze({w_px:Layout.W,h_px:Layout.H,offset_y_px:0});
const onLocal=['localhost','127.0.0.1','[::1]'].includes(location.hostname);
const deployed=window.BATCH_PRINT_DEPLOYMENT_URL;
const canonical=location.protocol==='https:'?new URL(location.pathname.replace(/index\.html$/,''),location.origin).href:'';
const validHost=window.top===self&&window.isSecureContext&&(onLocal||(location.protocol==='https:'&&canonical===deployed));
if(window.top!==self){get('app').hidden=true;get('standalone').hidden=false;}
const offerWaiver=validHost&&new URLSearchParams(location.search).get('one-batch-waiver')==='1';
const policy=(document.permissionsPolicy||document.featurePolicy);
const hasRadio=validHost&&(!policy||policy.allowsFeature('bluetooth'))&&typeof Niimbot!=='undefined'&&Niimbot.isSupported()&&Boolean(navigator.locks);
const log=[];
let waivedBatch=null, finishedWaiver=null;
let ready=false,running=false,stop=false,loading=false,active=null,pending=null,recoveryHistory=null,reviewId=0,demoFinished=false;
const guard=(x,msg)=>{if(!x)throw Error(msg);};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const fail=e=>e?.message||String(e);
const blobFile=(file,max)=>{guard(file&&file.size>0&&file.size<=max,'Choose a readable file within the supported size.');return file.text();};
function note(s){get('status').textContent=s;log.push(`${new Date().toISOString()} ${s}`);get('log').disabled=false;}
function journal(){
 const raw=localStorage.getItem(JOURNAL);if(raw===null)return {};
 const parsed=JSON.parse(raw);guard(parsed&&Object.getPrototypeOf(parsed)===Object.prototype&&Object.values(parsed).every(x=>x==='uncertain'||x==='reported'||x==='good'),'The local print journal cannot be read. Do not retry from this browser. Check the physical labels first.');return parsed;
}
function audited(){try{return localStorage.getItem(GATE)==='five-physically-checked';}catch{return false;}}
function waived(batch){return Boolean(batch&&!batch.demo&&waivedBatch===batch);}
function gate(){
 const passed=audited(), usingWaiver=waived(active), finished=Boolean(active&&finishedWaiver===active);
 get('waiver').hidden=!(offerWaiver&&active&&!active.demo&&!passed);
 get('waive').disabled=!offerWaiver||!active||active.demo||usingWaiver||finished||running||loading;
 get('waive').textContent=usingWaiver?'Physical test skipped for this batch':finished?'One-batch waiver used':'Skip physical test for this batch only';
 get('gate').textContent=passed?'Five-label physical test recorded on this browser. Continue only with an approved kit.':usingWaiver?'Physical test skipped by you for the currently loaded batch only. No physical pass is on record.':finished?'One-batch waiver used. Real printing is locked again.':'Real printing is locked until five dummy labels are physically checked.';
}
function setJournal(id,value){const updated=journal();updated[id]=value;localStorage.setItem(JOURNAL,JSON.stringify(updated));guard(journal()[id]===value,'Local journal write did not persist. Nothing further was sent.');}
function hasPast(){if(!active||active.demo)return false;try{return active.serials.some(s=>Object.hasOwn(journal(),s));}catch{return true;}}
function shifts(){const v=['dx','dy'].map(k=>{const t=get(k);return t.value.trim()&&t.validity.valid?Number(t.value):NaN;});guard(v.every(x=>Number.isFinite(x)&&x>=-5&&x<=5),'Set both alignment shifts between −5 and 5 mm.');return v;}
function lockedButtons(){
 gate();
 get('connect').disabled=!hasRadio||ready||running||loading;
 for(const id of ['demo','master','csv','dx','dy','reviewed','resume','previewRow'])get(id).disabled=running||loading;
 get('stop').disabled=!running||stop;
 let validShifts=true;try{shifts();}catch{validShifts=false;}
 get('print').disabled=!hasRadio||!ready||running||loading||!active||!validShifts||!get('reviewed').checked||(!active.demo&&!audited()&&!waived(active))||(hasPast()&&!pending)||Boolean(pending&&!pending.length);
 get('print').textContent=active&&pending?`Print ${pending.length} missing`:'Print batch';
}
function clearReview(){get('reviewed').checked=false;}
function clearBatch(){waivedBatch=null;finishedWaiver=null;active=null;pending=null;demoFinished=false;get('demoPhysical').checked=false;get('demoSuccess').hidden=true;get('unlock').disabled=true;get('reviewSection').hidden=true;clearReview();}
function picture(serial,title){
 const img=new Image();img.src=Layout.align(Layout.render(active.document,serial),...shifts()).toDataURL('image/png');img.alt=`Rendered label for ${serial}`;
 const fig=document.createElement('figure'),caption=document.createElement('figcaption');caption.textContent=`${title}: ${serial}`;fig.append(img,caption);return fig;
}
function images(){if(!active)return;try{
 const list=pending?.length?pending:active.serials;
 get('previews').replaceChildren(picture(list[0],'First'),...(list.length>1?[picture(list.at(-1),'Last')]:[]));
 get('onePreview').replaceChildren(picture(get('previewRow').value,'Selected'));
 }catch(e){get('previews').replaceChildren();get('onePreview').replaceChildren();get('inputs').textContent=fail(e);}}
function refreshChecklist(){
 const checklist=get('checklist');checklist.replaceChildren();
 let states={};if(!active.demo)try{states=journal();}catch{get('inputs').textContent='Local print journal unavailable. Printing is blocked.';}
 for(const serial of active.serials){
  const label=document.createElement('label');label.className='run-row';
  const caption=document.createElement('span');caption.textContent=serial;
  const mark=document.createElement('small');mark.textContent=states[serial]==='reported'?'Previously confirmed by printer':states[serial]==='uncertain'?'Prior print unconfirmed':states[serial]==='good'?'Previously physically checked good':'';caption.append(mark);
  const select=document.createElement('select');select.dataset.serial=serial;for(const [v,label] of [['','Unchecked'],['good','Good in hand'],['missing','Missing']]){const o=new Option(label,v);select.add(o);}
  select.addEventListener('change',()=>{pending=null;clearReview();lockedButtons();});label.append(caption,select);checklist.append(label);
 }
 get('recovery').open=hasPast();
}
function review(){
 get('reviewSection').hidden=false;
 const count=active.serials.length;get('inputs').textContent=`${count} CSV ${count===1?'row':'rows'} · ${count} labels · ${active.demo?'DUMMY ONLY':'STANDARD BATCH'}`;
 const lot=active.document.m.items.find(l=>l.name==='Lot value')?.text|| (active.demo?'Disposable labels':'Lot not named in file');
 const name=active.document.m.items.find(l=>l.name==='Sample name')?.text||'Name not in file';
 get('pair').textContent=`${name} · ${lot} · ${active.serials[0]} to ${active.serials.at(-1)}. ${active.source}`;
 get('previewRow').replaceChildren(...active.serials.map(serial=>new Option(serial,serial)));images();refreshChecklist();lockedButtons();
}
async function loadPair(master,csv,source,demoByButton){
 const parsed=Layout.validate(master),serials=Layout.csv(csv);const demo=Boolean(parsed.practice);
 if(demo){
  guard(demoByButton,'Use Load five dummy labels for the built-in hardware gate.');
  guard(serials.join(',')===DEMO_IDS.join(','),'Expected the five exact IDs from the bundled dummy CSV.');
 }else{
  guard(serials.every(s=>/^\d{4}$/.test(s)),'Real kits require four digit serials as text.');
  guard(parsed.items.filter(l=>l.type==='text'&&l.name==='Lot value'&&l.text.trim()).length===1,'The approved real master must have exactly one fixed Lot value.');
 }
 const document=await Layout.load(parsed);active={document,serials,source,demo};review();
}
async function importing(work){
 if(running||loading||!validHost)return;const ticket=++reviewId;loading=true;clearBatch();lockedButtons();
 try{await work();}catch(e){if(ticket===reviewId){clearBatch();get('inputs').textContent=`Nothing queued: ${fail(e)}`;}}finally{if(ticket===reviewId){loading=false;lockedButtons();}}
}
for(const id of ['master','csv'])get(id).onchange=()=>{
 const master=get('master').files[0],csv=get('csv').files[0];
 if(!master||!csv){clearBatch();get('inputs').textContent='Choose both the already-approved master and its Serial,Copies CSV.';lockedButtons();return;}
 importing(async()=>loadPair(await blobFile(master,3000000),await blobFile(csv,32000),`${master.name} + ${csv.name}`,false));
};
get('demo').onclick=()=>importing(async()=>{
 get('master').value='';get('csv').value='';
 const [master,csv]=await Promise.all(['five-label-dummy-master.json','five-label-dummy.csv'].map(async url=>{const r=await fetch(url);guard(r.ok,'The built-in dummy files could not load. Extract the complete ZIP.');return r.text();}));
 await loadPair(master,csv,'Bundled practice files',true);
});
get('waive').onclick=()=>{
 if(get('waive').disabled||!offerWaiver||!active||active.demo||running)return;
 if(!confirm('Skip the five-label physical test for the currently loaded batch only? The hosted tool has not been physically validated. No physical test pass will be recorded.'))return;
 waivedBatch=active;
 note('Operator skipped the physical test for this loaded batch only. No physical test pass recorded.');
 lockedButtons();
};
get('reviewed').onchange=lockedButtons;get('previewRow').onchange=images;
for(const id of ['dx','dy'])get(id).oninput=()=>{clearReview();images();lockedButtons();};
get('resume').onclick=()=>{
 if(running||!active)return;
 const choices=[...get('checklist').querySelectorAll('select')];clearReview();
 if(choices.some(choice=>!choice.value)){pending=null;note('Mark every serial Good in hand or Missing before resuming.');lockedButtons();return;}
 try{const states=journal();recoveryHistory=Object.fromEntries(active.serials.map(s=>[s,states[s]??null]));}catch(e){pending=null;note(fail(e));lockedButtons();return;}
 pending=choices.filter(x=>x.value==='missing').map(x=>x.dataset.serial);
 note(pending.length?`Missing-only review: ${pending.join(', ')}. Check the previews and confirm before printing.`:'All serials marked Good in hand. Nothing is queued.');
 images();lockedButtons();
};
get('theme').onchange=()=>{document.documentElement.dataset.theme=get('theme').value.toLowerCase();};
get('connect').onclick=async()=>{
 if(!hasRadio||ready||running)return;get('connect').disabled=true;
 try{
  const detail=await Niimbot.identify(model);
  if(detail?.modelId!==4608){await Niimbot.disconnect();throw Error('The selected printer is not an M2-H (model 4608).');}
  ready=true;note('M2-H connected.');
 }catch(e){ready=false;note(`Connection not ready: ${fail(e)}`);}finally{lockedButtons();}
};
get('stop').onclick=()=>{stop=true;note('Stop requested. Waiting for the current label to finish.');lockedButtons();};
get('print').onclick=async()=>{
 if(get('print').disabled||!active)return;
 const batch=active, isResume=Array.isArray(pending),queue=[...(pending||batch.serials)];const [dx,dy]=shifts();
 if(!confirm(`${batch.demo?'DUMMY ONLY':'STANDARD LABELS'}\nPrint ${queue.length} ${queue.length===1?'label':'labels'}, one each?\n${queue.join(', ')}\nBlack · Density 4 · 40 × 20 mm · shifts ${dx}/${dy} mm`))return;
 const checkedGood=isResume?[...get('checklist').querySelectorAll('select')].filter(x=>x.value==='good').map(x=>x.dataset.serial):[];
 running=true;stop=false;get('demoSuccess').hidden=true;demoFinished=false;get('demoPhysical').checked=false;get('unlock').disabled=true;clearReview();lockedButtons();let complete=0;
 try{
  await navigator.locks.request('m2-batch-r1-batch-active',{ifAvailable:true},async lock=>{
   guard(lock,'Another tab is printing. No labels were sent by this tab.');
   if(!batch.demo){
    guard(audited()||waived(batch),'No physical test pass or one-batch waiver covers the loaded batch.');
    const stored=journal();guard(isResume||queue.every(s=>!Object.hasOwn(stored,s)),'A serial has earlier print history. Do a physical missing-only review.');
    if(isResume)guard(batch.serials.every(s=>(stored[s]??null)===recoveryHistory?.[s]),'The local print journal changed. Check the physical labels again before resuming.');
    for(const serial of checkedGood)setJournal(serial,'good');
   }
   for(const serial of queue){
    if(stop)break;
    if(complete){note('Waiting five seconds after the previous job closed.');for(let i=0;i<50&&!stop;i++)await pause(100);if(stop)break;}
    const png=Layout.align(Layout.render(batch.document,serial),dx,dy).toDataURL('image/png');
    if(!batch.demo)setJournal(serial,'uncertain');
    note(`Sending ${serial} (${complete+1}/${queue.length}).`);
    await Niimbot.printImage(png,{model,size,copies:1,density:4});
    if(!batch.demo)setJournal(serial,'reported');
    complete++;note(`Printer confirmed ${serial} and acknowledged closing the job.`);
   }
  });
  if(complete===queue.length){
   note(`Printer confirmed all ${complete}. Count the physical labels before using them.`);
   if(waived(batch)){waivedBatch=null;finishedWaiver=batch;note('One-batch waiver used. Real printing is locked again.');}
   demoFinished=batch.demo&&queue.join(',')===DEMO_IDS.join(',');get('demoSuccess').hidden=!demoFinished;
  }else note(`Stopped after ${complete}/${queue.length} printer-confirmed jobs. Check every physical serial before resuming.`);
 }catch(e){
  ready=false;try{await Niimbot.disconnect();}catch{}
  note(`Stopped after ${complete}/${queue.length} printer-confirmed jobs. ${fail(e)} Reconnect only after checking the paper. Use the missing-only review for any retry.`);
 }finally{running=false;pending=null;refreshChecklist();lockedButtons();}
};
get('demoPhysical').onchange=()=>{get('unlock').disabled=!demoFinished||!get('demoPhysical').checked;};
get('unlock').onclick=()=>{
 if(!demoFinished||!get('demoPhysical').checked||running)return;
 try{localStorage.setItem(GATE,'five-physically-checked');guard(audited(),'Safe mode remains locked; this browser did not save the pass.');note('Five-label physical test recorded. Keep this result for your first real kit review.');get('demoSuccess').hidden=true;gate();lockedButtons();}catch(e){note(fail(e));}
};
get('log').onclick=()=>{
 const a=document.createElement('a'),url=URL.createObjectURL(new Blob([`Batch Print Tool v0.1\nDriver: ${window.Niimbot?.VERSION??'unavailable'}\n${log.join('\n')}\n`],{type:'text/plain'}));a.href=url;a.download='m2-batch-r1-run-log.txt';a.click();setTimeout(()=>URL.revokeObjectURL(url),500);
};
if(!hasRadio)note('Printer connection requires desktop Chrome with Web Bluetooth, opened directly at the approved HTTPS link. Preview and file checks are still available.');
try{journal();}catch(e){note(fail(e));}gate();lockedButtons();

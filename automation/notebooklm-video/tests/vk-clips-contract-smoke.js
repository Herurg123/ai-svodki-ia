"use strict";
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const clips=require('../vk-clips-stage');
const group='123',id='-123_10',older='-123_9',date='2026-12-31',next='2027-01-01';
const job={date,group,clipId:id,publicUrl:'https://vk.ru/clip'+id,status:'PUBLISHED_LIST_CONFIRMED',baselineIds:[older]};
const state={version:1,jobs:{[date]:job}};
// Stateful browser double drives the actual upload/publish code, not a second implementation.
async function testFlow(mode){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'vk-clips-flow-'));
 const c={workDir:root,downloadDir:root,vkPublish:{groupId:group},timeZone:'UTC',historyRetention:{enabled:false}};
 const filename='test-reels.mp4',description='test (кратко)',file=path.join(root,filename),sha='a'.repeat(64),newId='-123_11';
 const plan={date:next,filename,description,status:'DOWNLOADED',downloadedFile:file,downloadSha256:sha,media:{width:720,height:1280,duration:90}};
 fs.writeFileSync(file,'fixture');clips.save(c,state);
 let uploaded=0,published=0,closed=0,launches=0,value='',phase='list';
 const href=x=>'https://vk.ru/clip'+x;
 function loc(extra={}){return {count:async()=>1,nth(){return this;},isVisible:async()=>true,filter(){return this;},...extra};}
 const input=loc({evaluate:async()=>true,setInputFiles:async f=>{assert.equal(f,file);assert.equal(clips.load(c).jobs[next].status,'UPLOAD_ARMED');uploaded++;phase='editor';}});
 const button=loc({isEnabled:async()=>true,click:async()=>{assert.equal(clips.load(c).jobs[next].status,'PUBLISH_ARMED');assert.equal(value,description);published++;phase='published';}});
 const field=loc({evaluate:async()=>value,fill:async v=>{assert.equal(clips.load(c).jobs[next].status,'METADATA_ARMED');value=v;}});
 function page(verification=false){let url='https://vk.ru/club'+group;return {
  isClosed:()=>false,url:()=>url,goto:async u=>{url=u;},waitForTimeout:async()=>{},bringToFront:async()=>{},screenshot:async()=>{},
  evaluate:async fn=>fn===clips.editorFacts?{editor:phase==='editor',group:true,filename:true,ids:[newId],loading:false}:mode!=='viewer-missing',
  locator(sel){
   if(sel==='#group h1')return loc({innerText:async()=> 'Заметки из подпространства'});
   if(sel.includes('oct-tab'))return loc({innerText:async()=> 'Клипы',click:async()=>{}});
   if(sel.includes('TabContentWrapper'))return loc({getByRole:()=>loc({click:async()=>{}})});
   if(sel.includes('a[href]'))return loc({evaluateAll:async()=>[href(id),href(older),...(mode==='unknown'?[href('-123_99')]:[]),...(verification&&mode!=='list-missing'?[href(newId)]:[])]});
   if(sel.startsWith('[role="dialog"]'))return loc({locator:()=>loc({innerText:async()=> 'Выбрать файл',locator:()=>input})});
   if(sel==='label')return loc();
   if(sel==='#page_body label')return loc({count:async()=>0});
   if(sel==='#page_body')return loc({getByRole:()=>button,getByPlaceholder:()=>field});
   throw Error('Unexpected selector '+sel);
  }
 };}
 const p=page(),context={pages:()=>[p],newPage:async()=>page(true)};
 const deps={st:{today:()=>next,names:()=>({filename,description}),load:()=>({jobs:{[next]:plan}}),exactMediaPath:()=>file,sha256:async()=>sha,assertCurrent:(_c,d)=>assert.equal(d,next)},stage:{assertNoInnerLocks:()=>{}},browser:{launchRobotBrowser:async()=>{launches++;return {primaryPage:p,context};},closeRobotBrowser:async()=>{closed++;}}};
 const timer=global.setTimeout;global.setTimeout=(fn,_ms,...args)=>timer(fn,0,...args);
 try{
  if(mode==='unknown'){await assert.rejects(clips.run(c,()=>{},deps),/Неизвестные/);assert.equal(uploaded,0);assert.equal(published,0);assert(!clips.load(c).jobs[next]);}
  else if(mode==='list-missing'){await assert.rejects(clips.run(c,()=>{},deps),/Новый ID не подтверждён/);assert.equal(clips.load(c).jobs[next].status,'PUBLISH_ARMED');await assert.rejects(clips.run(c,()=>{},deps),/Незавершённое/);assert.equal(uploaded,1);assert.equal(published,1);}
  else{const expected=mode==='viewer-missing'?'PUBLISHED_LIST_CONFIRMED':'COMPLETE';assert.equal(await clips.run(c,()=>{},deps),expected);assert.equal(clips.load(c).jobs[next].status,expected);assert.equal(clips.load(c).jobs[next].storyVerificationStatus,'UNVERIFIED');assert.equal(clips.load(c).jobs[next].storySwitchAtPublish,'UNKNOWN');assert.equal(uploaded,1);assert.equal(published,1);assert.equal(await clips.run(c,()=>{},deps),expected);}
  assert.equal(launches,1);assert.equal(closed,1);
 }finally{global.setTimeout=timer;fs.rmSync(root,{recursive:true,force:true});}
}
async function storyTests(){
 const assert=require('node:assert/strict');
 let checked=false, clicks=0, armed=0;
 const native={matches:()=>true,get checked(){return checked;},closest:()=>null};
 const labelNode={control:native,querySelectorAll:s=>s.includes('input')?[native]:[],closest:()=>null};
 const label={isVisible:async()=>true,innerText:async()=> "Опубликовать в истории Лайки из истории добавятся к клипу",evaluate:async f=>f(labelNode),click:async()=>{assert.equal(armed,1);clicks++;checked=true;}};
 const page={locator:()=>({filter:()=>({count:async()=>1,nth:()=>label})})};
 assert.equal(clips.storySwitchFacts(labelNode).state,"OFF");
 const arm=()=>armed++;
 const first=await clips.prepareStorySwitch(page,arm,()=>{});
 assert.deepEqual(first,{storySwitchBefore:"OFF",storySwitchAtPublish:"ON",storyVerificationStatus:"UNVERIFIED"});
 assert.equal(clicks,1);assert.equal(armed,1);
 await clips.prepareStorySwitch(page,arm,()=>{});assert.equal(clicks,1);assert.equal(armed,1);
 checked=false;native.disabled=true;assert.equal((await clips.prepareStorySwitch(page,arm,()=>{})).storySwitchAtPublish,"OFF");assert.equal(clicks,1);
 const unknown={control:null,querySelectorAll:()=>[],closest:()=>null};
 assert.equal(clips.storySwitchFacts(unknown).state,"UNKNOWN");
 const aria={getAttribute:()=> "false",closest:()=>null};
 const both={control:native,querySelectorAll:s=>s.includes("input")?[native]:[aria],closest:()=>null};
 checked=true;assert.equal(clips.storySwitchFacts(both).state,"UNKNOWN");
 const dup={control:native,querySelectorAll:s=>s.includes("input")?[native,{matches:()=>true}]:[],closest:()=>null};
 assert.equal(clips.storySwitchFacts(dup).state,"UNKNOWN");
 const missing={locator:()=>({filter:()=>({count:async()=>0})})};
 assert.equal((await clips.prepareStorySwitch(missing,arm,()=>{})).storyVerificationStatus,"UNVERIFIED");
 assert.equal(clicks,1);assert.equal(armed,1);
}
async function main(){
 await storyTests();
 assert.equal(clips.clipId(job.publicUrl,group),id);
 for(const u of ['https://vk.ru/video-123_10','https://vk.ru/clip-999_10','https://vk.ru.evil/clip-123_10','http://vk.ru/clip-123_10','https://vk.ru:1234/clip-123_10'])assert.equal(clips.clipId(u,group),null);
 assert.equal(clips.groupPage('https://vk.ru/club123',group),true);assert.equal(clips.groupPage('https://vk.ru/club999',group),false);
 assert.equal(clips.automaticEnabled({}),false);assert.equal(clips.automaticEnabled({vkClips:{automaticEnabled:true}}),true);
 const baseline=clips.confirmedBaseline(state,group,next);assert.deepEqual(baseline.knownIds,[older,id]);
 clips.checkListBaseline([id,older],baseline);clips.checkListBaseline([id],baseline);
 assert.throws(()=>clips.checkListBaseline([older],baseline),/отсутствует/);assert.throws(()=>clips.checkListBaseline([id,'-123_11'],baseline),/Неизвестные/);
 assert.throws(()=>clips.confirmedBaseline({version:1,jobs:{}},group,next),/Нет подтверждённого/);
 assert.throws(()=>clips.confirmedBaseline({version:1,jobs:{[date]:{...job,status:'UPLOAD_ARMED'}}},group,next),/Незавершённое/);
 assert.throws(()=>clips.confirmedBaseline({version:1,jobs:{[date]:{...job,publicUrl:'https://vk.ru/clip-999_10'}}},group,next),/терминальный ID/);
 assert.throws(()=>clips.confirmedBaseline(state,'999',next),/Некорректное/);
 const f={editor:true,group:true,filename:true,ids:[id],loading:false};assert(clips.eligibleEditor(f,[older]));assert(!clips.eligibleEditor(f,[id]));assert(!clips.eligibleEditor({...f,filename:false},[]));assert(!clips.eligibleEditor({...f,ids:[id,older]},[]));
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'vk-clips-test-'));
 try{
  const c={workDir:root,vkPublish:{groupId:group},timeZone:'UTC',historyRetention:{enabled:false}};
  clips.save(c,state);assert.deepEqual(clips.load(c),state);
  let browserCalls=0;const deps={st:{today:()=>date},browser:{launchRobotBrowser:async()=>{browserCalls++;throw Error('unexpected browser');}},stage:{assertNoInnerLocks:()=>{}}};
  assert.equal(await clips.run(c,()=>{},deps),'PUBLISHED_LIST_CONFIRMED');assert.equal(browserCalls,0);
  deps.st={today:()=>next,names:()=>({}),load:()=>({jobs:{}})};
  assert.equal(await clips.run(c,()=>{},deps),'WAIT_REELS');assert.equal(browserCalls,0);
  const file=path.join(root,'config.json');fs.writeFileSync(file,JSON.stringify(c));const backup=clips.enableConfig(c,file);assert.deepEqual(JSON.parse(fs.readFileSync(backup,'utf8')),c);assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),{...c,vkClips:{automaticEnabled:true}});
  const olderState=clips.load(c),ret={...c,historyRetention:{activeDays:14,archiveDir:path.join(root,'archive')}};
  assert.equal(clips.compact(ret,olderState,baseline,new Date('2027-01-20T12:00:00Z')),1);assert.deepEqual(clips.load(c).jobs,{});assert.equal(clips.confirmedBaseline(clips.load(c),group,'2027-01-20').clipId,id);
  const archive=path.join(root,'archive','vk-clips-state-2026-12.json');assert.deepEqual(JSON.parse(fs.readFileSync(archive,'utf8')).jobs,{[date]:job});
  clips.save(c,state);fs.writeFileSync(archive+'.pending','uncertain');assert.throws(()=>clips.compact(ret,clips.load(c),baseline,new Date('2027-01-20T12:00:00Z')),/Неопределённая/);assert.deepEqual(clips.load(c),state);
  fs.writeFileSync(path.join(root,'vk-clips-state.json.pending'),'uncertain');assert.throws(()=>clips.load(c),/Неопределённая/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
 const worker=fs.readFileSync(path.join(__dirname,'..','full-worker.js'),'utf8'),code=fs.readFileSync(path.join(__dirname,'..','vk-clips-stage.js'),'utf8');
 assert(worker.indexOf('runNodeScript("vk-clips-stage.js"')>worker.indexOf('runNodeScript("reels-stage.js"'));
 assert(code.indexOf("status:'UPLOAD_ARMED'")<code.indexOf('await input.setInputFiles'));
 assert(code.indexOf("status:'PUBLISH_ARMED'")<code.indexOf('await btn.click'));
 assert.equal((code.match(/await input\.setInputFiles/g)||[]).length,1);assert.equal((code.match(/await btn\.click/g)||[]).length,1);
 assert(!code.includes('readline'));
 for(const mode of ['success','viewer-missing','unknown','list-missing'])await testFlow(mode);
 console.log('VK Clips contract smoke: OK');
}
main().catch(e=>{console.error(e);process.exitCode=1;});

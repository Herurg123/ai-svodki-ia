"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const os=require("node:os");
const st=require("../reels-state");
const dzen=require("../reels-dzen");
const stage=require("../reels-stage");
const legacy=require("../dzen-collections");
const guard=require("../dzen-duplicate-guard");
const source=n=>fs.readFileSync(path.join(__dirname,"..",n),"utf8");

const n=st.names("2026-12-30");
assert.equal(n.title,"ИИ-Сводка на 30 декабря 2026");
assert.equal(n.notebookTitle,"ИИ-2026-12-30-rells");
assert.equal(n.filename,"ИИ-Сводка 2026-12-30-reels.mp4");
assert.equal(n.description,n.title+" (кратко)");
assert.equal(n.prompt,n.title+". В концы предложений не ставь точки (знаки препинания). В финал ролика добавь призыв перейти в блог автора по адресу https://dzen.ru/rybv");
assert.equal(st.automaticEnabled({}),false);
assert.equal(st.automaticEnabled({shortVideo:{automaticEnabled:false}}),false);
assert.equal(st.automaticEnabled({shortVideo:{automaticEnabled:true}}),true);
assert.equal(st.automaticEnabled({shortVideo:{automaticEnabled:"true"}}),false);
const rows=[{title:n.title,videoLike:false,shortLike:false},
 {title:n.description,videoLike:false,shortLike:true},
 {title:n.title+" | Подпишись, чтоб получать свежее!",videoLike:true,shortLike:false}];
// Reproduce old ambiguity before the real production selection function.
assert.equal(rows.filter(r=>r.videoLike===false).length,2);
assert.deepEqual(legacy.selectLegacyRows(rows,legacy.TARGETS[1]),[rows[0]]);
assert.deepEqual(legacy.selectLegacyRows(rows,legacy.TARGETS[0]),[rows[2]]);
assert.deepEqual(legacy.selectLegacyRows([rows[1]],legacy.TARGETS[1]),[]);
const id="6b3400000000000000000001",other="6b3400000000000000000002";
const job={description:n.description,draftId:id};
assert.equal(dzen.draftIdentity("https://dzen.ru/profile/editor/rybv/publications?videoEditorPublicationId="+id),id);
assert.equal(dzen.draftIdentity("https://dzen.ru/profile/editor/rybv?videoEditorPublicationId="+id),id);
assert.throws(()=>dzen.draftIdentity("https://dzen.ru/profile/editor/other?videoEditorPublicationId="+id));
assert.throws(()=>dzen.draftIdentity("https://dzen.ru/profile/editor/rybv?videoEditorPublicationId="+id+"&videoEditorPublicationId="+other));
const armedReel={status:"UPLOAD_ARMED",uploadArmedAt:"armed"};
dzen.assertRecoveryAllowed(armedReel,id);
for(const key of ["draftId","draftUrl","metadataReadyAt","metadataAttemptedAt","publishArmedAt","collectionArmedAt"]){
 assert.throws(()=>dzen.assertRecoveryAllowed({...armedReel,[key]:"set"},id));
}
assert.throws(()=>dzen.assertRecoveryAllowed({...armedReel,status:"DOWNLOADED"},id));
assert.throws(()=>dzen.assertRecoveryAllowed(armedReel,"bad"));
const reelSource=source("reels-dzen.js");
assert(reelSource.indexOf('status:"DRAFT_CREATED",draftId:draft.draftId')<reelSource.indexOf("scope=await shortForm(page); // Dzen"));
assert(reelSource.includes('await direct.openPinnedDraftPage(page,config,id,{kind:"reel"})'));
assert(reelSource.indexOf('status:"DRAFT_CREATED",draftId:draft.draftId')<reelSource.indexOf('await waitForReelTransfer(page,config,job,log);',reelSource.indexOf('status:"DRAFT_CREATED",draftId:draft.draftId')));
assert(reelSource.indexOf('await waitForReelTransfer(page,config,job,log);',reelSource.indexOf('status:"DRAFT_CREATED",draftId:draft.draftId'))<reelSource.indexOf("scope=await shortForm(page); // Dzen"));
assert(reelSource.includes('uploadTransferredAt:new Date().toISOString()'));
assert(reelSource.includes('await direct.waitUntilVideoReady(page,config,6*60000,{kind:"reel",scope})'));
assert(reelSource.includes("await direct.ensureFiveTagsOnce(page,config,tags,{scope:tagScope})"));
assert(reelSource.includes("await direct.setCommentsToEveryone(page,config,{scope:commentScope})"));
assert(reelSource.indexOf('status:"CLICKED_UNVERIFIED",publishArmedAt')<reelSource.indexOf("await publish.button.click()"));
assert(reelSource.includes("await direct.observeAfterPublishClick"));
assert(!reelSource.includes("setInputFiles("));
// Captured live DOM: Quill is the description, while textareas are comments.
assert(reelSource.includes('.ql-editor[contenteditable="true"]:visible'));
assert(!reelSource.includes('scope.locator("textarea:visible")'));
assert(reelSource.includes('[aria-modal="true"]'));
assert(reelSource.includes('video-editor--video-cover-list__videoCoverList-'));
assert(reelSource.includes('getByTestId("select-trigger-button-comment")'));
assert(reelSource.includes('getByTestId("publish-btn")'));
assert(reelSource.includes('await dismissEarlyPublishHint(scope)'));


assert.throws(()=>dzen.draftIdentity("https://example.com/profile/editor/rybv/publications?videoEditorPublicationId="+id));
assert.throws(()=>dzen.draftIdentity("https://dzen.ru/profile/editor/rybv/publications"));
assert.equal(dzen.ready("Загрузили ролик Обрабатываем: 1%"),false);
assert.equal(dzen.ready("Загрузили и обработали видео Готово: можно публиковать и смотреть"),false);
assert.equal(dzen.ready("Загрузили и обработали ролик Готово: можно публиковать и смотреть"),true);
const worker=source("worker.js"), rename=worker.slice(worker.indexOf("async function renameCurrentNotebook("),worker.indexOf("// A notebook first navigates"));
assert.equal((rename.match(/saveState\(config, state\)/g)||[]).length,1,"only legacy default persistence callback");
assert.equal((rename.match(/persist\(\);/g)||[]).length,2);
assert(worker.includes("if (require.main === module) (async () =>"));
const full=source("full-worker.js");
assert(full.indexOf('runNodeScript("vk-stage.mjs"')<full.indexOf('runNodeScript("reels-stage.js"'));
assert(full.indexOf('runNodeScript("reels-stage.js"')<full.indexOf("if (phasesError || collectionsError || articleVideoError || vkError)"));
assert(full.includes("config.shortVideo?.automaticEnabled === true"));
assert(!source("reels-notebook.js").includes("ensureFtpDelivery"));
assert(!source("reels-notebook.js").includes("appendFooter"));
assert(!source("reels-dzen.js").includes("uploadCoverOnce"));
for(const file of ["reels-state.js","reels-notebook.js","reels-dzen.js","reels-stage.js"]){
 assert(source("setup-local.ps1").includes('"'+file+'"'));
 assert(source("scripts/build-safe-update.mjs").includes('"'+file+'"'));
 assert(source("scripts/install-safe-update.ps1").includes("'"+file+"'"));
}
async function testSharedNotebookCreate(){
 const short=require("../reels-notebook");
 const vm=require("node:vm");
 // Load the actual exported worker in an offline sandbox. Only dependencies
 // for live browser launch/RSS are replaced; the locator wait is unchanged.
 const m={exports:{}};
 const localRequire=require("node:module").createRequire(path.join(__dirname,"..","worker.js"));
 const r=name=>["playwright","fast-xml-parser"].includes(name)?{}:localRequire(name);
 vm.runInNewContext(worker,{require:r,module:m,exports:m.exports,__dirname:path.join(__dirname,".."),console,
   URL,Date,JSON,Buffer,process,setTimeout,clearTimeout});
 const original=m.exports;
 assert.equal(typeof original.waitForAnyVisible,"function");
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"reels-create-"));
 const config={workDir:root,timeZone:"UTC",uiTimeoutMs:1600,notebookUrl:"https://notebook.google.com/"};
 const date=st.today(config);
 const main="https://notebook.google.com/notebook/11111111-1111-1111-1111-111111111111";
 const own="https://notebook.google.com/notebook/22222222-2222-2222-2222-222222222222";
 let checks=0,clicks=0,nav=[],url=config.notebookUrl,state,job,visibleAt=2,clickError=false,identity=own;
 const button={
   count:async()=>{checks++;return checks>=visibleAt?1:0},
   first:()=>button,isVisible:async()=>true,
   click:async()=>{clicks++;assert(st.load(config).jobs[date].notebookCreateArmedAt,"intent before click");
     if(clickError)throw Error("uncertain click");url=identity;}
 };
 const page={goto:async u=>{nav.push(u);url=u},url:()=>url};
 const deps={...original,waitNotebookHome:async()=>{},notebookCreateLocators:()=>[button],
   waitForNewNotebookIdentity:async(p,t,save)=>{await save(identity);return identity},
   confirmNotebookPage:async(p,c,id)=>{assert.equal(id,own);assert.equal(st.load(config).jobs[date].notebookUrl,own);}};
 function reset(){
  if(fs.existsSync(st.fileFor(config)))fs.unlinkSync(st.fileFor(config));
  state=st.load(config);job=st.stateJob(state,{date,url:"https://rybalka.one/posts/"+date+"/"},config);
  st.save(config,state);checks=0;clicks=0;nav=[];visibleAt=2;clickError=false;identity=own;
 }
 try{
  reset();
  await short.createPinned(page,config,state,job,main,deps);
  assert(checks>=2,"home may be visible before the create button");
  assert.equal(clicks,1);assert.deepEqual(nav,[config.notebookUrl],"do not reload the new shell");
  assert.equal(st.load(config).jobs[date].notebookUrl,own);
  reset();visibleAt=Infinity;
  await assert.rejects(short.createPinned(page,{...config,uiTimeoutMs:600},state,job,main,deps),/Не найден элемент/);
  assert.equal(clicks,0);assert.equal(st.load(config).jobs[date].notebookCreateArmedAt,undefined);
  reset();visibleAt=1;clickError=true;
  await assert.rejects(short.createPinned(page,config,state,job,main,deps),/uncertain click/);
  assert.equal(clicks,1);assert(st.load(config).jobs[date].notebookCreateArmedAt);
  await assert.rejects(short.createPinned(page,config,state,job,main,deps),/создание уже отправлялось/);
  assert.equal(clicks,1);
  reset();visibleAt=1;identity=main;
  await assert.rejects(short.createPinned(page,config,state,job,main,deps),/UUID основного блокнота/);
  assert.equal(st.load(config).jobs[date].notebookUrl,undefined);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
}
async function testSharedNotebookPoll(){
 const short=require("../reels-notebook");
 const vm=require("node:vm");
 const m={exports:{}};
 const localRequire=require("node:module").createRequire(path.join(__dirname,"..","worker.js"));
 vm.runInNewContext(worker,{require:name=>["playwright","fast-xml-parser"].includes(name)?{}:localRequire(name),module:m,exports:m.exports,
   __dirname:path.join(__dirname,".."),console,URL,Date,JSON,Buffer,process,setTimeout,clearTimeout});
 const shared=m.exports;
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"reels-poll-"));
 const config={workDir:root,downloadDir:root,timeZone:"UTC",uiTimeoutMs:1600};
 const date=st.today(config),own="https://notebook.google.com/notebook/22222222-2222-2222-2222-222222222222";
 const state=st.load(config),job=st.stateJob(state,{date,url:"https://rybalka.one/posts/"+date+"/"},config);
 Object.assign(job,{status:"GENERATING",notebookUrl:own});
 st.save(config,state);
 let mode="ready",checks=0,downloads=0,current=own;
 const page={url:()=>current,getByText:pattern=>{
  const label=mode==="generating"?"Генерация короткого видеообзора...":mode==="ready"?"1:33 · Краткий обзор":"";
  const locator={count:async()=>{checks++;return checks>5&&pattern.test(label)?1:0},first:()=>locator,isVisible:async()=>true,innerText:async()=>label};
  return locator;
 }};
 const deps={...shared,findVideoArtifactContainer:async()=>{throw Error("unexpected artifact lookup")},requestVideoDownload:async()=>{downloads++;throw Error("unexpected download")}};
 try{
  assert.equal(await shared.waitVideoStatus(page,config,"reel"),"READY");
  assert(checks>5,"must poll past first empty shell");
  mode="generating";checks=10;
  await short.pollAndDownload(page,config,state,job,deps);
  assert(st.load(config).jobs[date].lastCheckedAt);
  assert.equal(job.status,"GENERATING");
  mode="missing";
  await assert.rejects(short.pollAndDownload(page,{...config,uiTimeoutMs:100},state,job,deps),/Не найден элемент/);
  mode="ready";checks=10;
  await assert.rejects(short.pollAndDownload(page,config,state,job,{...deps,waitVideoStatus:async()=>{current="https://notebook.google.com/notebook/33333333-3333-3333-3333-333333333333";return "READY"}}),/UUID изменился/);
  current=own;
  fs.writeFileSync(st.exactMediaPath(config,job),"existing");
  await assert.rejects(short.pollAndDownload(page,config,state,job,deps),/перезапись запрещена/);
  assert.equal(fs.readFileSync(st.exactMediaPath(config,job),"utf8"),"existing");
  assert.equal(downloads,0);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
}
async function testReelTransfer(){
 const direct=require("../dzen-publish-direct"),original=direct.openPinnedDraftPage;
 const cfg={dzenUpload:{processingTimeoutMs:6000}};
 const pinned=direct.draftEditorUrl(id);
 const job={draftId:id};
 let frames=[],sample=0,clock=0,url=pinned,logs=[];
 const oldNow=Date.now;
 const loc=visible=>({count:async()=>visible?1:0,nth:()=>({isVisible:async()=>visible})});
 const page={
   url:()=>url,
   getByText:label=>loc(frames[Math.min(sample,frames.length-1)].labels.includes(label)),
   getByRole:(role,opts)=>loc(frames[Math.min(sample,frames.length-1)].labels.includes(opts.name)),
   locator:s=>({innerText:async()=>frames[Math.min(sample,frames.length-1)].body}),
   waitForTimeout:async ms=>{sample++;clock+=ms}
 };
 const form=body=>({labels:["Публикация ролика"],body});
 try{
  Date.now=()=>clock;
  frames=[form("Загружаем ролик: не закрывайте Дзен"),form("Уже можно публиковать"),form("Загрузили ролик Обрабатываем: 1%")];
  assert.equal(await dzen.waitForReelTransfer(page,cfg,job,msg=>logs.push(msg)),"processing");
  assert.equal(sample,2);assert(logs.some(l=>l.includes("передача MP4 подтверждена")));
  sample=0;frames=[form("Загрузили и обработали ролик Готово: можно публиковать и смотреть")];
  assert.equal(await dzen.waitForReelTransfer(page,cfg,job),"ready");
  sample=0;frames=[form("Загрузили и обработали видео Готово: можно публиковать и смотреть")];
  await assert.rejects(dzen.waitForReelTransfer(page,cfg,job),/не подтверждена передача MP4/);
  sample=0;frames=[form("Загружаем ролик: не закрывайте Дзен")];
  await assert.rejects(dzen.waitForReelTransfer(page,cfg,job),/новый upload запрещён/);
  url=direct.draftEditorUrl(other);
  await assert.rejects(dzen.waitForReelTransfer(page,cfg,job),/ID изменился/);
  url=pinned;sample=0;
  frames=[{labels:["Публикация видео","Перетащите новый файл сюда","Выбрать видео"],body:""}];
  direct.openPinnedDraftPage=async()=>{throw Error("wait for reel heading timeout")};
  await assert.rejects(dzen.openReelDraftPage(page,cfg,id),/Дзен требует выбрать MP4/);
  url=direct.draftEditorUrl(other);
  await assert.rejects(dzen.openReelDraftPage(page,cfg,id),/wait for reel heading timeout/);
 }finally{Date.now=oldNow;direct.openPinnedDraftPage=original;}
}
function testReelPublicUrl(){
 const av=require("../dzen-article-video");
 const short="https://dzen.ru/shorts/"+id,video="https://dzen.ru/video/watch/"+id;
 const opts={kind:"reel"};
 assert.equal(guard.extractPublishedVideoId(short),null);
 assert.equal(guard.extractPublishedVideoId(video),id);
 assert.equal(guard.extractPublishedVideoId(short,opts),id);
 assert.equal(guard.extractPublishedVideoId(video,opts),id);
 assert.equal(guard.pinnedPublishedIdentity({existing:true,publishedVideoUrl:short},id,opts),"MATCH");
 assert.equal(guard.pinnedPublishedIdentity({existing:true,publishedVideoUrl:short},other,opts),"MISMATCH");
 assert.equal(guard.pinnedPublishedIdentity({existing:true,publishedVideoUrl:short},id),"UNKNOWN");
 assert.equal(av.expectedPublicationUrlFromCandidates([short],"reel").value,short);
 assert.equal(av.expectedPublicationUrlFromCandidates([short],"video"),null);
 assert.equal(av.expectedPublicationUrlFromCandidates([short],"article"),null);
 for(const invalid of ["https://evil.example/shorts/"+id,"https://dzen.ru/shorts/"+id+"a","https://dzen.ru.evil.example/shorts/"+id]){
   assert.equal(guard.extractPublishedVideoId(invalid,opts),null);
   assert.equal(av.expectedPublicationUrlFromCandidates([invalid],"reel"),null);
 }
}
async function testReelCollectionIdentity(){
 const target={...legacy.TARGETS[0],exactTitle:n.description,publishedId:id};
 const log={log:()=>{}};
 const matching={marker:"match",title:n.description,publicIds:[id]};
 let rows=[matching],copies=0,visible=true,copiedId=id;
 const row={isVisible:async()=>visible,getByText:()=>({count:async()=>1})};
 const page={evaluate:async()=>rows,locator:()=>({first:()=>row}),
   keyboard:{press:async()=>{}},waitForTimeout:async()=>{}};
 const options={resolvePublishedUrl:async(p,r)=>{assert.equal(r,row);copies++;return "https://dzen.ru/shorts/"+copiedId;}};
 assert.equal(await legacy.findPublicationRow(page,target,"2026-12-30",log,options),row);
 assert.equal(copies,0);
 rows=[{...matching,publicIds:[]}];
 assert.equal(await legacy.findPublicationRow(page,target,"2026-12-30",log,options),row);
 assert.equal(copies,1);
 await assert.rejects(legacy.findPublicationRow(page,target,"2026-12-30",log),/public ID строки отсутствует/);
 copiedId=other;
 await assert.rejects(legacy.findPublicationRow(page,target,"2026-12-30",log,options),/public ID из меню не совпадает/);
 assert.equal(copies,2);
 rows=[{...matching,publicIds:[other]}];
 await assert.rejects(legacy.findPublicationRow(page,target,"2026-12-30",log,options),/public ID строки не совпадает/);
 assert.equal(copies,2);
 rows=[{...matching,publicIds:[id,other]}];
 await assert.rejects(legacy.findPublicationRow(page,target,"2026-12-30",log,options),/неоднозначен/);
 assert.equal(copies,2);
 rows=[matching,{...matching,marker:"second",publicIds:[]}];
 await assert.rejects(legacy.findPublicationRow(page,target,"2026-12-30",log,options),/несколько строк/);
 assert.equal(copies,2);
 rows=[{...matching,publicIds:[]}];copiedId=id;visible=false;
 await assert.rejects(legacy.findPublicationRow(page,target,"2026-12-30",log,options),/строка изменилась/);
 assert.equal(copies,3);
 assert.equal(typeof require("../dzen-article-video").copyPublicationUrl,"function");
}
function testReelMaintenance(){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"reels-maintenance-"));
 const c={workDir:root,stateFile:path.join(root,"state.json"),regularLog:path.join(root,"worker.log"),
   errorLog:path.join(root,"error.log"),timeZone:"UTC",historyRetention:{activeDays:14,archiveDir:path.join(root,"archive")}};
 try{
  fs.writeFileSync(c.stateFile,"legacy-state");const mp4=path.join(root,"ИИ-Сводка 2026-01-01-reels.mp4");
  fs.writeFileSync(mp4,"media");
  const old={date:"2026-01-01",status:"CLICKED_UNVERIFIED",draftId:id,publishArmedAt:"armed"};
  const recent={date:"2026-01-18",status:"GENERATING"};
  const state={version:1,jobs:{"2026-01-01":old,"2026-01-18":recent}};
  st.save(c,state);
  const now=new Date("2026-01-20T12:00:00Z");
  assert.equal(st.compact(c,state,now),1);
  assert.deepEqual(st.load(c).jobs,{"2026-01-18":recent});
  const archive=path.join(c.historyRetention.archiveDir,"short-video-state-2026-01.json");
  assert.deepEqual(st.readJson(archive).jobs,{"2026-01-01":old});
  assert.equal(st.compact(c,state,now),0);
  // Archive-first crash can leave identical duplicate in active; retry safe.
  state.jobs[old.date]=old;st.save(c,state);assert.equal(st.compact(c,state,now),1);
  state.jobs[old.date]={...old,status:"COMPLETE"};st.save(c,state);
  const before=fs.readFileSync(st.fileFor(c));
  assert.throws(()=>st.compact(c,state,now),/конфликт записи архива/);
  assert(before.equals(fs.readFileSync(st.fileFor(c))));
  assert.deepEqual(st.readJson(archive).jobs,{"2026-01-01":old});
  fs.writeFileSync(archive+".pending","uncertain");
  assert.throws(()=>st.compact(c,state,now),/неопределённая запись архива/);
  assert.equal(fs.readFileSync(c.stateFile,"utf8"),"legacy-state");
  assert.equal(fs.readFileSync(mp4,"utf8"),"media");
  assert.equal(st.compact({...c,historyRetention:{enabled:false}},state,now),0);
  stage.logger(c)("REELS: тест обычного сообщения");
  const err=new Error("original stack test");
  stage.fatalLog(c,err);
  const regular=fs.readFileSync(c.regularLog,"utf8"),fatal=fs.readFileSync(c.errorLog,"utf8");
  assert(regular.includes("REELS: тест обычного сообщения"));
  assert(!regular.includes("REELS: REELS:"));
  assert(regular.includes(err.stack));assert(fatal.includes(err.stack));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
}
async function testSharedDzen(){
 const direct=require("../dzen-publish-direct");
 const base=guard.PUBLICATIONS_URL;
 const cfg={timeZone:"Europe/Moscow"};
 const job={date:"2026-12-30",description:n.description,draftId:id};
 assert.equal(direct.processingStageFromText("Загрузили и обработали видео Готово: можно публиковать и смотреть"),"ready");
 assert.equal(direct.processingStageFromText("Загрузили и обработали ролик Готово: можно публиковать и смотреть"),"waiting");
 assert.equal(direct.processingStageFromText("Загрузили и обработали видео Готово: можно публиковать и смотреть","reel"),"waiting");
 assert.equal(direct.processingStageFromText("Загрузили и обработали ролик Готово: можно публиковать и смотреть","reel"),"ready");
 assert.equal(direct.processingStageFromText("Загрузили ролик Обрабатываем: 1%","reel"),"processing");
 const oldNow=Date.now;
 let clock=oldNow(),url="",checked=false,published=[],drafts=[],draftCount=0,redirect=null,radioCount=1,visits=[],calls=[];
 const currentItems=()=>new URL(url).searchParams.get("state")==="draft"?drafts:published;
 const radio={count:async()=>radioCount,isChecked:async()=>checked,evaluate:async fn=>fn({click:()=>{checked=true;calls.push("radio")}})};
 const page={
  url:()=>url,
  goto:async u=>{visits.push(u);url=redirect||u;checked=false},
  locator:s=>{
   if(s==="body")return {innerText:async()=>("Публикации Опубликованные 747 Ожидают публикации 0 Черновики "+draftCount)};
   assert.equal(s,'input[type="radio"][aria-label="Ролики"]');
   return {count:async()=>radioCount,first:()=>radio};
  },
  getByText:(label,options)=>{
   assert.equal(label,n.description);assert.equal(options.exact,true);
   const matches=currentItems().filter(i=>i.title===label);
   return {count:async()=>matches.length,nth:i=>({
    isVisible:async()=>!matches[i].hidden,
    innerText:async()=>matches[i].title,
    evaluate:async(fn,expected)=>{
     assert.deepEqual(expected,{prefix:n.description,exact:true});
     return matches[i].id?"https://dzen.ru/shorts/"+matches[i].id:null;
    }
   })};
  },
  waitForTimeout:async ms=>{clock+=ms}
 };
 try{
  Date.now=()=>clock;
  for(const [p,d,count,want,urls] of [
   [[{title:n.title}],[],0,false,[base]],
   [[{title:n.description,id}],[],0,true,[base]],
   [[{title:n.title}],[{title:n.description}],1,true,[base,base+"?state=draft"]],
   [[{title:n.description+" тест"}],[],0,false,[base]],
   [[{title:n.description,hidden:true}],[],0,false,[base]]
  ]){
   visits=[];calls=[];published=p;drafts=d;draftCount=count;
   assert.equal(await dzen.existingBeforeUpload(page,cfg,job),want);
   assert.deepEqual(visits,urls);assert.equal(calls.length,urls.length);
  }
  published=[{title:n.description,id}];draftCount=0;
  assert.equal(await dzen.confirmedPublished(page,cfg,job,()=>{}),true);
  published=[{title:n.description}];
  const find=legacy.findPublicationRow;
  let fallbacks=0;
  try{
   legacy.findPublicationRow=async(p,target,date,logger,options)=>{
    fallbacks++;assert.equal(target.publishedId,id);assert.equal(target.exactTitle,n.description);
    assert.equal(typeof options.resolvePublishedUrl,"function");return {};
   };
   assert.equal(await dzen.confirmedPublished(page,cfg,job,()=>{}),true);
   assert.equal(fallbacks,1);
   legacy.findPublicationRow=async()=>null;
   await assert.rejects(dzen.confirmedPublished(page,cfg,job,()=>{}),/public ID/);
  }finally{legacy.findPublicationRow=find;}
  published=[{title:n.description,id:other}];
  await assert.rejects(dzen.confirmedPublished(page,cfg,job,()=>{}),/public ID/);
  redirect="https://dzen.ru/profile/editor/other/publications";
  await assert.rejects(dzen.existingBeforeUpload(page,cfg,job),/не подтверждён адрес/);
  redirect="https://passport.yandex.ru/auth";
  await assert.rejects(dzen.existingBeforeUpload(page,cfg,job),/авторизации/);
  redirect=null;radioCount=2;
  await assert.rejects(dzen.existingBeforeUpload(page,cfg,job),/неоднозначный radio/);
  radioCount=1;
  // A nonempty draft list which silently redirects to published must fail closed.
  published=[];draftCount=1;drafts=[];
  const oldGoto=page.goto;page.goto=async u=>{await oldGoto(u);if(u.includes("state=draft"))url=base};
  await assert.rejects(dzen.existingBeforeUpload(page,cfg,job),/не подтверждён адрес/);
  page.goto=oldGoto;
  // Shared final readiness wait: a long-video ready signal or early publish
  // cannot authorize reels. The same final-button helper is called only at ready.
  let sample=0;const clicks=[];
  const frames=["Загрузили и обработали видео Готово: можно публиковать и смотреть","Уже можно публиковать","Загрузили и обработали ролик Готово: можно публиковать и смотреть"];
  const button={isVisible:async()=>true,isDisabled:async()=>false};
  const form={
   locator:()=>({innerText:async()=>frames[Math.min(sample,2)]}),
   getByRole:(role,opts)=>{clicks.push({sample,role,label:opts.name});return {count:async()=>1,nth:()=>button}},
   waitForTimeout:async ms=>{sample++;clock+=ms}
  };
  assert.equal((await direct.waitUntilVideoReady(form,{},10000,{kind:"reel"})).button,button);
  assert(clicks.every(x=>x.sample===2));
 }finally{Date.now=oldNow;}
}
(async()=>{
 testReelMaintenance();
 await testSharedNotebookCreate();
 await testSharedNotebookPoll();
 await testReelTransfer();
 await testSharedDzen();
 testReelPublicUrl();
 await testReelCollectionIdentity();
 const candidates=[
   {isVisible:async()=>true,innerText:async()=>n.description},
   {isVisible:async()=>true,innerText:async()=>n.title,evaluate:async()=> "__REELS_ROW__"},
   {isVisible:async()=>true,innerText:async()=>rows[2].title,evaluate:async()=> "https://dzen.ru/video/watch/"+id}
 ];
 const result=await guard.findVisiblePublishedVideo({getByText:()=>({count:async()=>candidates.length,nth:i=>candidates[i]})},n.title);
 assert.equal(result.foundText,rows[2].title);
 const root=fs.mkdtempSync(path.join(os.tmpdir(),"reels-contract-"));
 try{
  const c={workDir:root,downloadDir:root,stateFile:path.join(root,"state.json"),timeZone:"UTC"};
  const date=st.today(c), title=st.names(date).title, url="https://rybalka.one/posts/"+date+"/";
  const pinned="https://notebook.google.com/notebook/11111111-1111-1111-1111-111111111111";
  const short="https://notebook.google.com/notebook/22222222-2222-2222-2222-222222222222";
  const publication={date,title,url};const calls=[];
  const deps={
   notebook:{fetchTodaysPublication:async()=>publication,permanentNotebookUrl:x=>x&&x.startsWith("https://notebook.google.com/notebook/")?x:null},
   shortNotebook:{runNotebook:async(cfg,state,job,pub,main)=>{
     calls.push("notebook:"+job.status);assert.equal(main,pinned);
     st.checkpoint(cfg,state,job,job.status==="NEW"?{status:"GENERATING",notebookUrl:short,generationArmedAt:"armed"}:{status:"DOWNLOADED"});
   }},
   dzen:{runDzen:async(cfg,state,job)=>{
     calls.push("dzen:"+job.status);
     assert.equal(cfg.dzenUpload.channelName,"Заметки из подпространства");
     assert.deepEqual(cfg.dzenUpload.tags,["ии","ai","полезныесоветы","будущее","лайфхак"]);
     assert.equal(cfg.dzenUpload.commentsAudience,"Все пользователи");
     st.checkpoint(cfg,state,job,job.status==="NEW"?{dzenPreflightAt:"checked"}:job.status==="DOWNLOADED"?{status:"DRAFT_PROCESSING",draftId:id}:job.status==="DRAFT_PROCESSING"?{status:"CLICKED_UNVERIFIED"}:job.status==="CLICKED_UNVERIFIED"?{status:"PUBLISHED"}:{status:"COMPLETE"});
   }}
  };
  await stage.run(c,()=>{},deps);
  assert(!fs.existsSync(st.fileFor(c)),"no side effects without main notebook identity");
  fs.writeFileSync(c.stateFile,JSON.stringify({jobs:{[url]:{date,notebookUrl:pinned,status:"GENERATING"}}}));
  const mainBefore=fs.readFileSync(c.stateFile);
  await stage.run(c,()=>{},deps);
  assert.equal(st.load(c).jobs[date].status,"GENERATING");
  assert.deepEqual(calls,["dzen:NEW","notebook:NEW"]);
  for(let i=0;i<6;i++)await stage.run(c,()=>{},deps);
  assert.equal(await stage.run(c,()=>{},deps),"COMPLETE","terminal pass must not call any browser stage");
  assert.equal(st.load(c).jobs[date].status,"COMPLETE");
  assert.deepEqual(calls,["dzen:NEW","notebook:NEW","notebook:GENERATING","dzen:DOWNLOADED","dzen:DRAFT_PROCESSING","dzen:CLICKED_UNVERIFIED","dzen:PUBLISHED"]);
  assert(mainBefore.equals(fs.readFileSync(c.stateFile)),"main state byte-for-byte unchanged");
  assert.equal(c.dzenUpload,undefined,"original configuration must remain unchanged");
  assert.throws(()=>st.assertOwnNotebook({notebookUrl:pinned},pinned,deps.notebook.permanentNotebookUrl));
  const saved=st.load(c), savedJob=saved.jobs[date];
  assert.throws(()=>st.checkpoint(c,saved,{date:"2026-01-01"},{status:"NEW"}));
  fs.writeFileSync(st.fileFor(c)+".pending","uncertain");
  assert.throws(()=>st.load(c));
  fs.unlinkSync(st.fileFor(c)+".pending");
  assert.equal(st.load(c).jobs[date].status,savedJob.status);
  // A legacy false-positive skip (bare manual title) may be rechecked only
  // if no generation/upload or any other remote mutation was armed.
  fs.unlinkSync(st.fileFor(c));
  const old=st.load(c), oldJob=st.stateJob(old,publication,c);
  st.checkpoint(c,old,oldJob,{status:"EXISTING"});
  assert(stage.canRecheckLegacyExisting(oldJob,st.names(date)));
  for(const field of ["notebookUrl","notebookCreateArmedAt","sourceSubmitArmedAt","generationArmedAt","downloadedFile","uploadArmedAt","draftId","publishArmedAt","collectionArmedAt","existingMatchPolicy"]){
    assert(!stage.canRecheckLegacyExisting({...oldJob,[field]:"present"},st.names(date)),field);
  }
  calls.length=0;
  await stage.run(c,()=>{},deps);
  const resumed=st.load(c).jobs[date];
  assert.equal(resumed.status,"GENERATING");
  assert(resumed.legacyExistingRecheckAt);
  assert.deepEqual(calls,["dzen:NEW","notebook:NEW"]);
  assert(mainBefore.equals(fs.readFileSync(c.stateFile)));
  // An existing exact-description reel must stop before any NotebookLM generation.
  fs.unlinkSync(st.fileFor(c));
  const existing={...deps,dzen:{runDzen:async(cfg,state,j)=>st.checkpoint(cfg,state,j,{status:"EXISTING",existingMatchPolicy:"exact-description-v1"})},
    shortNotebook:{runNotebook:async()=>{throw Error("duplicate generation")}}};
  await stage.run(c,()=>{},existing);
  assert.equal(st.load(c).jobs[date].status,"EXISTING");
  await stage.run(c,()=>{}, {...existing,dzen:{runDzen:async()=>{throw Error("exact match must remain terminal")}}});
  assert(mainBefore.equals(fs.readFileSync(c.stateFile)));
 }finally{fs.rmSync(root,{recursive:true,force:true});}
 console.log("Isolated reels runtime, collision regression, state and orchestration: OK");
})().catch(e=>{console.error(e);process.exitCode=1;});

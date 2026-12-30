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
assert.throws(()=>dzen.draftIdentity("https://example.com/profile/editor/rybv/publications?videoEditorPublicationId="+id));
assert.throws(()=>dzen.draftIdentity("https://dzen.ru/profile/editor/rybv/publications"));
const matching={title:n.description,ids:[id]};
assert.equal(dzen.matchingPinned([matching],job),matching);
assert.equal(dzen.matchingPinned([{title:n.title,ids:[id]}],job),null);
assert.throws(()=>dzen.matchingPinned([{title:n.description,ids:[other]}],job));
assert.throws(()=>dzen.matchingPinned([{title:n.description,ids:[]}],job));
assert.throws(()=>dzen.matchingPinned([matching,matching],job));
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
async function testListGuard(){
 const direct=require("../dzen-publish-direct");
 const original=direct.openStudio;
 const base="https://dzen.ru/profile/editor/rybv/publications";
 const config={dzenUpload:{channelName:"Заметки из подпространства"}};
 let calls=[],url="",checked=false,radioCount=1,redirect=null;
 const radio={count:async()=>radioCount,isChecked:async()=>checked,evaluate:async fn=>fn({click:()=>{checked=true;calls.push("radio")}})};
 const page={
  url:()=>url,
  goto:async u=>{calls.push(u);url=redirect||u},
  locator:s=>s==="body"?{innerText:async()=>"Публикации Опубликованные Черновики"}:radio,
  getByText:(label)=>{assert(["Опубликованные","Черновики"].includes(label),"channel lookup must not run on publications page");return {count:async()=>1,nth:()=>({isVisible:async()=>true,click:async()=>calls.push(label)})}},
  waitForTimeout:async()=>{}
 };
 try{
  direct.openStudio=async(p,c)=>{assert.equal(c,config);calls.push("verified-studio")};
  await dzen.openList(page,config,"Опубликованные");
  assert.deepEqual(calls,["verified-studio",base,"Опубликованные","radio"]);
  assert(checked);
  calls=[];redirect="https://passport.yandex.ru/auth";
  await assert.rejects(dzen.openList(page,config,"Черновики"),/не подтверждён адрес/);
  assert.deepEqual(calls,["verified-studio",base]);
  calls=[];redirect="https://dzen.ru/profile/editor/other/publications";
  await assert.rejects(dzen.openList(page,config,"Черновики"),/не подтверждён адрес/);
  assert.deepEqual(calls,["verified-studio",base]);
  calls=[];redirect=null;radioCount=2;
  await assert.rejects(dzen.openList(page,config,"Черновики"),/несколько radio/);
  assert(!calls.includes("radio"));
  calls=[];direct.openStudio=async()=>{throw Error("wrong channel")};
  await assert.rejects(dzen.openList(page,config,"Черновики"),/wrong channel/);
  assert.deepEqual(calls,[]);
 }finally{direct.openStudio=original;}
}
async function testExactDuplicateGuard(){
 const direct=require("../dzen-publish-direct"),original=direct.openStudio;
 const base="https://dzen.ru/profile/editor/rybv/publications";
 let published=[],drafts=[],tab="Опубликованные",url="",checked=false;
 const radio={count:async()=>1,isChecked:async()=>checked,evaluate:async fn=>fn({click:()=>{checked=true}})};
 const items=()=>tab==="Опубликованные"?published:drafts;
 const page={
  url:()=>url,goto:async u=>{url=u;checked=false},
  locator:s=>s==="body"?{innerText:async()=>"Публикации Опубликованные Черновики"}:radio,
  getByText:(label,options)=>{
   if(["Опубликованные","Черновики"].includes(label))return {count:async()=>1,nth:()=>({isVisible:async()=>true,click:async()=>{tab=label}})};
   assert.equal(label,n.description,"must never search for bare manual title");assert.equal(options.exact,true);
   const matches=items().filter(i=>i.title===label);
   return {count:async()=>matches.length,nth:i=>({isVisible:async()=>!matches[i].hidden})};
  },
  evaluate:async(fn,args)=>{assert.deepEqual(args.wanted,[n.description]);return []},
  waitForTimeout:async()=>{}
 };
 try{
  direct.openStudio=async()=>{};
  for(const [p,d,want] of [
   [[{title:n.title}],[],false],
   [[{title:n.description}],[],true],
   [[{title:n.title}],[{title:n.description}],true],
   [[{title:n.description+" тест"}],[],false],
   [[{title:n.description,hidden:true}],[],false],
  ]){
   published=p;drafts=d;
   assert.equal(await dzen.existingBeforeUpload(page,{},n),want);
   assert.equal(url,base);
  }
 }finally{direct.openStudio=original;}
}
(async()=>{
 await testListGuard();
 await testExactDuplicateGuard();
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

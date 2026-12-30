"use strict";
const fs=require("node:fs");
const path=require("node:path");
const st=require("./reels-state");
const shortNotebook=require("./reels-notebook");
const dzen=require("./reels-dzen");
const {applyDzenConfigDefaults}=require("./dzen-publish");
const logUtils=require("./log-utils");
const full=require("./full-worker");
function logger(config){
  return message=>{
    const line="["+logUtils.formatTime(config.timeZone||"Europe/Moscow")+"] REELS: "+String(message).replace(/^REELS:\s*/,"");
    console.log(line);logUtils.appendRegularLine(config,line);
  };
}
function fatalLog(config,error){
  const line="["+logUtils.formatTime(config.timeZone||"Europe/Moscow")+"] !!! REELS: "+(error.stack||error.message||String(error));
  console.error(line);
  // Preserve the original stack even in manual mode; a failing log sink
  // must not mask the underlying failure or prevent lock release.
  try{logUtils.appendRegularLine(config,line);}catch(e){console.error("REELS: worker.log: "+e.message);}
  if(config.errorLog&&config.errorLog!==config.regularLog){
    try{logUtils.appendErrorLine(config,line);}catch(e){console.error("REELS: error.log: "+e.message);}
  }
}
function assertNoInnerLocks(config){
  for(const file of [path.join(__dirname,"scheduled-worker.lock"),path.join(config.workDir||__dirname,"worker.lock")]){
    if(fs.existsSync(file))throw Error("REELS: занята блокировка основного механизма "+path.basename(file));
  }
}
function assertParentLock(){
  const lock=st.readJson(full.FULL_WORKER_LOCK_PATH);
  if(lock.pid!==process.ppid)throw Error("REELS: scheduled запуск только из владельца full-worker.lock");
  process.kill(lock.pid,0);
}
function canRecheckLegacyExisting(job,expected){
  // Old preflight could stop on the bare manual title. Reopen only an untouched
  // job: no unknown fields, remote action intents, UUID, file or draft checkpoint.
  const allowed=new Set([...Object.keys(expected),"date","publicationUrl","status","createdAt","updatedAt"]);
  return job.status==="EXISTING"&&Object.keys(job).every(key=>allowed.has(key));
}
async function run(config,log=logger(config),deps={notebook:require("./worker"),shortNotebook,dzen},options={}){
  // Legacy local configs may omit dzenUpload; use the same validated defaults as the ordinary publisher.
  config=applyDzenConfigDefaults(config);
  assertNoInnerLocks(config);
  const publication=await deps.notebook.fetchTodaysPublication(config);
  if(!publication){log("Сегодняшний RSS ещё отсутствует");return "WAIT_RSS";}
  st.assertCurrent(config,publication.date);
  // Today's canonical RSS title is the same title as the site's HTML.
  // Never synthesize a replacement when the source has unexpected metadata.
  const expected=st.names(publication.date,config.notebookTitlePrefix);
  if(publication.title!==expected.title)throw Error("REELS: RSS не подтвердил точное название выпуска");
  const mainUrl=st.assertMainPinned(config,publication,deps.notebook.permanentNotebookUrl);
  if(!mainUrl){log("Ожидаю закрепления UUID основного блокнота (не готовность видео)");return "WAIT_MAIN_UUID";}
  const state=st.load(config);
  const archived=st.compact(config,state);
  if(archived)log("JSON-history: архивировано REELS jobs="+archived);
  const job=st.stateJob(state,publication,config);
  log("date="+job.date+"; status="+job.status+"; notebook="+(job.notebookUrl||"-")+"; draft="+(job.draftId||"-"));
  if(options.recoverDraftId){
    deps.dzen.assertRecoveryAllowed(job,options.recoverDraftId);
    await deps.dzen.runDzen(config,state,job,log,options);
    log("Dzen status="+job.status);
    return job.status;
  }
  if(canRecheckLegacyExisting(job,expected)){
    log("Повторная read-only проверка прежней остановки по точному описанию "+job.description);
    st.checkpoint(config,state,job,{status:"NEW",legacyExistingRecheckAt:new Date().toISOString()});
  }
  if(["COMPLETE","EXISTING"].includes(job.status)){log(job.status+": повторные действия запрещены");return job.status;}
  st.checkpoint(config,state,job,{});
  if(job.status==="NEW"&&!job.dzenPreflightAt){
    await deps.dzen.runDzen(config,state,job,log);
    if(job.status==="EXISTING"){log("Уже есть ролик/черновик с точным описанием "+job.description+"; не создаю дубль");return job.status;}
  }
  if(["NEW","GENERATING","DOWNLOAD_VALIDATED"].includes(job.status)){
    await deps.shortNotebook.runNotebook(config,state,job,publication,mainUrl);
    log("NotebookLM status="+job.status);
    // Each scheduled pass owns one bounded stage, then releases the browser.
    return job.status;
  }
  await deps.dzen.runDzen(config,state,job,log);
  log("Dzen status="+job.status);
  return job.status;
}
async function main(argv=process.argv.slice(2)){
  const config=st.readJson(path.join(__dirname,"config.json"));
  const log=logger(config);
  const recoverDraftId=/^--resume-draft=([a-f0-9]{24})$/i.exec(argv[0]||"")?.[1]?.toLowerCase()||null;
  if(argv.length!==1||(!["--scheduled","--apply","--check"].includes(argv[0])&&!recoverDraftId))
    throw Error("REELS: допустимы --check, --apply, --scheduled, --resume-draft=ID");
  if(argv[0]==="--check"){
    log("Автозапуск="+st.automaticEnabled(config)+"; состояние="+st.fileFor(config));
    console.log(JSON.stringify(st.names(st.today(config),config.notebookTitlePrefix),null,2));
    return;
  }
  if(argv[0]==="--scheduled"&&!st.automaticEnabled(config))return;
  let lock=null;
  const started=Date.now();
  try{
    if(argv[0]==="--scheduled")assertParentLock();
    else{
      lock=full.acquireFullWorkerLock();
      if(lock===null)throw Error("REELS: уже работает комбайн");
    }
    log("=== START mode="+(recoverDraftId?"resume":argv[0])+" date="+st.today(config)+" ===");
    const result=await run(config,log,undefined,{recoverDraftId});
    log("=== END status="+result+"; elapsedMs="+(Date.now()-started)+" ===");
  }catch(error){
    fatalLog(config,error);
    try{log("=== END status=ERROR; elapsedMs="+(Date.now()-started)+" ===");}catch{}
    process.exitCode=1;
  }finally{if(lock!==null)full.releaseFullWorkerLock(lock);}
}
module.exports={run,main,assertNoInnerLocks,canRecheckLegacyExisting,logger,fatalLog};
if(require.main===module)main().catch(e=>{console.error("REELS: "+e.stack);process.exitCode=1;});

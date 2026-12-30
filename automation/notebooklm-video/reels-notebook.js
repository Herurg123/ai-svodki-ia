"use strict";
const fs = require("node:fs");
const path = require("node:path");
function getNotebook() { return require("./worker"); }
const sourceUI = require("./notebooklm-source-ui");
const media = require("./video-footer");
const st = require("./reels-state");
const logUtils = require("./log-utils");
function logNotebook(config,message) {
  const line="["+logUtils.formatTime(config.timeZone||"Europe/Moscow")+"] REELS: "+message;
  console.log(line);
  logUtils.appendRegularLine(config,line);
}


async function uniqueVisible(locator, description, required = true) {
  const matches = [];
  for (let i = 0; i < await locator.count(); i++) {
    const item = locator.nth(i);
    if (await item.isVisible()) matches.push(item);
  }
  if (matches.length > 1 || (required && matches.length !== 1))
    throw Error("REELS: не подтверждён единственный элемент " + description + " (" + matches.length + ")");
  return matches[0] || null;
}
async function waitUnique(page, locator, description, timeout = 15000) {
  const deadline = Date.now() + timeout;
  do {
    const item = await uniqueVisible(locator, description, false);
    if (item) return item;
    await page.waitForTimeout(250);
  } while (Date.now() < deadline);
  throw Error("REELS: не найден " + description);
}
async function openPinned(page, config, job, mainUrl) {
  const url = st.assertOwnNotebook(job, mainUrl, getNotebook().permanentNotebookUrl);
  await page.goto(url, {waitUntil:"domcontentloaded",timeout:config.uiTimeoutMs});
  await getNotebook().confirmNotebookPage(page, config, url);
  if (getNotebook().permanentNotebookUrl(page.url()) !== url) throw Error("REELS: UUID изменился");
}
async function createPinned(page, config, state, job, mainUrl, notebook = getNotebook()) {
  if (job.notebookCreateArmedAt) throw Error("REELS: создание уже отправлялось без UUID; автоматический повтор запрещён");
  await page.goto(config.notebookUrl, {waitUntil:"domcontentloaded",timeout:config.uiTimeoutMs});
  await notebook.waitNotebookHome(page, config);
  // Same bounded locator wait as the ordinary worker. Home headings may
  // hydrate before the create button. No intent is written until found.
  const opener = await notebook.waitForAnyVisible(
    notebook.notebookCreateLocators(page),
    config.uiTimeoutMs,
    'кнопка "Новый блокнот" (или legacy "Создать")'
  );
  st.checkpoint(config,state,job,{notebookCreateArmedAt:new Date().toISOString()});
  await opener.click();
  const pinned=await notebook.waitForNewNotebookIdentity(page,config.uiTimeoutMs,async url=>{
    if (url === mainUrl) throw Error("REELS: получен UUID основного блокнота");
    st.checkpoint(config,state,job,{notebookUrl:url});
  });
  if(st.assertOwnNotebook(job,mainUrl,notebook.permanentNotebookUrl)!==pinned)
    throw Error("REELS: UUID нового блокнота не совпадает с checkpoint");
  // Preserve the auto-opened source chooser just like createNotebookAndAddSource.
  if(notebook.permanentNotebookUrl(page.url())!==pinned)
    await page.goto(pinned,{waitUntil:"domcontentloaded",timeout:config.uiTimeoutMs});
  await notebook.confirmNotebookPage(page,config,pinned);
  if(notebook.permanentNotebookUrl(page.url())!==pinned)
    throw Error("REELS: UUID изменился перед импортом");
  logNotebook(config,"создан и подтверждён собственный блокнот "+pinned);
}
async function findSettingsScope(page) {
  const heading = await waitUnique(page,page.getByText(/^Настройка видео(?:обзора|пересказа)$/i),"Настройка видеообзора");
  let scope=heading;
  for(let i=0;i<12;i++){
    if(await scope.getByText("Краткий обзор",{exact:true}).count() &&
       await scope.getByText("Обучающее видео",{exact:true}).count() &&
       await scope.getByRole("button",{name:"Сгенерировать сейчас",exact:true}).count()) return scope;
    scope=scope.locator("xpath=..");
  }
  throw Error("REELS: область настройки краткого обзора не подтверждена");
}
async function selectedShort(label) {
  return label.evaluate(el=>{
    for(let n=el,i=0;n&&i<6;n=n.parentElement,i++){
      const text=(n.innerText||"").replace(/\s+/g," ").trim();
      if(text.includes("Обучающее видео")) return false;
      if(["aria-checked","aria-selected","aria-pressed"].some(k=>n.getAttribute(k)==="true") ||
          n.querySelector('input:checked,[aria-checked="true"],[aria-selected="true"],[data-state="checked"]')) return true;
      if([...n.querySelectorAll("mat-icon,[class*='material-symbol'],[class*='material-icon']")]
        .some(x=>/^(check|check_circle|check_circle_filled|done)$/i.test((x.textContent||"").trim()))) return true;
    }
    return false;
  });
}
async function start(page, config, state, job) {
  if (job.generationArmedAt) throw Error("REELS: повтор генерации запрещён");
  await getNotebook().openVideoSettings(config,page);
  const scope=await findSettingsScope(page);
  const label=await uniqueVisible(scope.getByText("Краткий обзор",{exact:true}),"Краткий обзор");
  if (!(await selectedShort(label))) await label.click();
  const deadline=Date.now()+5000;
  while (!(await selectedShort(label)) && Date.now()<deadline) await page.waitForTimeout(200);
  if (!(await selectedShort(label))) throw Error("REELS: выбранный краткий формат не подтверждён DOM");
  await uniqueVisible(scope.getByText(config.videoLanguage || "русский",{exact:true}),"русский язык");
  // Select own topic explicitly when the UI exposes it.
  const own=await uniqueVisible(scope.getByText("Своя тема",{exact:true}),"Своя тема",false);
  if(own) await own.click();
  const prompt=await waitUnique(page,scope.locator("textarea:visible"),"поле своей темы");
  await prompt.fill(job.prompt);
  if(await prompt.inputValue()!==job.prompt) throw Error("REELS: запрос не подтверждён");
  const button=await uniqueVisible(scope.getByRole("button",{name:"Сгенерировать сейчас",exact:true}),"Сгенерировать сейчас");
  if(!(await button.isEnabled())) throw Error("REELS: генерация недоступна");
  st.checkpoint(config,state,job,{status:"GENERATING",generationArmedAt:new Date().toISOString()});
  await button.click({timeout:15000});
  logNotebook(config,"запрос генерации отправлен; повторная генерация запрещена");
  // A crash/timeout here still cannot authorize a second generation.
}
async function finalize(config,state,job) {
  const final=st.exactMediaPath(config,job), part=final+".part";
  if(!job.downloadSha256) throw Error("REELS: отсутствует SHA скачанного файла");
  if(!fs.existsSync(final)){
    if(!fs.existsSync(part)||await st.sha256(part)!==job.downloadSha256) throw Error("REELS: исходник не подтверждён");
    fs.linkSync(part,final); // no overwrite; same directory
  }
  if(await st.sha256(final)!==job.downloadSha256) throw Error("REELS: итоговый файл изменён");
  if(fs.existsSync(part)){
    if(await st.sha256(part)!==job.downloadSha256) throw Error("REELS: временный файл не совпадает");
    fs.unlinkSync(part);
  }
  st.checkpoint(config,state,job,{status:"DOWNLOADED",downloadedFile:final});
  logNotebook(config,"MP4 подтверждён: "+final+"; bytes="+fs.statSync(final).size+"; SHA256="+job.downloadSha256);
}
async function pollAndDownload(page,config,state,job,notebook=getNotebook()) {
  // Same bounded status polling as the ordinary worker. A loaded shell
  // is not evidence that the video is still generating.
  const pinned=notebook.permanentNotebookUrl(job.notebookUrl);
  const assertPinned=()=>{
    if(!pinned||notebook.permanentNotebookUrl(page.url())!==pinned)
      throw Error("REELS: UUID изменился при проверке видео");
    st.assertCurrent(config,job.date);
  };
  assertPinned();
  logNotebook(config,"ожидаю статус видео до "+config.uiTimeoutMs+" мс");
  const status=await notebook.waitVideoStatus(page,config,"reel");
  assertPinned();
  if(status==="GENERATING"){
    st.checkpoint(config,state,job,{lastCheckedAt:new Date().toISOString()});
    logNotebook(config,"видео ещё генерируется: "+pinned);
    return;
  }
  if(status!=="READY")throw Error("REELS: неизвестный статус видео");
  const final=st.exactMediaPath(config,job), part=final+".part";
  if(fs.existsSync(final)||fs.existsSync(part)) throw Error("REELS: файл уже существует; перезапись запрещена");
  const artifact=await notebook.findVideoArtifactContainer(page,config,"reel");
  assertPinned();
  logNotebook(config,"готовый видеообзор найден, скачиваю");
  const {download,downloadMinimizeGuard}=await notebook.requestVideoDownload(page,config,artifact);
  if(path.extname(download.suggestedFilename()).toLowerCase()!==".mp4") throw Error("REELS: ожидается MP4");
  fs.mkdirSync(config.downloadDir,{recursive:true});
  await download.saveAs(part);
  await downloadMinimizeGuard;
  const info=await media.probe(part,media.findTool("ffprobe",__dirname));
  if(info.width>=info.height) throw Error("REELS: скачан не вертикальный MP4; публикация запрещена");
  st.checkpoint(config,state,job,{status:"DOWNLOAD_VALIDATED",downloadSha256:await st.sha256(part),media:info});
  await finalize(config,state,job);
}
async function runNotebook(config,state,job,publication,mainUrl) {
  if(job.status==="DOWNLOAD_VALIDATED") return finalize(config,state,job);
  let context=null, page=null;
  try {
    context=await getNotebook().launchRobotBrowser(config);
    await getNotebook().checkAllowedIp(config,context,publication);
    page=await getNotebook().getRobotPage(config,context);
    if(job.notebookUrl) await openPinned(page,config,job,mainUrl);
    else await createPinned(page,config,state,job,mainUrl);
    if(job.status==="GENERATING") return await pollAndDownload(page,config,state,job);
    if(job.status!=="NEW") throw Error("REELS: неподдерживаемый статус NotebookLM");
    if(!job.sourceSubmitArmedAt){
      const input=await sourceUI.openWebsiteSourceInput(page,config.uiTimeoutMs,{describeVisibleButtons:getNotebook().describeVisibleButtons});
      const box=await getNotebook().fillWebsiteSourceUrl(page,publication.url,config.uiTimeoutMs,input);
      st.checkpoint(config,state,job,{sourceSubmitArmedAt:new Date().toISOString()});
      await getNotebook().submitWebsiteSourceUrl(page,box,config.uiTimeoutMs);
    }
    await getNotebook().waitForSourceImportReady(config,page,publication);
    st.assertCurrent(config,job.date);
    await getNotebook().renameCurrentNotebook(config,page,publication,job,state,
      {desiredTitle:job.notebookTitle,persist:()=>st.checkpoint(config,state,job,{})});
    if(getNotebook().permanentNotebookUrl(page.url())!==job.notebookUrl) throw Error("REELS: UUID изменился перед генерацией");
    await start(page,config,state,job);
  } catch(error) {
    if(page){
      try{
        const dir=config.screenshotsDir||path.join(config.workDir||__dirname,"screenshots");
        fs.mkdirSync(dir,{recursive:true});
        const file=path.join(dir,"reels-notebook-"+new Date().toISOString().replace(/[:.]/g,"-")+".png");
        await page.screenshot({path:file,fullPage:true,timeout:5000});
        logNotebook(config,"скриншот сбоя: "+file);
      }catch{}
      try{logNotebook(config,"URL="+page.url()+"; кнопки="+JSON.stringify(await getNotebook().describeVisibleButtons(page)));}catch{}
    }
    throw error;
  } finally { await getNotebook().closeRobotBrowser(config); }
}
module.exports={uniqueVisible,waitUnique,selectedShort,findSettingsScope,finalize,runNotebook,createPinned,pollAndDownload};

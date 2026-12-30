"use strict";
const fs=require("node:fs");
const path=require("node:path");

const direct=require("./dzen-publish-direct");
const duplicate=require("./dzen-duplicate-guard");
const helpers=require("./dzen-publish");
const collections=require("./dzen-collections");
const notices=require("./dzen-safe-notices");
const st=require("./reels-state");
const {uniqueVisible}=require("./reels-notebook");
const ID=/^[a-f0-9]{24}$/i;
function ready(text){return direct.processingStageFromText(text,"reel")==="ready";}
const draftIdentity=direct.draftIdentity;
// Use the SAME list/radio/identity code as the ordinary video. The only
// variant is the verified "Ролики" filter and exact suffixed description.
function checkExisting(page,config,job,log,draft=false){
  return duplicate.checkBeforeUpload(page,config,["--date="+job.date],log,
    {kind:"reel",description:job.description,draft});
}
async function existingBeforeUpload(page,config,job,log=()=>{}){
  const published=await checkExisting(page,config,job,log);
  if(published.existing)return true;
  // The actual Studio screenshot shows a global draft counter. A confirmed
  // zero needs no draft navigation. Otherwise use the existing state=draft
  // route, never click the dynamically rerendered tab label.
  const text=(await page.locator("body").innerText({timeout:3000})).replace(/\s+/g," ");
  if(/(?:^|\s)Черновики\s+0(?:\s|$)/u.test(text)){
    log("REELS: в Studio Черновики 0; отдельный переход не требуется.");
    return false;
  }
  return (await checkExisting(page,config,job,log,true)).existing;
}
function collectionTarget(job){
  return {...collections.TARGETS.find(t=>t.key==="video"),label:"ролик",
    exactTitle:job.description,publishedId:job.draftId};
}
async function resolvePublishedUrl(page,row,logger){
  return require("./dzen-article-video").copyPublicationUrl(page,row,"reel",logger,{menuOnly:true});
}
async function openPublishedReelList(page,config,job,log){
  const result=await checkExisting(page,config,job,log);
  if(result.existing&&duplicate.pinnedPublishedIdentity(result,job.draftId,{kind:"reel"})==="MISMATCH")
    throw Error("REELS: public ID строки не совпал с закреплённым черновиком");
  return result;
}
async function confirmedPublished(page,config,job,log){
  const result=await openPublishedReelList(page,config,job,log);
  if(!result.existing)return false;
  if(duplicate.pinnedPublishedIdentity(result,job.draftId,{kind:"reel"})==="MATCH")return true;
  const row=await collections.findPublicationRow(page,collectionTarget(job),job.date,{log,warn:log},{resolvePublishedUrl});
  if(!row)throw Error("REELS: точное описание найдено, но строка для подтверждения public ID отсутствует");
  return true;
}
// Live editor DOM (2026-12-30): aria-modal contains a Quill editor,
// an offscreen Quill clipboard, and two unrelated comment textareas.
async function fieldForLabel(scope,label,required=true){
  const node=await uniqueVisible(scope.getByText(label,{exact:true}),label,required);
  if(!node)return null;
  const wrapper=node.locator("xpath=..");
  const cls=await wrapper.getAttribute("class")||"";
  if(!cls.includes("video-editor--input-wrapper__wrapper-"))throw Error("REELS: не подтверждён контейнер поля "+label);
  return wrapper;
}
async function descriptionInput(scope,required=true){
  const wrapper=await fieldForLabel(scope,"Описание",required);
  return wrapper?uniqueVisible(wrapper.locator('.ql-editor[contenteditable="true"]:visible'),"редактор Quill описания",required):null;
}
async function shortForm(page){
  const deadline=Date.now()+60000;
  do{
    const scope=await uniqueVisible(page.locator('[aria-modal="true"]').filter({has:page.getByRole("heading",{name:"Публикация ролика",exact:true})}),"окно ролика",false);
    if(scope&&await descriptionInput(scope,false)&&
       await fieldForLabel(scope,"Обложка",false)&&await fieldForLabel(scope,"Теги через запятую",false)&&
       await uniqueVisible(scope.getByTestId("select-trigger-button-comment"),"аудитория комментариев",false)&&
       await uniqueVisible(scope.getByTestId("publish-btn"),"кнопка публикации ролика",false))return scope;
    await page.waitForTimeout(750);
  }while(Date.now()<deadline);
  throw Error("REELS: за 60 секунд не подтверждены Quill и поля окна ролика");
}
// The live onboarding bubble overlaps the tag input. Close this one known
// hint (not a speed/CAPTCHA/confirmation dialog), then verify it is gone.
async function dismissEarlyPublishHint(scope){
  const hint=await uniqueVisible(scope.locator('[class*="video-editor--helper-tooltip__tooltipHelper-"]').filter({hasText:"Уже можно публиковать"}),"подсказка ранней публикации",false);
  if(!hint)return;
  const close=await uniqueVisible(hint.locator('button[class*="video-editor--helper-tooltip__closeButton-"]'),"закрытие подсказки");
  await close.click({timeout:5000});
  await hint.waitFor({state:"hidden",timeout:5000});
}
async function validateDescription(scope,job){
  const input=await descriptionInput(scope);
  if(direct.normalizeComparableText(await direct.readEditableText(input))!==job.description)throw Error("REELS: описание черновика не совпадает");
}
// Cover tiles are the only genuinely new UI. Resolve a unique strip of
// four small, similarly sized tiles: custom cover followed by three auto
// covers. Accept native radio/button cards and visual div/CSS backgrounds.
async function probeAutoCover(scope){
  const wrapper=await fieldForLabel(scope,"Обложка",false);
  if(!wrapper)return null;
  const list=await uniqueVisible(wrapper.locator('[class*="video-editor--video-cover-list__videoCoverList-"]'),"список автообложек",false);
  if(!list)return null;
  return list.evaluate(strip=>{
    const rect=n=>n.getBoundingClientRect();
    const visible=n=>{const r=rect(n),s=getComputedStyle(n);return r.width>0&&r.height>0&&s.display!=="none"&&s.visibility!=="hidden"};
    const imageReady=n=>[n,...n.querySelectorAll("*")].some(x=>{
      if(!visible(x))return false;
      if(x.tagName==="IMG")return x.complete&&x.naturalWidth>0;
      if(x.tagName==="CANVAS")return x.width>0&&x.height>0;
      if(x.tagName==="VIDEO")return !!x.poster||x.readyState>=2;
      return /url\(/i.test(getComputedStyle(x).backgroundImage);
    });
    const orange=color=>{const m=/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/.exec(color||"");return m&&+m[1]>=200&&+m[2]>=55&&+m[2]<=190&&+m[3]<=110};
    const selected=n=>{
      if(n.matches('input:checked,[aria-checked="true"],[aria-selected="true"],[aria-pressed="true"],[data-state="checked"]')||
         n.querySelector('input:checked,[aria-checked="true"],[aria-selected="true"],[aria-pressed="true"],[data-state="checked"]'))return true;
      for(const x of [n,...n.querySelectorAll("*")]){
        if(!visible(x))continue;
        const s=getComputedStyle(x),r=rect(x),nr=rect(n);
        if(r.width<nr.width*.7||r.height<nr.height*.7)continue;
        const orangeFrame=p=>(orange(p.borderTopColor)&&parseFloat(p.borderTopWidth)>=1)||
          (orange(p.outlineColor)&&parseFloat(p.outlineWidth)>=1&&p.outlineStyle!=="none")||
          (p.boxShadow!=="none"&&orange(p.boxShadow));
        if(orangeFrame(s))return true;
        for(const pseudo of ["::before","::after"]){
          const p=getComputedStyle(x,pseudo);
          if(p.content!=="none"&&p.content!=="normal"&&orangeFrame(p))return true;
        }
      }
      return false;
    };
    const tiles=[...strip.children].filter(n=>visible(n)&&String(n.className||"").includes("video-editor--video-cover-list__itemContainer-"));
    if(tiles.length!==4)return null;
    // In the captured DOM the first item is the custom-file picker, the
    // remaining three are automatic. Never click the custom-file picker.
    if(!tiles[0].querySelector('input[type="file"]')||tiles.slice(1).some(n=>n.querySelector('input[type="file"]')))return {ambiguous:true};
    const auto=tiles.slice(1);
    if(!auto.every(imageReady))return {pending:true};
    const current=auto.map(selected);
    if(current.filter(Boolean).length>1)return {ambiguous:true};
    const token="first-auto-"+Date.now();auto[0].setAttribute("data-reels-cover",token);
    return {token,selected:current[0],othersSelected:current.slice(1).some(Boolean)};
  });
}
async function autoCover(page,scope,apply,beforeClick=()=>{}){
  const deadline=Date.now()+60000;
  let clicked=false;
  do{
    const found=await probeAutoCover(scope);
    if(found?.ambiguous)throw Error("REELS: неоднозначная автообложка");
    if(found?.selected&&!found.othersSelected)return true;
    if(found?.token&&apply&&!clicked){
      const first=scope.locator('[data-reels-cover="'+found.token+'"]');
      await beforeClick();
      clicked=true;
      await first.click();
    }
    await page.waitForTimeout(500);
  }while(Date.now()<deadline);
  throw Error("REELS: за 60 секунд не подтверждена первая автообложка; повторный клик запрещён");
}
async function commentsVerified(scope,config){
  const expected=config.dzenUpload.commentsAudience||"Все пользователи";
  const trigger=await uniqueVisible(scope.getByTestId("select-trigger-button-comment"),"аудитория комментариев");
  if(direct.normalizeComparableText(await trigger.innerText())!==expected)
    throw Error("REELS: аудитория комментариев не подтверждена");
  return true;
}
async function readDescription(scope){
  return direct.normalizeComparableText(await direct.readEditableText(await descriptionInput(scope)));
}
async function verifyMedia(config,job){
  if(path.resolve(job.downloadedFile||"")!==path.resolve(st.exactMediaPath(config,job))||
    !fs.existsSync(job.downloadedFile)||await st.sha256(job.downloadedFile)!==job.downloadSha256)
    throw Error("REELS: исходный MP4 не совпадает с checkpoint");
}
function assertRecoveryAllowed(job,id){
  if(!ID.test(id||"")||job.status!=="UPLOAD_ARMED"||!job.uploadArmedAt||job.draftId||job.draftUrl||
     job.metadataReadyAt||job.metadataAttemptedAt||job.publishArmedAt||job.collectionArmedAt)
    throw Error("REELS: восстановление разрешено только для UPLOAD_ARMED без закреплённого ID и без последующих действий");
}
// An editor ID only confirms draft creation, not the transfer of its MP4.
// Keep the original browser session alive until the ordinary Dzen status
// parser sees an explicit uploaded/processing or fully ready signal.
async function waitForReelTransfer(page,config,job,log=()=>{}){
  const timeout=config.dzenUpload.processingTimeoutMs||600000;
  const deadline=Date.now()+timeout;
  let previous=null;
  do{
    if(draftIdentity(page.url())!==job.draftId)throw Error("REELS: ID изменился во время передачи MP4");
    const heading=await uniqueVisible(page.getByText("Публикация ролика",{exact:true}),"Публикация ролика",false);
    const text=heading?await page.locator("body").innerText({timeout:2000}).catch(()=>""):"";
    const stage=/Загружаем ролик|не закрывайте Дзен/i.test(text)?"uploading":direct.processingStageFromText(text,"reel");
    if(stage!==previous){log("REELS: передача MP4: "+stage+"; draft="+job.draftId);previous=stage;}
    if(stage==="processing"||stage==="ready"){
      if(draftIdentity(page.url())!==job.draftId)throw Error("REELS: ID изменился после передачи MP4");
      log("REELS: передача MP4 подтверждена; можно продолжить подготовку формы");
      return stage;
    }
    const remaining=deadline-Date.now();
    if(remaining<=0)break;
    await page.waitForTimeout(Math.min(1500,remaining));
  }while(Date.now()<deadline);
  throw Error("REELS: за "+Math.round(timeout/1000)+" секунд не подтверждена передача MP4; сохранённый черновик требует проверки, новый upload запрещён");
}
async function openReelDraftPage(page,config,id){
  try{
    await direct.openPinnedDraftPage(page,config,id,{kind:"reel"});
  }catch(error){
    // Incomplete drafts are operator-owned. Do not select files in recovery.
    let picker=false;
    try{
      picker=draftIdentity(page.url())===id &&
        !!(await uniqueVisible(page.getByText("Публикация видео",{exact:true}),"Публикация видео",false)) &&
        !!(await uniqueVisible(page.getByText("Перетащите новый файл сюда",{exact:true}),"Область выбора файла",false)) &&
        !!(await uniqueVisible(page.getByRole("button",{name:"Выбрать видео",exact:true}),"Выбрать видео",false));
    }catch{}
    if(picker)throw Error("REELS: закреплённый черновик "+id+" открыт, но Дзен требует выбрать MP4; передача не подтверждена. Только операторское восстановление, автоматический upload запрещён");
    throw error;
  }
}
async function openDraft(page,config,job,log){
  if(!ID.test(job.draftId||"")||draftIdentity(job.draftUrl)!==job.draftId)throw Error("REELS: черновик не закреплён");
  await openReelDraftPage(page,config,job.draftId);
  await waitForReelTransfer(page,config,job,log);
  const scope=await shortForm(page);
  if(draftIdentity(page.url())!==job.draftId)throw Error("REELS: открыт другой черновик");
  return scope;
}
async function recoverArmedDraft(page,config,state,job,id,log){
  assertRecoveryAllowed(job,id);
  await verifyMedia(config,job);
  if(await confirmedPublished(page,config,{...job,draftId:id},log))
    throw Error("REELS: найден опубликованный ролик; восстановление черновика не требуется, нужна проверка состояния");
  await openReelDraftPage(page,config,id);
  await waitForReelTransfer(page,config,{...job,draftId:id},log);
  const scope=await shortForm(page);
  if(draftIdentity(page.url())!==id)throw Error("REELS: открыт другой черновик");
  const actual=await readDescription(scope);
  const initial=path.parse(job.filename).name;
  if(actual!==initial&&actual!==job.description)
    throw Error("REELS: описание восстанавливаемого черновика не совпадает с именем нашего MP4/выпуска");
  st.checkpoint(config,state,job,{status:"DRAFT_CREATED",draftId:id,draftUrl:page.url(),
    draftRecoveredAt:new Date().toISOString(),uploadTransferredAt:new Date().toISOString()});
  log("REELS: восстановлен точный черновик "+id+"; повторный upload запрещён");
  return scope;
}
async function verifyMetadata(scope,config,job){
  await validateDescription(scope,job);
  const tags=helpers.normalizeTags(config.dzenUpload.tags);
  const tagScope=await fieldForLabel(scope,"Теги через запятую");
  const selected=await direct.collectVisibleConfiguredTags(tagScope,tags);
  if(!direct.tagSetComplete(selected,tags))throw Error("REELS: теги не подтверждены");
}
async function prepareMetadata(page,scope,config,state,job,log){
  const tags=helpers.normalizeTags(config.dzenUpload.tags);
  st.assertCurrent(config,job.date);
  if(draftIdentity(page.url())!==job.draftId)throw Error("REELS: ID изменился до metadata");
  // As in the long flow, no blind rewrite after an uncertain metadata
  // attempt. A retry may advance only if the existing fields verify.
  if(job.metadataAttemptedAt){
    await verifyMetadata(scope,config,job);
  }else{
    const input=await descriptionInput(scope);
    const tagScope=await fieldForLabel(scope,"Теги через запятую");
    await dismissEarlyPublishHint(scope);
    const current=await readDescription(scope);
    if(current!==path.parse(job.filename).name&&current!==job.description&&current!=="")
      throw Error("REELS: неожиданное исходное описание; не перезаписываю");
    const deadline=Date.now()+60000;
    let tagInput=null;
    do{
      tagInput=await direct.findTagInput(tagScope);
      if(tagInput||direct.tagSetComplete(await direct.collectVisibleConfiguredTags(tagScope,tags),tags))break;
      await page.waitForTimeout(750);
    }while(Date.now()<deadline);
    if(!tagInput&&!direct.tagSetComplete(await direct.collectVisibleConfiguredTags(tagScope,tags),tags))
      throw Error("REELS: поле тегов не появилось за 60 секунд");
    st.checkpoint(config,state,job,{metadataAttemptedAt:new Date().toISOString()});
    if(current!==job.description)await direct.setEditableOnce(input,job.description);
    await input.evaluate(el=>el.blur()).catch(()=>{});
    await page.waitForTimeout(1200);
    await validateDescription(scope,job);
    await direct.ensureFiveTagsOnce(page,config,tags,{scope:tagScope});
    await verifyMetadata(scope,config,job);
  }
  st.checkpoint(config,state,job,{status:"DRAFT_PROCESSING",metadataReadyAt:new Date().toISOString()});
  log("REELS: metadata подтверждены; повторного заполнения не будет");
}
async function addToCollection(page,config,state,job,logger){
  const target=collectionTarget(job);
  const result=await collections.processTarget(page,config,job.date,target,true,logger,{
    openList:async p=>{
      if(!(await openPublishedReelList(p,config,job,logger.log)).existing)throw Error("REELS: опубликованный ролик не найден");
    },
    resolvePublishedUrl,
    beforeClick:()=>{
      if(job.collectionArmedAt)throw Error("REELS: предыдущий клик в подборку не подтверждён; повтор запрещён");
      st.checkpoint(config,state,job,{collectionArmedAt:new Date().toISOString()});
    },
    requireReopen:true
  });
  if(!["added","already-added"].includes(result.status))throw Error("REELS: membership не подтверждён");
  st.checkpoint(config,state,job,{status:"COMPLETE",collectionConfirmedAt:new Date().toISOString(),collectionSignal:result.signal||result.status});
}
async function runDzen(config,state,job,log,{recoverDraftId=null}={}){
  const logger={log,warn:log};
  const browserSession=require("./browser-session");
  if(recoverDraftId)assertRecoveryAllowed(job,recoverDraftId);
  let session=null;
  try{
    session=await browserSession.launchRobotBrowser(config,{log});
    const page=session.primaryPage;
    await direct.openStudio(page,config);
    if(job.status==="NEW"){
      const exists=await existingBeforeUpload(page,config,job,log);
      st.checkpoint(config,state,job,exists?{status:"EXISTING",existingMatchPolicy:"exact-description-v1"}:{dzenPreflightAt:new Date().toISOString()});
      return;
    }
    if(job.status==="CLICKED_UNVERIFIED"||job.status==="PUBLISHED"){
      const published=await confirmedPublished(page,config,job,log);
      if(!published){log("REELS: ожидаю подтверждение exact ID; повторный publish запрещён");return;}
      if(job.status!=="PUBLISHED")st.checkpoint(config,state,job,{status:"PUBLISHED",publishedAt:new Date().toISOString()});
      await addToCollection(page,config,state,job,logger);
      return;
    }
    let scope;
    if(recoverDraftId){
      scope=await recoverArmedDraft(page,config,state,job,recoverDraftId,log);
    }else if(job.status==="DOWNLOADED"){
      await verifyMedia(config,job);
      if(await existingBeforeUpload(page,config,job,log)){
        st.checkpoint(config,state,job,{status:"EXISTING",existingMatchPolicy:"exact-description-v1"});return;
      }
      st.assertCurrent(config,job.date);
      await direct.openStudio(page,config);
      await direct.openVideoUpload(page,config);
      st.checkpoint(config,state,job,{status:"UPLOAD_ARMED",uploadArmedAt:new Date().toISOString()});
      const draft=await direct.uploadVideoFile(page,config,job.downloadedFile);
      if(draftIdentity(draft.draftUrl)!==draft.draftId.toLowerCase())throw Error("REELS: ID нового черновика не совпадает");
      st.checkpoint(config,state,job,{status:"DRAFT_CREATED",draftId:draft.draftId.toLowerCase(),draftUrl:draft.draftUrl});
      log("REELS: DRAFT_CREATED сохранён немедленно; повторный upload запрещён");
      await waitForReelTransfer(page,config,job,log);
      st.checkpoint(config,state,job,{uploadTransferredAt:new Date().toISOString()});
      scope=await shortForm(page); // Dzen itself must classify the portrait upload as a reel
    }else if(["DRAFT_CREATED","DRAFT_PROCESSING"].includes(job.status)){
      if(await confirmedPublished(page,config,job,log))throw Error("REELS: ролик уже опубликован; повторный publish запрещён");
      scope=await openDraft(page,config,job,log);
      if(!job.uploadTransferredAt)st.checkpoint(config,state,job,{uploadTransferredAt:new Date().toISOString()});
    }else{
      throw Error("REELS: неопределённый upload/metadata checkpoint; ручная проверка, без повторного upload");
    }
    if(job.status==="DRAFT_CREATED")await prepareMetadata(page,scope,config,state,job,log);
    else await verifyMetadata(scope,config,job);
    // Same bounded polling and exact final publish buttons as ordinary video.
    const prepared=await direct.waitUntilVideoReady(page,config,6*60000,{kind:"reel",scope});
    if(!prepared){log("REELS: черновик обрабатывается; продолжим тот же ID");return;}
    if(draftIdentity(page.url())!==job.draftId)throw Error("REELS: UUID черновика изменился");
    st.assertCurrent(config,job.date);
    scope=await shortForm(page);
    await autoCover(page,scope,!job.coverConfirmedAt&&!job.coverClickArmedAt,()=>
      st.checkpoint(config,state,job,{coverClickArmedAt:new Date().toISOString()}));
    st.checkpoint(config,state,job,{coverConfirmedAt:job.coverConfirmedAt||new Date().toISOString()});
    await verifyMetadata(scope,config,job);
    await notices.processKnownDzenNotices(session.browser,log).catch(e=>log("REELS: уведомление: "+e.message));
    await dismissEarlyPublishHint(scope);
    const commentScope=await uniqueVisible(scope.getByTestId("multi-tariff-field-who-can-comment"),"настройка комментариев");
    await direct.setCommentsToEveryone(page,config,{scope:commentScope});
    await commentsVerified(scope,config);
    const publish=await direct.findEnabledPublishButton(scope);
    const expectedButton=await uniqueVisible(scope.getByTestId("publish-btn"),"кнопка публикации ролика");
    if(!publish||!(await publish.button.evaluate(el=>el.getAttribute("data-testid")==="publish-btn"))||
       await expectedButton.isDisabled()||!ready(await scope.innerText())||draftIdentity(page.url())!==job.draftId)
      throw Error("REELS: финальная готовность/ID не подтверждены");
    await page.bringToFront();
    st.checkpoint(config,state,job,{status:"CLICKED_UNVERIFIED",publishArmedAt:new Date().toISOString()});
    log("REELS: PUBLISH_CLICK_ATTEMPT_ARMED; повторный клик запрещён");
    await publish.button.click();
    log("REELS: один клик «"+publish.label+"»; наблюдение 45 секунд");
    await direct.observeAfterPublishClick(page,config,job.date,job.draftId,{
      noticeBrowser:session.browser,screenshotPrefix:"reels-post-click"
    });
    // Same read-only published-ID confirmation as the scheduled long flow.
    if(await confirmedPublished(page,config,job,log)){
      st.checkpoint(config,state,job,{status:"PUBLISHED",publishedAt:new Date().toISOString()});
      await addToCollection(page,config,state,job,logger);
    }else log("REELS: публикация пока не подтверждена exact ID; следующий проход только проверит результат");
  }catch(error){
    if(session?.primaryPage){
      const page=session.primaryPage;
      try{
        const dir=config.screenshotsDir||path.join(config.workDir||__dirname,"screenshots");
        fs.mkdirSync(dir,{recursive:true});
        const file=path.join(dir,"reels-dzen-"+new Date().toISOString().replace(/[:.]/g,"-")+".png");
        await page.screenshot({path:file,fullPage:true,timeout:5000});
        log("REELS: скриншот сбоя: "+file);
      }catch{}
      try{
        const radios=await page.locator('input[type="radio"]').evaluateAll(es=>es.map(e=>({label:e.getAttribute("aria-label"),checked:e.checked})));
        log("REELS: URL="+page.url()+"; radio="+JSON.stringify(radios));
      }catch{}
    }
    throw error;
  }finally{if(session)await browserSession.closeRobotBrowser(session,config);}
}
module.exports={ready,draftIdentity,runDzen,existingBeforeUpload,confirmedPublished,assertRecoveryAllowed,shortForm,probeAutoCover,autoCover,prepareMetadata,recoverArmedDraft,waitForReelTransfer,openReelDraftPage,descriptionInput,dismissEarlyPublishHint,commentsVerified};

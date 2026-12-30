"use strict";
const fs=require("node:fs");
const path=require("node:path");

const direct=require("./dzen-publish-direct");
const helpers=require("./dzen-publish");
const collections=require("./dzen-collections");
const notices=require("./dzen-safe-notices");
const st=require("./reels-state");
const {uniqueVisible,waitUnique}=require("./reels-notebook");
const COLLECTION="Видеосводки по ИИ";
const PUBLICATIONS="https://dzen.ru/profile/editor/rybv/publications";
const ID=/^[a-f0-9]{24}$/i;
const READY_TEXT="Загрузили и обработали ролик";
const READY_CONFIRM="Готово: можно публиковать и смотреть";

function ready(text){return text.includes(READY_TEXT)&&text.includes(READY_CONFIRM);}
function draftIdentity(url){
  const u=new URL(url);
  if(u.origin!=="https://dzen.ru" || !u.pathname.startsWith("/profile/editor/")) throw Error("REELS: неверный URL редактора");
  const id=u.searchParams.get("videoEditorPublicationId");
  if(!ID.test(id||"")) throw Error("REELS: неизвестный идентификатор черновика");
  return id.toLowerCase();
}
function assertListUrl(page){
  const u=new URL(page.url());
  if(u.origin!=="https://dzen.ru" || u.pathname.replace(/\/$/,"")!==new URL(PUBLICATIONS).pathname)
    throw Error("REELS: не подтверждён адрес публикаций канала: "+page.url());
}
// Dzen renders the label and changing counter as separate nested nodes.
// Resolve the actual tab container anew and verify selection before scanning.
async function probePublicationTabs(page,tab,click=false){
  return page.evaluate(({tab,click})=>{
    const labels=["Опубликованные","Ожидают публикации","Черновики"];
    const norm=s=>String(s||"").replace(/\s+/g," ").trim();
    const rect=n=>n.getBoundingClientRect();
    const visible=n=>{const r=rect(n),s=getComputedStyle(n);return r.width>0&&r.height>0&&s.display!=="none"&&s.visibility!=="hidden"};
    const labelOf=n=>labels.find(label=>new RegExp("^"+label+"(?:\\s*\\d[\\d\\s]*)?$").test(norm(n.innerText||n.textContent)));
    const nodes=[...document.querySelectorAll('button,a,[role="tab"],[role="button"],div,span')].filter(n=>visible(n)&&labelOf(n));
    const groups=labels.map(label=>{
      const same=nodes.filter(n=>labelOf(n)===label);
      // Nested label/counter nodes represent one tab, not duplicate tabs.
      const roots=same.filter(n=>!same.some(other=>other!==n&&other.contains(n)));
      return {label,roots};
    });
    const orange=color=>{const m=/rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/.exec(color||"");return !!m&&+m[1]>=200&&+m[2]>=55&&+m[2]<=190&&+m[3]<=110};
    const active=n=>{
      if(n.getAttribute("aria-selected")==="true"||["page","true"].includes(n.getAttribute("aria-current"))||n.getAttribute("data-state")==="active")return true;
      if(n.getAttribute("aria-selected")==="false"||n.getAttribute("data-state")==="inactive")return false;
      const classes=String(n.className||"");
      if(/(?:^|[\s_-])(?:active|selected|current)(?=$|[\s_-])/i.test(classes))return true;
      const r=rect(n);
      for(const x of [n,...n.querySelectorAll('*')].filter(visible)){
        const s=getComputedStyle(x),b=rect(x);
        if(parseFloat(s.borderBottomWidth)>=1&&orange(s.borderBottomColor)&&b.width>=r.width*.45)return true;
        if(b.height<=6&&b.width>=r.width*.45&&b.top>=r.bottom-8&&orange(s.backgroundColor))return true;
        for(const pseudo of ["::after","::before"]){
          const p=getComputedStyle(x,pseudo);
          if(p.content!=="none"&&p.content!=="normal"&&parseFloat(p.height)<=6&&parseFloat(p.height)>0&&
             (orange(p.backgroundColor)||orange(p.borderBottomColor))&&parseFloat(p.width)>=r.width*.45&&
             (p.bottom!=="auto"&&Math.abs(parseFloat(p.bottom))<=6))return true;
        }
      }
      return false;
    };
    const info=groups.map(g=>({label:g.label,count:g.roots.length,active:g.roots.length===1&&active(g.roots[0]),text:g.roots.map(n=>norm(n.innerText)),classes:g.roots.map(n=>String(n.className||"").slice(0,160))}));
    const group=groups.find(g=>g.label===tab),target=group?.roots[0];
    const selected=info.filter(g=>g.active).map(g=>g.label);
    let clicked=false;
    if(click&&group?.roots.length===1&&groups.every(g=>g.roots.length<=1)&&selected.length<=1&&selected[0]!==tab){
      const semantic=[target,...target.querySelectorAll('button,a,[role="tab"],[role="button"]')].filter(n=>visible(n)&&labelOf(n)===tab&&n.matches('button,a,[role="tab"],[role="button"]'));
      const control=semantic[0]||target;
      if(!control.matches(':disabled,[aria-disabled="true"]')){control.click();clicked=true;}
    }
    return {info,selected,clicked};
  },{tab,click});
}
async function ensurePublicationTab(page,tab){
  const deadline=Date.now()+15000;
  let snapshot,attempted=false;
  do{
    assertListUrl(page);
    snapshot=await probePublicationTabs(page,tab);
    const item=snapshot.info.find(x=>x.label===tab);
    if(snapshot.info.some(x=>x.count>1)||snapshot.selected.length>1)throw Error("REELS: неоднозначные вкладки "+JSON.stringify(snapshot));
    if(item?.count===1&&snapshot.selected.length===1&&snapshot.selected[0]===tab)return;
    if(item?.count===1&&!attempted){
      attempted=true;
      snapshot=await probePublicationTabs(page,tab,true);
    }
    await page.waitForTimeout(300);
  }while(Date.now()<deadline);
  throw Error("REELS: не подтверждена активная вкладка «"+tab+"»: "+JSON.stringify(snapshot));
}
async function openList(page,config,tab){
  // The channel name is available on Studio's entry page, not necessarily
  // on the publications list. Use the existing verified Studio guard first.
  await direct.openStudio(page,config);
  await page.goto(PUBLICATIONS,{waitUntil:"domcontentloaded",timeout:60000});
  const deadline=Date.now()+30000;
  let loaded=false;
  do{
    assertListUrl(page);
    const body=await page.locator("body").innerText({timeout:2000}).catch(()=>"");
    if(body.includes("Публикации")&&body.includes("Опубликованные")){loaded=true;break;}
    await page.waitForTimeout(250);
  }while(Date.now()<deadline);
  if(!loaded)throw Error("REELS: интерфейс списка публикаций не подтверждён");
  await ensurePublicationTab(page,tab);
  const filter=page.locator('input[type="radio"][aria-label="Ролики"]');
  const filterDeadline=Date.now()+20000;
  do{
    assertListUrl(page);
    const count=await filter.count();
    if(count>1)throw Error("REELS: несколько radio-фильтров Ролики");
    if(count===1)break;
    await page.waitForTimeout(250);
  }while(Date.now()<filterDeadline);
  if(await filter.count()!==1)throw Error("REELS: radio-фильтр Ролики не найден");
  // Native radio may be hidden: use the same direct-input click as legacy.
  if(!(await filter.isChecked())) await filter.evaluate(el=>el.click());
  const checkedDeadline=Date.now()+5000;
  while(!(await filter.isChecked())&&Date.now()<checkedDeadline)await page.waitForTimeout(250);
  assertListUrl(page);
  if(!(await filter.isChecked()))throw Error("REELS: фильтр Ролики не подтвердился");
  await page.waitForTimeout(1200);
  assertListUrl(page);
  const confirmed=await probePublicationTabs(page,tab);
  if(confirmed.selected.length!==1||confirmed.selected[0]!==tab||!(await filter.isChecked()))
    throw Error("REELS: после фильтра не подтверждена вкладка «"+tab+"»");
}
async function scanExactRows(page,job){
  const wanted=[job.description];
  return page.evaluate(({wanted})=>{
    const norm=s=>String(s||"").replace(/\s+/g," ").trim();
    const seen=new Set(),out=[];
    for(const node of document.querySelectorAll("a,div,span,p,h1,h2,h3")){
      if(!wanted.includes(norm(node.innerText||node.textContent))) continue;
      const b=node.getBoundingClientRect();
      if(b.width<=0||b.height<=0) continue;
      for(let row=node,i=0;row&&i<14;row=row.parentElement,i++){
        const r=row.getBoundingClientRect(),text=norm(row.innerText||row.textContent);
        if(r.width<300||r.height<35||r.height>300||text.length>700) continue;
        const buttons=row.querySelectorAll('button,[role="button"]');
        if(!buttons.length||seen.has(row)) continue;
        const ids=new Set();
        for(const x of row.querySelectorAll("a[href],[data-href],[href]")){
          for(const raw of [x.getAttribute("href"),x.getAttribute("data-href")]){
            if(!raw)continue;
            try{
              const u=new URL(raw,location.href);
              const m=/^\/video\/watch\/([a-f0-9]{24})(?:\/|$)/i.exec(u.pathname);
              if(u.origin==="https://dzen.ru"&&m)ids.add(m[1].toLowerCase());
            }catch{}
          }
        }
        seen.add(row);
        const marker="reels-row-"+out.length+"-"+Date.now();
        row.setAttribute("data-reels-row",marker);
        out.push({marker,ids:[...ids],title:norm(node.innerText||node.textContent)});
        break;
      }
    }
    return out;
  },{wanted});
}
function matchingPinned(rows,job){
  const exact=rows.filter(r=>r.title===job.description&&r.ids.length===1&&r.ids[0]===job.draftId);
  if(exact.length>1)throw Error("REELS: неоднозначная публикация по ID");
  if(rows.some(r=>r.title===job.description&&(r.ids.length!==1||r.ids[0]!==job.draftId)))
    throw Error("REELS: описание совпало, но ID другой или не подтверждён");
  return exact[0]||null;
}
async function publishedRow(page,config,job){
  await openList(page,config,"Опубликованные");
  const row=matchingPinned(await scanExactRows(page,job),job);
  return row? page.locator('[data-reels-row="'+row.marker+'"]'):null;
}
async function existingBeforeUpload(page,config,job){
  // The agreed identity is the exact suffixed description, in the verified reel filter.
  // Bare manual descriptions are not this automated publication.
  for(const tab of ["Опубликованные","Черновики"]){
    await openList(page,config,tab);
    const rows=await scanExactRows(page,job);
    if(rows.length)return true;
    const exact=page.getByText(job.description,{exact:true});
    for(let i=0;i<await exact.count();i++)if(await exact.nth(i).isVisible())return true;
  }
  return false;
}
async function shortForm(page){
  const heading=await waitUnique(page,page.getByText("Публикация ролика",{exact:true}),"Публикация ролика",30000);
  let scope=heading;
  for(let i=0;i<14;i++){
    if(await scope.getByText("Описание",{exact:true}).count() &&
       await scope.getByText("Обложка",{exact:true}).count() &&
       await scope.getByText("Теги через запятую",{exact:true}).count())return scope;
    scope=scope.locator("xpath=..");
  }
  throw Error("REELS: контейнер формы ролика не подтверждён");
}
async function descriptionInput(scope){
  return uniqueVisible(scope.locator("textarea:visible"),"единственное поле описания");
}
async function validateDescription(scope,job){
  const input=await descriptionInput(scope);
  if(await input.inputValue()!==job.description)throw Error("REELS: описание черновика не совпадает");
}
// Discover cover options inside the exact Cover section, not the player or
// custom upload control. If the DOM cannot prove three autogenerated cards,
// stop without uploading a custom PNG or guessing a coordinate.
async function autoCover(page,scope,apply){
  const add=await uniqueVisible(scope.getByText("Добавить обложку",{exact:true}),"Добавить обложку");
  const found=await add.evaluate(el=>{
    const rect=n=>n.getBoundingClientRect();
    const visible=n=>{const r=rect(n);return r.width>0&&r.height>0&&getComputedStyle(n).visibility!=="hidden"};
    for(let n=el,i=0;n&&i<7;n=n.parentElement,i++){
      const ar=rect(n);
      const imgs=[...n.querySelectorAll("img,canvas,video")].filter(visible).filter(x=>{const r=rect(x);return r.height>=45&&r.height<=200&&r.width>=30&&r.width<=150});
      if(imgs.length!==3)continue;
      const a=rect(el); const ordered=imgs.sort((x,y)=>rect(x).left-rect(y).left);
      if(ordered.some(x=>rect(x).left<=a.left||Math.abs(rect(x).top-rect(ordered[0]).top)>25))continue;
      const cards=ordered.map(x=>{
        for(let card=x,k=0;card&&card!==n&&k<6;card=card.parentElement,k++){
          if(card.matches('button,[role="button"],[role="radio"],label')||card.hasAttribute("aria-selected")||card.hasAttribute("aria-checked"))return card;
        }
        return null;
      });
      if(cards.some(x=>!x)||new Set(cards).size!==3)continue;
      const selected=c=>c.getAttribute("aria-selected")==="true"||c.getAttribute("aria-checked")==="true"||
        c.getAttribute("aria-pressed")==="true"||!!c.querySelector('input:checked,[aria-checked="true"]')||
        c.getAttribute("data-state")==="checked"||[c,...c.querySelectorAll("*")].some(z=>{
          const s=getComputedStyle(z);
          const m=/rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(s.borderTopColor);
          return m&&Number(m[1])>=200&&Number(m[2])>=60&&Number(m[2])<=180&&Number(m[3])<=90&&parseFloat(s.borderTopWidth)>=1;
        });
      const first=cards[0]; const token="first-auto-"+Date.now();first.setAttribute("data-reels-cover",token);
      return {token,selected:selected(first),othersSelected:cards.slice(1).some(selected)};
    }
    return null;
  });
  if(!found)throw Error("REELS: три автообложки не распознаны");
  if(found.selected&&!found.othersSelected)return true;
  if(!apply)throw Error("REELS: первая автообложка не подтверждена");
  const first=scope.locator('[data-reels-cover="'+found.token+'"]');
  await first.click();
  await page.waitForTimeout(500);
  return autoCover(page,scope,false);
}
async function commentsVerified(scope,config){
  const expected=config.dzenUpload.commentsAudience||"Все пользователи";
  const label=await uniqueVisible(scope.getByText("Кто может комментировать",{exact:true}),"Кто может комментировать");
  let row=label;
  for(let i=0;i<4;i++){
    if(await uniqueVisible(row.getByText(expected,{exact:true}),expected,false))return true;
    row=row.locator("xpath=..");
  }
  throw Error("REELS: аудитория комментариев не подтверждена");
}
async function metadata(page,scope,config,job,apply){
  const tags=helpers.normalizeTags(config.dzenUpload.tags);
  if(apply){
    st.assertCurrent(config,job.date);
    const input=await descriptionInput(scope);
    await input.fill(job.description);
    await validateDescription(scope,job);
    await direct.ensureFiveTagsOnce(page,config,tags);
    await direct.setCommentsToEveryone(page,config);
  }
  await validateDescription(scope,job);
  const selected=await direct.collectVisibleConfiguredTags(scope,tags);
  if(selected.length!==tags.length)throw Error("REELS: теги не подтверждены");
  await commentsVerified(scope,config);
}
async function openDraft(page,config,job){
  if(!ID.test(job.draftId||"")||draftIdentity(job.draftUrl)!==job.draftId)throw Error("REELS: черновик не закреплён");
  await page.goto(job.draftUrl,{waitUntil:"domcontentloaded",timeout:60000});
  const scope=await shortForm(page);
  if(draftIdentity(page.url())!==job.draftId)throw Error("REELS: открыт другой черновик");
  return scope;
}
async function observe(session,config,job,log){
  const end=Date.now()+45000;
  while(Date.now()<end){
    await notices.processKnownDzenNotices(session.browser,log).catch(e=>log("REELS: уведомление: "+e.message));
    await new Promise(r=>setTimeout(r,1500));
  }
}
async function addToCollection(page,config,state,job,logger){
  const row=await publishedRow(page,config,job);
  if(!row)throw Error("REELS: точная опубликованная строка не найдена");
  const modal=await collections.openCollectionModal(page,row,job.description);
  const card=await collections.findCollectionCard(page,modal,COLLECTION,logger);
  const before=await collections.alreadyAdded(card,COLLECTION);
  if(before.selected){st.checkpoint(config,state,job,{status:"COMPLETE",collectionConfirmedAt:new Date().toISOString()});await collections.closeOverlay(page);return;}
  if(job.collectionArmedAt)throw Error("REELS: предыдущий клик в подборку не подтверждён, повтор запрещён");
  const point=await collections.prepareCollectionCardClick(page,modal,card,COLLECTION,logger);
  st.checkpoint(config,state,job,{collectionArmedAt:new Date().toISOString()});
  await page.mouse.click(point.x,point.y);
  await collections.closeOverlay(page);
  // Only reopening exact pinned row and selected target confirms membership.
  const again=await publishedRow(page,config,job);
  if(!again)throw Error("REELS: после клика точная строка не найдена");
  const m=await collections.openCollectionModal(page,again,job.description);
  const c=await collections.findCollectionCard(page,m,COLLECTION,logger);
  if(!(await collections.alreadyAdded(c,COLLECTION)).selected)throw Error("REELS: membership не подтверждён");
  st.checkpoint(config,state,job,{status:"COMPLETE",collectionConfirmedAt:new Date().toISOString()});
  await collections.closeOverlay(page);
}
async function runDzen(config,state,job,log){
  const logger={log,warn:log};
  const browserSession=require("./browser-session");
  let session=null;
  try{
    session=await browserSession.launchRobotBrowser(config,{log});
    const page=session.primaryPage;
    if(job.status==="NEW"){
      const exists=await existingBeforeUpload(page,config,job);
      st.checkpoint(config,state,job,exists?{status:"EXISTING",existingMatchPolicy:"exact-description-v1"}:{dzenPreflightAt:new Date().toISOString()});
      return;
    }
    if(job.status==="CLICKED_UNVERIFIED"||job.status==="PUBLISHED"){
      const row=await publishedRow(page,config,job);
      if(!row){log("REELS: ожидаю подтверждение exact ID; повторный publish запрещён");return;}
      if(job.status!=="PUBLISHED")st.checkpoint(config,state,job,{status:"PUBLISHED",publishedAt:new Date().toISOString()});
      await addToCollection(page,config,state,job,logger);
      return;
    }
    let scope;
    if(job.status==="DOWNLOADED"){
      if(path.resolve(job.downloadedFile||"")!==path.resolve(st.exactMediaPath(config,job))||
        !fs.existsSync(job.downloadedFile)||await st.sha256(job.downloadedFile)!==job.downloadSha256)
        throw Error("REELS: исходный MP4 не совпадает с checkpoint");
      if(await existingBeforeUpload(page,config,job)){
        st.checkpoint(config,state,job,{status:"EXISTING",existingMatchPolicy:"exact-description-v1"});return;
      }
      st.assertCurrent(config,job.date);
      await direct.openStudio(page,config);
      await direct.openVideoUpload(page,config);
      st.checkpoint(config,state,job,{status:"UPLOAD_ARMED",uploadArmedAt:new Date().toISOString()});
      const draft=await direct.uploadVideoFile(page,config,job.downloadedFile);
      if(draftIdentity(draft.draftUrl)!==draft.draftId.toLowerCase())throw Error("REELS: ID нового черновика не совпадает");
      st.checkpoint(config,state,job,{status:"DRAFT_CREATED",draftId:draft.draftId.toLowerCase(),draftUrl:draft.draftUrl});
      scope=await shortForm(page); // Dzen itself must classify the portrait upload as a reel
      await metadata(page,scope,config,job,true);
      st.checkpoint(config,state,job,{status:"DRAFT_PROCESSING",metadataReadyAt:new Date().toISOString()});
    }else if(job.status==="DRAFT_PROCESSING"){
      scope=await openDraft(page,config,job);
      await metadata(page,scope,config,job,false);
    }else{
      throw Error("REELS: неопределённый upload/metadata checkpoint; ручная проверка, без повторного upload");
    }
    const deadline=Date.now()+6*60000;
    let isReady=false;
    do{
      const text=await scope.innerText();
      if(ready(text)){isReady=true;break;}
      await page.waitForTimeout(1500);
    }while(Date.now()<deadline);
    if(!isReady){log("REELS: черновик обрабатывается; продолжим тот же ID");return;}
    if(draftIdentity(page.url())!==job.draftId)throw Error("REELS: UUID черновика изменился");
    st.assertCurrent(config,job.date);
    await autoCover(page,scope,!job.coverConfirmedAt);
    st.checkpoint(config,state,job,{coverConfirmedAt:job.coverConfirmedAt||new Date().toISOString()});
    await metadata(page,scope,config,job,false);
    await notices.processKnownDzenNotices(session.browser,log);
    const publish=await uniqueVisible(scope.getByRole("button",{name:/^(?:Опубликовать|Отправить|Опубликовать после обработки)$/}),"финальная публикация");
    if(!(await publish.isEnabled())||!ready(await scope.innerText()))throw Error("REELS: финальная готовность не подтверждена");
    st.checkpoint(config,state,job,{status:"CLICKED_UNVERIFIED",publishArmedAt:new Date().toISOString()});
    await publish.click();
    await observe(session,config,job,log);
    // Verify from the published list on the following pass, never from click ACK.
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
module.exports={ready,draftIdentity,matchingPinned,scanExactRows,runDzen,openList,existingBeforeUpload,ensurePublicationTab,probePublicationTabs};

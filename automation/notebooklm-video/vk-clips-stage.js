"use strict";
// VK Clips: isolated opt-in downstream. Reuses the validated pilot state and UI.
const fs=require('node:fs');
const path=require('node:path');
const ROOT=__dirname;
const norm=s=>String(s??'').replace(/\s+/g,' ').trim();
const now=()=>new Date().toISOString();
const terminal=s=>['PUBLISHED_LIST_CONFIRMED','COMPLETE'].includes(s);
function isVk(raw){try{const u=new URL(raw);return u.protocol==='https:'&&['vk.ru','vk.com','www.vk.ru','www.vk.com','vkvideo.ru','www.vkvideo.ru'].includes(u.hostname)&&!u.port&&!u.username&&!u.password;}catch{return false;}}
function clipId(raw,group){try{const u=new URL(raw,'https://vk.ru');if(!isVk(u.href)||!['vk.ru','vk.com'].includes(u.hostname))return null;const m=/^\/clip-(\d+)_(\d+)$/.exec(u.pathname);return m&&m[1]===String(group)?'-'+m[1]+'_'+m[2]:null;}catch{return null;}}
function groupId(config){const id=String(config?.vkPublish?.groupId||'');if(!/^\d{1,15}$/.test(id)||/^0+$/.test(id))throw Error('Не подтверждён vkPublish.groupId');return id;}
function statePath(config){return path.join(config.workDir||ROOT,'vk-clips-state.json');}
function loadFile(f,fallback){if(fs.existsSync(f+'.pending'))throw Error('Неопределённая запись: '+path.basename(f));if(!fs.existsSync(f))return fallback;const s=JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));if(s.version!==1||!s.jobs||typeof s.jobs!=='object'||Array.isArray(s.jobs))throw Error('Повреждён VK Clips state');return s;}
function load(config){return loadFile(statePath(config),{version:1,jobs:{}});}
function atomicWrite(f,s){const tmp=f+'.pending';fs.mkdirSync(path.dirname(f),{recursive:true});const fd=fs.openSync(tmp,'wx');try{fs.writeFileSync(fd,JSON.stringify(s,null,2)+'\n');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(tmp,f);}
function save(config,s){atomicWrite(statePath(config),s);}
function automaticEnabled(config){return config.vkClips?.automaticEnabled===true;}
function confirmedBaseline(state,group,date){
  // The original pilot already persisted baselineIds, exact clip ID and list-confirmed status.
  const candidates=[state.lastConfirmed,...Object.values(state.jobs)].filter(Boolean);
  for(const [key,j] of Object.entries(state.jobs)){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(key)||j?.date!==key||String(j.group)!==group)throw Error('Некорректное задание VK Clips');
    if(key>date)throw Error('VK Clips state содержит будущую дату');
    if(terminal(j.status)&&(!j.clipId||clipId(j.publicUrl,group)!==j.clipId))throw Error('Некорректный терминальный ID VK Clips');
    if(!terminal(j.status))throw Error('Незавершённое задание VK Clips '+key+'; повторные удалённые действия запрещены');
  }
  const prev=candidates.filter(j=>terminal(j.status)&&j.date<=date).sort((a,b)=>b.date.localeCompare(a.date))[0];
  if(!prev||String(prev.group)!==group||!prev.clipId||clipId(prev.publicUrl,group)!==prev.clipId||!Array.isArray(prev.baselineIds)||!prev.baselineIds.length)throw Error('Нет подтверждённого пилотного baseline VK Clips');
  const ids=[...new Set([...prev.baselineIds,prev.clipId])];
  if(ids.some(id=>typeof id!=='string'||clipId('https://vk.ru/clip'+id,group)!==id))throw Error('Некорректный ID в baseline VK Clips');
  return {...prev,baselineIds:[...prev.baselineIds],knownIds:ids};
}
function checkListBaseline(ids,baseline){
  if(!Array.isArray(ids)||!ids.length||!ids.includes(baseline.clipId))throw Error('Последний подтверждённый клип отсутствует в списке; upload запрещён');
  const unknown=ids.filter(id=>!baseline.knownIds.includes(id));
  if(unknown.length)throw Error('Неизвестные клипы в списке ('+unknown.join(', ')+'); требуется ручная сверка, upload запрещён');
}
function compact(config,state,baseline,clock=new Date(),history=require('./history-utils')){
  const settings=history.getHistoryConfig(config);if(!settings.enabled)return 0;
  const cutoff=history.cutoffDateKey(config,clock),groups=new Map();
  for(const [date,j] of Object.entries(state.jobs)){
    if(!history.parseDateKey(date)||j.date!==date)throw Error('Повреждённая дата VK Clips');
    if(date>=cutoff)continue;const month=date.slice(0,7);if(!groups.has(month))groups.set(month,[]);groups.get(month).push([date,j]);
  }
  if(!groups.size)return 0;
  let count=0;
  for(const [month,entries] of groups){
    const f=path.join(settings.archiveDir,'vk-clips-state-'+month+'.json'),archive=loadFile(f,{version:1,jobs:{}});
    for(const [date,j] of entries){if(Object.hasOwn(archive.jobs,date)&&JSON.stringify(archive.jobs[date])!==JSON.stringify(j))throw Error('Конфликт архива VK Clips '+date);archive.jobs[date]=j;}
    atomicWrite(f,archive);const verified=loadFile(f,null);
    for(const [date,j] of entries){if(JSON.stringify(verified.jobs[date])!==JSON.stringify(j))throw Error('Архив VK Clips не подтверждён '+date);count++;}
  }
  const active={...state,jobs:{...state.jobs},lastConfirmed:{...baseline}};delete active.lastConfirmed.knownIds;
  for(const entries of groups.values())for(const [date] of entries)delete active.jobs[date];
  save(config,active);Object.assign(state,active);return count;
}
async function mediaPlan(config,st){
  const date=st.today(config),names=st.names(date,config.notebookTitlePrefix),job=st.load(config).jobs[date];
  if(!job||!['DOWNLOADED','UPLOAD_ARMED','DRAFT_CREATED','DRAFT_PROCESSING','CLICKED_UNVERIFIED','PUBLISHED','COMPLETE'].includes(job.status))return null;
  if(job.date!==date||job.description!==names.description||job.filename!==names.filename)throw Error('Имя или описание REELS не подтверждено');
  const file=path.resolve(st.exactMediaPath(config,job));
  if(!job.downloadedFile||path.resolve(job.downloadedFile)!==file||!fs.existsSync(file)||!fs.statSync(file).isFile())throw Error('Исходный MP4 REELS не подтверждён');
  if(!/^[0-9a-f]{64}$/i.test(job.downloadSha256||'')||await st.sha256(file)!==job.downloadSha256)throw Error('MP4 не совпадает с сохранённым SHA-256');
  const {width,height,duration}=job.media||{};
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<=0||width>=height||!Number.isFinite(duration)||duration<=0)throw Error('Вертикальный MP4 не подтверждён');
  return {date,filename:names.filename,description:names.description,media:{width,height,duration,bytes:fs.statSync(file).size},sha256:job.downloadSha256};
}
function logger(config){const logs=require('./log-utils');return (msg,error=false)=>{const line='['+logs.formatTime(config.timeZone||'Europe/Moscow')+'] '+(error?'!!! ':'')+'VK-CLIPS: '+msg;console[error?'error':'log'](line);logs.appendRegularLine(config,line);if(error&&config.errorLog&&config.errorLog!==config.regularLog)logs.appendErrorLine(config,line);};}
async function uniqueVisible(loc,label,required=true){const count=await loc.count();const out=[];for(let i=0;i<count;i++){const e=loc.nth(i);if(await e.isVisible())out.push(e);}if(out.length>1)throw Error('Неоднозначный элемент: '+label);if(!out.length&&required)throw Error('Не найден: '+label);return out[0]||null;}
async function waitFor(page,fn,label,ms=30000){const end=Date.now()+ms;do{const x=await fn();if(x)return x;await new Promise(resolve=>setTimeout(resolve,500));}while(Date.now()<end);throw Error('Истёк срок ожидания: '+label);}
function groupPage(raw,group){try{return isVk(raw)&&['vk.ru','vk.com'].includes(new URL(raw).hostname)&&new URL(raw).pathname==='/club'+group;}catch{return false;}}
async function confirmGroup(page,group){if(!groupPage(page.url(),group))throw Error('Не подтверждён URL сообщества');const head=await uniqueVisible(page.locator('#group h1'),'заголовок сообщества');if(norm(await head.innerText())!=='Заметки из подпространства')throw Error('Не подтверждено название сообщества');}
async function listIds(page,group){const hrefs=await page.locator('#page_body a[href]').evaluateAll(es=>es.map(e=>e.href));return [...new Set(hrefs.map(h=>clipId(h,group)).filter(Boolean))].sort();}
async function openClips(page,group){
  await page.goto('https://vk.ru/club'+group,{waitUntil:'domcontentloaded',timeout:60000});await waitFor(page,()=>uniqueVisible(page.locator('#group h1'),'заголовок сообщества',false),'сообщество');await confirmGroup(page,group);
  const tab=await uniqueVisible(page.locator('#oct-tab-short_videos-control[role="tab"]'),'вкладка клипов сообщества');if(norm(await tab.innerText())!=='Клипы')throw Error('Не подтверждена вкладка Клипы');await tab.click({timeout:15000});
  const wrapper=page.locator('#page_body [class*="TabContentWrapper__wrapper--"]');const create=await waitFor(page,()=>uniqueVisible(wrapper.getByRole('button',{name:'Создать',exact:true}),'Создать в разделе клипов',false),'кнопка клипов');
  const ids=await waitFor(page,async()=>{const v=await listIds(page,group);return v.length?v:null;},'список клипов');await confirmGroup(page,group);return {create,ids};
}
async function openPicker(page,create){await create.click({timeout:15000});const dialog=await waitFor(page,()=>uniqueVisible(page.locator('[role="dialog"][aria-modal="true"]').filter({has:page.locator('label').filter({hasText:'Выбрать файл'})}),'диалог загрузки',false),'диалог загрузки');const label=await uniqueVisible(dialog.locator('label').filter({hasText:'Выбрать файл'}),'Выбрать файл');if(norm(await label.innerText())!=='Выбрать файл')throw Error('Не подтверждена метка загрузки');const input=label.locator('input[type="file"]');if(await input.count()!==1)throw Error('Неоднозначный file input');const valid=await input.evaluate(e=>!e.disabled&&e.files.length===0&&e.accept.split(',').map(x=>x.trim()).includes('video/*')&&e.accept.split(',').map(x=>x.trim()).includes('.mp4'));if(!valid)throw Error('File input не подтверждён как пустой видео-загрузчик');return input;}
// Same editor admission predicates as the successful controlled pilot.
function editorFacts({group,filename}){
 const n=s=>String(s??'').replace(/\s+/g,' ').trim();
 const vis=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'&&s.opacity!=='0';};
 const root=document.querySelector('#page_body');if(!root)return {editor:false};
 const leaves=[...root.querySelectorAll('h1,h2,h3,span,div,p,a,label,button')].filter(e=>vis(e)&&![...e.children].some(c=>vis(c)&&n(c.innerText)===n(e.innerText)));
 const exact=t=>leaves.some(e=>n(e.innerText)===t);
 const ids=new Set();for(const a of root.querySelectorAll('a[href]')){if(!vis(a))continue;try{const u=new URL(a.href);const m=/^\/clip-(\d+)_(\d+)$/.exec(u.pathname);if(u.protocol==='https:'&&['vk.ru','vk.com'].includes(u.hostname)&&!u.port&&!u.username&&!u.password&&m&&m[1]===group)ids.add('-'+m[1]+'_'+m[2]);}catch{}}
 const loading=leaves.some(e=>/^(?:Загружено\s+\d+\s*%|Загрузка клипа|Загружаем клип|Клип обрабатывается|Обработка клипа|Выбор обложки будет доступен после обработки клипа)/i.test(n(e.innerText))&&!/^Загружено\s+100\s*%$/.test(n(e.innerText)));
 return {editor:exact('Публикация клипа'),group:exact('Заметки из подпространства'),filename:exact(filename),ids:[...ids],loading};
}
function eligibleEditor(f,oldIds){return f.editor&&f.group&&f.filename&&f.ids.length===1&&!oldIds.includes(f.ids[0]);}
async function findEditor(context,group,plan,oldIds){const found=[];for(const p of context.pages()){if(p.isClosed()||!isVk(p.url()))continue;const facts=await p.evaluate(editorFacts,{group,filename:plan.filename});if(eligibleEditor(facts,oldIds))found.push({p,facts});}if(found.length>1)throw Error('Неоднозначные редакторы клипов');return found[0]||null;}
async function descriptionField(page){return uniqueVisible(page.locator('#page_body').getByPlaceholder('О чём ваш клип?',{exact:true}),'поле описания клипа',false);}
async function editableValue(field){return field.evaluate(e=>e.matches('textarea,input')?e.value:e.isContentEditable?e.innerText:null);}
async function checkEditor(page,group,plan,id){const f=await page.evaluate(editorFacts,{group,filename:plan.filename});if(!eligibleEditor(f,[])||f.ids[0]!==id)throw Error('Утрачена идентичность редактора');return f;}
function viewerFacts({description}){
 const n=s=>String(s??'').replace(/\s+/g,' ').trim();const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.display!=='none'&&s.visibility!=='hidden'&&s.opacity!=='0';};
 const els=[...document.querySelectorAll('h1,h2,h3,span,div,p,a')].filter(visible);
 const exact=els.filter(e=>n(e.innerText)===description&&![...e.children].some(c=>visible(c)&&n(c.innerText)===description));
 return exact.length===1&&[...document.querySelectorAll('video')].some(visible)&&!els.some(e=>n(e.innerText)==='Публикация клипа');
}
// Pilot DOM: exact visible label, not a positional switch or CSS color.
const STORY_LABEL="Опубликовать в истории Лайки из истории добавятся к клипу";
function storySwitchFacts(label){
 const native=[...new Set([label.control,...label.querySelectorAll('input[type="checkbox"]')].filter(e=>e&&e.matches('input[type="checkbox"]')))];
 const aria=[...label.querySelectorAll('[role="switch"],[role="checkbox"]')].filter(e=>!native.includes(e));
 if(native.length>1||aria.length>1||(!native.length&&!aria.length))return {state:"UNKNOWN",kind:null};
 const n=native[0],a=aria[0];
 const av=a?.getAttribute('aria-checked');
 if(a&&!['true','false'].includes(av))return {state:"UNKNOWN",kind:null};
 if(n&&a&&n.checked!==(av==='true'))return {state:"UNKNOWN",kind:null};
 if(n?.indeterminate)return {state:"UNKNOWN",kind:null};
 const checked=n?n.checked:av==='true';
 const disabled=Boolean(n?.disabled||n?.closest('[aria-disabled="true"]')||a?.closest('[aria-disabled="true"]')||label.closest('[aria-disabled="true"]'));
 return {state:checked?"ON":"OFF",kind:n?"native":"aria",disabled};
}
async function inspectStorySwitch(page){
 const labels=page.locator('#page_body label').filter({hasText:/^\s*Опубликовать в истории\s*Лайки из истории добавятся к клипу\s*$/});
 const visible=[];
 for(let i=0;i<await labels.count();i++){const l=labels.nth(i);if(await l.isVisible()&&norm(await l.innerText())===STORY_LABEL)visible.push(l);}
 if(visible.length!==1)return {state:"UNKNOWN",kind:null,label:null};
 const label=visible[0],facts=await label.evaluate(storySwitchFacts);
 return {...facts,label};
}
async function prepareStorySwitch(page,arm,log){
 let before;
 try{before=await inspectStorySwitch(page);}catch{before={state:"UNKNOWN"};}
 log("История: переключатель до публикации="+before.state);
 if(before.state==="OFF"&&!before.disabled){
  // Persist the intent before a single click; no blind or repeated toggle.
  const current=await inspectStorySwitch(page).catch(()=>({state:"UNKNOWN"}));
  if(current.state==="OFF"&&!current.disabled&&current.kind===before.kind){
   arm({storyToggleArmedAt:now()});
   try{
    const target=current.kind==="native"?current.label:current.label.locator('[role="switch"],[role="checkbox"]');
    await target.click({timeout:5000});
   }catch{log("История: результат единственного включения не подтверждён; повтор запрещён");}
  }
 }
 const after=await inspectStorySwitch(page).catch(()=>({state:"UNKNOWN"}));
 log("История: переключатель перед publish="+after.state+"; фактическая публикация истории не проверена");
 if(after.state!=="ON")log("История: не удалось подтвердить ON; клип публикуется независимо, без повторного переключения");
 return {storySwitchBefore:before.state,storySwitchAtPublish:after.state,storyVerificationStatus:"UNVERIFIED"};
}
async function publish(config,st,plan,state,baseline,session,log){
  const group=groupId(config),p=session.primaryPage;let job;
  function checkpoint(fields){Object.assign(job,fields,{updatedAt:now()});save(config,state);log('status='+job.status+(job.clipId?'; clip='+job.clipId:''));}
  const {create,ids}=await openClips(p,group);checkListBaseline(ids,baseline);log('Baseline подтверждён: '+ids.length+' известных клипов');
  const input=await openPicker(p,create);st.assertCurrent(config,plan.date);
  const current=await mediaPlan(config,st);if(!current||current.sha256!==plan.sha256||current.description!==plan.description)throw Error('Изменился исходник MP4');
  if(Object.hasOwn(state.jobs,plan.date))throw Error('Уже есть checkpoint VK Clips');
  job=state.jobs[plan.date]={...plan,group,status:'UPLOAD_ARMED',uploadArmedAt:now(),baselineIds:ids};save(config,state);log('UPLOAD_ARMED; повторный upload запрещён');
  await input.setInputFiles(path.resolve(st.exactMediaPath(config,{date:plan.date})),{timeout:30000});log('MP4 передан; ожидаю точный редактор');
  const ed=await waitFor(p,()=>findEditor(session.context,group,plan,baseline.knownIds),'редактор клипа с точным ID и именем файла',180000);
  const ep=ed.p,id=ed.facts.ids[0];checkpoint({status:'EDITOR_PINNED',clipId:id,editorPinnedAt:now()});await ep.bringToFront();
  await waitFor(ep,async()=>{const f=await checkEditor(ep,group,plan,id);const button=await uniqueVisible(ep.locator('#page_body').getByRole('button',{name:'Опубликовать',exact:true}),'Опубликовать',false);return !f.loading&&button&&await button.isEnabled()?button:null;},'завершение обработки и доступная публикация',600000);
  const field=await descriptionField(ep);if(!field)throw Error('Поле описания не подтверждено');const existing=await editableValue(field);if(existing===null||!['',plan.description].includes(existing))throw Error('Неожиданное существующее описание; не перезаписываю');
  st.assertCurrent(config,plan.date);await checkEditor(ep,group,plan,id);
  if(existing!==plan.description){checkpoint({status:'METADATA_ARMED',metadataArmedAt:now()});await field.fill(plan.description,{timeout:15000});}
  if(await editableValue(field)!==plan.description)throw Error('Описание не подтверждено');checkpoint({status:'READY',descriptionConfirmedAt:now()});
  const story=await prepareStorySwitch(ep,fields=>checkpoint(fields),log);
  checkpoint(story);
  const facts=await checkEditor(ep,group,plan,id);const btn=await uniqueVisible(ep.locator('#page_body').getByRole('button',{name:'Опубликовать',exact:true}),'Опубликовать');if(facts.loading||!await btn.isEnabled()||await editableValue(field)!==plan.description)throw Error('Готовность или описание изменились');
  st.assertCurrent(config,plan.date);const finalStory=await inspectStorySwitch(ep).catch(()=>({state:"UNKNOWN"}));checkpoint({status:'PUBLISH_ARMED',publishArmedAt:now(),storySwitchAtPublish:finalStory.state,storyVerificationStatus:"UNVERIFIED"});log("История: финальное состояние="+finalStory.state+"; подтверждение истории отдельно от клипа");await btn.click({timeout:15000});log('Один publish-click; повтор запрещён');await new Promise(resolve=>setTimeout(resolve,15000));
  const verifyPage=await session.context.newPage();let verified;
  for(let i=0;i<3;i++){verified=await openClips(verifyPage,group);if(verified.ids.includes(id))break;await verifyPage.waitForTimeout(5000);}
  if(!verified.ids.includes(id))throw Error('Новый ID не подтверждён в списке; повторная публикация запрещена');
  checkpoint({status:'PUBLISHED_LIST_CONFIRMED',publicUrl:'https://vk.ru/clip'+id,listConfirmedAt:now()});
  // Do not whitelist unrelated clips that appeared concurrently. Retain the pre-upload list.
  state.lastConfirmed={...job};save(config,state);log('Публичный ID в списке подтверждён: '+job.publicUrl);
  try{await verifyPage.goto(job.publicUrl,{waitUntil:'domcontentloaded',timeout:60000});await waitFor(verifyPage,async()=>clipId(verifyPage.url(),group)===id&&await verifyPage.evaluate(viewerFacts,{description:plan.description}),'публичный viewer и точное описание',15000);}
  catch(e){log('Viewer не подтверждён; сохранён PUBLISHED_LIST_CONFIRMED, повторная публикация запрещена: '+e.message);return job.status;}
  checkpoint({status:'COMPLETE',viewerConfirmedAt:now()});state.lastConfirmed={...job};save(config,state);return job.status;
}
async function run(config,log=logger(config),deps={st:require('./reels-state'),browser:require('./browser-session'),stage:require('./reels-stage')}){
  const {st,browser,stage}=deps;stage.assertNoInnerLocks(config);const date=st.today(config),group=groupId(config),state=load(config);
  const baseline=confirmedBaseline(state,group,date);const archived=compact(config,state,baseline);if(archived)log('JSON-history: архивировано VK Clips jobs='+archived);
  if(state.jobs[date]){log(state.jobs[date].status+': повторные действия запрещены');return state.jobs[date].status;}
  const plan=await mediaPlan(config,st);if(!plan){log('Ожидаю подтверждённый MP4 REELS');return 'WAIT_REELS';}
  if(baseline.date>=date)throw Error('Baseline не предшествует текущему выпуску');
  log('file='+plan.filename+'; SHA256='+plan.sha256);let session;const cfg={...config,minimizeBrowserWindow:false};
  try{session=await browser.launchRobotBrowser(cfg,{log});return await publish(config,st,plan,state,baseline,session,log);}
  catch(e){if(session){try{const dir=config.screenshotsDir||path.join(config.workDir||ROOT,'screenshots');fs.mkdirSync(dir,{recursive:true});const file=path.join(dir,'vk-clips-error-'+Date.now()+'.png');const p=session.context.pages().find(p=>!p.isClosed()&&isVk(p.url()));if(p){await p.screenshot({path:file,timeout:5000});log('Локальный скриншот: '+file);}}catch{}}throw e;}
  finally{if(session)await browser.closeRobotBrowser(session,cfg);}
}
function enableConfig(config,file){if(automaticEnabled(config))return null;if(fs.existsSync(file+'.pending'))throw Error('Неопределённая запись config.json');const backup=file+'.vk-clips-before-enable-'+Date.now()+'.bak';fs.copyFileSync(file,backup,fs.constants.COPYFILE_EXCL);atomicWrite(file,{...config,vkClips:{...config.vkClips,automaticEnabled:true}});return backup;}
async function main(argv=process.argv.slice(2)){
 const mode=argv[0];if(argv.length!==1||!['--check','--enable','--apply','--scheduled'].includes(mode))throw Error('Запуск: node vk-clips-stage.js --check | --enable | --apply | --scheduled');
 const st=require('./reels-state'),full=require('./full-worker'),stage=require('./reels-stage');const file=path.join(ROOT,'config.json'),config=st.readJson(file),log=logger(config);
 if(mode==='--scheduled'&&!automaticEnabled(config))return;
 let lock=null;const start=Date.now();
 try{
  if(mode==='--scheduled'){const owner=st.readJson(full.FULL_WORKER_LOCK_PATH);if(owner.pid!==process.ppid)throw Error('scheduled запуск только из владельца full-worker.lock');process.kill(owner.pid,0);}
  else{lock=full.acquireFullWorkerLock();if(lock===null)throw Error('Комбайн уже работает');}
  stage.assertNoInnerLocks(config);const date=st.today(config);log('=== START '+mode+' date='+date+' ===');
  if(mode==='--check'||mode==='--enable'){
   const state=load(config),baseline=confirmedBaseline(state,groupId(config),date);log('Baseline: '+baseline.date+'; '+baseline.clipId+'; status='+baseline.status);
   if(mode==='--enable'){const backup=enableConfig(config,file);if(backup)log('Резервная копия config: '+backup);}
   log('Автозапуск='+automaticEnabled(st.readJson(file))+'; сегодня='+String(state.jobs[date]?.status||'NEW')+'; состояние='+statePath(config));log('=== END status=CHECK_OK; elapsedMs='+(Date.now()-start)+' ===');return;
  }
  const status=await run(config,log);log('=== END status='+status+'; elapsedMs='+(Date.now()-start)+' ===');
 }catch(e){try{log(e.stack||e.message,true);log('=== END status=ERROR; elapsedMs='+(Date.now()-start)+' ===');}catch{console.error(e.stack||e.message);}process.exitCode=1;}
 finally{if(lock!==null)full.releaseFullWorkerLock(lock);}
}
module.exports={clipId,groupPage,load,save,confirmedBaseline,checkListBaseline,compact,automaticEnabled,mediaPlan,editorFacts,eligibleEditor,viewerFacts,storySwitchFacts,inspectStorySwitch,prepareStorySwitch,run,main,enableConfig};
if(require.main===module)main().catch(e=>{console.error('VK-CLIPS: '+e.stack);process.exitCode=1;});

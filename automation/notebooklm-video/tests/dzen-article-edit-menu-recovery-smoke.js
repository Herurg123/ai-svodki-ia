"use strict";

const assert = require("node:assert/strict");
const article = require("../dzen-article-video");
const full = require("../full-worker");

const safeError = {
  status: "ERROR",
  phase: "ERROR",
  failedFromPhase: "LINKS_RESOLVED",
  articleUrl: "https://dzen.ru/a/article-fixture",
  videoUrl: "https://dzen.ru/video/watch/video-fixture",
  descriptionLinkStatus: "UPDATED",
  descriptionLinkCheckedAt: "2026-12-06T03:25:35.474Z",
  lastError: [
    "locator.click: Timeout 10000ms exceeded.",
    " - waiting for getByText('Отредактировать', { exact: true }).first()",
    " - element is not stable",
    " - element was detached from the DOM, retrying",
  ].join("\n"),
};

assert.equal(article.isSafePreEditorMenuClickError(safeError), true);
const legacyMissing={...safeError,lastError:"В меню публикации не найден пункт «Отредактировать»."};
assert.equal(article.isSafePreEditorMenuClickError(legacyMissing),true);
assert.equal(full.canAutoRecoverPreEditorMenuClickError({dzenArticleVideo:legacyMissing}),true);
assert.equal(article.isSafePreEditorMenuClickError({...legacyMissing,failedFromPhase:"EDITING"}),false);
assert.equal(article.isSafePreEditorMenuClickError({...legacyMissing,publishArmedAt:"armed"}),false);
assert.equal(article.isSafePreEditorMenuClickError({...legacyMissing,videoEmbedConfirmedAt:"yes"}),false);
assert.equal(article.isSafePreEditorMenuClickError({...legacyMissing,videoUrl:"https://dzen.ru/shorts/123"}),false);
assert.equal(article.isSafePreEditorMenuClickError({...legacyMissing,lastError:"В меню публикации не найдена ни одна exact команда «Редактировать»/«Отредактировать»."}),false);
assert.equal(article.isSafePreEditorMenuClickError({...safeError,lastError:safeError.lastError.replace("Отредактировать","Редактировать")}),true);
assert.equal(full.canAutoRecoverPreEditorMenuClickError({dzenArticleVideo:{...legacyMissing,recoveryHistory:[{reason:"pre-editor menu-click recovery; already used"}]}}),false);

assert.equal(full.canAutoRecoverPreEditorMenuClickError({dzenArticleVideo:safeError}), true);
assert.equal(article.isSafePreEditorMenuClickError({...safeError,failedFromPhase:"EDITING"}),false);
assert.equal(article.isSafePreEditorMenuClickError({...safeError,status:"PENDING"}),false);
assert.equal(article.isSafePreEditorMenuClickError({...safeError,publishArmedAt:"armed"}),false);
assert.equal(article.isSafePreEditorMenuClickError({...safeError,videoEmbedConfirmedAt:"confirmed"}),false);
assert.equal(article.isSafePreEditorMenuClickError({...safeError,editorOpenedAt:"opened"}),false);
assert.equal(article.isSafePreEditorMenuClickError({...safeError,lastError:"locator.click: Timeout 10000ms exceeded. wrong button"}),false);
assert.equal(article.isSafePreEditorMenuClickError({...safeError,articleUrl:"https://evil.example/a"}),false);
assert.equal(full.canAutoRecoverPreEditorMenuClickError({
  dzenArticleVideo:{...safeError,recoveryHistory:[{reason:"pre-editor menu-click recovery; already used"}]},
}),false);

function setup({error=null,ambiguous=false,missing=false,newPage=false,changeUrl=false,label="Отредактировать",both=false}={}) {
  let physicalClicks=0;
  let locatorClicks=0;
  let url="https://dzen.ru/profile/editor/rybv/publications";
  const pages=[];
  let page;
  const action={
    click:async()=> {
      locatorClicks++;
      if(changeUrl)url="https://dzen.ru/profile/editor/article";
      if(newPage)pages.push({isClosed:()=>false});
      if(error)throw new Error(error);
    },
    isVisible:async()=>true,
    scrollIntoViewIfNeeded:async()=>{},
    boundingBox:async()=>({x:100,y:50,width:90,height:26}),
    evaluate:async()=>true,
  };
  page={
    url:()=>url,
    isClosed:()=>false,
    context:()=>({pages:()=>pages}),
    locator:()=>({first:()=>({isVisible:async()=>false})}),
    getByText:(text,opts)=> {
      assert(["Отредактировать","Редактировать"].includes(text));
      assert.deepEqual(opts,{exact:true});
      return {
        count:async()=>missing||(!both&&text!==label)?0:ambiguous?2:1,
        nth:()=>action,
      };
    },
    mouse:{click:async(x,y)=>{assert.equal(x,145);assert.equal(y,63);physicalClicks++;}},
  };
  pages.push(page);
  return {page,action,beforePages:new Set(pages),
    counts:()=>({physicalClicks,locatorClicks})};
}

(async()=>{
  for (const label of ["Отредактировать","Редактировать"]) {
    const m=setup({label});
    assert.equal(await article.visibleExactArticleEditAction(m.page),m.action);
  }
  assert.equal(await article.visibleExactArticleEditAction(setup({missing:true}).page),null);
  await assert.rejects(article.visibleExactArticleEditAction(setup({both:true}).page),/несколько видимых exact/);
  {
    const m=setup();
    assert.equal(await article.clickResilientArticleEditMenu(m.page,m.action,m.beforePages),"locator");
    assert.deepEqual(m.counts(),{physicalClicks:0,locatorClicks:1});
  }
  const timeout=[
    "locator.click: Timeout 3000ms exceeded.",
    "  - element is not stable",
    "  - element was detached from the DOM, retrying",
  ].join("\n");
  {
    const m=setup({error:timeout});
    assert.equal(await article.clickResilientArticleEditMenu(m.page,m.action,m.beforePages),"physical-fallback");
    assert.deepEqual(m.counts(),{physicalClicks:1,locatorClicks:1});
  }
  {
    const m=setup({error:timeout,newPage:true});
    assert.equal(await article.clickResilientArticleEditMenu(m.page,m.action,m.beforePages),"already-navigated");
    assert.equal(m.counts().physicalClicks,0,"new tab means no second click");
  }
  {
    const m=setup({error:timeout,changeUrl:true});
    assert.equal(await article.clickResilientArticleEditMenu(m.page,m.action,m.beforePages),"already-navigated");
    assert.equal(m.counts().physicalClicks,0,"same-tab navigation means no second click");
  }
  {
    const m=setup({error:timeout,ambiguous:true});
    await assert.rejects(article.clickResilientArticleEditMenu(m.page,m.action,m.beforePages),
      /несколько видимых exact/);
    assert.equal(m.counts().physicalClicks,0);
  }
  {
    const m=setup({error:timeout,missing:true});
    await assert.rejects(article.clickResilientArticleEditMenu(m.page,m.action,m.beforePages),
      /исчезло после нестабильного клика/);
    assert.equal(m.counts().physicalClicks,0);
  }
  {
    const m=setup({error:"Strict mode violation"});
    await assert.rejects(article.clickResilientArticleEditMenu(m.page,m.action,m.beforePages),
      /Strict mode violation/);
    assert.equal(m.counts().physicalClicks,0);
  }
  {
    const m=setup({error:timeout,label:"Редактировать"});
    assert.equal(await article.clickResilientArticleEditMenu(m.page,m.action,m.beforePages),"physical-fallback");
    assert.deepEqual(m.counts(),{physicalClicks:1,locatorClicks:1});
  }
  {
    const m=setup({error:timeout,both:true});
    await assert.rejects(article.clickResilientArticleEditMenu(m.page,m.action,m.beforePages),/несколько видимых exact/);
    assert.equal(m.counts().physicalClicks,0);
  }
  // Reproduce nested Studio row wrappers and unrelated same-day articles.
  // Execute the actual browser callback in a small offline DOM fixture.
  const vm = require("node:vm");
  const prefix = "ИИ-Сводка на 31 декабря 2026";
  function element(tag, text, box, children = [], id = null) {
    const attrs = {};
    const e = { tag, id, children, innerText: text ?? children.map(c => c.innerText).join(" "),
      getBoundingClientRect: () => box, setAttribute: (k,v) => { attrs[k]=v; }, attrs,
      querySelectorAll: selector => {
        const tags = selector.includes('[role="button"]') ? ["button"] : selector.split(",");
        const descendants = children.flatMap(c => [c,...c.querySelectorAll("*")]);
        return selector === "*" ? descendants : descendants.filter(c => tags.includes(c.tag));
      }
    };
    children.forEach(c => {c.parentElement=e;});
    return e;
  }
  function row(id,title,date="31 дек") {
    const titleBox={left:0,width:350,height:24}, rowBox={left:0,width:900,height:90};
    return element("div",null,{left:0,width:900,height:112},[
      element("div",null,rowBox,[
        element("a",null,titleBox,[element("span",title,titleBox)]),
        element("span",date,{left:500,width:70,height:20}),
        element("button","…",{left:850,width:32,height:20})],id)
    ]);
  }
  function rowPage(...rows) {
    const root=element("div",null,{left:0,width:900,height:220},rows);
    return {
      evaluate:async(fn,args)=>vm.runInNewContext(`(${fn.toString()})(args)`,{
        args, document:{querySelectorAll:s=>root.querySelectorAll(s)},
        getComputedStyle:()=>({display:"block",visibility:"visible"})
      }),
      locator:selector=>({first:()=>root.querySelectorAll("*").find(e=>selector===`[data-ai-av-row="${e.attrs["data-ai-av-row"]}"]`)})
    };
  }
  const log={log(){}};
  assert.equal((await article.findPublicationRow(rowPage(row("greeting","С Новым годом!"),row("digest",prefix)),"2026-12-31","article",log)).id,"digest");
  assert.equal((await article.findPublicationRow(rowPage(row("short",prefix+" (кратко)"),row("digest",prefix)),"2026-12-31","article",log)).id,"digest");
  assert.equal((await article.findPublicationRow(rowPage(row("old",prefix,"30 дек"),row("digest",prefix)),"2026-12-31","article",log)).id,"digest");
  assert.equal((await article.findPublicationRow(rowPage(row("short",prefix+" (кратко)"),row("video",prefix+" | Подпишись, чтоб получать свежее!")),"2026-12-31","video",log)).id,"video");
  await assert.rejects(article.findPublicationRow(rowPage(row("a",prefix),row("b",prefix)),"2026-12-31","article",log),/несколько строк/);
  // January 1 incident: exact title exists, Studio date has a leading zero.
  // Run the production browser callback across every valid day of every month.
  const months = ["января","февраля","марта","апреля","мая","июня","июля","августа","сентября","октября","ноября","декабря"];
  const short = ["янв","фев","мар","апр","мая","июн","июл","авг","сен","окт","ноя","дек"];
  for (let month=1; month<=12; month++) {
    for (let day=1; day<=new Date(Date.UTC(2027,month,0)).getUTCDate(); day++) {
      const key = "2027-"+String(month).padStart(2,"0")+"-"+String(day).padStart(2,"0");
      const title = "ИИ-Сводка на "+day+" "+months[month-1]+" 2027";
      for (const cell of new Set([day+" "+short[month-1],String(day).padStart(2,"0")+" "+short[month-1]+".",String(day).padStart(2,"0")+" "+short[month-1]])) {
        const previous = day===1?2:day-1;
        const wrong = String(previous).padStart(2,"0")+" "+short[month-1];
        assert.equal((await article.findPublicationRow(rowPage(row("wrong",title,wrong),row("short",title+" (кратко)",cell),row("digest",title,cell)),key,"article",log)).id,"digest");
        assert.equal((await article.findPublicationRow(rowPage(row("short",title+" (кратко)",cell),row("video",title+" | Подпишись, чтоб получать свежее!",cell)),key,"video",log)).id,"video");
      }
    }
  }
  const janTitle="ИИ-Сводка на 1 января 2027";
  await assert.rejects(article.findPublicationRow(rowPage(row("a",janTitle,"01 янв"),row("b",janTitle,"1 янв")),"2027-01-01","article",log),/несколько строк/);
  const lookupFailure={status:"ERROR",phase:"ERROR",failedFromPhase:"PENDING",lastError:"Не найдена same-day статья «"+janTitle+"»."};
  assert(article.isSafePreEditLinkResolutionError(lookupFailure));
  assert(full.canAutoRecoverPreEditLinkError({dzenArticleVideo:lookupFailure}));
  for(const key of ["articleUrl","videoUrl","editorOpenedAt","headingCreatedAt","descriptionLinkStatus","descriptionLinkCheckedAt","videoEmbedConfirmedAt","publishArmedAt","publishClickedAt","completedAt","verifiedAt"]) {
    assert(!article.isSafePreEditLinkResolutionError({...lookupFailure,[key]:"present"}),key);
  }
  assert(!article.isSafePreEditLinkResolutionError({...lookupFailure,publishClicked:true}));
  assert(!article.isSafePreEditLinkResolutionError({...lookupFailure,failedFromPhase:"LINKS_RESOLVED"}));
  assert(!article.isSafePreEditLinkResolutionError({...lookupFailure,lastError:"Для статьи найдено несколько строк текущей даты."}));
  assert(!full.canAutoRecoverPreEditLinkError({dzenArticleVideo:{...lookupFailure,recoveryHistory:[{reason:"pre-edit link-resolution recovery; already used"}]}}));
  assert.equal(article.assertPinnedPublicationUrl("https://dzen.ru/a/a?x=1","article",["https://dzen.ru/a/a"]),"https://dzen.ru/a/a");
  assert.throws(()=>article.assertPinnedPublicationUrl("https://dzen.ru/a/b","article",["https://dzen.ru/a/a"]),/не совпадает/);
  assert.throws(()=>article.assertPinnedPublicationUrl("https://dzen.ru/video/watch/a","video",["https://dzen.ru/shorts/a"]),/Некорректный/);
  console.log("dzen edit menu recovery smoke: OK");
})().catch(err=>{console.error(err);process.exitCode=1;});

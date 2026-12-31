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
  console.log("dzen edit menu recovery smoke: OK");
})().catch(err=>{console.error(err);process.exitCode=1;});

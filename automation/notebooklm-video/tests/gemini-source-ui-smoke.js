"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const ui=require("../notebooklm-source-ui");

// Scope-aware fake: Studio Sites is present on every notebook page,
// including while a real source chooser is open.
function surface(mode){
  const state={chooser:mode==="legacy",input:false,clicks:[],readyAt:Date.now()+(mode==="delayed"?1500:0)};
  const opener=mode==="legacy"?"Добавить источники":mode==="long"?"add_2 Добавить источники":mode==="direct"?"+ Источники":mode==="singular"?"Добавить источник":"add_2 Источники";
  const names=(scope)=>{
    if(scope==="url")return [];
    if(scope==="chooser")return state.chooser&&!state.input?[
      "Загрузить файлы",mode==="unknown"?"Другое":"Сайты"
    ]:[];
    return Date.now()<state.readyAt?["Сайты"]:[opener,"add_2 Заметка","Сайты"];
  };
  const targets=(loc)=>{
    if(loc.type==="scope")return [];
    if(loc.type==="input-scoped")return state.input&&loc.scope==="url"?["URL textarea in exact dialog"]:[];
    if(loc.type==="input"||loc.type==="textbox")return state.input&&mode==="direct"?["URL input"]:[];
    return names(loc.scope).filter(x=>loc.pattern.test(x)).map(name=>({
      name,id:name==="Сайты"?(loc.scope==="chooser"?"source-sites":"studio-sites"):name
    }));
  };
  class Loc{
    constructor(type,pattern,scope="page"){this.type=type;this.pattern=pattern;this.scope=scope;}
    filter({hasText}){
      if(this.type==="scope") {
        const scope=hasText.test("Загрузить файлы Скопированный текст")?"chooser":
          hasText.test("Ссылки на видео YouTube и сайты")?"url":"unrelated";
        return new Loc("scope",hasText,scope);
      }
      return new Loc(this.type,hasText,this.scope);
    }
    locator(sel){
      if(/mat-dialog-container|cdk-overlay-pane|\[role="dialog"\]/.test(sel))return new Loc("scope",/./);
      return new Loc(/textarea/.test(sel)&&this.scope!=="page"?"input-scoped":/input|textarea|formcontrolname/.test(sel)?"input":"button",/./,this.scope);
    }
    getByRole(role,{name}={}){
      return new Loc(role==="dialog"?"scope":role==="textbox"?"textbox":"button",name||/$^/,this.scope);
    }
    getByText(p){return new Loc("button",p,this.scope);}
    count(){return Promise.resolve(targets(this).length);}
    nth(n){const item=targets(this)[n];return {
      isVisible:async()=>Boolean(item),isEnabled:async()=>Boolean(item),
      getAttribute:async()=>null,click:async()=>{
        const id=typeof item==="string"?item:item.id;
        state.clicks.push(id);
        if(id===opener){
          state.chooser=true;
          if(mode==="direct")state.input=true;
        }
        if(id==="source-sites")state.input=true;
        if(id==="studio-sites")throw Error("WRONG: Studio website generation clicked");
      }
    };}
  }
  return {page:new Loc("page",/./),state};
}

(async()=>{
  for(const [mode,expected] of [
    ["legacy",["source-sites"]],
    ["gemini",["add_2 Источники","source-sites"]],
    ["long",["add_2 Добавить источники","source-sites"]],
    ["direct",["+ Источники"]],
    ["singular",["Добавить источник","source-sites"]],
    ["delayed",["add_2 Источники","source-sites"]]
  ]){
    const x=surface(mode);
    await ui.openWebsiteSourceInput(x.page,mode==="delayed"?3000:50);
    assert.deepEqual(x.state.clicks,expected,mode);
    assert.equal(x.state.input,true,mode);
  }
  const invalid=surface("unknown");
  await assert.rejects(ui.openWebsiteSourceInput(invalid.page,50),/нет выбора веб-сайта или URL/);
  assert.deepEqual(invalid.state.clicks,["add_2 Источники"],"A missing chooser never triggers a second opener click");
  assert(!invalid.state.clicks.includes("Другое"),"Unrelated source controls never clicked");
  assert(!invalid.state.clicks.includes("studio-sites"),"Studio Sites never clicked, even if the source chooser lacks Sites");
  assert(ui.WEBSITE_URL_DIALOG_TITLE.test("Ссылки на видео YouTube и сайты"));
  assert(ui.SOURCE_OPEN_LABEL.test("add_2 Источники"));
  assert(!ui.SOURCE_OPEN_LABEL.test("add_2 Заметка"));
  assert(ui.urlInputLocators(surface("gemini").page).length>=4,
    "Exact modal textarea must be searched before unscoped web-search inputs");

  const worker=fs.readFileSync(path.join(__dirname,"..","worker.js"),"utf8");
  const segment=worker.slice(worker.indexOf("async function createNotebookAndAddSource("),
    worker.indexOf("async function fillPromptField("));
  assert(segment.includes("job.notebookCreateArmedAt = new Date().toISOString();"),
    "Notebook creation must be armed before clicking");
  assert(segment.indexOf("job.notebookCreateArmedAt =")<segment.indexOf("await clickAnyVisible("));
  assert(segment.indexOf("job.notebookUrl = url;")<
    segment.indexOf("await sourceUi.openWebsiteSourceInput("),
    "Capture permanent notebook ID before attempting source import");
  assert(segment.indexOf("job.sourceSubmitArmedAt =")<
    segment.indexOf("await submitWebsiteSourceUrl("));
  assert(segment.includes("if (pinned)"),
    "Only a verified permanent notebook URL may be resumed without duplicate creation");
  assert(segment.indexOf("if (job.notebookUrl && !pinned)") < segment.indexOf("await getRobotPage("),
    "Malformed saved notebook URL must be rejected before opening the browser");
  assert(segment.includes("if (!job.sourceSubmitArmedAt)"),
    "Previously attempted source submit must not be retried blindly");
  assert(segment.includes("verifiedSourceBox"),"Exact source textbox from modal must be reused");
  const submitFn=worker.slice(worker.indexOf("async function submitWebsiteSourceUrl("),
    worker.indexOf("function notebookCreateLocators("));
  assert(!submitFn.includes('sourceBox.press("Enter")'),
    "Enter in the new multiline URL field must never be used as submit");
  assert(!submitFn.includes('button[type="submit"]'),
    "Only exact named Add button is allowed in the verified source dialog");
  assert(!segment.includes('siteSourceLocators'),
    "Legacy Sites-only transition must be removed");

  console.log("Gemini source UI/at-most-once notebook contract: OK");
})().catch(e=>{console.error(e);process.exitCode=1;});
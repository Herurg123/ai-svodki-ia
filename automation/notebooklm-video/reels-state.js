"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const history = require("./history-utils");
const dzen = require("./dzen-publish");

const PROMPT_TAIL = ". В концы предложений не ставь точки (знаки препинания). В финал ролика добавь призыв перейти в блог автора по адресу https://dzen.ru/rybv";
function names(date, prefix = "ИИ") {
  const title = "ИИ-Сводка на " + dzen.formatRussianLongDate(date);
  return { title, notebookTitle: String(prefix || "ИИ").trim() + "-" + date + "-rells",
    filename: "ИИ-Сводка " + date + "-reels.mp4", description: title + " (кратко)",
    prompt: title + PROMPT_TAIL };
}
function today(config) {
  return history.formatDateKey(new Date(), config.timeZone || "Europe/Moscow");
}
function assertCurrent(config, date) {
  if (date !== today(config)) throw Error("REELS: прошлый выпуск автоматически не изменяется");
}
function fileFor(config) {
  return path.join(config.workDir || __dirname, "short-video-state.json");
}
function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
}
function load(config) {
  const file = fileFor(config);
  if (!fs.existsSync(file)) {
    if (fs.existsSync(file + ".pending")) throw Error("REELS: неопределённое состояние записи; требуется проверка");
    return { version: 1, jobs: {} };
  }
  if (fs.existsSync(file + ".pending")) throw Error("REELS: незавершённая запись состояния; требуется проверка");
  const state = readJson(file);
  if (state.version !== 1 || !state.jobs || typeof state.jobs !== "object" || Array.isArray(state.jobs))
    throw Error("REELS: повреждённое состояние");
  return state;
}
function saveFile(file, state) {
  const tmp = file + ".pending";
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const fd = fs.openSync(tmp, "wx");
  try { fs.writeFileSync(fd, JSON.stringify(state, null, 2)); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
  // Do not unlink the previous checkpoint: a failed replacement must block.
  fs.renameSync(tmp, file);
}
function save(config,state){saveFile(fileFor(config),state);}
// Store all expired dated jobs, including ambiguous/failed work, without
// touching the legacy state, registry, MP4s or screenshots. Archive first;
// active state remains intact if any archive write fails.
function compact(config,state,now=new Date()){
  const settings=history.getHistoryConfig(config);
  if(!settings.enabled)return 0;
  const cutoff=history.cutoffDateKey(config,now);
  const groups=new Map();
  for(const [key,job] of Object.entries(state.jobs)){
    if(!history.parseDateKey(key)||job?.date!==key)throw Error("REELS: повреждённая дата задания; архивация запрещена");
    if(key>=cutoff)continue;
    const month=key.slice(0,7);
    if(!groups.has(month))groups.set(month,[]);
    groups.get(month).push([key,job]);
  }
  let count=0;
  for(const [month,entries] of groups){
    const file=path.join(settings.archiveDir,"short-video-state-"+month+".json");
    if(fs.existsSync(file+".pending"))throw Error("REELS: неопределённая запись архива "+file);
    const archive=fs.existsSync(file)?readJson(file):{version:1,jobs:{}};
    if(archive.version!==1||!archive.jobs||typeof archive.jobs!=="object"||Array.isArray(archive.jobs))
      throw Error("REELS: повреждён архив "+file);
    for(const [key,job] of entries){
      if(Object.hasOwn(archive.jobs,key)&&JSON.stringify(archive.jobs[key])!==JSON.stringify(job))
        throw Error("REELS: конфликт записи архива "+key);
      archive.jobs[key]=job;
    }
    saveFile(file,archive);
    // Verify the exact serialized records before removing them from active state.
    const verified=readJson(file);
    for(const [key,job] of entries){
      if(JSON.stringify(verified.jobs[key])!==JSON.stringify(job))throw Error("REELS: архив не подтверждён "+key);
      count++;
    }
  }
  if(count){
    const active={...state,jobs:{...state.jobs}};
    for(const entries of groups.values())for(const [key] of entries)delete active.jobs[key];
    save(config,active);
    state.jobs=active.jobs;
  }
  return count;
}
function checkpoint(config, state, job, fields) {
  assertCurrent(config, job.date);
  Object.assign(job, fields, { updatedAt: new Date().toISOString() });
  save(config, state);
}
async function sha256(file) {
  const h = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) h.update(chunk);
  return h.digest("hex");
}
function exactMediaPath(config, job) {
  return path.join(config.downloadDir, names(job.date, config.notebookTitlePrefix).filename);
}
function assertMainPinned(config, publication, canonical) {
  // Avoid both jobs racing to claim an untitled, unpinned notebook in legacy recovery.
  if (!fs.existsSync(config.stateFile)) return null;
  const main = readJson(config.stateFile);
  const job = main.jobs?.[publication.url];
  if (!job || !canonical(job.notebookUrl)) return null;
  return canonical(job.notebookUrl);
}
function assertOwnNotebook(job, mainUrl, canonical) {
  const pinned = canonical(job.notebookUrl);
  if (!pinned || pinned === mainUrl) throw Error("REELS: собственный UUID не подтверждён");
  return pinned;
}
function stateJob(state, publication, config) {
  const n = names(publication.date, config.notebookTitlePrefix);
  const job = state.jobs[publication.date] ||= {
    date: publication.date, publicationUrl: publication.url, ...n, status: "NEW",
    createdAt: new Date().toISOString()
  };
  if (job.publicationUrl !== publication.url || job.date !== publication.date ||
      Object.keys(n).some(k => job[k] !== n[k])) throw Error("REELS: несовпадение сохранённых параметров выпуска");
  return job;
}
function automaticEnabled(config) { return config.shortVideo?.automaticEnabled === true; }
module.exports = { names, today, assertCurrent, fileFor, readJson, load, save, checkpoint, compact,
  sha256, exactMediaPath, assertMainPinned, assertOwnNotebook, stateJob, automaticEnabled };

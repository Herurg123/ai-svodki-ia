"use strict";

const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");

const scheduled = require("./scheduled-worker");
const collections = require("./dzen-collections");
const articleVideo = require("./dzen-article-video");
const articleLink = require("./dzen-article-link");
const logUtils = require("./log-utils");
const history = require("./history-utils");

const ROOT = __dirname;
const CONFIG_PATH = path.join(ROOT, "config.json");
const FULL_WORKER_LOCK_PATH = path.join(ROOT, "full-worker.lock");

function stripBom(value) {
  return String(value || "").replace(/^\uFEFF/, "");
}

function loadJson(filePath, fallback = null) {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(stripBom(fs.readFileSync(filePath, "utf8")));
}

function log(config, message) {
  const line = `[${logUtils.formatTime(config && config.timeZone)}] FULL-WORKER: ${message}`;
  console.log(line);
  logUtils.appendRegularLine(config, line);
}

function fatalLog(config, message, error = null) {
  const suffix = error && error.stack ? `\r\n${error.stack}` : "";
  const line = `[${logUtils.formatTime(config && config.timeZone)}] !!! FULL-WORKER: ${message}${suffix}`;
  console.error(line);
  logUtils.appendRegularLine(config, line);
  if (config && config.errorLog && config.errorLog !== config.regularLog) {
    logUtils.appendErrorLine(config, line);
  }
}

function processIsAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error && error.code === "EPERM";
  }
}

function acquireFullWorkerLock() {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = fs.openSync(FULL_WORKER_LOCK_PATH, "wx");
      fs.writeFileSync(
        handle,
        JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }),
        "utf8"
      );
      return handle;
    } catch (error) {
      if (!error || error.code !== "EEXIST") throw error;
      const previous = loadJson(FULL_WORKER_LOCK_PATH, {});
      if (processIsAlive(Number(previous && previous.pid))) return null;
      fs.rmSync(FULL_WORKER_LOCK_PATH, { force: true });
    }
  }
  return null;
}

function releaseFullWorkerLock(handle) {
  if (handle === null || handle === undefined) return;
  try { fs.closeSync(handle); } catch {}
  try { fs.rmSync(FULL_WORKER_LOCK_PATH, { force: true }); } catch {}
}

function runNodeScript(scriptName, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, scriptName), ...args], {
      cwd: ROOT,
      stdio: "inherit",
      windowsHide: false,
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      if (code === 0) return resolve({ code: 0, signal: signal || null });
      const error = new Error(
        `${scriptName} завершился с кодом ${code === null ? "null" : code}` +
          (signal ? `, signal=${signal}` : "")
      );
      error.exitCode = code;
      error.signal = signal || null;
      reject(error);
    });
  });
}

function stillCurrentDate(dateKey, timeZone = "Europe/Moscow", now = new Date()) {
  return scheduled.formatDateKey(now, timeZone) === dateKey;
}

function selectCollectionsJob(state, currentDateKey, phasesError = null) {
  // The scheduled flow is strictly current-day. A failed video phase may
  // still allow TODAY's collections, but never a previous date's job.
  const sameDayJob = collections.findJobForDate(state, currentDateKey);
  if (!sameDayJob) return null;
  if (phasesError) return sameDayJob;
  return sameDayJob.status === "DONE" ? sameDayJob : null;
}

function articleVideoStatus(job) {
  return String(job && job.dzenArticleVideo && job.dzenArticleVideo.status || "PENDING");
}

function articleVideoPhase(job) {
  return String(job && job.dzenArticleVideo && job.dzenArticleVideo.phase || "PENDING");
}

function canAutoRecoverPreEditLinkError(job) {
  const av = job && job.dzenArticleVideo;
  if (!articleVideo.isSafePreEditLinkResolutionError(av)) return false;
  const history = Array.isArray(av.recoveryHistory) ? av.recoveryHistory : [];
  return !history.some((entry) =>
    /pre-edit link-resolution recovery/i.test(String(entry && entry.reason || ""))
  );
}

function canAutoRecoverPreEditorMenuClickError(job) {
  const av = job && job.dzenArticleVideo;
  if (!articleVideo.isSafePreEditorMenuClickError(av)) return false;
  const history = Array.isArray(av.recoveryHistory) ? av.recoveryHistory : [];
  return !history.some((entry) =>
    /pre-editor menu-click recovery/i.test(String(entry && entry.reason || ""))
  );
}

function canAutoRecoverPrePublishClipboardError(job) {
  const av = job && job.dzenArticleVideo;
  if (!articleVideo.isSafePrePublishClipboardError(av)) return false;
  const history = Array.isArray(av.recoveryHistory) ? av.recoveryHistory : [];
  return !history.some((entry) =>
    /pre-publish clipboard recovery/i.test(String(entry && entry.reason || ""))
  );
}

function canAutoRecoverBrowserPasteMigration(job) {
  const av = job && job.dzenArticleVideo;
  if (!articleVideo.isSafeBrowserPasteMigrationError(av)) return false;
  const history = Array.isArray(av.recoveryHistory) ? av.recoveryHistory : [];
  return !history.some((entry) =>
    /browser-side paste migration recovery/i.test(String(entry && entry.reason || ""))
  );
}

// Only same-day completed local download is an independent VK admission gate.
// No Dzen/collection/article status is read here. vk-stage validates ftyp,
// saved file size/SHA, cover and same-date source URL before mutations.
function hasTodayLocalMp4(job,dateKey,downloadsDir=path.join(ROOT,"downloads")) {
  if (!job||job.date!==dateKey||typeof job.downloadedFile!=="string")return false;
  const expected="ИИ-Сводка "+dateKey+".mp4";
  if(path.basename(job.downloadedFile)!==expected ||
     path.resolve(path.dirname(job.downloadedFile))!==path.resolve(downloadsDir))return false;
  try{
    const stat=fs.statSync(job.downloadedFile);
    return stat.isFile()&&stat.size>=12;
  }catch{return false;}
}

async function main() {
  let config = null;
  let lockHandle = null;
  let phasesError = null;
  let collectionsError = null;
  let articleVideoError = null;
  let vkError = null;

  try {
    if (!fs.existsSync(CONFIG_PATH)) throw new Error(`Не найден config.json: ${CONFIG_PATH}`);
    config = loadJson(CONFIG_PATH);

    lockHandle = acquireFullWorkerLock();
    if (lockHandle === null) {
      log(config, "Другой full-worker.js уже работает. Новый экземпляр завершён без запуска браузера/дочерних процессов.");
      return;
    }

    log(config, "=== START full scheduled flow ===");
    const historyResult = history.compactJsonHistory(config);
    if (historyResult.enabled) {
      log(
        config,
        `JSON-history: active window=${historyResult.activeDays} дн.; ` +
          `архивировано jobs=${historyResult.archivedJobs}; ` +
          `registry=${historyResult.archivedRecords}; archive=${historyResult.archiveDir}.`
      );
    }
    log(config, "Фазы 1-2/4: запускаю существующий scheduled-worker.js (NotebookLM/FTP -> Dzen publish).");
    try {
      await runNodeScript("scheduled-worker.js");
    } catch (error) {
      phasesError = error;
      fatalLog(
        config,
        `Фазы 1-2 завершились ошибкой: ${error.message}. ` +
          "Третья фаза всё равно проверит доступные same-day публикации; фаза 4 при этом НЕ запускается.",
        error
      );
    }

    let state = loadJson(config.stateFile, { jobs: {} });
    const currentDateKey = scheduled.formatDateKey(new Date(), config.timeZone || "Europe/Moscow");
    const job = selectCollectionsJob(state, currentDateKey, phasesError);

    if (!stillCurrentDate(currentDateKey, config.timeZone || "Europe/Moscow")) {
      log(config, "Фаза 3/4: наступил новый день; старый выпуск не обрабатываю.");
    } else if (!job) {
      log(config, `Фаза 3/4: нет подходящего локального job за текущий день ${currentDateKey}; старые выпуски не возобновляю.`);
    } else if (collections.collectionsComplete(job)) {
      log(
        config,
        `Фаза 3/4: обе подборки за ${job.date} уже подтверждены в state.json ` +
          `(video=ADDED, digest=ADDED). Браузер для подборок НЕ открываю.`
      );
    } else {
      log(
        config,
        `Фаза 3/4: запускаю отдельный этап подборок за ${job.date}; ` +
          `state=${collections.collectionsStatus(job)}; ` +
          `dzenVideo=${scheduled.getAutomationStatus(job)}.`
      );
      try {
        await runNodeScript("dzen-collections.js", ["--apply", `--date=${job.date}`]);
        const refreshed = loadJson(config.stateFile, { jobs: {} });
        const refreshedJob = collections.findJobForDate(refreshed, job.date);
        log(
          config,
          `Фаза 3/4 завершена: dzenCollections.status=${collections.collectionsStatus(refreshedJob)}.`
        );
      } catch (error) {
        collectionsError = error;
        fatalLog(config, `Фаза 3/4 завершилась ошибкой: ${error.message}`, error);
      }
    }

    if (!stillCurrentDate(currentDateKey, config.timeZone || "Europe/Moscow")) {
      log(config, "Фаза 4/4: наступил новый день; вчерашняя статья остаётся для ручного разбора.");
    } else if (!job) {
      log(config, "Фаза 4/4: нет выбранного job; article-video этап не запускаю.");
    } else if (phasesError || collectionsError) {
      log(
        config,
        "Фаза 4/4 НЕ запускается: она разрешена только после полного успеха всех предыдущих фаз."
      );
    } else {
      state = loadJson(config.stateFile, { jobs: {} });
      const refreshedJob = collections.findJobForDate(state, job.date);
      const dzenStatus = scheduled.getAutomationStatus(refreshedJob);
      const collectionStatus = collections.collectionsStatus(refreshedJob);
      const avStatus = articleVideoStatus(refreshedJob);
      const avPhase = articleVideoPhase(refreshedJob);

      if (dzenStatus !== "PUBLISHED" || collectionStatus !== "COMPLETE") {
        log(
          config,
          `Фаза 4/4 НЕ запускается: gate не выполнен ` +
          `(dzenAutomation=${dzenStatus}; dzenCollections=${collectionStatus}).`
        );
      } else if (["COMPLETE", "SKIPPED_EXISTING"].includes(avStatus)) {
        log(
          config,
          `Фаза 4/4: dzenArticleVideo.status=${avStatus}; terminal success/skip, браузер НЕ открываю.`
        );
      } else if (avStatus === "ERROR" && canAutoRecoverPreEditLinkError(refreshedJob)) {
        log(
          config,
          `Фаза 4/4: обнаружен безопасный pre-edit link-resolution ERROR без editor/publish markers. ` +
          `Разрешаю ОДИН автоматический recovery за ${job.date}; повторные recovery этого типа будут заблокированы.`
        );
        try {
          await runNodeScript(
            "dzen-article-video.js",
            ["--apply", `--date=${job.date}`, "--recover-pre-edit-link-error"]
          );
          const afterRecovery = loadJson(config.stateFile, { jobs: {} });
          const afterRecoveryJob = collections.findJobForDate(afterRecovery, job.date);
          log(
            config,
            `Фаза 4/4 recovery завершена: dzenArticleVideo.status=${articleVideoStatus(afterRecoveryJob)}; ` +
            `phase=${articleVideoPhase(afterRecoveryJob)}.`
          );
        } catch (error) {
          articleVideoError = error;
          fatalLog(
            config,
            `Фаза 4/4 safe pre-edit recovery завершилась ошибкой: ${error.message}`,
            error
          );
        }
      } else if (avStatus === "ERROR" && canAutoRecoverPreEditorMenuClickError(refreshedJob)) {
        log(
          config,
          `Фаза 4/4: подтверждён pre-editor ERROR при нестабильном «Отредактировать», ` +
          `без edit/publish markers. Разрешаю ОДИН recovery только за ${job.date}.`
        );
        try {
          await runNodeScript(
            "dzen-article-video.js",
            ["--apply", `--date=${job.date}`, "--recover-pre-editor-menu-click-error"]
          );
          const afterRecovery = loadJson(config.stateFile, { jobs: {} });
          const afterRecoveryJob = collections.findJobForDate(afterRecovery, job.date);
          log(
            config,
            `Фаза 4/4 menu-click recovery завершена: dzenArticleVideo.status=${articleVideoStatus(afterRecoveryJob)}; ` +
            `phase=${articleVideoPhase(afterRecoveryJob)}.`
          );
        } catch (error) {
          articleVideoError = error;
          fatalLog(
            config,
            `Фаза 4/4 safe menu-click recovery завершилась ошибкой: ${error.message}`,
            error
          );
        }
      } else if (avStatus === "ERROR" && canAutoRecoverBrowserPasteMigration(refreshedJob)) {
        log(
          config,
          `Фаза 4/4: старый clipboard-related ERROR разрешён для ОДНОГО migration recovery через browser-side paste за ${job.date}. ` +
          `Windows clipboard для video paste не используется; live editor проверяется до новой mutation.`
        );
        try {
          await runNodeScript(
            "dzen-article-video.js",
            ["--apply", `--date=${job.date}`, "--recover-browser-paste-migration"]
          );
          const afterRecovery = loadJson(config.stateFile, { jobs: {} });
          const afterRecoveryJob = collections.findJobForDate(afterRecovery, job.date);
          log(
            config,
            `Фаза 4/4 browser-paste recovery завершена: dzenArticleVideo.status=${articleVideoStatus(afterRecoveryJob)}; ` +
            `phase=${articleVideoPhase(afterRecoveryJob)}.`
          );
        } catch (error) {
          articleVideoError = error;
          fatalLog(
            config,
            `Фаза 4/4 browser-side paste recovery завершилась ошибкой: ${error.message}`,
            error
          );
        }
      } else if (avStatus === "ERROR" && canAutoRecoverPrePublishClipboardError(refreshedJob)) {
        log(
          config,
          `Фаза 4/4: обнаружен безопасный clipboard-related ERROR до publish с resolved links и без publish markers. ` +
          `Разрешаю ОДИН автоматический recovery за ${job.date}; live editor будет проверен до любой новой mutation.`
        );
        try {
          await runNodeScript(
            "dzen-article-video.js",
            ["--apply", `--date=${job.date}`, "--recover-prepublish-clipboard-error"]
          );
          const afterRecovery = loadJson(config.stateFile, { jobs: {} });
          const afterRecoveryJob = collections.findJobForDate(afterRecovery, job.date);
          log(
            config,
            `Фаза 4/4 clipboard recovery завершена: dzenArticleVideo.status=${articleVideoStatus(afterRecoveryJob)}; ` +
            `phase=${articleVideoPhase(afterRecoveryJob)}.`
          );
        } catch (error) {
          articleVideoError = error;
          fatalLog(
            config,
            `Фаза 4/4 safe clipboard recovery завершилась ошибкой: ${error.message}`,
            error
          );
        }
      } else if (avStatus === "ERROR") {
        articleVideoError = new Error(
          `dzenArticleVideo.status=ERROR; автоматический retry запрещён ` +
          `(phase=${avPhase}). Safe recovery недоступен или уже использован; требуется явный incident recovery.`
        );
        fatalLog(config, `Фаза 4/4 заблокирована: ${articleVideoError.message}`, articleVideoError);
      } else {
        log(
          config,
          `Фаза 4/4: запускаю article-video за ${job.date}; status=${avStatus}; phase=${avPhase}.`
        );
        try {
          await runNodeScript("dzen-article-video.js", ["--apply", `--date=${job.date}`]);
          const after = loadJson(config.stateFile, { jobs: {} });
          const afterJob = collections.findJobForDate(after, job.date);
          log(
            config,
            `Фаза 4/4 завершена: dzenArticleVideo.status=${articleVideoStatus(afterJob)}; ` +
            `phase=${articleVideoPhase(afterJob)}.`
          );
        } catch (error) {
          articleVideoError = error;
          fatalLog(config, `Фаза 4/4 завершилась ошибкой: ${error.message}`, error);
        }
      }
    }

    if (config.vkPublish && config.vkPublish.enabled === true &&
        config.vkPublish.automaticEnabled === true) {
      if (!stillCurrentDate(currentDateKey, config.timeZone || "Europe/Moscow")) {
        log(config, "Фаза 5/5: наступил новый день; вчерашний VK этап автоматически не запускается.");
      } else {
      const fresh = loadJson(config.stateFile, { jobs: {} });
      // Re-read TODAY, not the collections fallback job, even if Dzen failed.
      // Keep the full-worker lock: concurrent Dzen/VK writes to state.json are unsafe.
      const candidate = collections.findJobForDate(fresh,currentDateKey);
      const canRun = hasTodayLocalMp4(candidate,currentDateKey);
      if (!canRun) {
        log(config, "Фаза 5/5: VK ожидает локальный ИИ-Сводка "+currentDateKey+".mp4; статусы Дзена не проверяются.");
      } else if (candidate.vkPublication && candidate.vkPublication.status === "COMPLETE") {
        log(config, "Фаза 5/5: VK уже COMPLETE; повторные публикации не выполняю.");
      } else {
        try {
          // Independently discover today's published Dzen article even when
          // native video is CLICKED_UNVERIFIED and the article-video phase
          // could not run. No VK mutation until this evidence is persisted.
          if (!articleLink.verifiedArticleUrl(candidate)) {
            log(config, "Фаза 5/5: проверяю опубликованную статью Дзена за " + currentDateKey +
              " через отдельный read-only Studio/public-page этап.");
            await runNodeScript("dzen-article-link.js", ["--date=" + currentDateKey]);
          }
          const afterArticleLookup = loadJson(config.stateFile, { jobs: {} });
          const verifiedJob = collections.findJobForDate(afterArticleLookup, currentDateKey);
          if (!articleLink.verifiedArticleUrl(verifiedJob)) {
            throw new Error("Не подтверждена опубликованная статья Дзена за текущую дату");
          }
          log(config, "Фаза 5/5: готов MP4 и подтверждена статья Дзена; VK запускаю независимо от видео/подборок Дзена.");
          await runNodeScript("vk-stage.mjs", ["--apply", "--date=" + currentDateKey]);
          log(config, "Фаза 5/5: VK выполнен.");
        } catch (error) {
          vkError = error;
          fatalLog(config, "Фаза 5/5 остановлена без обхода проверки статьи: " + error.message, error);
        }

      }
      }
    }

    // Optional independent short-video branch. Never gate or change the result of the long chain.
    if (config.shortVideo?.automaticEnabled === true &&
        stillCurrentDate(currentDateKey, config.timeZone || "Europe/Moscow")) {
      try {
        log(config, "REELS: отдельный этап под общей блокировкой.");
        await runNodeScript("reels-stage.js", ["--scheduled"]);
      } catch (error) {
        try { fatalLog(config, "REELS: отдельный этап завершился ошибкой: " + error.message, error); }
        catch { console.error("REELS: " + error.message); }
      }
    }

    // Independent VK clip downstream: uses the already validated portrait MP4.
    if (config.vkClips?.automaticEnabled === true &&
        stillCurrentDate(currentDateKey, config.timeZone || "Europe/Moscow")) {
      try {
        log(config, "VK-CLIPS: отдельный этап под общей блокировкой.");
        await runNodeScript("vk-clips-stage.js", ["--scheduled"]);
      } catch (error) {
        try { fatalLog(config, "VK-CLIPS: отдельный этап завершился ошибкой: " + error.message, error); }
        catch { console.error("VK-CLIPS: " + error.message); }
      }
    }

    if (phasesError || collectionsError || articleVideoError || vkError) {
      const parts = [];
      if (phasesError) parts.push(`фазы 1-2: ${phasesError.message}`);
      if (collectionsError) parts.push(`фаза 3: ${collectionsError.message}`);
      if (articleVideoError) parts.push(`фаза 4: ${articleVideoError.message}`);
      if (vkError) parts.push(`фаза 5 VK: ${vkError.message}`);
      throw new Error(`Полный scheduled flow завершён с ошибкой (${parts.join("; ")}).`);
    }

    log(config, "=== END full scheduled flow SUCCESS ===");
  } catch (error) {
    if (error !== phasesError && error !== collectionsError && error !== articleVideoError && error !== vkError) {
      fatalLog(config, error.message, error);
    }
    process.exitCode = process.exitCode || 1;
  } finally {
    releaseFullWorkerLock(lockHandle);
  }
}

module.exports = {
  FULL_WORKER_LOCK_PATH,
  acquireFullWorkerLock,
  articleVideoPhase,
  articleVideoStatus,
  canAutoRecoverPreEditLinkError,
  canAutoRecoverPreEditorMenuClickError,
  canAutoRecoverPrePublishClipboardError,
  canAutoRecoverBrowserPasteMigration,
  main,
  hasTodayLocalMp4,
  releaseFullWorkerLock,
  runNodeScript,
  selectCollectionsJob,
  stillCurrentDate,
};

if (require.main === module) main();

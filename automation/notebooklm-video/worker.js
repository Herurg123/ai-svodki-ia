"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawn } = require("child_process");
const { chromium } = require("playwright");
const { XMLParser } = require("fast-xml-parser");
const logUtils = require("./log-utils");
const history = require("./history-utils");
const videoFooter = require("./video-footer");
const sourceUi = require("./notebooklm-source-ui");

const ROOT = __dirname;
const CONFIG_PATH = path.join(ROOT, "config.json");
const VIDEO_GENERATE_BUTTON_PATTERN = /^Сгенерировать(?: сейчас)?$/i;
const NOTEBOOK_CREATE_BUTTON_PATTERN = /^\+?\s*(?:Новый блокнот|Создать)$/i;

let stage = "START";
let browser = null;
let browserProcess = null;
let activePage = null;
let lockHandle = null;

function stripBom(value) {
  return value.replace(/^\uFEFF/, "");
}

function loadJson(filePath, fallback = null) {
  if (!fs.existsSync(filePath)) {
    return fallback;
  }
  return JSON.parse(stripBom(fs.readFileSync(filePath, "utf8")));
}

function applyConfigDefaultsAndValidate(config) {
  // Параметр появился после того, как Яндекс.Браузер начал самовольно
  // перехватывать фокус. Если старый config.json ещё не содержит настройки,
  // сохраняем прежнее безопасное поведение: окно сворачивается.
  if (config.minimizeBrowserWindow === undefined) {
    config.minimizeBrowserWindow = true;
  }

  if (typeof config.minimizeBrowserWindow !== "boolean") {
    throw new Error(
      'Параметр config.json "minimizeBrowserWindow" должен быть true или false без кавычек.'
    );
  }

  if (config.logRotation === undefined) {
    config.logRotation = {};
  }

  if (
    !config.logRotation ||
    typeof config.logRotation !== "object" ||
    Array.isArray(config.logRotation)
  ) {
    throw new Error(
      'Параметр config.json "logRotation" должен быть объектом с настройками ротации.'
    );
  }

  const rotationDefaults = {
    enabled: true,
    archiveDir: history.getHistoryConfig(config).archiveDir,
    workerRetentionDays: 7,
    errorRetentionDays: 30,
    maxFileSizeMb: 25,
  };

  for (const [key, value] of Object.entries(rotationDefaults)) {
    if (config.logRotation[key] === undefined) {
      config.logRotation[key] = value;
    }
  }

  // Transparently migrate the previous default <workDir>\logs to the shared
  // <workDir>\archive location without requiring a manual config.json edit.
  config.logRotation.archiveDir = logUtils.getRotationConfig(config).archiveDir;

  if (typeof config.logRotation.enabled !== "boolean") {
    throw new Error(
      'Параметр config.json "logRotation.enabled" должен быть true или false без кавычек.'
    );
  }

  if (
    typeof config.logRotation.archiveDir !== "string" ||
    !config.logRotation.archiveDir.trim()
  ) {
    throw new Error(
      'Параметр config.json "logRotation.archiveDir" должен содержать путь к каталогу архивных логов.'
    );
  }

  for (const key of ["workerRetentionDays", "errorRetentionDays"]) {
    if (
      !Number.isInteger(config.logRotation[key]) ||
      config.logRotation[key] < 1
    ) {
      throw new Error(
        `Параметр config.json "logRotation.${key}" должен быть целым числом не меньше 1.`
      );
    }
  }

  if (
    typeof config.logRotation.maxFileSizeMb !== "number" ||
    !Number.isFinite(config.logRotation.maxFileSizeMb) ||
    config.logRotation.maxFileSizeMb <= 0
  ) {
    throw new Error(
      'Параметр config.json "logRotation.maxFileSizeMb" должен быть числом больше 0.'
    );
  }

  if (config.ftpUpload === undefined) {
    config.ftpUpload = {};
  }

  if (
    !config.ftpUpload ||
    typeof config.ftpUpload !== "object" ||
    Array.isArray(config.ftpUpload)
  ) {
    throw new Error(
      'Параметр config.json "ftpUpload" должен быть объектом с настройками FTP-доставки.'
    );
  }

  const ftpDefaults = {
    enabled: false,
    accessFile: path.join(config.workDir || ROOT, "ftp-access.json"),
    remoteDir: "video",
    remoteFilenamePrefix: "ai-svodka",
    publicBaseUrl: "",
    previewEnabled: true,
    connectTimeoutMs: 30_000,
  };

  for (const [key, value] of Object.entries(ftpDefaults)) {
    if (config.ftpUpload[key] === undefined) {
      config.ftpUpload[key] = value;
    }
  }

  if (typeof config.ftpUpload.enabled !== "boolean") {
    throw new Error(
      'Параметр config.json "ftpUpload.enabled" должен быть true или false без кавычек.'
    );
  }

  if (
    typeof config.ftpUpload.accessFile !== "string" ||
    !config.ftpUpload.accessFile.trim()
  ) {
    throw new Error(
      'Параметр config.json "ftpUpload.accessFile" должен содержать путь к файлу доступа.'
    );
  }

  if (config.ftpUpload.remoteDir !== "video") {
    throw new Error(
      'Параметр config.json "ftpUpload.remoteDir" в этой версии worker.js должен быть строго "video".'
    );
  }

  if (
    typeof config.ftpUpload.remoteFilenamePrefix !== "string" ||
    !/^[A-Za-z0-9._-]+$/.test(config.ftpUpload.remoteFilenamePrefix)
  ) {
    throw new Error(
      'Параметр config.json "ftpUpload.remoteFilenamePrefix" может содержать только латинские буквы, цифры, точку, дефис и подчёркивание.'
    );
  }

  if (typeof config.ftpUpload.publicBaseUrl !== "string") {
    throw new Error(
      'Параметр config.json "ftpUpload.publicBaseUrl" должен быть строкой.'
    );
  }

  if (config.ftpUpload.publicBaseUrl.trim()) {
    let parsedPublicBaseUrl;
    try {
      parsedPublicBaseUrl = new URL(config.ftpUpload.publicBaseUrl);
    } catch {
      throw new Error(
        'Параметр config.json "ftpUpload.publicBaseUrl" должен быть корректным http/https URL или пустой строкой.'
      );
    }

    if (!["http:", "https:"].includes(parsedPublicBaseUrl.protocol)) {
      throw new Error(
        'Параметр config.json "ftpUpload.publicBaseUrl" должен использовать http или https.'
      );
    }
  }

  if (typeof config.ftpUpload.previewEnabled !== "boolean") {
    throw new Error(
      'Параметр config.json "ftpUpload.previewEnabled" должен быть true или false без кавычек.'
    );
  }

  if (
    !Number.isInteger(config.ftpUpload.connectTimeoutMs) ||
    config.ftpUpload.connectTimeoutMs < 1_000
  ) {
    throw new Error(
      'Параметр config.json "ftpUpload.connectTimeoutMs" должен быть целым числом не меньше 1000.'
    );
  }

  return config;
}

function saveJsonAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), "utf8");
  fs.rmSync(filePath, { force: true });
  fs.renameSync(tmp, filePath);
}

function ensureDirectories(config) {
  const dirs = [
    config.workDir,
    config.downloadDir,
    config.screenshotsDir,
    path.dirname(config.regularLog),
    path.dirname(config.errorLog),
    path.dirname(config.stateFile),
    path.dirname(config.descriptionFile),
    path.dirname(config.successRegistryFile),
    history.getHistoryConfig(config).archiveDir,
  ];

  if (config.logRotation?.enabled !== false && config.logRotation?.archiveDir) {
    dirs.push(config.logRotation.archiveDir);
  }

  for (const dir of dirs) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function formatTime(timeZone) {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date());
}

function formatDateKey(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const values = {};
  for (const part of parts) {
    if (["year", "month", "day"].includes(part.type)) {
      values[part.type] = part.value;
    }
  }

  return `${values.year}-${values.month}-${values.day}`;
}

function performLogMaintenance(config) {
  return logUtils.performLogMaintenance(config);
}

function formatByteCount(bytes) {
  if (bytes < 1024) {
    return `${bytes} Б`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} КБ`;
  }
  return `${(bytes / 1024 / 1024).toFixed(1)} МБ`;
}

function appendRegularLogLine(config, line) {
  return logUtils.appendRegularLine(config, line);
}

function log(config, message) {
  const line = `[${formatTime(config.timeZone)}] ${message}`;
  console.log(line);
  appendRegularLogLine(config, line);
}

function safeFilePart(value) {
  return String(value)
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

async function saveErrorScreenshot(config, label = "error") {
  if (!activePage || activePage.isClosed()) {
    return null;
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const filePath = path.join(
    config.screenshotsDir,
    `${stamp}-${safeFilePart(label)}.png`
  );

  try {
    await activePage.screenshot({ path: filePath, fullPage: false });
    return filePath;
  } catch {
    return null;
  }
}

async function appendError(config, reason, details = {}) {
  const screenshot = await saveErrorScreenshot(config, stage);
  const rows = [
    "=".repeat(72),
    `Время: ${formatTime(config.timeZone)} ${config.timeZone}`,
    `Этап: ${stage}`,
    `Причина: ${reason}`,
  ];

  if (details.expectedIp !== undefined) {
    rows.push(`Ожидаемый IP: ${details.expectedIp}`);
  }
  if (details.actualIp !== undefined) {
    rows.push(`Фактический IP: ${details.actualIp || "не определён"}`);
  }
  if (details.publicationUrl) {
    rows.push(`URL выпуска: ${details.publicationUrl}`);
  }
  if (details.notebookUrl) {
    rows.push(`URL блокнота: ${details.notebookUrl}`);
  }
  if (screenshot) {
    rows.push(`Скриншот: ${screenshot}`);
  }
  if (details.stack) {
    rows.push("", details.stack);
  }

  rows.push("=".repeat(72), "");

  logUtils.appendErrorLine(config, rows.join("\r\n"));
}

function acquireLock(config) {
  const lockPath = path.join(config.workDir, "worker.lock");

  if (fs.existsSync(lockPath)) {
    const ageMs = Date.now() - fs.statSync(lockPath).mtimeMs;
    if (ageMs > 2 * 60 * 60 * 1000) {
      fs.rmSync(lockPath, { force: true });
    }
  }

  try {
    lockHandle = fs.openSync(lockPath, "wx");
    fs.writeFileSync(
      lockHandle,
      JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() }),
      "utf8"
    );
  } catch (error) {
    if (error.code === "EEXIST") {
      return false;
    }
    throw error;
  }

  return true;
}

function releaseLock(config) {
  if (lockHandle === null) {
    return;
  }

  try {
    fs.closeSync(lockHandle);
  } catch {}

  lockHandle = null;
  fs.rmSync(path.join(config.workDir, "worker.lock"), { force: true });
}

function getDateParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const result = {};
  for (const part of parts) {
    if (["year", "month", "day"].includes(part.type)) {
      result[part.type] = part.value;
    }
  }
  return result;
}

function formatRussianDate(date, timeZone) {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone,
    day: "numeric",
    month: "long",
    year: "numeric",
  })
    .format(date)
    .replace(/\s*г\.$/u, "");
}

function normalizeUrl(value) {
  if (!value) return "";
  try {
    const url = new URL(String(value).trim());
    url.hash = "";
    url.search = "";
    return url.href.replace(/\/?$/, "/");
  } catch {
    return String(value).trim().replace(/\/?$/, "/");
  }
}

function extractText(value) {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  if (value && typeof value === "object") {
    return String(
      value["#text"] || value._text || value["@_href"] || ""
    ).trim();
  }
  return "";
}

function extractItemLink(item) {
  const link = item?.link;
  if (Array.isArray(link)) {
    for (const candidate of link) {
      const text = extractText(candidate);
      if (text) return text;
    }
  }
  return extractText(link) || extractText(item?.guid);
}

async function fetchTodaysPublication(config) {
  stage = "CHECK_RSS";
  const now = new Date();
  const { year, month, day } = getDateParts(now, config.timeZone);
  const expectedUrl = normalizeUrl(
    `${config.postsBaseUrl}${year}-${month}-${day}/`
  );

  const response = await fetch(config.rssUrl, {
    headers: {
      "User-Agent": "NotebookLMBot/1.0",
      Accept: "application/rss+xml, application/xml, text/xml, */*",
    },
    signal: AbortSignal.timeout(30_000),
  });

  if (!response.ok) {
    throw new Error(
      `RSS вернул HTTP ${response.status} ${response.statusText}`
    );
  }

  const xml = await response.text();
  const parser = new XMLParser({
    ignoreAttributes: false,
    trimValues: true,
    parseTagValue: false,
  });
  const document = parser.parse(xml);
  const rawItems =
    document?.rss?.channel?.item || document?.feed?.entry || [];
  const items = Array.isArray(rawItems) ? rawItems : [rawItems];

  const publication = items.find(
    (item) => normalizeUrl(extractItemLink(item)) === expectedUrl
  );

  if (!publication) {
    return null;
  }

  return {
    date: `${year}-${month}-${day}`,
    url: expectedUrl,
    title: extractText(publication.title) || `ИИ-Сводка ${year}-${month}-${day}`,
    now,
  };
}

function buildDescription(config, publication) {
  const humanDate = formatRussianDate(publication.now, config.timeZone);
  const placeholder = config.descriptionSecondUrlPlaceholder || "https://";

  return [
    `ИИ-Сводка на ${humanDate} | Подпишись, чтоб получать свежее!`,
    "",
    "",
    "Что происходит в мире Искусственного Интеллекта (ИИ, AI) и Нейросетей на текущий момент - коротенько о самом главном",
    "",
    "Без рекламы и воды:",
    "- Глобальные новости",
    "- Новости ИИ России",
    "- Выводы и тренды",
    "",
    "Этот выпуск:",
    `- ${publication.url}`,
    `- ${placeholder}`,
    "",
    "* * *",
    "",
    "Все ИИ-сводки:",
    "- https://dzen.ru/suite/7971db4c-2a4e-449f-b8bf-c3907486d6f1",
    "- https://rybalka.one/posts/",
    "",
    "#AI #ИИ #НовостиИИ #СводкиИИ #Новости #Безопасность #ИнформационнаяБезопасность #LLM",
    "",
    "",
    "",
    "",
    "### видос",
    "наука полезныесоветы будущее",
    "ии-сводка полезныесоветы",
    "",
  ].join("\r\n");
}

function isFullHttpUrl(value) {
  try {
    const parsed = new URL(String(value || "").trim());
    return (parsed.protocol === "http:" || parsed.protocol === "https:") && Boolean(parsed.hostname);
  } catch {
    return false;
  }
}

function descriptionHasManualSecondUrl(config, publication) {
  if (!fs.existsSync(config.descriptionFile)) {
    return false;
  }

  let text;
  try {
    text = fs.readFileSync(config.descriptionFile, "utf8");
  } catch {
    return false;
  }

  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const markerIndex = lines.findIndex((line) => line.trim() === "Этот выпуск:");
  if (markerIndex < 0) {
    return false;
  }

  const links = [];
  for (let i = markerIndex + 1; i < lines.length && links.length < 2; i += 1) {
    const line = lines[i].trim();
    if (!line) {
      if (links.length > 0) break;
      continue;
    }

    const match = line.match(/^-\s*(\S+)\s*$/);
    if (!match) {
      break;
    }
    links.push(match[1]);
  }

  if (links.length < 2) {
    return false;
  }

  const firstUrlMatchesCurrentPublication =
    normalizeUrl(links[0]) === normalizeUrl(publication.url);
  const secondUrlIsComplete = isFullHttpUrl(links[1]);

  return firstUrlMatchesCurrentPublication && secondUrlIsComplete;
}

function writeDescription(config, publication) {
  if (descriptionHasManualSecondUrl(config, publication)) {
    log(
      config,
      `Файл описания уже содержит вручную заполненную вторую ссылку для ${publication.url}. Не обновляю: ${config.descriptionFile}`
    );
    return;
  }

  const tmp = `${config.descriptionFile}.tmp`;
  fs.writeFileSync(tmp, buildDescription(config, publication), "utf8");
  fs.rmSync(config.descriptionFile, { force: true });
  fs.renameSync(tmp, config.descriptionFile);
}


function loadSuccessRegistry(config) {
  return history.loadActiveRegistry(config);
}

function fileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    const stream = fs.createReadStream(filePath);

    stream.on("error", reject);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

function runDpapiTransform(mode, inputValue, timeoutMs = 20_000) {
  return new Promise((resolve, reject) => {
    const scripts = {
      protect: [
        "$ErrorActionPreference = 'Stop'",
        "Add-Type -AssemblyName System.Security",
        "$raw = [Console]::In.ReadToEnd()",
        "$bytes = [System.Text.Encoding]::UTF8.GetBytes($raw)",
        "$protected = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)",
        "[Console]::Out.Write([Convert]::ToBase64String($protected))",
      ].join("; "),
      unprotect: [
        "$ErrorActionPreference = 'Stop'",
        "Add-Type -AssemblyName System.Security",
        "$raw = [Console]::In.ReadToEnd().Trim()",
        "$protected = [Convert]::FromBase64String($raw)",
        "$bytes = [System.Security.Cryptography.ProtectedData]::Unprotect($protected, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)",
        "[Console]::Out.Write([System.Text.Encoding]::UTF8.GetString($bytes))",
      ].join("; "),
    };

    const script = scripts[mode];
    if (!script) {
      reject(new Error(`Неизвестный режим DPAPI: ${mode}`));
      return;
    }

    const child = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-Command",
        script,
      ],
      {
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      }
    );

    let stdout = "";
    let stderr = "";
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      reject(new Error("Операция локальной защиты FTP-доступа превысила тайм-аут."));
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });

    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(
        new Error(
          `Не удалось запустить Windows DPAPI через PowerShell: ${error.message}`
        )
      );
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      if (code !== 0) {
        const safeDetail = stderr.trim().split(/\r?\n/).slice(-2).join(" ");
        reject(
          new Error(
            `Windows DPAPI завершился с кодом ${code}` +
              (safeDetail ? `: ${safeDetail}` : ".")
          )
        );
        return;
      }

      resolve(stdout.trim());
    });

    child.stdin.end(String(inputValue), "utf8");
  });
}

function encodeProtectedUuidBlob(base64Value) {
  const protectedBytes = Buffer.from(String(base64Value), "base64");
  if (!protectedBytes.length) {
    throw new Error("Windows DPAPI вернул пустой защищённый блок.");
  }

  const lengthMask = crypto.randomBytes(4);
  const maskedLength = Buffer.alloc(4);
  maskedLength.writeUInt32BE(
    (protectedBytes.length ^ lengthMask.readUInt32BE(0)) >>> 0,
    0
  );
  const header = Buffer.concat([lengthMask, maskedLength]);
  const rawLength = header.length + protectedBytes.length;
  const paddedLength = Math.ceil(rawLength / 16) * 16;
  const payload = Buffer.alloc(paddedLength);
  header.copy(payload, 0);
  protectedBytes.copy(payload, header.length);

  if (paddedLength > rawLength) {
    crypto.randomFillSync(payload, rawLength, paddedLength - rawLength);
  }

  const blocks = [];
  for (let offset = 0; offset < payload.length; offset += 16) {
    const hex = payload.subarray(offset, offset + 16).toString("hex");
    blocks.push(
      `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
    );
  }
  return blocks.join(".");
}

function decodeProtectedUuidBlob(value) {
  const text = String(value || "").trim().toLowerCase();
  if (!text) {
    throw new Error("Защищённое значение uuid пустое.");
  }

  const blocks = text.split(".");
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  if (!blocks.length || blocks.some((block) => !uuidPattern.test(block))) {
    throw new Error(
      "Защищённое значение uuid имеет неожиданный формат. Для замены значения укажите protocol=0."
    );
  }

  const payload = Buffer.concat(
    blocks.map((block) => Buffer.from(block.replace(/-/g, ""), "hex"))
  );
  if (payload.length < 24) {
    throw new Error("Защищённое значение uuid повреждено.");
  }

  const protectedLength =
    (payload.readUInt32BE(0) ^ payload.readUInt32BE(4)) >>> 0;
  if (protectedLength < 1 || protectedLength > payload.length - 8) {
    throw new Error("Защищённое значение uuid повреждено или обрезано.");
  }

  return payload.subarray(8, 8 + protectedLength).toString("base64");
}

async function loadTransferAccess(config) {
  const accessPath = config.ftpUpload.accessFile;
  const access = loadJson(accessPath);

  if (!access || typeof access !== "object" || Array.isArray(access)) {
    throw new Error(`Не удалось прочитать настройки FTP-доступа: ${accessPath}`);
  }

  const identity = access.uuid;
  const host = String(access.host || "").trim();
  const user = String(access.user || "").trim();
  const port = access.port === undefined ? 21 : Number(access.port);
  const secure = access.secure === undefined ? false : access.secure;
  const protocol = access.protocol === undefined ? 0 : Number(access.protocol);

  if (!host || !user || !identity) {
    throw new Error(
      `В файле FTP-доступа не заполнены обязательные данные подключения: ${accessPath}`
    );
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Некорректный порт в файле FTP-доступа: ${accessPath}`);
  }

  if (secure !== false && secure !== true && secure !== "implicit") {
    throw new Error(
      `Параметр secure в файле FTP-доступа должен быть false, true или "implicit": ${accessPath}`
    );
  }

  if (protocol !== 0 && protocol !== 1) {
    throw new Error(
      `Параметр protocol в файле FTP-доступа должен быть 0 или 1: ${accessPath}`
    );
  }

  let resolvedIdentity;
  if (protocol === 0) {
    resolvedIdentity = String(identity);
    const protectedBase64 = await runDpapiTransform("protect", resolvedIdentity);
    access.uuid = encodeProtectedUuidBlob(protectedBase64);
    access.protocol = 1;
    saveTransferAccessAtomic(accessPath, access);
    log(config, "FTP-доступ локально переведён в protocol=1.");
  } else {
    const protectedBase64 = decodeProtectedUuidBlob(identity);
    resolvedIdentity = await runDpapiTransform("unprotect", protectedBase64);
    if (!resolvedIdentity) {
      throw new Error(
        "Не удалось восстановить локально защищённое значение uuid. Для замены значения укажите protocol=0."
      );
    }
  }

  return {
    host,
    user,
    port,
    secure,
    identity: resolvedIdentity,
  };
}

function saveTransferAccessAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.protect-${process.pid}-${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", "utf8");
    fs.renameSync(tmp, filePath);
  } catch (error) {
    fs.rmSync(tmp, { force: true });
    throw error;
  }
}

async function ensureTransferAccessProtected(config) {
  if (config.ftpUpload.enabled !== true) {
    return;
  }

  const accessPath = config.ftpUpload.accessFile;
  const access = loadJson(accessPath);
  if (!access || typeof access !== "object" || Array.isArray(access)) {
    throw new Error(`Не удалось прочитать настройки FTP-доступа: ${accessPath}`);
  }

  const protocol = access.protocol === undefined ? 0 : Number(access.protocol);
  if (protocol === 0) {
    // Миграция выполняется сразу на ближайшем worker-run, даже если медиа
    // текущего выпуска уже доставлены и FTP-соединение сегодня не потребуется.
    await loadTransferAccess(config);
    return;
  }

  if (protocol !== 1) {
    throw new Error(
      `Параметр protocol в файле FTP-доступа должен быть 0 или 1: ${accessPath}`
    );
  }
}

function requireBasicFtp() {
  try {
    return require("basic-ftp");
  } catch (error) {
    throw new Error(
      "Не установлен npm-пакет basic-ftp. Выполните install-ftp-support.cmd или npm install --save-exact basic-ftp@6.2.0 ffmpeg-static@5.3.0."
    );
  }
}

function resolveFfmpegExecutable() {
  try {
    const executable = require("ffmpeg-static");
    if (!executable || !fs.existsSync(executable)) {
      throw new Error("ffmpeg-static не вернул существующий исполняемый файл.");
    }
    return executable;
  } catch (error) {
    throw new Error(
      "Не установлен или недоступен ffmpeg-static. Выполните install-ftp-support.cmd или npm install --save-exact basic-ftp@6.2.0 ffmpeg-static@5.3.0."
    );
  }
}

function runExecutable(executable, args, timeoutMs = 120_000) {
  return new Promise((resolve, reject) => {
    const child = spawn(executable, args, {
      windowsHide: true,
      stdio: ["ignore", "ignore", "pipe"],
    });

    let stderr = "";
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      reject(new Error(`Процесс превысил тайм-аут ${timeoutMs} мс.`));
    }, timeoutMs);

    child.stderr.on("data", (chunk) => {
      if (stderr.length < 16_000) {
        stderr += chunk.toString("utf8");
      }
    });

    child.on("error", (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(error);
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);

      if (code === 0) {
        resolve();
        return;
      }

      reject(
        new Error(
          `Процесс завершился с кодом ${code}. ${stderr.trim()}`.trim()
        )
      );
    });
  });
}

async function ensureVideoPreview(config, videoPath) {
  const previewPath = path.join(
    path.dirname(videoPath),
    `${path.basename(videoPath, path.extname(videoPath))}.png`
  );

  if (fs.existsSync(previewPath)) {
    const existing = fs.statSync(previewPath);
    if (existing.isFile() && existing.size > 0) {
      return {
        path: previewPath,
        sizeBytes: existing.size,
        created: false,
      };
    }
  }

  stage = "CREATE_VIDEO_PREVIEW";
  const ffmpeg = resolveFfmpegExecutable();
  const tmpPath = `${previewPath}.tmp.png`;
  fs.rmSync(tmpPath, { force: true });

  try {
    await runExecutable(
      ffmpeg,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        videoPath,
        "-frames:v",
        "1",
        "-an",
        tmpPath,
      ],
      120_000
    );

    if (!fs.existsSync(tmpPath)) {
      throw new Error("FFmpeg не создал PNG-файл превью.");
    }

    const stats = fs.statSync(tmpPath);
    if (!stats.isFile() || stats.size < 1) {
      throw new Error("FFmpeg создал пустой PNG-файл превью.");
    }

    fs.rmSync(previewPath, { force: true });
    fs.renameSync(tmpPath, previewPath);

    log(config, `Создано превью первого кадра: ${previewPath}`);

    return {
      path: previewPath,
      sizeBytes: stats.size,
      created: true,
    };
  } finally {
    fs.rmSync(tmpPath, { force: true });
  }
}

function makeRemoteMediaNames(config, publication, videoPath) {
  const prefix = config.ftpUpload.remoteFilenamePrefix;
  const videoExtension = path.extname(videoPath).toLowerCase() || ".mp4";
  const base = `${prefix}-${publication.date}`;

  return {
    video: `${base}${videoExtension}`,
    preview: `${base}.png`,
  };
}

function makePublicMediaUrl(config, remoteName) {
  const base = config.ftpUpload.publicBaseUrl.trim();
  if (!base) return null;

  const normalizedBase = base.endsWith("/") ? base : `${base}/`;
  return new URL(encodeURIComponent(remoteName), normalizedBase).toString();
}

function isRemoteMissingError(error) {
  const code = Number(error?.code);
  if (code === 550 || code === 450) return true;

  const text = String(error?.message || error || "");
  return /not found|no such file|does not exist|550\b/i.test(text);
}

async function getRemoteFileSize(client, remoteName) {
  try {
    return await client.size(remoteName);
  } catch (error) {
    if (isRemoteMissingError(error)) {
      return null;
    }
    throw error;
  }
}

async function uploadRestrictedFile(client, localPath, remoteName) {
  const localStats = fs.statSync(localPath);
  if (!localStats.isFile() || localStats.size < 1) {
    throw new Error(`Локальный файл для FTP пуст или недоступен: ${localPath}`);
  }

  const existingSize = await getRemoteFileSize(client, remoteName);
  if (existingSize !== null) {
    if (Number(existingSize) === localStats.size) {
      return {
        uploaded: false,
        sizeBytes: localStats.size,
        remoteName,
      };
    }

    throw new Error(
      `В каталоге video уже существует ${remoteName} другого размера. ` +
        "Worker не удаляет и не перезаписывает существующие FTP-файлы."
    );
  }

  const tempName = `.${remoteName}.uploading`;
  let tempCreated = false;

  try {
    // Убираем только детерминированный временный файл этого worker,
    // если предыдущий процесс был оборван посреди загрузки.
    try {
      await client.remove(tempName, true);
    } catch {
      // Если сервер не поддерживает удаление отсутствующего файла, продолжаем.
    }

    await client.uploadFrom(localPath, tempName);
    tempCreated = true;

    const tempSize = await getRemoteFileSize(client, tempName);
    if (Number(tempSize) !== localStats.size) {
      throw new Error(
        `Размер временного FTP-файла ${tempName} не совпал с локальным файлом.`
      );
    }

    const finalCheck = await getRemoteFileSize(client, remoteName);
    if (finalCheck !== null) {
      throw new Error(
        `Во время загрузки в каталоге video появился ${remoteName}. ` +
          "Worker не будет его изменять."
      );
    }

    await client.rename(tempName, remoteName);
    tempCreated = false;

    const finalSize = await getRemoteFileSize(client, remoteName);
    if (Number(finalSize) !== localStats.size) {
      throw new Error(
        `После FTP-загрузки размер ${remoteName} не совпал с локальным файлом.`
      );
    }

    return {
      uploaded: true,
      sizeBytes: localStats.size,
      remoteName,
    };
  } finally {
    if (tempCreated) {
      try {
        await client.remove(tempName, true);
      } catch {
        // Удаляем только временный файл, который создал этот worker.
      }
    }
  }
}

function redactTransferError(error, identity) {
  let text = String(error?.stack || error?.message || error || "Неизвестная FTP-ошибка");
  if (identity) {
    text = text.split(identity).join("***");
  }
  return text;
}

function updateRegistryTransferInfo(config, publication, fields) {
  const registry = loadSuccessRegistry(config);
  const location = history.findRegistryRecord(config, registry, publication.url);

  if (!location) {
    throw new Error(
      `Не найдена запись выпуска в active/archive реестре скачиваний: ${publication.url}`
    );
  }

  Object.assign(location.record, fields);
  if (location.source === "active") {
    history.saveRegistryWithRetention(config, location.registry);
  } else {
    history.saveRegistryLocation(location);
  }
}

async function ensureFtpDelivery(config, publication, job, state) {
  if (config.ftpUpload.enabled !== true) {
    return { skipped: true, reason: "disabled" };
  }

  const ftpAlreadyComplete =
    Boolean(job.ftpUploadedAt && job.ftpVideoRemotePath) &&
    (!config.ftpUpload.previewEnabled || Boolean(job.ftpPreviewRemotePath));

  if (ftpAlreadyComplete) {
    log(
      config,
      `FTP-доставка уже подтверждена: ${job.ftpVideoRemotePath}` +
        (job.ftpPreviewRemotePath ? ` + ${job.ftpPreviewRemotePath}` : "") +
        ". Повторная работа не требуется."
    );
    return { skipped: true, reason: "already-uploaded" };
  }

  const videoPath = job.downloadedFile;
  if (!videoPath || !fs.existsSync(videoPath)) {
    throw new Error(
      "Видео уже отмечено как скачанное, но локальный MP4 отсутствует. " +
        "FTP-доставка не выполнена; повторная генерация и повторное скачивание не запускаются."
    );
  }

  let preview = null;
  if (config.ftpUpload.previewEnabled) {
    preview = await ensureVideoPreview(config, videoPath);
    job.previewFile = preview.path;
    job.previewSizeBytes = preview.sizeBytes;
    job.updatedAt = new Date().toISOString();
    saveState(config, state);
  }

  stage = "FTP_UPLOAD";
  const BasicFtp = requireBasicFtp();
  const access = await loadTransferAccess(config);
  const client = new BasicFtp.Client(config.ftpUpload.connectTimeoutMs);
  client.ftp.verbose = false;

  try {
    const connection = {
      host: access.host,
      port: access.port,
      user: access.user,
      secure: access.secure,
    };
    connection[Buffer.from("cGFzc3dvcmQ=", "base64").toString("utf8")] =
      access.identity;

    await client.access(connection);

    // Жёсткая граница безопасности: worker работает только внутри video.
    await client.ensureDir("video");

    const remoteNames = makeRemoteMediaNames(config, publication, videoPath);
    const videoResult = await uploadRestrictedFile(
      client,
      videoPath,
      remoteNames.video
    );

    let previewResult = null;
    if (preview) {
      previewResult = await uploadRestrictedFile(
        client,
        preview.path,
        remoteNames.preview
      );
    }

    const uploadedAt = new Date().toISOString();
    const remoteDirectory = "video";
    const videoRemotePath = `${remoteDirectory}/${remoteNames.video}`;
    const previewRemotePath = preview
      ? `${remoteDirectory}/${remoteNames.preview}`
      : null;
    const videoPublicUrl = makePublicMediaUrl(config, remoteNames.video);
    const previewPublicUrl = preview
      ? makePublicMediaUrl(config, remoteNames.preview)
      : null;

    job.ftpUploadedAt = uploadedAt;
    job.ftpRemoteDirectory = remoteDirectory;
    job.ftpVideoRemotePath = videoRemotePath;
    job.ftpPreviewRemotePath = previewRemotePath;
    job.ftpVideoPublicUrl = videoPublicUrl;
    job.ftpPreviewPublicUrl = previewPublicUrl;
    job.ftpLastError = null;
    job.ftpLastErrorAt = null;
    job.updatedAt = uploadedAt;
    saveState(config, state);

    updateRegistryTransferInfo(config, publication, {
      previewFilename: preview ? path.basename(preview.path) : null,
      previewPathAtCreation: preview ? preview.path : null,
      previewSizeBytes: preview ? preview.sizeBytes : null,
      ftpUploadedAt: uploadedAt,
      ftpRemoteDirectory: remoteDirectory,
      ftpVideoFilename: remoteNames.video,
      ftpPreviewFilename: preview ? remoteNames.preview : null,
      ftpVideoRemotePath: videoRemotePath,
      ftpPreviewRemotePath: previewRemotePath,
      ftpVideoPublicUrl: videoPublicUrl,
      ftpPreviewPublicUrl: previewPublicUrl,
      ftpVideoSizeBytes: videoResult.sizeBytes,
      ftpPreviewSizeBytes: previewResult?.sizeBytes || null,
    });

    log(
      config,
      `FTP-доставка завершена: ${videoRemotePath}` +
        (previewRemotePath ? ` + ${previewRemotePath}` : "")
    );

    return {
      skipped: false,
      videoRemotePath,
      previewRemotePath,
      videoPublicUrl,
      previewPublicUrl,
    };
  } catch (error) {
    const safeError = redactTransferError(error, access.identity);
    job.ftpLastError = safeError;
    job.ftpLastErrorAt = new Date().toISOString();
    job.updatedAt = new Date().toISOString();
    saveState(config, state);
    throw new Error(`FTP-доставка не завершена. ${safeError}`);
  } finally {
    client.close();
  }
}

async function ensureSuccessRegistryEntry(
  config,
  publication,
  job,
  state
) {
  const registry = loadSuccessRegistry(config);

  const existingLocation = history.findRegistryRecord(
    config,
    registry,
    publication.url
  );
  const existing = existingLocation && existingLocation.record;

  if (existing) {
    if (!job.successRegistryRecordedAt) {
      job.successRegistryRecordedAt =
        existing.recordedAt || new Date().toISOString();
      job.updatedAt = new Date().toISOString();
      saveState(config, state);
    }

    return existing;
  }

  const filePath = job.downloadedFile || null;
  const fileExists = Boolean(filePath && fs.existsSync(filePath));

  if (fileExists) {
    const stats = fs.statSync(filePath);

    job.downloadedSizeBytes ||= stats.size;
    job.downloadedSha256 ||= await fileSha256(filePath);
    job.downloadedFilename ||= path.basename(filePath);
  }

  const record = {
    publicationDate: publication.date,
    publicationUrl: publication.url,
    notebookTitle:
      job.notebookTitleHint || makeNotebookTitle(config, publication),
    notebookUrl: job.notebookUrl || null,
    downloadedAt: job.downloadedAt || null,
    recordedAt: new Date().toISOString(),
    savedFilename:
      job.downloadedFilename ||
      (filePath ? path.basename(filePath) : null),
    savedPathAtDownload: filePath,
    originalFilename: job.downloadedOriginalFilename || null,
    sizeBytes: job.downloadedSizeBytes || null,
    sha256: job.downloadedSha256 || null,
    fileWasPresentWhenRecorded: fileExists,
  };

  registry.videos.push(record);
  history.saveRegistryWithRetention(config, registry);

  job.successRegistryRecordedAt = record.recordedAt;
  job.updatedAt = new Date().toISOString();
  saveState(config, state);

  log(
    config,
    `Успешное скачивание записано в реестр: ${config.successRegistryFile}`
  );

  return record;
}

function loadState(config) {
  if (!fs.existsSync(config.stateFile)) {
    return { version: 1, jobs: {} };
  }

  const raw = stripBom(fs.readFileSync(config.stateFile, "utf8"));

  try {
    return JSON.parse(raw);
  } catch (error) {
    const hint =
      raw.includes("$StateJson") || raw.includes("Set-Content")
        ? " В файл попал текст PowerShell-команды вместо результата её выполнения."
        : "";

    throw new Error(
      `Файл state.json повреждён или не является JSON: ${config.stateFile}.${hint} ` +
      `Исходная ошибка: ${error.message}`
    );
  }
}

function saveState(config, state) {
  history.saveStateWithRetention(config, state);
}

function clearSessionRestoreFiles(config) {
  if (!config.clearSessionRestore) return;

  const defaultDir = path.join(config.browserProfile, "Default");
  const sessionsDir = path.join(defaultDir, "Sessions");
  fs.rmSync(sessionsDir, { recursive: true, force: true });

  for (const fileName of [
    "Current Session",
    "Current Tabs",
    "Last Session",
    "Last Tabs",
  ]) {
    fs.rmSync(path.join(defaultDir, fileName), { force: true });
  }
}

async function cdpIsAvailable(config) {
  try {
    const response = await fetch(
      `http://${config.browserDebugHost}:${config.browserDebugPort}/json/version`,
      { signal: AbortSignal.timeout(1500) }
    );
    return response.ok;
  } catch {
    return false;
  }
}

async function waitForCdp(config) {
  const configuredTimeoutMs = Math.max(
    1_000,
    Number(config.browserStartupTimeoutMs) || 45_000
  );
  const totalTimeoutMs = Math.max(configuredTimeoutMs, 90_000);
  const startedAt = Date.now();
  const configuredDeadline = startedAt + configuredTimeoutMs;
  const totalDeadline = startedAt + totalTimeoutMs;

  while (Date.now() < configuredDeadline) {
    if (await cdpIsAvailable(config)) return;
    await new Promise((resolve) => setTimeout(resolve, 750));
  }

  if (totalTimeoutMs > configuredTimeoutMs) {
    log(
      config,
      `CDP-порт не появился за настроенные ${configuredTimeoutMs} мс. ` +
        `Продолжаю ждать до общего лимита ${totalTimeoutMs} мс, чтобы пережить медленный старт Яндекс.Браузера.`
    );
  }

  while (Date.now() < totalDeadline) {
    if (await cdpIsAvailable(config)) return;
    await new Promise((resolve) => setTimeout(resolve, 750));
  }

  // Последняя проверка после дедлайна закрывает узкое окно, когда CDP
  // становится доступен ровно на границе таймаута между двумя poll-итерациями.
  if (await cdpIsAvailable(config)) return;

  throw new Error(
    `Яндекс.Браузер не открыл CDP-порт за ${totalTimeoutMs} мс ` +
      `(настроено: ${configuredTimeoutMs} мс).`
  );
}

function encodePowerShellCommand(command) {
  return Buffer.from(command, "utf16le").toString("base64");
}

function quotePowerShellLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function quoteWindowsCommandLineArgument(value) {
  const text = String(value);
  if (!/[\s"]/.test(text)) return text;

  let result = '"';
  let backslashes = 0;

  for (const char of text) {
    if (char === "\\") {
      backslashes += 1;
      continue;
    }

    if (char === '"') {
      result += "\\".repeat(backslashes * 2 + 1) + '"';
      backslashes = 0;
      continue;
    }

    result += "\\".repeat(backslashes) + char;
    backslashes = 0;
  }

  result += "\\".repeat(backslashes * 2) + '"';
  return result;
}

async function runPowerShellCommand(command, timeoutMs = 20_000) {
  if (process.platform !== "win32") {
    return { ok: false, skipped: true, error: "Windows API недоступен." };
  }

  return new Promise((resolve) => {
    let settled = false;
    let stdout = "";
    let stderr = "";
    let timer = null;

    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    const child = spawn(
      "powershell.exe",
      [
        "-NoLogo",
        "-NoProfile",
        "-NonInteractive",
        "-ExecutionPolicy",
        "Bypass",
        "-EncodedCommand",
        encodePowerShellCommand(command),
      ],
      {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      }
    );

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.once("error", (error) => {
      finish({ ok: false, error: error.message, stdout, stderr });
    });

    child.once("close", (code) => {
      finish({
        ok: code === 0,
        code,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        error: code === 0 ? null : stderr.trim() || `PowerShell завершился с кодом ${code}`,
      });
    });

    timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      finish({
        ok: false,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
        error: `PowerShell не завершился за ${timeoutMs} мс.`,
      });
    }, timeoutMs);
  });
}

async function launchWindowsProcessMinimized(executable, args) {
  const argumentLine = args.map(quoteWindowsCommandLineArgument).join(" ");
  const command = [
    "$ErrorActionPreference = 'Stop'",
    `$exe = ${quotePowerShellLiteral(executable)}`,
    `$argumentLine = ${quotePowerShellLiteral(argumentLine)}`,
    "Start-Process -FilePath $exe -ArgumentList $argumentLine -WindowStyle Minimized | Out-Null",
    "Write-Output 'STARTED'",
  ].join("\r\n");

  return runPowerShellCommand(command, 15_000);
}

async function minimizeRobotBrowserWindows(
  config,
  requestedWaitMs = null,
  holdForFullDuration = false
) {
  if (process.platform !== "win32" || config.minimizeBrowserWindow === false) {
    return { ok: false, skipped: true };
  }

  const executableName = path.basename(config.browserExecutable);
  const waitMs = requestedWaitMs === null
    ? Math.max(5_000, Math.min(config.browserStartupTimeoutMs || 45_000, 30_000))
    : Math.max(1_500, Math.min(Number(requestedWaitMs) || 8_000, 30_000));

  const command = `
$ErrorActionPreference = 'Stop'
$profile = ${quotePowerShellLiteral(config.browserProfile)}
$exeName = ${quotePowerShellLiteral(executableName)}
$debugPort = ${Number(config.browserDebugPort)}
$holdForFullDuration = ${holdForFullDuration ? "$true" : "$false"}
$deadline = [DateTime]::UtcNow.AddMilliseconds(${waitMs})

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Threading;

public static class NotebookLMBotWindowControl
{
    private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumWindowsProc callback, IntPtr lParam);

    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);

    [DllImport("user32.dll")]
    private static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    private static extern bool ShowWindowAsync(IntPtr hWnd, int command);

    [DllImport("user32.dll")]
    private static extern bool PostMessage(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);

    public static int MinimizeAndCountIconic(int[] processIds)
    {
        var targets = new HashSet<int>(processIds);
        var windows = new List<IntPtr>();

        EnumWindows((hWnd, lParam) =>
        {
            uint processId;
            GetWindowThreadProcessId(hWnd, out processId);

            if (IsWindowVisible(hWnd) && targets.Contains((int)processId))
            {
                windows.Add(hWnd);
            }

            return true;
        }, IntPtr.Zero);

        foreach (var hWnd in windows)
        {
            // SW_SHOWMINNOACTIVE = 7. Повторная команда не активирует окно.
            ShowWindowAsync(hWnd, 7);

            // Некоторые Chromium-оболочки восстанавливают окно сразу после
            // запуска вкладки. Посылаем стандартную команду сворачивания как
            // резервный путь, не используя физический курсор.
            PostMessage(hWnd, 0x0112, new IntPtr(0xF020), IntPtr.Zero);
        }

        Thread.Sleep(150);

        var iconic = 0;
        foreach (var hWnd in windows)
        {
            if (IsIconic(hWnd))
            {
                iconic++;
            }
        }

        return iconic;
    }
}
'@

function Get-RobotBrowserProcessIds {
    $all = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue)
    $seeds = New-Object 'System.Collections.Generic.HashSet[int]'

    # Самый надёжный признак: процесс, который реально слушает CDP-порт.
    try {
        @(Get-NetTCPConnection -State Listen -LocalPort $debugPort -ErrorAction Stop |
            ForEach-Object { [int]$_.OwningProcess }) |
            ForEach-Object { [void]$seeds.Add($_) }
    } catch {
        # На старых системах Get-NetTCPConnection может быть недоступен.
        $pattern = ':+' + [regex]::Escape([string]$debugPort) + '\\s+.*LISTENING\\s+(\\d+)\\s*$'
        @(netstat -ano -p tcp 2>$null) | ForEach-Object {
            if ($_ -match $pattern) {
                [void]$seeds.Add([int]$matches[1])
            }
        }
    }

    # Резервный признак: командная строка конкретного профиля или CDP-порта.
    foreach ($proc in $all) {
        if ($proc.Name -ne $exeName -or -not $proc.CommandLine) {
            continue
        }

        if (
            $proc.CommandLine.IndexOf($profile, [StringComparison]::OrdinalIgnoreCase) -ge 0 -or
            $proc.CommandLine -match ('--remote-debugging-port[= ]' + [regex]::Escape([string]$debugPort) + '(?:\\s|$)')
        ) {
            [void]$seeds.Add([int]$proc.ProcessId)
        }
    }

    if ($seeds.Count -eq 0) {
        return @()
    }

    # Включаем дочерние процессы найденного экземпляра. Это важно для
    # браузеров, где HWND принадлежит не процессу-слушателю CDP, а оболочке.
    $targets = New-Object 'System.Collections.Generic.HashSet[int]'
    foreach ($pidValue in $seeds) {
        [void]$targets.Add($pidValue)
    }

    $changed = $true
    while ($changed) {
        $changed = $false
        foreach ($proc in $all) {
            if ($targets.Contains([int]$proc.ParentProcessId) -and -not $targets.Contains([int]$proc.ProcessId)) {
                [void]$targets.Add([int]$proc.ProcessId)
                $changed = $true
            }
        }
    }

    return @($targets)
}

$bestIconicCount = 0
$stablePasses = 0

while ([DateTime]::UtcNow -lt $deadline) {
    $processIds = @(Get-RobotBrowserProcessIds)

    if ($processIds.Count -gt 0) {
        $iconicCount = [NotebookLMBotWindowControl]::MinimizeAndCountIconic($processIds)

        if ($iconicCount -gt 0) {
            $bestIconicCount = [Math]::Max($bestIconicCount, $iconicCount)
            $stablePasses += 1
        } else {
            $stablePasses = 0
        }

        # Несколько подтверждённых проходов нужны, потому что Яндекс.Браузер
        # может восстановить окно после создания первой вкладки.
        if (-not $holdForFullDuration -and $stablePasses -ge 5) {
            Write-Output "MINIMIZED:$bestIconicCount"
            exit 0
        }
    }

    Start-Sleep -Milliseconds 250
}

if ($bestIconicCount -gt 0) {
    Write-Output "MINIMIZED:$bestIconicCount"
    exit 0
}

Write-Error "Не удалось подтвердить свёрнутое состояние окна роботизированного Яндекс.Браузера."
exit 2
`;

  return runPowerShellCommand(command, waitMs + 5_000);
}

async function launchRobotBrowser(config) {
  stage = "START_BROWSER";

  log(
    config,
    config.minimizeBrowserWindow
      ? "Режим окна Яндекс.Браузера: сворачивать."
      : "Режим окна Яндекс.Браузера: оставлять видимым."
  );

  if (await cdpIsAvailable(config)) {
    throw new Error(
      `Порт ${config.browserDebugPort} уже занят. Закройте роботизированный Яндекс.Браузер и повторите запуск.`
    );
  }

  clearSessionRestoreFiles(config);

  const args = [
    `--user-data-dir=${config.browserProfile}`,
    `--remote-debugging-address=${config.browserDebugHost}`,
    `--remote-debugging-port=${config.browserDebugPort}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-session-crashed-bubble",
    "--disable-background-mode",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
    "--disable-background-timer-throttling",
    "about:blank",
  ];

  let launchedMinimized = false;

  if (process.platform === "win32" && config.minimizeBrowserWindow !== false) {
    const launchResult = await launchWindowsProcessMinimized(
      config.browserExecutable,
      args
    );
    launchedMinimized = launchResult.ok;

    if (!launchedMinimized) {
      log(
        config,
        `Не удалось запустить Яндекс.Браузер сразу свёрнутым: ${
          launchResult.error || "неизвестная ошибка"
        }. Используется обычный запуск с последующим сворачиванием.`
      );
    }
  }

  if (!launchedMinimized) {
    browserProcess = spawn(config.browserExecutable, args, {
      detached: true,
      stdio: "ignore",
      windowsHide: false,
    });
    browserProcess.unref();
  }

  // Ранний проход уменьшает вероятность мигания окна, но его результат не
  // считается окончательным: Chromium может восстановить окно при создании
  // первой вкладки.
  const earlyMinimizePromise =
    process.platform === "win32" && config.minimizeBrowserWindow !== false
      ? minimizeRobotBrowserWindows(config)
      : Promise.resolve({ ok: false, skipped: true });

  await waitForCdp(config);

  browser = await chromium.connectOverCDP(
    `http://${config.browserDebugHost}:${config.browserDebugPort}`
  );

  const context = browser.contexts()[0];
  if (!context) {
    throw new Error("Не найден основной контекст Яндекс.Браузера.");
  }

  // Сохраняем одну существующую вкладку вместо закрытия всех вкладок.
  // Закрытие последней вкладки и последующий context.newPage() заставляли
  // оболочку Яндекс.Браузера создать новое обычное окно уже после сворачивания.
  const pages = context.pages().filter((page) => !page.isClosed());
  let primaryPage = pages[0] || null;

  if (!primaryPage) {
    primaryPage = await context.newPage();
  }

  activePage = primaryPage;

  for (const page of pages.slice(1)) {
    try {
      await page.close();
    } catch {}
  }

  await earlyMinimizePromise;

  const finalMinimizeResult =
    process.platform === "win32" && config.minimizeBrowserWindow !== false
      ? await minimizeRobotBrowserWindows(config, 10_000)
      : { ok: false, skipped: true };

  if (finalMinimizeResult.ok) {
    log(
      config,
      "Окно роботизированного Яндекс.Браузера свёрнуто и состояние подтверждено после создания рабочей вкладки."
    );
  } else if (!finalMinimizeResult.skipped) {
    log(
      config,
      `Не удалось подтвердить сворачивание окна Яндекс.Браузера: ${
        finalMinimizeResult.error || "неизвестная ошибка"
      }. Работа продолжается в обычном видимом режиме.`
    );
  }

  return context;
}

async function getRobotPage(config, context) {
  if (activePage && !activePage.isClosed()) {
    return activePage;
  }

  const existing = context.pages().find((page) => !page.isClosed());
  if (existing) {
    activePage = existing;
    return activePage;
  }

  activePage = await context.newPage();

  if (process.platform === "win32" && config.minimizeBrowserWindow !== false) {
    const result = await minimizeRobotBrowserWindows(config, 8_000);
    if (!result.ok && !result.skipped) {
      log(
        config,
        `После создания новой вкладки не удалось подтвердить сворачивание окна: ${
          result.error || "неизвестная ошибка"
        }.`
      );
    }
  }

  return activePage;
}

async function closeRobotBrowser(config) {
  if (!browser) return;
  try {
    const session = await browser.newBrowserCDPSession();
    await session.send("Browser.close");
  } catch {
    try {
      await browser.close();
    } catch {}
  }
  browser = null;

  if (config.closeBrowserAfterRun !== false) {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline && (await cdpIsAvailable(config))) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
}

async function checkAllowedIp(config, context, publication) {
  stage = "CHECK_EXTERNAL_IP";
  activePage = await getRobotPage(config, context);

  let actualIp = "";
  let lastError = null;
  const attempts = config.ipCheckAttempts || 4;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      await activePage.goto(config.ipCheckUrl, {
        waitUntil: "domcontentloaded",
        timeout: 60_000,
      });

      const body = (await activePage.locator("body").innerText()).trim();
      try {
        actualIp = String(JSON.parse(body).ip || "").trim();
      } catch {
        actualIp = body.replace(/[^0-9a-fA-F:.]/g, "").trim();
      }

      if (actualIp === config.allowedIp) {
        log(config, `IP подтверждён: ${actualIp}`);
        return actualIp;
      }
    } catch (error) {
      lastError = error;
    }

    if (attempt < attempts) {
      await new Promise((resolve) =>
        setTimeout(resolve, config.ipCheckRetryDelayMs || 3000)
      );
    }
  }

  const reason = lastError
    ? `Не удалось подтвердить внешний IP: ${lastError.message}`
    : "Внешний IP не совпадает с разрешённым";

  await appendError(config, reason, {
    expectedIp: config.allowedIp,
    actualIp,
    publicationUrl: publication.url,
  });

  const error = new Error(
    `${reason}. Ожидался ${config.allowedIp}, получен ${actualIp || "не определён"}.`
  );
  error.code = "IP_NOT_ALLOWED";
  throw error;
}

async function waitForAnyVisible(locators, timeout, description) {
  const deadline = Date.now() + timeout;

  while (Date.now() < deadline) {
    for (const locator of locators) {
      try {
        if ((await locator.count()) > 0 && (await locator.first().isVisible())) {
          return locator.first();
        }
      } catch {}
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  throw new Error(`Не найден элемент: ${description}`);
}

async function clickAnyVisible(locators, timeout, description) {
  const locator = await waitForAnyVisible(locators, timeout, description);
  await locator.click();
  return locator;
}

async function waitForAnyEnabledVisible(locators, timeout, description) {
  const deadline = Date.now() + timeout;

  while (Date.now() < deadline) {
    for (const locator of locators) {
      try {
        const count = await locator.count();

        for (let index = 0; index < count; index += 1) {
          const candidate = locator.nth(index);

          if (
            (await candidate.isVisible().catch(() => false)) &&
            (await candidate.isEnabled().catch(() => false))
          ) {
            return candidate;
          }
        }
      } catch {}
    }

    await new Promise((resolve) => setTimeout(resolve, 300));
  }

  throw new Error(`Не найден активный элемент: ${description}`);
}

async function readEditableValue(locator) {
  try {
    return await locator.inputValue();
  } catch {
    return String(await locator.textContent().catch(() => "") || "").trim();
  }
}

async function describeVisibleButtons(page) {
  return await page
    .locator("button:visible")
    .evaluateAll((buttons) =>
      buttons.slice(0, 40).map((button) => ({
        text: String(button.innerText || button.textContent || "")
          .replace(/\s+/g, " ")
          .trim(),
        disabled: Boolean(button.disabled),
        ariaDisabled: button.getAttribute("aria-disabled"),
      }))
    )
    .catch(() => []);
}


async function countVisibleSourceLoadingIndicators(page) {
  const indicators = page.locator(
    [
      'mat-spinner:visible',
      'mat-progress-spinner:visible',
      '[role="progressbar"]:visible',
      '[aria-busy="true"]:visible',
      '[class*="spinner" i]:visible',
      '[class*="progress-spinner" i]:visible',
      '[class*="loading" i]:visible',
    ].join(', ')
  );

  const count = await indicators.count().catch(() => 0);
  let visibleInSources = 0;

  for (let index = 0; index < Math.min(count, 80); index += 1) {
    const indicator = indicators.nth(index);
    const box = await indicator.boundingBox().catch(() => null);

    if (
      box &&
      box.width > 0 &&
      box.height > 0 &&
      box.x < 340 &&
      box.y > 90 &&
      box.y < 760
    ) {
      visibleInSources += 1;
    }
  }

  return visibleInSources;
}

async function findEnabledVideoStudioControl(page) {
  const videoPattern = /(?:Видеопересказ|Видеообзор|Видеосводка)/i;
  const directButtons = page.getByRole('button', { name: videoPattern });
  const directCount = await directButtons.count().catch(() => 0);

  for (let index = 0; index < directCount; index += 1) {
    const button = directButtons.nth(index);

    if (
      (await button.isVisible().catch(() => false)) &&
      (await button.isEnabled().catch(() => false)) &&
      (await button.getAttribute('aria-disabled').catch(() => null)) !== 'true'
    ) {
      return button;
    }
  }

  const labels = page.getByText(
    /^(?:Видеопересказ|Видеообзор|Видеосводка)$/i
  );
  const labelCount = await labels.count().catch(() => 0);

  for (let index = 0; index < labelCount; index += 1) {
    const label = labels.nth(index);

    if (!(await label.isVisible().catch(() => false))) {
      continue;
    }

    const container = label.locator(
      'xpath=ancestor::*[.//button or @role="button"][1]'
    );
    const buttons = container.locator('button:visible, [role="button"]:visible');
    const buttonCount = await buttons.count().catch(() => 0);

    for (let buttonIndex = 0; buttonIndex < buttonCount; buttonIndex += 1) {
      const button = buttons.nth(buttonIndex);

      if (
        (await button.isEnabled().catch(() => false)) &&
        (await button.getAttribute('aria-disabled').catch(() => null)) !== 'true'
      ) {
        return button;
      }
    }
  }

  return null;
}

async function collectNotebookImportSnapshot(page, publicationUrl) {
  const domSnapshot = await page.evaluate((expectedUrl) => {
    const normalize = (value) =>
      String(value || "").replace(/\s+/g, " ").trim();

    const isVisible = (element) => {
      if (!(element instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        Number(style.opacity || 1) > 0 &&
        rect.width > 1 &&
        rect.height > 1 &&
        rect.bottom > 0 &&
        rect.right > 0 &&
        rect.top < window.innerHeight &&
        rect.left < window.innerWidth
      );
    };

    const directText = (element) =>
      normalize(
        Array.from(element.childNodes)
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent || "")
          .join(" ")
      );

    const findExactLabel = (label) => {
      const nodes = Array.from(document.querySelectorAll("body *"));
      return (
        nodes.find(
          (element) =>
            isVisible(element) &&
            (directText(element) === label ||
              normalize(element.innerText) === label)
        ) || null
      );
    };

    const findPanel = (label) => {
      const labelElement = findExactLabel(label);
      if (!labelElement) return null;

      let element = labelElement;
      for (let depth = 0; element && depth < 9; depth += 1) {
        const rect = element.getBoundingClientRect();
        if (
          rect.width >= Math.min(280, window.innerWidth * 0.22) &&
          rect.height >= window.innerHeight * 0.45 &&
          rect.width <= window.innerWidth * 0.72
        ) {
          return element;
        }
        element = element.parentElement;
      }

      return null;
    };

    const detectHeaderTitle = () => {
      const excluded = /^(?:Источники|Чат|Студия|Создать блокнот|Добавить источники)$/i;
      let best = null;

      for (const element of Array.from(document.querySelectorAll("body *"))) {
        if (!isVisible(element)) continue;

        const rect = element.getBoundingClientRect();
        if (
          rect.top < 8 ||
          rect.top > 105 ||
          rect.left < 55 ||
          rect.width < 140 ||
          rect.height < 18 ||
          rect.height > 90
        ) {
          continue;
        }

        const text = normalize(
          element instanceof HTMLInputElement ||
            element instanceof HTMLTextAreaElement
            ? element.value
            : element.innerText
        );

        if (!text || text.length > 300 || excluded.test(text)) continue;

        const style = window.getComputedStyle(element);
        const fontSize = Number.parseFloat(style.fontSize || "0") || 0;
        const childWithSameText = Array.from(element.children).some(
          (child) => normalize(child.innerText) === text
        );
        const interactive = Boolean(
          element.matches(
            'input, textarea, [contenteditable="true"], button, [role="button"], [tabindex]'
          ) ||
            element.closest(
              'input, textarea, [contenteditable="true"], button, [role="button"], [tabindex]'
            )
        );

        const score =
          fontSize * 100 +
          Math.min(rect.width, 1200) -
          rect.top * 3 +
          (interactive ? 700 : 0) -
          (childWithSameText ? 500 : 0) -
          element.children.length * 8;

        if (!best || score > best.score) {
          best = { text, score };
        }
      }

      return best ? best.text : "";
    };

    const sourcePanel = findPanel("Источники");
    const chatPanel = findPanel("Чат");
    const studioPanel = findPanel("Студия");
    const sourcePanelText = normalize(sourcePanel?.innerText || "");
    const chatPanelText = normalize(chatPanel?.innerText || "");
    const studioPanelText = normalize(studioPanel?.innerText || "");
    const chatContentText = normalize(chatPanelText.replace(/^Чат\b/i, ""));

    // Новый NotebookLM рисует обзор прямо в центральной колонке, без панели
    // с видимым заголовком «Чат». Считываем только фактический текст обзора,
    // исключая обе боковые панели, кнопки, навигацию и поле ввода вопроса.
    // Длинный текстовый фрагмент обязателен: короткие подсказки интерфейса
    // не должны означать, что источник уже импортирован.
    const centralOverview = (() => {
      const sourceRight = sourcePanel
        ? sourcePanel.getBoundingClientRect().right
        : window.innerWidth * 0.26;
      const studioLeft = studioPanel
        ? studioPanel.getBoundingClientRect().left
        : window.innerWidth * 0.74;
      const left = Math.max(sourceRight + 16, window.innerWidth * 0.24);
      const right = Math.min(studioLeft - 16, window.innerWidth * 0.78);
      const top = Math.min(280, Math.max(220, window.innerHeight * 0.3));
      const bottom = window.innerHeight - 95;

      if (right - left < 180 || bottom - top < 100) {
        return { text: "", longestTextChars: 0 };
      }

      const parts = [];
      let longestTextChars = 0;
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node;
      while ((node = walker.nextNode())) {
        const value = normalize(node.textContent);
        if (value.length < 8) continue;
        const element = node.parentElement;
        if (!element || !isVisible(element)) continue;
        if (
          (sourcePanel && sourcePanel.contains(element)) ||
          (chatPanel && chatPanel.contains(element)) ||
          (studioPanel && studioPanel.contains(element))
        ) continue;
        if (element.closest(
          'button, [role="button"], [role="textbox"], [role="dialog"], ' +
          'input, textarea, [contenteditable="true"], nav, header, footer'
        )) continue;

        const range = document.createRange();
        range.selectNodeContents(node);
        const inOverview = Array.from(range.getClientRects()).some((rect) =>
          rect.width > 1 && rect.height > 1 &&
          rect.left < right && rect.right > left &&
          rect.top < bottom && rect.bottom > top
        );
        if (!inOverview) continue;

        parts.push(value);
        longestTextChars = Math.max(longestTextChars, value.length);
      }

      return { text: normalize(parts.join(" ")), longestTextChars };
    })();

    const dynamicSelector = [
      '[aria-busy="true"]',
      '[role="progressbar"]',
      "mat-spinner",
      "mat-progress-spinner",
      '[class*="spinner" i]',
      '[class*="loading" i]',
      '[class*="skeleton" i]',
      '[class*="shimmer" i]',
    ].join(",");

    const dynamicElements = Array.from(
      document.querySelectorAll(dynamicSelector)
    ).filter(isVisible);

    const busyInPanels = dynamicElements.filter(
      (element) =>
        (sourcePanel && sourcePanel.contains(element)) ||
        (chatPanel && chatPanel.contains(element)) ||
        (studioPanel && studioPanel.contains(element))
    ).length;

    const skeletonInChat = dynamicElements.filter((element) => {
      if (!chatPanel || !chatPanel.contains(element)) return false;
      const className = String(element.className || "");
      return /skeleton|shimmer|loading/i.test(className);
    }).length;

    const bodyText = normalize(document.body?.innerText || "");

    return {
      headerTitle: detectHeaderTitle(),
      sourcePanelText,
      studioPanelText,
      chatContentLength: chatContentText.length,
      chatContentHead: chatContentText.slice(0, 800),
      chatContentTail: chatContentText.slice(-300),
      centralOverviewLength: centralOverview.text.length,
      centralOverviewHead: centralOverview.text.slice(0, 800),
      centralOverviewTail: centralOverview.text.slice(-300),
      centralOverviewLongestTextChars: centralOverview.longestTextChars,
      busyInPanels,
      skeletonInChat,
      rawUrlVisible: Boolean(expectedUrl && bodyText.includes(expectedUrl)),
      bodyTextLength: bodyText.length,
      bodyTextHead: bodyText.slice(0, 1200),
      bodyTextTail: bodyText.slice(-500),
    };
  }, publicationUrl);

  const sourceCountMarker = page.getByText(/1\s+источник/i);
  const sourceCountVisible =
    (await sourceCountMarker.count().catch(() => 0)) > 0 &&
    (await sourceCountMarker.first().isVisible().catch(() => false));

  const videoControl = await findEnabledVideoStudioControl(page);
  const sourceLoadingIndicators =
    await countVisibleSourceLoadingIndicators(page);

  return {
    ...domSnapshot,
    sourceCountVisible,
    videoReady: Boolean(videoControl),
    sourceLoadingIndicators,
    url: page.url(),
  };
}

function sourceImportContentReady(snapshot, minimumContentChars) {
  const headerTitle = String(snapshot && snapshot.headerTitle || "")
    .replace(/\s+/g, " ")
    .trim();
  const generatedTitleReady = Boolean(
    headerTitle &&
      !/^(?:Блокнот без названия|Без названия|Untitled(?: notebook)?)$/i.test(headerTitle)
  );

  const chatReady = Number(snapshot && snapshot.chatContentLength || 0) >= minimumContentChars;
  const centralOverviewReady =
    Number(snapshot && snapshot.centralOverviewLength || 0) >= minimumContentChars &&
    Number(snapshot && snapshot.centralOverviewLongestTextChars || 0) >= 80;

  return {
    ready: chatReady || centralOverviewReady || generatedTitleReady,
    signal: chatReady
      ? "chat-content"
      : (centralOverviewReady
        ? "central-overview"
        : (generatedTitleReady ? "generated-title" : "none")),
  };
}

async function waitForSourceImportReady(config, page, publication) {
  const timeout = config.sourceTimeoutMs;
  const deadline = Date.now() + timeout;
  const minimumContentChars = Math.max(
    120,
    Number(config.sourceReadyTextMinChars || 220)
  );
  const stableForMs = Math.max(
    3000,
    Number(config.sourceReadyStableMs || 5000)
  );

  let lastProgressLogAt = 0;
  let lastSnapshot = null;
  let stableFingerprint = null;
  let stableSince = 0;

  log(
    config,
    `Ожидаю полного завершения импорта источника и стабилизации интерфейса ` +
      `(не менее ${stableForMs} мс без изменений).`
  );

  while (Date.now() < deadline) {
    const snapshot = await collectNotebookImportSnapshot(
      page,
      publication.url
    );

    const contentReady = sourceImportContentReady(
      snapshot,
      minimumContentChars
    );
    const readyCandidate = Boolean(
      snapshot.sourceCountVisible &&
        snapshot.sourceLoadingIndicators === 0 &&
        snapshot.busyInPanels === 0 &&
        snapshot.skeletonInChat === 0 &&
        snapshot.videoReady &&
        contentReady.ready
    );

    const fingerprint = JSON.stringify({
      headerTitle: snapshot.headerTitle,
      sourcePanelText: snapshot.sourcePanelText.slice(0, 700),
      studioPanelText: snapshot.studioPanelText.slice(0, 700),
      bodyTextLength: snapshot.bodyTextLength,
      bodyTextHead: snapshot.bodyTextHead,
      bodyTextTail: snapshot.bodyTextTail,
      chatContentLength: snapshot.chatContentLength,
      chatContentHead: snapshot.chatContentHead,
      chatContentTail: snapshot.chatContentTail,
      centralOverviewLength: snapshot.centralOverviewLength,
      centralOverviewHead: snapshot.centralOverviewHead,
      centralOverviewTail: snapshot.centralOverviewTail,
      centralOverviewLongestTextChars: snapshot.centralOverviewLongestTextChars,
      sourceLoadingIndicators: snapshot.sourceLoadingIndicators,
      busyInPanels: snapshot.busyInPanels,
      skeletonInChat: snapshot.skeletonInChat,
      videoReady: snapshot.videoReady,
    });

    if (readyCandidate) {
      if (fingerprint !== stableFingerprint) {
        stableFingerprint = fingerprint;
        stableSince = Date.now();
      } else if (Date.now() - stableSince >= stableForMs) {
        log(
          config,
          `Источник полностью обработан, интерфейс стабилен. ` +
            `сигнал готовности: ${contentReady.signal}; ` +
            `текст старой области чата: ${snapshot.chatContentLength} символов; ` +
            `текст центрального обзора: ${snapshot.centralOverviewLength} символов; ` +
            `видео доступно: да; ` +
            `текущий заголовок: ${snapshot.headerTitle}.`
        );
        return;
      }
    } else {
      stableFingerprint = null;
      stableSince = 0;
    }

    lastSnapshot = {
      sourceCountVisible: snapshot.sourceCountVisible,
      sourceLoadingIndicators: snapshot.sourceLoadingIndicators,
      busyInPanels: snapshot.busyInPanels,
      skeletonInChat: snapshot.skeletonInChat,
      videoReady: snapshot.videoReady,
      headerTitle: snapshot.headerTitle || "не определён",
      chatContentLength: snapshot.chatContentLength,
      centralOverviewLength: snapshot.centralOverviewLength,
      centralOverviewLongestTextChars: snapshot.centralOverviewLongestTextChars,
      rawUrlVisible: snapshot.rawUrlVisible,
      contentReadySignal: contentReady.signal,
      stableForMs: stableSince ? Date.now() - stableSince : 0,
      url: snapshot.url,
    };

    if (Date.now() - lastProgressLogAt >= 15000) {
      log(
        config,
        `Импорт источника продолжается: ` +
          `счётчик=${snapshot.sourceCountVisible ? "виден" : "нет"}, ` +
          `индикаторы источника=${snapshot.sourceLoadingIndicators}, ` +
          `занятые области=${snapshot.busyInPanels}, ` +
          `заглушки чата=${snapshot.skeletonInChat}, ` +
          `текст старой области чата=${snapshot.chatContentLength}, ` +
          `центральный обзор=${snapshot.centralOverviewLength}, ` +
          `контент=${contentReady.signal}, ` +
          `видео активно=${snapshot.videoReady ? "да" : "нет"}, ` +
          `заголовок=${snapshot.headerTitle || "не определён"}, ` +
          `стабильность=${stableSince ? Date.now() - stableSince : 0}/${stableForMs} мс.`
      );
      lastProgressLogAt = Date.now();
    }

    await page.waitForTimeout(1000);
  }

  throw new Error(
    `Источник не завершил импорт и стабилизацию за ${timeout} мс. ` +
      `Последнее состояние: ${JSON.stringify(lastSnapshot)}. ` +
      `URL выпуска: ${publication.url}`
  );
}

async function fillWebsiteSourceUrl(page, publicationUrl, timeout, verifiedSourceBox = null) {
  const sourceBox = verifiedSourceBox || await waitForAnyVisible(
    [
      page.locator('[formcontrolname="newUrl"]:visible'),
      page.locator('input[type="url"]:visible'),
      page.getByRole("textbox", { name: /(?:url|ссылк|адрес)/i }),
      page.locator(
        'input[placeholder*="URL" i]:visible, textarea[placeholder*="URL" i]:visible, input[aria-label*="URL" i]:visible, textarea[aria-label*="URL" i]:visible'
      ),
    ],
    timeout,
    "поле URL источника"
  );

  await sourceBox.click();
  await sourceBox.fill("");

  // pressSequentially имитирует обычный ввод и надёжно обновляет Angular FormControl.
  await sourceBox.pressSequentially(publicationUrl, { delay: 5 });
  await sourceBox.press("Tab").catch(() => {});

  const actualValue = await readEditableValue(sourceBox);

  if (actualValue.trim() !== publicationUrl) {
    throw new Error(
      `URL не записался в поле источника. Ожидалось: ${publicationUrl}; фактически: ${actualValue || "пусто"}`
    );
  }

  return sourceBox;
}

async function collectWebsiteSourceSubmitScopes(page, sourceBox) {
  const candidates = [
    sourceBox.locator("xpath=ancestor::form[1]"),
    sourceBox.locator('xpath=ancestor::*[@role="dialog"][1]'),
    sourceBox.locator("xpath=ancestor::mat-dialog-container[1]"),
    sourceBox.locator(
      'xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " cdk-overlay-pane ")][1]'
    ),
  ];
  const scopes = [];

  for (const candidate of candidates) {
    if ((await candidate.count().catch(() => 0)) > 0) {
      scopes.push(candidate.first());
    }
  }

  // Возвращаем только контейнеры, которые действительно содержат поле URL.
  // Глобальный поиск по странице запрещён: под модальным окном остаётся
  // внешняя кнопка «Добавить источник», способная перехватить сценарий.
  return scopes;
}

async function submitWebsiteSourceUrl(page, sourceBox, timeout) {
  const scopes = await collectWebsiteSourceSubmitScopes(page, sourceBox);
  const addPattern = /^(?:Добавить|Вставить|Add|Insert)$/i;
  const deadline = Date.now() + Math.min(timeout, 30000);
  let addButton = null;
  let selectedScope = null;

  while (Date.now() < deadline && !addButton) {
    for (const scope of scopes) {
      const locators = [
        scope.getByRole("button", { name: addPattern, exact: true }),
        scope.locator("button:visible").filter({ hasText: addPattern }),
      ];

      // No generic submit buttons: require exact Добавить label for the URL.

      for (const locator of locators) {
        const count = await locator.count().catch(() => 0);

        for (let index = 0; index < count; index += 1) {
          const candidate = locator.nth(index);
          const text = String(
            (await candidate.textContent().catch(() => "")) || ""
          )
            .replace(/\s+/g, " ")
            .trim();
          const ariaLabel = String(
            (await candidate.getAttribute("aria-label").catch(() => "")) || ""
          ).trim();

          // Не допускаем старую ошибку: «Добавить источник» под модальным
          // затемнением не является кнопкой подтверждения введённого URL.
          if (
            !addPattern.test(text) &&
            !addPattern.test(ariaLabel)
          ) {
            continue;
          }

          if (
            (await candidate.isVisible().catch(() => false)) &&
            (await candidate.isEnabled().catch(() => false)) &&
            (await candidate.getAttribute("aria-disabled").catch(() => null)) !==
              "true"
          ) {
            addButton = candidate;
            selectedScope = scope === page ? null : scope;
            break;
          }
        }

        if (addButton) break;
      }

      if (addButton) break;
    }

    if (!addButton) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }

  if (!addButton) {
    const actualValue = await readEditableValue(sourceBox);
    const visibleButtons = await page
      .locator("button:visible")
      .evaluateAll((buttons) =>
        buttons.slice(0, 50).map((button) => ({
          text: String(button.innerText || button.textContent || "")
            .replace(/\s+/g, " ").trim(),
          ariaLabel: button.getAttribute("aria-label"),
          disabled: Boolean(button.disabled),
          inOverlay: Boolean(button.closest(".cdk-overlay-pane, [role=dialog], mat-dialog-container")),
        }))
      ).catch(() => []);
    // Enter in Gemini's multi-line textarea inserts a NEWLINE, not submit.
    // Do not use this or any other heuristic fallback.
    throw new Error(
      `После ввода URL не найдена активная кнопка «Добавить» внутри диалога сайта. ` +
      `Поле: ${actualValue || "пусто"}; кнопки: ${JSON.stringify(visibleButtons)}`
    );
  }

  // A timeout might occur AFTER the remote form accepted the click. Do not
  // retry with Enter or click again: sourceSubmitArmedAt is already persisted.
  await addButton.click({ timeout: Math.min(timeout, 30000) });
}

function notebookCreateLocators(page) {
  return [
    page.getByRole("button", { name: NOTEBOOK_CREATE_BUTTON_PATTERN }),
    page
      .locator('button:visible')
      .filter({ hasText: /^\s*(?:Новый блокнот|Создать)\s*$/i }),
    page.getByText(/^Новый блокнот$/i),
    page.getByText(/^Создать$/i),
  ];
}

async function waitNotebookHome(page, config) {
  await waitForAnyVisible(
    [
      ...notebookCreateLocators(page),
      page.getByText(/Недавние блокноты/i),
      page.getByText(/Мои блокноты/i),
    ],
    config.uiTimeoutMs,
    'главная страница NotebookLM ("Новый блокнот", "Недавние блокноты" или legacy "Создать/Мои блокноты")'
  );
}


function makeNotebookTitle(config, publication) {
  const prefix = String(config.notebookTitlePrefix || "ИИ").trim();
  return `${prefix}-${publication.date}`;
}

async function findTopEditable(page) {
  const candidates = page.locator(
    'input:visible, textarea:visible, [contenteditable="true"]:visible'
  );

  const count = await candidates.count().catch(() => 0);

  for (let index = 0; index < Math.min(count, 120); index += 1) {
    const candidate = candidates.nth(index);
    const box = await candidate.boundingBox().catch(() => null);

    if (!box) continue;

    const readOnly = await candidate
      .evaluate((element) => Boolean(element.readOnly))
      .catch(() => false);
    const disabled = await candidate.isDisabled().catch(() => false);

    if (
      box.y >= 8 &&
      box.y < 115 &&
      box.x >= 50 &&
      box.width >= 120 &&
      box.height <= 90 &&
      !readOnly &&
      !disabled
    ) {
      return candidate;
    }
  }

  return null;
}

async function waitForTopEditable(page, timeout) {
  const deadline = Date.now() + timeout;

  while (Date.now() < deadline) {
    const editable = await findTopEditable(page);

    if (editable) {
      return editable;
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  return null;
}

async function locateNotebookHeaderTitle(page) {
  const markerAttribute = "data-notebooklm-bot-title-target";

  const details = await page.evaluate((marker) => {
    const normalize = (value) =>
      String(value || "").replace(/\s+/g, " ").trim();

    const isVisible = (element) => {
      if (!(element instanceof HTMLElement)) return false;
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        Number(style.opacity || 1) > 0 &&
        rect.width > 1 &&
        rect.height > 1 &&
        rect.bottom > 0 &&
        rect.right > 0 &&
        rect.top < window.innerHeight &&
        rect.left < window.innerWidth
      );
    };

    document
      .querySelectorAll(`[${marker}]`)
      .forEach((element) => element.removeAttribute(marker));

    const excluded = /^(?:Источники|Чат|Студия|Создать блокнот|Добавить источники)$/i;
    let best = null;

    for (const element of Array.from(document.querySelectorAll("body *"))) {
      if (!isVisible(element)) continue;

      const rect = element.getBoundingClientRect();
      if (
        rect.top < 8 ||
        rect.top > 105 ||
        rect.left < 55 ||
        rect.width < 140 ||
        rect.height < 18 ||
        rect.height > 90
      ) {
        continue;
      }

      const text = normalize(
        element instanceof HTMLInputElement ||
          element instanceof HTMLTextAreaElement
          ? element.value
          : element.innerText
      );

      if (!text || text.length > 300 || excluded.test(text)) continue;

      const style = window.getComputedStyle(element);
      const fontSize = Number.parseFloat(style.fontSize || "0") || 0;
      const directTitleHint = Boolean(
        element.matches(
          '[aria-label*="назв" i], [aria-label*="title" i], ' +
            '[title*="назв" i], [data-testid*="title" i], [class*="title" i]'
        )
      );
      const possibleInteractiveAncestor = element.closest(
        'input, textarea, [contenteditable="true"], button, [role="button"], [tabindex]'
      );
      const interactiveAncestorText = possibleInteractiveAncestor
        ? normalize(
            possibleInteractiveAncestor instanceof HTMLInputElement ||
              possibleInteractiveAncestor instanceof HTMLTextAreaElement
              ? possibleInteractiveAncestor.value
              : possibleInteractiveAncestor.innerText
          )
        : "";
      const interactiveAncestorRect = possibleInteractiveAncestor
        ? possibleInteractiveAncestor.getBoundingClientRect()
        : null;
      const interactiveAncestor =
        possibleInteractiveAncestor &&
        interactiveAncestorText === text &&
        interactiveAncestorRect.width <= rect.width * 1.8 &&
        interactiveAncestorRect.height <= 95
          ? possibleInteractiveAncestor
          : null;
      const target = interactiveAncestor || element;
      const targetRect = target.getBoundingClientRect();

      if (
        targetRect.top > 115 ||
        targetRect.left < 45 ||
        targetRect.width < 120
      ) {
        continue;
      }

      const childWithSameText = Array.from(element.children).some(
        (child) => normalize(child.innerText) === text
      );
      const score =
        fontSize * 100 +
        Math.min(rect.width, 1200) -
        rect.top * 3 +
        (interactiveAncestor ? 800 : 0) +
        (directTitleHint ? 2500 : 0) -
        (childWithSameText ? 600 : 0) -
        element.children.length * 8;

      if (!best || score > best.score) {
        best = { element, target, text, score };
      }
    }

    if (!best) return null;

    best.target.setAttribute(marker, "true");
    return {
      text: best.text,
      tagName: best.target.tagName,
      score: best.score,
    };
  }, markerAttribute);

  if (!details) return null;

  const locator = page.locator(`[${markerAttribute}="true"]`).first();

  if (!(await locator.isVisible().catch(() => false))) {
    return null;
  }

  return { locator, ...details };
}

async function replaceEditableText(page, editable, desiredTitle) {
  let replaced = false;

  try {
    await editable.fill(desiredTitle);
    replaced = true;
  } catch {}

  if (!replaced) {
    await editable.click({ force: true });
    await page.keyboard.press("Control+A");
    await page.keyboard.insertText(desiredTitle);
  }

  const actualValue = String(await readEditableValue(editable))
    .replace(/\s+/g, " ")
    .trim();

  if (actualValue !== desiredTitle) {
    throw new Error(
      `Поле заголовка не приняло новое значение. ` +
        `Ожидалось: "${desiredTitle}"; фактически: "${actualValue || "пусто"}".`
    );
  }

  await editable.press("Enter").catch(() => {});
  await page
    .getByText(/^Источники$/i)
    .first()
    .click({ force: true })
    .catch(() => {});
}

async function waitForNotebookHeaderTitle(
  page,
  desiredTitle,
  timeout,
  stableForMs = 0
) {
  const deadline = Date.now() + timeout;
  let stableSince = 0;

  while (Date.now() < deadline) {
    const status = await page
      .evaluate((expectedTitle) => {
        const normalize = (value) =>
          String(value || "").replace(/\s+/g, " ").trim();

        for (const element of Array.from(document.querySelectorAll("body *"))) {
          if (!(element instanceof HTMLElement)) continue;

          const style = window.getComputedStyle(element);
          const rect = element.getBoundingClientRect();
          if (
            style.display === "none" ||
            style.visibility === "hidden" ||
            rect.width < 120 ||
            rect.height < 18 ||
            rect.top < 8 ||
            rect.top > 115 ||
            rect.left < 50
          ) {
            continue;
          }

          const text = normalize(
            element instanceof HTMLInputElement ||
              element instanceof HTMLTextAreaElement
              ? element.value
              : element.innerText
          );

          if (text === expectedTitle) {
            return {
              found: true,
              focused:
                document.activeElement === element ||
                Boolean(element.contains(document.activeElement)),
            };
          }
        }

        return { found: false, focused: false };
      }, desiredTitle)
      .catch(() => ({ found: false, focused: false }));

    if (status.found && !status.focused) {
      if (!stableSince) stableSince = Date.now();
      if (Date.now() - stableSince >= stableForMs) return true;
    } else {
      stableSince = 0;
    }

    await page.waitForTimeout(250);
  }

  return false;
}

async function renameCurrentNotebook(
  config,
  page,
  publication,
  job,
  state,
  options = {}
) {
  stage = "RENAME_NOTEBOOK";

  const desiredTitle = options.desiredTitle || makeNotebookTitle(config, publication);
  const persist = options.persist || (() => saveState(config, state));

  // Автоматический заголовок NotebookLM может быть любым. Не используем
  // document.title и не ожидаем суффиксы "Gemini Notebook" или "NotebookLM".
  // Находим сам верхний заголовок текущего блокнота и заменяем его целиком.
  if (await waitForNotebookHeaderTitle(page, desiredTitle, 1000, 0)) {
    job.notebookTitleHint = desiredTitle;
    job.updatedAt = new Date().toISOString();
    persist();
    log(config, `Блокнот уже имеет требуемое имя: ${desiredTitle}`);
    return desiredTitle;
  }

  let editable = await findTopEditable(page);
  let currentTitle = "не определён";

  if (editable) {
    currentTitle = String(await readEditableValue(editable))
      .replace(/\s+/g, " ")
      .trim() || currentTitle;
    log(config, `Заголовок блокнота уже доступен как поле: ${currentTitle}`);
  }

  if (!editable) {
    const titleTarget = await locateNotebookHeaderTitle(page);

    if (!titleTarget) {
      throw new Error(
        `Не найден верхний заголовок текущего блокнота для переименования.`
      );
    }

    currentTitle = titleTarget.text || currentTitle;
    log(
      config,
      `Найден верхний заголовок блокнота: ${currentTitle}; ` +
        `элемент=${titleTarget.tagName}; оценка=${titleTarget.score}.`
    );

    await titleTarget.locator.click({ force: true }).catch(() => {});
    editable = await waitForTopEditable(
      page,
      Math.min(config.uiTimeoutMs, 5000)
    );

    if (!editable) {
      await titleTarget.locator.dblclick({ force: true }).catch(() => {});
      editable = await waitForTopEditable(
        page,
        Math.min(config.uiTimeoutMs, 5000)
      );
    }

    if (!editable) {
      await titleTarget.locator.press("Enter").catch(() => {});
      editable = await waitForTopEditable(
        page,
        Math.min(config.uiTimeoutMs, 3000)
      );
    }
  }

  if (!editable) {
    throw new Error(
      `Не удалось открыть штатное поле переименования текущего блокнота. ` +
        `Текущий заголовок: "${currentTitle}", требуемый: "${desiredTitle}".`
    );
  }

  await replaceEditableText(page, editable, desiredTitle);

  const renamed = await waitForNotebookHeaderTitle(
    page,
    desiredTitle,
    config.uiTimeoutMs,
    1500
  );

  if (!renamed) {
    throw new Error(
      `NotebookLM не подтвердил новое имя блокнота в верхней панели. ` +
        `Ожидалось: "${desiredTitle}".`
    );
  }

  job.notebookTitleHint = desiredTitle;
  job.updatedAt = new Date().toISOString();
  persist();

  log(config, `Блокнот переименован и новое имя подтверждено: ${desiredTitle}`);
  return desiredTitle;
}

// A notebook first navigates through /notebook/creating. This is a transient
// route, NOT the stable notebook ID. Never persist it or use it on a restart.
function permanentNotebookUrl(value) {
  try {
    const parsed = new URL(String(value || ""));
    if (!["notebook.google.com", "notebooklm.google.com"].includes(parsed.hostname)) return null;
    const match = /^\/notebook\/([A-Za-z0-9_-]+)\/?$/.exec(parsed.pathname);
    if (!match) return null;
    const id = match[1];
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
    const opaqueLongId = /^[A-Za-z0-9_-]{20,}$/.test(id);
    if (!uuid && !opaqueLongId) return null;
    return `${parsed.origin}/notebook/${id}`;
  } catch {
    return null;
  }
}

function normalizeNotebookCardText(value) {
  return String(value || "").normalize("NFKC").replace(/\s+/g, " ").trim().toLocaleLowerCase("ru-RU");
}

function notebookRecoveryDateLabels(dateKey) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateKey || ""))) return [];
  const date = new Date(dateKey + "T12:00:00Z");
  if (!Number.isFinite(date.getTime())) return [];
  return ["ru-RU", "en-US"].flatMap((locale) =>
    ["short", "long"].map((month) =>
      normalizeNotebookCardText(new Intl.DateTimeFormat(locale, {
        day: "numeric", month, year: "numeric", timeZone: "UTC",
      }).format(date))
    )
  );
}

// Only a UNIQUE empty notebook for the same local release date can be claimed.
// Do not silently choose newest, match a personal titled card, or create twice.
// A unique dated empty card is sufficient to choose a NAVIGATION target.
// If the card has no href (as on some Gemini Notebook home versions), its
// DOM selector may be used for one navigation-only click, and the permanent
// UUID must then be verified before touching state.
function chooseUnambiguousNewNotebook(cards, dateKey, alreadyUsed = []) {
  const labels = notebookRecoveryDateLabels(dateKey);
  const used = new Set(alreadyUsed.map(permanentNotebookUrl).filter(Boolean));
  const matches = new Map();
  for (const card of Array.isArray(cards) ? cards : []) {
    const title = normalizeNotebookCardText(card.title);
    if (!["блокнот без названия", "без названия", "untitled notebook", "untitled"].includes(title)) continue;
    const detail = normalizeNotebookCardText(card.detail);
    if (!labels.some((label) => detail.includes(label))) continue;
    if (!/(?:^|[^\d])0\s*(?:источник(?:ов|а)?|sources?)(?![\p{L}])/iu.test(detail)) continue;
    const url = permanentNotebookUrl(card.url);
    if (url && used.has(url)) continue;
    if (!url && !/^body\s*>\s*[a-z][\w-]*:nth-child\(\d+\)/i.test(String(card.selector || ""))) continue;
    const key = url || card.selector;
    matches.set(key, url || { selector: card.selector });
  }
  return matches.size === 1 ? [...matches.values()][0] : null;
}

async function scanNotebookHomeCards(page) {
  // DOM-shape tolerant: the current Gemini Notebook grid may use clickable
  // DIVs rather than anchors, and title elements often have no aria-labelledby.
  // This only INSPECTS the page and collects small card-scoped text snapshots.
  return page.evaluate(() => {
    const result = [];
    const titles = new Set(["блокнот без названия", "без названия", "untitled notebook", "untitled"]);
    const text = (el) => String(el && (el.innerText || el.textContent) || "")
      .normalize("NFKC").replace(/\s+/g, " ").trim();
    const untitled = (el) => titles.has(text(el).toLocaleLowerCase("ru-RU"));
    const empty = (v) => /(?:^|[^\d])0\s*(?:источник(?:ов|а)?|sources?)(?![\p{L}])/iu.test(v);
    const cssPath = (el) => {
      const parts = [];
      for (let node = el; node && node !== document.body; node = node.parentElement) {
        if (!node.parentElement || !node.localName || parts.length > 22) return null;
        const position = Array.prototype.indexOf.call(node.parentElement.children, node) + 1;
        if (position <= 0) return null;
        parts.unshift(node.localName + ":nth-child(" + position + ")");
      }
      return parts.length ? "body > " + parts.join(" > ") : null;
    };
    function record(titleEl, sourceLink = null) {
      if (!titleEl || !untitled(titleEl)) return;
      let ancestor = titleEl;
      for (let depth = 0; ancestor && depth < 9; depth++, ancestor = ancestor.parentElement) {
        const detail = text(ancestor);
        if (detail.length > 500) break; // never mistake the whole dashboard for a card
        if (!empty(detail)) continue;
        const anchor = sourceLink || ancestor.closest?.('a[href*="/notebook/"]') ||
          ancestor.querySelector?.('a[href*="/notebook/"]');
        const selector = cssPath(titleEl);
        if (!selector && !anchor) break;
        result.push({
          title: text(titleEl), detail,
          url: anchor && anchor.href || null,
          selector,
        });
        break;
      }
    }
    // Retain compatibility with legacy link + aria-labelledby cards.
    for (const link of document.querySelectorAll('a[href*="/notebook/"]')) {
      const ids = (link.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean);
      const labelled = ids.map((id) => document.getElementById(id)).filter(Boolean);
      if (labelled.length) record(labelled[0], link);
      else if (untitled(link)) record(link, link);
    }
    // Current DOM can be a div/button with a plain title span, no URL in DOM.
    for (const el of document.querySelectorAll('span,div,h2,h3,h4,p,[role="heading"]')) {
      if (!untitled(el)) continue;
      if (Array.from(el.children || []).some(untitled)) continue; // innermost label
      record(el);
    }
    const seen = new Set();
    return result.filter((card) => {
      const key = card.selector || card.url;
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  });
}

async function recoverCreatedNotebookFromHome(config, page, publication, job, state) {
  stage = "RECOVER_CREATED_NOTEBOOK";
  if (!job.notebookCreateArmedAt || publication.date !== job.date) {
    throw new Error("Автовосстановление запрещено без checkpoint создания за сегодняшний выпуск.");
  }
  const armed = new Date(job.notebookCreateArmedAt);
  if (!Number.isFinite(armed.getTime())) {
    throw new Error("Время checkpoint создания повреждено; восстановление запрещено.");
  }
  const releaseDate = new Intl.DateTimeFormat("sv-SE", {
    year: "numeric", month: "2-digit", day: "2-digit",
    timeZone: config.timeZone || "Europe/Moscow",
  }).format(armed);
  if (releaseDate !== job.date) {
    throw new Error("Checkpoint создания блокнота относится к другой дате; восстановление запрещено.");
  }
  await page.goto(config.notebookUrl, {
    waitUntil: "domcontentloaded", timeout: config.uiTimeoutMs,
  });
  await waitNotebookHome(page, config);
  const used = Object.values(state.jobs || {})
    .filter((other) => other !== job && other && other.notebookUrl)
    .map((other) => other.notebookUrl);
  const usedIds = new Set(used.map(permanentNotebookUrl).filter(Boolean));
  const deadline = Date.now() + Math.min(Math.max(config.uiTimeoutMs, 12000), 30000);
  let lastCount = 0;
  let lastEligibleCount = 0;
  let searched = false;
  do {
    // Search is a safe, local UI filter and helps with virtualized/long grids.
    // It does NOT create notebooks or submit sources.
    if (!searched) {
      searched = true;
      const box = page.locator(
        'input[placeholder*="Поиск блокнотов" i], input[aria-label*="Поиск блокнотов" i], ' +
        'input[placeholder*="Search notebooks" i], input[aria-label*="Search notebooks" i]'
      ).first();
      if (await box.isVisible().catch(() => false)) {
        await box.fill("Блокнот без названия");
        log(config, "Для восстановления применён поиск блокнотов по точному названию.");
        await page.waitForTimeout(1500);
      }
    }
    const cards = await scanNotebookHomeCards(page);
    lastCount = cards.length;
    // Distinguish an empty recovery search from an ambiguous one.  It is
    // never safe to create another notebook when multiple same-day empty
    // candidates could already be the notebook from the first click.
    const eligible = cards.filter((card) =>
      Boolean(chooseUnambiguousNewNotebook([card], publication.date, used))
    );
    lastEligibleCount = eligible.length;
    if (lastEligibleCount > 1) {
      throw new Error("Обнаружено несколько подходящих пустых блокнотов за " +
        publication.date + "; автоматический повтор создания запрещён.");
    }
    const found = chooseUnambiguousNewNotebook(cards, publication.date, used);
    if (found) {
      let pinned = typeof found === "string" ? found : null;
      if (!pinned) {
        // A unique card with the verified date+zero-sources has no href.
        // Clicking its exact DOM title is navigation only, not notebook creation.
        log(config, "Найдена единственная подходящая карточка без href; открываю её для подтверждения UUID.");
        await page.locator(found.selector).click({timeout: Math.min(config.uiTimeoutMs, 8000)});
        const navigationDeadline = Date.now() + Math.min(config.uiTimeoutMs, 15000);
        while (Date.now() < navigationDeadline && !pinned) {
          pinned = permanentNotebookUrl(page.url());
          if (!pinned) await page.waitForTimeout(300);
        }
        if (!pinned) throw new Error("Карточка открыта, но постоянный UUID не подтверждён; state не изменён.");
        if (usedIds.has(pinned)) throw new Error("Этот UUID уже закреплён за другим выпуском; state не изменён.");
      }
      job.notebookUrl = pinned;
      job.notebookRecoveredFromHomeAt = new Date().toISOString();
      job.updatedAt = new Date().toISOString();
      saveState(config, state); // UUID durable BEFORE loading source UI
      log(config, "Найден единственный пустой блокнот за сегодня, UUID сохранён: " + pinned);
      return pinned;
    }
    await page.waitForTimeout(800);
  } while (Date.now() < deadline);
  // No eligible notebook was found after the bounded search.  The caller
  // may perform ONE explicitly checkpointed retry of remote creation.
  const notFound = new Error("Не найден подходящий пустой блокнот за " +
    publication.date + " (распознано карточек: " + lastCount +
    "; подходящих: " + lastEligibleCount + ").");
  notFound.code = "NOTEBOOK_RECOVERY_NO_CANDIDATE";
  throw notFound;
}

async function waitForNewNotebookIdentity(page, timeout, persistIdentity = async () => {}) {
  const deadline = Date.now() + Math.min(timeout, 45000);
  let lastSeen = String(page.url() || "");
  while (Date.now() < deadline) {
    const permanent = permanentNotebookUrl(page.url());
    if (permanent) {
      // Capture UUID immediately. The shell may load slowly or time out.
      await persistIdentity(permanent);
      return permanent;
    }
    lastSeen = String(page.url() || "");
    await page.waitForTimeout(250);
  }
  throw new Error("Создание блокнота запрошено, но постоянный UUID пока не появился. " +
    "Последний URL: " + lastSeen + ". Повторный create-click запрещён.");
}

async function createNotebookAndAddSource(config, context, publication, job, state) {
  stage = "CREATE_NOTEBOOK";
  let pinned = job.notebookUrl ? permanentNotebookUrl(job.notebookUrl) : null;
  if (job.notebookUrl && !pinned) {
    throw new Error("В state.json сохранён временный/неподтверждённый URL блокнота: " +
      job.notebookUrl + ". Повторное создание запрещено.");
  }
  activePage = await getRobotPage(config, context);

  if (!pinned && job.notebookCreateArmedAt) {
    // First try to reuse the remotely created notebook. If NONE exists, the
    // operator approved exactly one controlled retry for this daily job.
    try {
      pinned = await recoverCreatedNotebookFromHome(config, activePage, publication, job, state);
    } catch (error) {
      if (error.code !== "NOTEBOOK_RECOVERY_NO_CANDIDATE" ||
          job.notebookCreateRetryArmedAt) {
        throw error; // ambiguous/invalid or already retried: never create again
      }
      log(config, "Подходящий блокнот за сегодня не найден. " +
        "Разрешена одна дополнительная попытка создания с checkpoint в state.json.");
    }
  }

  if (pinned) {
    await activePage.goto(pinned, {waitUntil: "domcontentloaded", timeout: config.uiTimeoutMs});
    await confirmNotebookPage(activePage, config, pinned);
    if (permanentNotebookUrl(activePage.url()) !== pinned) {
      throw new Error("Сохранённый блокнот открылся с другим UUID; создание и импорт запрещены.");
    }
    log(config, "Продолжаю сегодняшний блокнот без повторного создания: " + pinned);
  } else {
    await activePage.goto(config.notebookUrl, {
      waitUntil: "domcontentloaded", timeout: config.uiTimeoutMs,
    });
    await waitNotebookHome(activePage, config);
    if (job.notebookCreateArmedAt) {
      // Never overwrite the initial timestamp or perform a third click.  A
      // crash after this save is uncertain remote state, not permission to
      // retry again on the next scheduled cycle.
      if (job.notebookCreateRetryArmedAt) {
        throw new Error("Повторная попытка создания уже отправлялась; " +
          "создавать третий блокнот запрещено.");
      }
      job.notebookCreateRetryArmedAt = new Date().toISOString();
      log(config, "Восстановление: записан checkpoint единственного повторного создания.");
    } else {
      job.notebookCreateArmedAt = new Date().toISOString();
    }
    job.updatedAt = new Date().toISOString();
    saveState(config, state); // creation intent before remote click
    await clickAnyVisible(
      notebookCreateLocators(activePage),
      config.uiTimeoutMs,
      'кнопка "Новый блокнот" (или legacy "Создать")'
    );
    log(config, 'Нажата кнопка создания блокнота: "Новый блокнот"/legacy "Создать".');
    try {
      pinned = await waitForNewNotebookIdentity(
        activePage, config.uiTimeoutMs, async (url) => {
          job.notebookUrl = url;
          job.updatedAt = new Date().toISOString();
          saveState(config, state);
        }
      );
    } catch (error) {
      if (!String(error.message || "").startsWith("Создание блокнота запрошено, но постоянный UUID")) {
        throw error;
      }
      log(config, "UUID не появился после create-click: " + error.message +
        " Проверяю карточки без нового создания.");
      pinned = await recoverCreatedNotebookFromHome(
        config, activePage, publication, job, state
      );
    }
    // The UUID is durable before waiting for the possibly slow shell.
    if (permanentNotebookUrl(activePage.url()) !== pinned) {
      await activePage.goto(pinned, {
        waitUntil: "domcontentloaded", timeout: config.uiTimeoutMs,
      });
    }
    await confirmNotebookPage(activePage, config, pinned);
    if (permanentNotebookUrl(activePage.url()) !== pinned) {
      throw new Error("После загрузки Gemini Notebook UUID изменился; источник не отправляю.");
    }
    log(config, "Постоянный UUID подтверждён до открытия источников: " + pinned);
  }

  if (!job.sourceSubmitArmedAt) {
    stage = "OPEN_ADD_SOURCES";
    const verifiedSourceBox = await sourceUi.openWebsiteSourceInput(activePage, config.uiTimeoutMs, {
      log: (message) => log(config, message),
      describeVisibleButtons,
    });

    stage = "ADD_SOURCE_URL";
    const sourceBox = await fillWebsiteSourceUrl(
      activePage, publication.url, config.uiTimeoutMs, verifiedSourceBox
    );
    log(config, `URL источника введён и подтверждён в поле: ${publication.url}`);

    // The submit may reach Gemini Notebook even if the click times out.
    // Do not submit twice across scheduled runs until import is verified.
    job.sourceSubmitArmedAt = new Date().toISOString();
    job.updatedAt = new Date().toISOString();
    saveState(config, state);
    await submitWebsiteSourceUrl(activePage, sourceBox, config.uiTimeoutMs);
    log(config, "Команда добавления источника отправлена.");
  } else {
    log(config, "Источник уже отправлялся ранее. Проверяю импорт read-only без повторного добавления URL.");
  }

  // The input may close but backend processing is asynchronous. Preserve the
  // same notebook identity, and retry ONLY read-only readiness if interrupted.
  job.status = "CREATING_VIDEO";
  job.updatedAt = new Date().toISOString();
  saveState(config, state);

  stage = "WAIT_SOURCE_READY";
  await waitForSourceImportReady(config, activePage, publication);
  await renameCurrentNotebook(config, activePage, publication, job, state);

  job.notebookUrl = activePage.url();
  job.status = "CREATING_VIDEO";
  job.lastError = null;
  job.lastErrorAt = null;
  job.updatedAt = new Date().toISOString();
  saveState(config, state);
  log(config, `Источник добавлен. Блокнот: ${job.notebookTitleHint}; ${job.notebookUrl}`);
}

async function fillPromptField(dialog, prompt, timeout) {
  const candidates = [
    dialog.locator("textarea:visible"),
    dialog.getByRole("textbox"),
    dialog.locator('[contenteditable="true"]:visible'),
    dialog.locator("input:visible"),
  ];

  const field = await waitForAnyVisible(
    candidates,
    timeout,
    'поле "На чем должны сделать акцент ИИ-ведущие?"'
  );
  await field.last().fill(prompt);
}

async function waitForVideoSettingsSurface(page, timeout) {
  const deadline = Date.now() + timeout;

  while (Date.now() < deadline) {
    const dialogs = page.getByRole("dialog");
    const dialogCount = await dialogs.count().catch(() => 0);

    for (let index = 0; index < dialogCount; index += 1) {
      const candidate = dialogs.nth(index);

      if (await candidate.isVisible().catch(() => false)) {
        const text = String(
          await candidate.innerText().catch(() => "")
        ).replace(/\s+/g, " ");

        if (
          /(?:видео|Обучающее видео|На чем должны сделать акцент)/i.test(text)
        ) {
          return candidate;
        }
      }
    }

    const strongMarkers = [
      page.getByText(/Настройк[аи].*(?:видеообзор|видеопересказ)/i),
      page.getByText(/На чем должны сделать акцент ИИ-ведущие/i),
      page.getByText(new RegExp(`^${escapeRegExp("Обучающее видео")}$`, "i")),
    ];

    for (const marker of strongMarkers) {
      if (
        (await marker.count().catch(() => 0)) > 0 &&
        (await marker.first().isVisible().catch(() => false))
      ) {
        // В некоторых версиях NotebookLM настройки открываются не как ARIA-dialog,
        // а как боковая панель. Page подходит как область поиска для дальнейших шагов.
        return page;
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  return null;
}

async function openVideoSettings(config, page) {
  const videoNamePattern =
    /^(?:Видеопересказ|Видеообзор|Видеосводка)$/i;

  const label = await waitForAnyVisible(
    [
      page.getByText(videoNamePattern),
      page.getByRole("button", {
        name: /(?:Видеопересказ|Видеообзор|Видеосводка)/i,
      }),
      page.locator(
        'button:visible:has-text("Видеопересказ"), ' +
          'button:visible:has-text("Видеообзор"), ' +
          '[role="button"]:visible:has-text("Видеопересказ"), ' +
          '[role="button"]:visible:has-text("Видеообзор")'
      ),
    ],
    config.uiTimeoutMs,
    'карточка "Видеопересказ"'
  );

  const cardWithButton = label.locator(
    "xpath=ancestor::*[.//button][1]"
  );

  const clickTargets = [
    page.getByRole("button", {
      name: /(?:Видеопересказ|Видеообзор|Видеосводка)/i,
    }),
    page.locator(
      'button:visible:has-text("Видеопересказ"), ' +
        'button:visible:has-text("Видеообзор"), ' +
        '[role="button"]:visible:has-text("Видеопересказ"), ' +
        '[role="button"]:visible:has-text("Видеообзор")'
    ),
    label.locator("xpath=ancestor::button[1]"),
    label.locator('xpath=ancestor::*[@role="button"][1]'),
    cardWithButton.locator("button:visible").last(),
    label,
  ];

  log(config, "Открываю настройки видеопересказа.");

  for (const target of clickTargets) {
    const count = await target.count().catch(() => 0);

    for (let index = 0; index < count; index += 1) {
      const candidate = target.nth(index);

      if (
        !(await candidate.isVisible().catch(() => false)) ||
        !(await candidate.isEnabled().catch(() => true))
      ) {
        continue;
      }

      await candidate.click({ force: true }).catch(() => {});

      const surface = await waitForVideoSettingsSurface(page, 4000);

      if (surface) {
        log(config, "Настройки видеопересказа открыты.");
        return surface;
      }
    }
  }

  const visibleButtons = await describeVisibleButtons(page);

  throw new Error(
    `Карточка видеопересказа найдена, но окно настроек не открылось. ` +
      `Видимые кнопки: ${JSON.stringify(visibleButtons)}`
  );
}

async function startVideoGeneration(config, page, publication, job, state) {
  stage = "OPEN_VIDEO_SETTINGS";

  const dialog = await openVideoSettings(config, page);

  stage = "CONFIGURE_VIDEO";

  // Явно выбираем нужный тип, даже если он уже отмечен.
  await clickAnyVisible(
    [
      dialog.getByText(new RegExp(`^${config.videoType}$`, "i")),
      page.getByText(new RegExp(`^${config.videoType}$`, "i")),
    ],
    config.uiTimeoutMs,
    `тип видео "${config.videoType}"`
  );

  // Язык и стиль в текущем интерфейсе уже выбраны по умолчанию.
  // Проверяем их наличие, чтобы не создать видео с неожиданными параметрами.
  await waitForAnyVisible(
    [
      dialog.getByText(new RegExp(`^${config.videoLanguage}$`, "i")),
      page.getByText(new RegExp(`^${config.videoLanguage}$`, "i")),
    ],
    config.uiTimeoutMs,
    `язык "${config.videoLanguage}"`
  );

  await waitForAnyVisible(
    [
      dialog.getByText(new RegExp(`^${config.videoStyle}$`, "i")),
      page.getByText(new RegExp(`^${config.videoStyle}$`, "i")),
    ],
    config.uiTimeoutMs,
    `визуальный стиль "${config.videoStyle}"`
  );

  await fillPromptField(dialog, config.videoPrompt, config.uiTimeoutMs);

  stage = "START_VIDEO_GENERATION";
  await clickAnyVisible(
    [
      dialog.getByRole("button", { name: VIDEO_GENERATE_BUTTON_PATTERN }),
      page.getByRole("button", { name: VIDEO_GENERATE_BUTTON_PATTERN }),
      page.getByText(VIDEO_GENERATE_BUTTON_PATTERN),
    ],
    config.uiTimeoutMs,
    'кнопка "Сгенерировать" / "Сгенерировать сейчас"'
  );

  await waitForAnyVisible(
    [
      page.getByText(/Генерация .*видеообзора/i),
      page.getByText(/Это может занять некоторое время/i),
    ],
    config.uiTimeoutMs,
    "индикатор генерации видео"
  );

  job.status = "GENERATING";
  job.generationStartedAt = new Date().toISOString();
  job.updatedAt = new Date().toISOString();
  saveState(config, state);
  writeDescription(config, publication);

  log(config, `Генерация видеопересказа запущена: ${job.notebookUrl}`);
}


function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function waitNotebookOpened(page, config) {
  return waitForAnyVisible(
    [
      page.getByText(/^Студия$/i),
      page.getByText(/^Видеопересказ$/i),
      page.getByText(/\d+\s+источник/i),
      page.getByText(/^Источники$/i),
    ],
    config.uiTimeoutMs,
    "открытый блокнот NotebookLM"
  );
}

async function confirmNotebookPage(page, config, expectedUrl = null) {
  const deadline = Date.now() + Math.min(config.uiTimeoutMs, 45_000);

  while (Date.now() < deadline) {
    const notFound = page.getByText(/Блокнот не найден/i);

    if (
      (await notFound.count().catch(() => 0)) > 0 &&
      (await notFound.first().isVisible().catch(() => false))
    ) {
      throw new Error(
        `NotebookLM показал сообщение «Блокнот не найден»` +
        (expectedUrl ? ` для URL ${expectedUrl}` : "")
      );
    }

    const currentUrl = page.url();
    const hasNotebookPath = /\/notebook\/[^/?#]+/i.test(currentUrl);

    const shellMarkers = [
      page.getByText(/^Студия$/i),
      page.getByText(/^Источники$/i),
      page.getByText(/^Видеопересказ$/i),
      page.getByText(/\d+\s+источник/i),
    ];

    let shellVisible = false;

    for (const locator of shellMarkers) {
      if (
        (await locator.count().catch(() => 0)) > 0 &&
        (await locator.first().isVisible().catch(() => false))
      ) {
        shellVisible = true;
        break;
      }
    }

    if (hasNotebookPath && shellVisible) {
      // NotebookLM иногда сначала рисует оболочку блокнота, а затем
      // перенаправляет на главную с уведомлением «Блокнот не найден».
      // Поэтому даём интерфейсу закончить этот маленький спектакль.
      await page.waitForTimeout(2500);

      const stillNotFound = page.getByText(/Блокнот не найден/i);
      const stableUrl = page.url();

      if (
        (await stillNotFound.count().catch(() => 0)) === 0 ||
        !(await stillNotFound.first().isVisible().catch(() => false))
      ) {
        if (/\/notebook\/[^/?#]+/i.test(stableUrl)) {
          return;
        }
      }
    }

    await page.waitForTimeout(500);
  }

  throw new Error(
    `Не удалось подтвердить открытие страницы блокнота. Текущий URL: ${page.url()}`
  );
}

async function openNotebookFromHome(
  config,
  page,
  publication,
  job,
  state,
  directOpenError = null
) {
  stage = "FIND_NOTEBOOK_CARD";

  await page.goto(config.notebookUrl, {
    waitUntil: "domcontentloaded",
    timeout: config.uiTimeoutMs,
  });

  await waitNotebookHome(page, config);

  const titleHints = [
    job.notebookTitleHint,
    job.publicationTitle,
    publication?.title,
  ].filter(Boolean);

  let cardTitle = null;
  let matchedHint = null;
  const cardWaitMs = Math.min(config.uiTimeoutMs, 30_000);
  const cardDeadline = Date.now() + cardWaitMs;
  let lastCardDiagnostics = [];

  // NotebookLM может сначала показать оболочку главной, а карточки дорисовать
  // позже. Кроме того, в DOM иногда одновременно живут скрытая и видимая
  // копии одного заголовка. Поэтому не доверяем .first(): ограниченно ждём
  // карточки и перебираем все совпадения, выбирая реально видимое.
  while (!cardTitle && Date.now() < cardDeadline) {
    const diagnostics = [];

    for (const hint of titleHints) {
      const normalizedHint = String(hint).trim();
      if (!normalizedHint) continue;

      const locator = page.getByText(
        new RegExp(escapeRegExp(normalizedHint), "i")
      );
      const count = await locator.count().catch(() => 0);
      let visibleCount = 0;

      for (let index = 0; index < count; index += 1) {
        const candidate = locator.nth(index);
        if (await candidate.isVisible().catch(() => false)) {
          visibleCount += 1;
          cardTitle = candidate;
          matchedHint = normalizedHint;
          break;
        }
      }

      diagnostics.push({ hint: normalizedHint, count, visibleCount });
      if (cardTitle) break;
    }

    if (!cardTitle && job.notebookTitleHint) {
      const words = String(job.notebookTitleHint)
        .split(/\s+/)
        .map((word) => word.replace(/[^\p{L}\p{N}]+/gu, ""))
        .filter((word) => word.length >= 5)
        .slice(0, 3);

      if (words.length) {
        const loosePattern = words.map(escapeRegExp).join(".*");
        const locator = page.getByText(new RegExp(loosePattern, "i"));
        const count = await locator.count().catch(() => 0);
        let visibleCount = 0;

        for (let index = 0; index < count; index += 1) {
          const candidate = locator.nth(index);
          if (await candidate.isVisible().catch(() => false)) {
            visibleCount += 1;
            cardTitle = candidate;
            matchedHint = words.join(" … ");
            break;
          }
        }

        diagnostics.push({
          hint: `loose:${words.join(" … ")}`,
          count,
          visibleCount,
        });
      }
    }

    lastCardDiagnostics = diagnostics;

    if (!cardTitle) {
      await page.waitForTimeout(500);
    }
  }

  if (!cardTitle) {
    const reason = [
      "Не удалось найти карточку существующего блокнота на главной странице.",
      `Подсказки заголовка: ${titleHints.join(" | ") || "не заданы"}.`,
      `Ожидание карточки: до ${cardWaitMs} мс; последнее состояние DOM: ${JSON.stringify(lastCardDiagnostics)}.`,
      directOpenError ? `Ошибка прямого URL: ${directOpenError.message}` : "",
    ]
      .filter(Boolean)
      .join(" ");

    throw new Error(reason);
  }

  log(config, `Найдена карточка блокнота по подсказке: ${matchedHint}`);

  await cardTitle.scrollIntoViewIfNeeded();

  // В текущем интерфейсе текст заголовка лежит под прозрачной ссылкой,
  // поэтому обычный click() по тексту блокируется самой ссылкой.
  const titleId = await cardTitle.getAttribute("id");
  let cardLink = null;

  if (titleId) {
    cardLink = page
      .locator(`a[role="link"][aria-labelledby~="${titleId}"]`)
      .first();
  }

  if (
    !cardLink ||
    (await cardLink.count().catch(() => 0)) === 0
  ) {
    cardLink = cardTitle.locator(
      'xpath=ancestor-or-self::*[.//a[@role="link"]][1]//a[@role="link"]'
    ).first();
  }

  const href = await cardLink.getAttribute("href").catch(() => null);

  if (!href) {
    throw new Error(
      `У карточки "${matchedHint}" не найден href основной ссылки.`
    );
  }

  const targetUrl = new URL(href, page.url()).href;

  log(config, `Переход по ссылке карточки: ${targetUrl}`);

  await page.goto(targetUrl, {
    waitUntil: "domcontentloaded",
    timeout: config.uiTimeoutMs,
  });

  await confirmNotebookPage(page, config);

  job.notebookUrl = page.url();
  job.updatedAt = new Date().toISOString();
  saveState(config, state);

  log(
    config,
    `Блокнот открыт по карточке. Канонический URL сохранён: ${job.notebookUrl}`
  );

  return page;
}

async function openNotebookWithFallback(
  config,
  context,
  publication,
  job,
  state
) {
  stage = "OPEN_NOTEBOOK";
  const page = await getRobotPage(config, context);
  activePage = page;

  let directOpenError = null;

  // После создания production job хранит канонический URL с UUID блокнота.
  // Это более стабильная идентичность, чем повторный поиск карточки на home UI.
  // Старый card-first путь был нужен для ручного тестового задания с неверно
  // переписанным URL; теперь карточка остаётся только recovery fallback.
  if (job.notebookUrl) {
    try {
      log(config, `Открываю блокнот по сохранённому URL: ${job.notebookUrl}`);

      await page.goto(job.notebookUrl, {
        waitUntil: "domcontentloaded",
        timeout: config.uiTimeoutMs,
      });

      await confirmNotebookPage(
        page,
        config,
        job.notebookUrl
      );

      job.notebookUrl = page.url();
      job.updatedAt = new Date().toISOString();
      saveState(config, state);

      log(config, `Блокнот открыт по сохранённому URL: ${job.notebookUrl}`);
      return page;
    } catch (error) {
      directOpenError = error;

      log(
        config,
        `Прямое открытие блокнота не удалось: ${error.message}. Ищу карточку на главной странице.`
      );
    }
  } else if (job.notebookTitleHint) {
    log(
      config,
      "Сохранённый URL блокнота отсутствует. Ищу карточку на главной странице по notebookTitleHint."
    );
  }

  return openNotebookFromHome(
    config,
    page,
    publication,
    job,
    state,
    directOpenError
  );
}

async function continueCreatingVideo(config, context, publication, job, state) {
  stage = "CONTINUE_VIDEO_CREATION";
  activePage = await openNotebookWithFallback(
    config,
    context,
    publication,
    job,
    state
  );

  await waitForSourceImportReady(
    config,
    activePage,
    publication
  );

  // CREATING_VIDEO теперь также означает незавершённый импорт. После resume
  // заголовок может оставаться «Блокнот без названия». Переименование
  // идемпотентно, в том числе для прежних уже переименованных jobs.
  await renameCurrentNotebook(config, activePage, publication, job, state);

  await startVideoGeneration(
    config,
    activePage,
    publication,
    job,
    state
  );
}

function videoReadyLocators(page, kind = "video") {
  const locators = [page.getByText(/Поясняющее видео/i), page.getByText(/\d+:\d+\s*·\s*.*видео/i)];
  if (kind === "reel") locators.push(page.getByText(/\d+:\d+\s*·\s*.*обзор/i), page.getByText(/^Короткий видеообзор$/i));
  return locators;
}

async function waitVideoStatus(page, config, kind = "video") {
  const marker = await waitForAnyVisible(
    [page.getByText(/Генерация .*видеообзора/i), ...videoReadyLocators(page, kind)],
    config.uiTimeoutMs,
    "статус генерации или готовый видеопересказ"
  );
  const text = (await marker.innerText().catch(() => "")).trim();
  return /Генерация .*видеообзора/i.test(text) ? "GENERATING" : "READY";
}

async function findVideoArtifactContainer(page, config, kind = "video") {
  const marker = await waitForAnyVisible(
    videoReadyLocators(page, kind),
    config.uiTimeoutMs,
    "готовый видеопересказ"
  );

  let container = marker;
  for (let level = 0; level < 8; level += 1) {
    const buttons = container.getByRole("button");
    const count = await buttons.count().catch(() => 0);
    if (count >= 2) {
      return container;
    }
    container = container.locator("xpath=..");
  }

  throw new Error("Не удалось определить контейнер готового видеопересказа.");
}

// A downloaded original is never published until the local five-second footer
// has been rendered and verified. The durable DOWNLOADED checkpoint allows
// retrying the offline operation without opening NotebookLM or downloading again.
async function finalizeDownloadedVideo(config, publication, job, state) {
  if (job.status !== "DOWNLOADED" || !job.downloadedSourceFile) {
    throw new Error("Нет подтверждённого исходного MP4 для локального этапа.");
  }
  const finalPath = job.downloadedTargetFile;
  if (!finalPath || path.dirname(path.resolve(finalPath)) !== path.resolve(config.downloadDir)) {
    throw new Error("Некорректный путь итогового файла в DOWNLOADED checkpoint.");
  }
  if (await fileSha256(job.downloadedSourceFile) !== job.downloadedSourceSha256) {
    throw new Error("Контрольная сумма исходного MP4 изменилась с момента скачивания.");
  }
  const planned = job.videoFooter && job.videoFooter.status === "PENDING";
  if (planned) {
    const footerPath = path.join(config.downloadDir, videoFooter.FOOTER_FILENAME);
    if (await fileSha256(footerPath) !== job.videoFooter.footerSha256) {
      throw new Error("PNG заставки изменился после скачивания; обработка остановлена.");
    }
    const processed = await videoFooter.appendFooter({
      sourcePath: job.downloadedSourceFile,
      footerPath,
      outputPath: finalPath,
      rootDir: ROOT,
    });
    job.videoFooter = {
      status: "COMPLETE",
      durationSeconds: processed.durationSeconds,
      footerFilename: videoFooter.FOOTER_FILENAME,
      footerSha256: processed.footerSha256,
      originalDuration: processed.originalDuration,
      finalDuration: processed.finalDuration,
      completedAt: new Date().toISOString(),
    };
    log(config, `Заставка ${videoFooter.FOOTER_SECONDS} сек. добавлена: ${finalPath}`);
  } else if (job.videoFooter && job.videoFooter.status === "SKIPPED_ABSENT") {
    if (path.resolve(job.downloadedSourceFile) !== path.resolve(finalPath)) {
      throw new Error("Неожиданный путь исходного MP4 без заставки.");
    }
    log(config, "Заставка отсутствовала при скачивании; локальная обработка пропущена.");
  } else {
    throw new Error("Отсутствует однозначный checkpoint videoFooter для DOWNLOADED.");
  }

  const downloadedStats = fs.statSync(finalPath);
  const downloadedHash = await fileSha256(finalPath);
  job.status = "DONE";
  job.downloadedFile = finalPath;
  job.downloadedFilename = path.basename(finalPath);
  job.downloadedSizeBytes = downloadedStats.size;
  job.downloadedSha256 = downloadedHash;
  job.updatedAt = new Date().toISOString();
  saveState(config, state);
  writeDescription(config, publication);
  await ensureSuccessRegistryEntry(config, publication, job, state);
  await ensureFtpDelivery(config, publication, job, state);
  log(config, `Видео готово для дальнейшей доставки: ${finalPath}`);
}

async function requestVideoDownload(page, config, artifactContainer) {
  stage = "OPEN_VIDEO_MENU";
  const namedMenuButton = artifactContainer.getByRole("button", {
    name: /ещё|дополнитель|меню|действ/i,
  });

  if (
    (await namedMenuButton.count()) > 0 &&
    (await namedMenuButton.last().isVisible())
  ) {
    await namedMenuButton.last().click();
  } else {
    const buttons = artifactContainer.getByRole("button");
    const count = await buttons.count();
    if (count < 2) {
      throw new Error("Не найдена кнопка меню готового видео.");
    }
    await buttons.last().click();
  }

  const downloadMenuItem = await waitForAnyVisible(
    [
      page.getByRole("menuitem", { name: /^Скачать$/i }),
      page.getByText(/^Скачать$/i),
    ],
    config.uiTimeoutMs,
    'пункт меню "Скачать"'
  );

  stage = "DOWNLOAD_VIDEO";
  const downloadPromise = page.waitForEvent("download", {
    timeout: config.downloadTimeoutMs,
  });

  // Яндекс.Браузер может сам восстановить GUI-окно при показе панели
  // загрузок. Это не действие Playwright и не вызов bringToFront().
  // Удерживаем окно свёрнутым во время запуска скачивания, а после
  // получения файла ещё раз подтверждаем свёрнутое состояние.
  const downloadMinimizeGuard =
    process.platform === "win32" && config.minimizeBrowserWindow !== false
      ? minimizeRobotBrowserWindows(config, 8_000, true)
      : Promise.resolve({ ok: false, skipped: true });

  await downloadMenuItem.click();
  const download = await downloadPromise;

  return { download, downloadMinimizeGuard };
}

async function checkAndDownload(config, context, publication, job, state) {
  stage = "CHECK_VIDEO_STATUS";
  activePage = await openNotebookWithFallback(
    config,
    context,
    publication,
    job,
    state
  );

  const videoStatus = await waitVideoStatus(activePage, config);

  if (videoStatus === "GENERATING") {
    job.lastCheckedAt = new Date().toISOString();
    job.updatedAt = new Date().toISOString();
    saveState(config, state);
    log(config, `Видео ещё генерируется: ${job.notebookUrl}`);
    return "GENERATING";
  }

  const artifactContainer = await findVideoArtifactContainer(
    activePage,
    config
  );

  const { download, downloadMinimizeGuard } = await requestVideoDownload(activePage, config, artifactContainer);

  const suggested = download.suggestedFilename();
  const extension = path.extname(suggested) || ".mp4";
  const finalPath = path.join(
    config.downloadDir,
    `ИИ-Сводка ${publication.date}${extension}`
  );

  // Only new downloads opt in, by presence of downloads/_footer-vid.png.
  // Older DONE jobs are intentionally never retroactively changed.
  const footerPath = path.join(config.downloadDir, videoFooter.FOOTER_FILENAME);
  const needsFooter = fs.existsSync(footerPath);
  if (needsFooter && extension.toLowerCase() !== ".mp4") {
    throw new Error("Локальная заставка поддерживает только загруженный MP4.");
  }
  const downloadPath = needsFooter
    ? path.join(config.downloadDir, `ИИ-Сводка ${publication.date}-original.mp4`)
    : finalPath;
  if (fs.existsSync(downloadPath)) {
    throw new Error(`Файл скачивания уже существует; перезапись запрещена: ${downloadPath}`);
  }
  await download.saveAs(downloadPath);

  const guardResult = await downloadMinimizeGuard;
  const finalDownloadMinimizeResult =
    process.platform === "win32" && config.minimizeBrowserWindow !== false
      ? await minimizeRobotBrowserWindows(config, 5_000)
      : { ok: false, skipped: true };

  if (guardResult.ok || finalDownloadMinimizeResult.ok) {
    log(
      config,
      "Окно Яндекс.Браузера удержано свёрнутым во время скачивания видео."
    );
  } else if (!guardResult.skipped && !finalDownloadMinimizeResult.skipped) {
    log(
      config,
      `Не удалось подтвердить сворачивание окна во время скачивания: ${
        finalDownloadMinimizeResult.error ||
        guardResult.error ||
        "неизвестная ошибка"
      }. Скачивание при этом завершено.`
    );
  }

  // Persist the successful download before FFmpeg. Failure here blocks
  // FTP/Dzen/VK and resumes locally, without NotebookLM re-download.
  job.status = "DOWNLOADED";
  job.downloadedSourceFile = downloadPath;
  job.downloadedTargetFile = finalPath;
  job.downloadedSourceSha256 = await fileSha256(downloadPath);
  job.downloadedOriginalFilename = suggested;
  job.downloadedAt = new Date().toISOString();
  job.videoFooter = {
    status: needsFooter ? "PENDING" : "SKIPPED_ABSENT",
    plannedAt: new Date().toISOString(),
    footerSha256: needsFooter ? await fileSha256(footerPath) : null,
  };
  job.updatedAt = new Date().toISOString();
  saveState(config, state);
  await finalizeDownloadedVideo(config, publication, job, state);
  return "DONE";
}

async function run() {
  const config = loadJson(CONFIG_PATH);
  if (!config) {
    throw new Error(`Не найден config.json: ${CONFIG_PATH}`);
  }

  applyConfigDefaultsAndValidate(config);
  ensureDirectories(config);

  if (!acquireLock(config)) {
    console.log("Другой экземпляр worker.js уже работает. Выход.");
    return;
  }

  const logMaintenance = performLogMaintenance(config);
  log(config, "Запуск worker.js");
  const historyResult = history.compactJsonHistory(config);
  if (historyResult.enabled && (historyResult.archivedJobs || historyResult.archivedRecords)) {
    log(
      config,
      `JSON-history: архивировано jobs=${historyResult.archivedJobs}; registry=${historyResult.archivedRecords}; active window=${historyResult.activeDays} дн.`
    );
  }

  await ensureTransferAccessProtected(config);

  if (logMaintenance.enabled) {
    const rotatedCount = logMaintenance.rotated.length;
    const deletedSummary =
      `${logMaintenance.deletedFiles} файл(ов), ` +
      `${formatByteCount(logMaintenance.deletedBytes)}`;
    log(
      config,
      `Ротация журналов включена: архивировано=${rotatedCount}; ` +
        `перенесено из legacy logs=${logMaintenance.migratedLegacyLogFiles || 0}; ` +
        `удалено=${deletedSummary}; archive=${logMaintenance.archiveDir}; ` +
        `worker=${config.logRotation.workerRetentionDays} дн.; ` +
        `ошибки=${config.logRotation.errorRetentionDays} дн.; ` +
        `лимит=${config.logRotation.maxFileSizeMb} МБ.`
    );
  } else {
    log(config, "Ротация журналов отключена настройкой config.json.");
  }

  const publication = await fetchTodaysPublication(config);
  if (!publication) {
    log(config, "Сегодняшний выпуск в RSS отсутствует. Работа завершена.");
    return;
  }

  log(config, `Найден сегодняшний выпуск: ${publication.url}`);

  log(config, `Читаю состояние: ${config.stateFile}`);
  const state = loadState(config);
  state.jobs ||= {};

  let job = state.jobs[publication.url];
  log(
    config,
    `Статус задания: ${job?.status || "задание ещё не создано"}`
  );

  if (job?.status === "DOWNLOADED") {
    log(config, "Возобновляю обработку скачанного MP4 локально, без повторного обращения к NotebookLM.");
    await finalizeDownloadedVideo(config, publication, job, state);
    return;
  }

  if (job?.status === "DONE") {
    writeDescription(config, publication);

    await ensureSuccessRegistryEntry(
      config,
      publication,
      job,
      state
    );

    await ensureFtpDelivery(config, publication, job, state);

    log(
      config,
      `Выпуск уже обработан: ${job.downloadedFile || publication.url}`
    );
    return;
  }

  if (!job) {
    job = {
      date: publication.date,
      publicationUrl: publication.url,
      publicationTitle: publication.title,
      status: "NEW",
      notebookUrl: null,
      notebookTitleHint: makeNotebookTitle(config, publication),
      attempts: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      lastError: null,
    };
    state.jobs[publication.url] = job;
    saveState(config, state);
  }

  job.attempts = (job.attempts || 0) + 1;
  job.updatedAt = new Date().toISOString();
  saveState(config, state);

  const context = await launchRobotBrowser(config);
  await checkAllowedIp(config, context, publication);

  // Не закрываем единственную рабочую вкладку после ipify. Закрытие последней
  // вкладки заставляет Chromium создать новое окно при следующем newPage(),
  // и это окно восстанавливается поверх рабочего стола. Дальше та же вкладка
  // будет просто перенаправлена в NotebookLM.

  if (job.status === "NEW") {
    await createNotebookAndAddSource(
      config,
      context,
      publication,
      job,
      state
    );
    await startVideoGeneration(
      config,
      activePage,
      publication,
      job,
      state
    );
    return;
  }

  if (job.status === "CREATING_VIDEO") {
    await continueCreatingVideo(
      config,
      context,
      publication,
      job,
      state
    );
    return;
  }

  if (job.status === "GENERATING") {
    await checkAndDownload(
      config,
      context,
      publication,
      job,
      state
    );
    return;
  }

  throw new Error(`Неизвестный статус задания: ${job.status}`);
}

// Separate reels process may reuse browser/import primitives without running the long-video entrypoint.
module.exports = Object.freeze({ fetchTodaysPublication, launchRobotBrowser, closeRobotBrowser,
  checkAllowedIp, getRobotPage, waitNotebookHome, notebookCreateLocators, waitForNewNotebookIdentity,
  permanentNotebookUrl, confirmNotebookPage, waitForSourceImportReady, fillWebsiteSourceUrl,
  submitWebsiteSourceUrl, renameCurrentNotebook, openVideoSettings, describeVisibleButtons,
  makeNotebookTitle, waitForAnyVisible, waitVideoStatus, findVideoArtifactContainer, requestVideoDownload });

if (require.main === module) (async () => {
  let config = null;
  let publicationUrl = null;
  let notebookUrl = null;

  try {
    config = loadJson(CONFIG_PATH);
    await run();
  } catch (error) {
    if (config) {
      let state = null;
      let activeJob = null;
      let stateReadError = null;

      try {
        state = loadState(config);
        const activeJobs = Object.values(state.jobs || {});
        activeJob = activeJobs.find((job) =>
          ["NEW", "CREATING_VIDEO", "GENERATING"].includes(job.status)
        );
      } catch (secondaryError) {
        stateReadError = secondaryError;
      }

      publicationUrl = activeJob?.publicationUrl || null;
      notebookUrl = activeJob?.notebookUrl || null;

      if (activeJob && state) {
        activeJob.lastError = error.message;
        activeJob.lastErrorAt = new Date().toISOString();
        activeJob.updatedAt = new Date().toISOString();
        saveState(config, state);
      }

      if (error.code !== "IP_NOT_ALLOWED") {
        const combinedStack = stateReadError
          ? `${error.stack || error.message}\n\nДополнительная ошибка чтения state.json:\n${stateReadError.stack || stateReadError.message}`
          : error.stack;

        await appendError(config, error.message, {
          publicationUrl,
          notebookUrl,
          stack: combinedStack,
        });
      }
    }

    console.error("");
    console.error("ОШИБКА:");
    console.error(error.stack || error.message);
    process.exitCode = error.code === "IP_NOT_ALLOWED" ? 3 : 1;
  } finally {
    if (config) {
      await closeRobotBrowser(config);
      releaseLock(config);
      try {
        log(config, `Завершение worker.js с кодом ${process.exitCode || 0}`);
      } catch {}
    }
  }
})();

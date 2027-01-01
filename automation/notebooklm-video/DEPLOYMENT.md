# Развёртывание NotebookLM video worker

Эта инструкция предназначена для переноса локального video-worker на другую
Windows-машину или в новый рабочий каталог. Она не заменяет основной GitHub
production ИИ-Сводок и не требует изменения ночных GitHub Actions.

## VK: перенос локального токена из эксперимента

После установки проверенных VK исходников, **до** включения автопубликации,
из папки NotebookLMBot выполнить:

~~~powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\configure-vk-access.ps1
~~~

Скрипт читает VK_GROUP_ID и VK_GROUP_TOKEN из локального .env,
сохраняет ключ через DPAPI CurrentUser в vk-access.json, добавляет
vkPublish в общий config.json и делает backup конфигурации.
Отдельный новый браузерный профиль и отдельный Планировщик не нужны.
Параметр automaticEnabled останется false до отдельного разрешения.
Отдельный шаблон vk-publication-template.txt устанавливается в корень
рабочей папки без перезаписи существующего операторского файла.

После обновления `dzen-article-link.js` вместе с `dzen-article-video.js`,
`full-worker.js`, `vk-stage.mjs` и `vk-text.mjs` опубликовывать VK
разрешено только при `job.dzenPublishedArticle.status=VERIFIED` и URL
статьи `https://dzen.ru/a/...`. Это поле автоматически появляется после
read-only проверки published same-day статьи в Studio и публичной странице.
Его отсутствие не даёт fallback к `rybalka.one`; старые выпуски
автоматически не запускаются. Не запускать `setup-local.ps1` поверх
производственной папки вместо безопасного patch-инсталлятора.
Подробности и контракт восстановления: [VK_PUBLICATION.md](VK_PUBLICATION.md).

### Проверенные локальные VK-настройки и уборка после тестов

18.10.2026 оператор подтвердил успешную отдельную историю из **неизменённого**
`downloads/ИИ-Сводка YYYY-MM-DD.png`, привязанную к посту и статье Дзена.
После merge обновить `vk-stage.mjs` и остальные штатные VK-модули из
репозитория **перед** включением `vkPublish.automaticEnabled`; временные
`run-vk-*.cmd` из архивов экспериментов не являются производственным
способом запуска. Не перезапускать VK за уже завершённую дату.

Разовая очистка старых тестовых файлов выполняется только по точному списку
в отдельном безопасном скрипте с dry-run и сохранением резервной копии.
Запрещено удалять secrets/state/checkpoints, профили, скачанные MP4/PNG,
логи, файл описания Дзена или штатные runtime-модули.
Временный `.env` удаляется отдельно после DPAPI-проверки; не делать
массовый `Remove-Item vk-*`. См. `VK_PUBLICATION.md`.

## Безопасное обновление существующего `C:\\TRASH\\NotebookLMBot` после merge

В Gemini Notebook (с ноября 2026) источники добавляются через `+ Источники`
и точный URL import, не через поиск по Интернету. Пакет содержит **два**
неразделимых рабочих файла `worker.js` и `notebooklm-source-ui.js`.
Если первая попытка создания не сохранила UUID, после поиска уже созданного
блокнота допускается **один** дополнительный create-click за текущий день.
Перед ним обязательно сохраняется `notebookCreateRetryArmedAt` в `state.json`;
третий create-click запрещён, даже если браузер закрылся после второй попытки. Постоянный UUID сохраняется немедленно после появления,
не дожидаясь загрузки оболочки. Временный URL `/notebook/creating` не
сохраняется. Если в сегодняшнем `state.json` есть
`notebookCreateArmedAt`, но нет `notebookUrl`, новый worker автоматически
ищет **единственную** ещё не привязанную к другому job карточку
`Блокнот без названия` с точной сегодняшней датой и `0 источников`, включая
карточки-DIV без href/aria-labelledby. Если ссылка отсутствует, открывает
строго единственный подходящий блокнот, подтверждает UUID из адресной строки,
проверяет, что UUID не закреплён за другим выпуском, затем продолжает импорт
без повторного create-click. При необходимости применяет поиск блокнотов. При нескольких подходящих кандидатах останавливается без повторного
создания. При **нуле** кандидатов после ограниченного поиска и отсутствии
`notebookCreateRetryArmedAt` разрешено один раз создать новый блокнот; далее
восстановление остаётся только read-only в пределах этого дня. `state.json`
вручную очищать не нужно; старые пустые блокноты автоматически не удаляются.
При обновлении заменить только рабочий `worker.js`, сохранив существующие
`config.json`, `state.json`, защищённые секреты и браузерный профиль.


После успешного Video CI на `main` скачать ZIP-артефакт GitHub Actions
`NotebookLMBot-safe-update-<commit SHA>` из **Video CI**.
Артефакт содержит `NotebookLMBot-safe-update.zip`. Распаковать внутренний
ZIP **в отдельный временный каталог**, НЕ в рабочий корень комбайна.
Внутри находятся `manifest.json`, `payload/` и
`install-safe-update.ps1`. Содержимое `payload/` ограничено
штатными исходниками: `dzen-article-link.js`, `dzen-article-video.js`,
`dzen-publish-direct.js`, `dzen-duplicate-guard.js`, `dzen-browser-runner.js`,
`dzen-safe-notices.js`, `scheduled-worker.js`, `full-worker.js`,
`history-utils.js`,
`worker.js`, `notebooklm-source-ui.js`, `video-footer.js`, `vk-stage.mjs`,
`vk-text.mjs`, `setup-local.ps1`, `package.json`, `dzen-collections.js`,
`reels-state.js`, `reels-notebook.js`, `reels-dzen.js`, `reels-stage.js`.

Не менять Планировщик. Дождаться отсутствия работающего комбайна и
`full-worker.lock`/`scheduled-worker.lock`; не стирать lock вручную ради
установки. В PowerShell из временной папки выполнить сначала проверку,
затем отдельную явно разрешённую установку:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\install-safe-update.ps1 -TargetDir 'C:\\TRASH\\NotebookLMBot'
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\install-safe-update.ps1 -TargetDir 'C:\\TRASH\\NotebookLMBot' -Apply
```

Dry-run сверяет SHA-256 с разрешёнными предыдущими git-версиями
`44de0939`, `b6eebb2e`, `91259a0`, `23dac7b`, `42068f2` и новым merge SHA; чужие либо вручную
изменённые файлы приводят к остановке **до любых замен**. Все старые
версии нужных производственных файлов сохраняются за пределами корня
в соседней папке `NotebookLMBot-update-backups/`. После установки
повторно проверяются SHA-256 и выполняется откат при сбое копирования.
`config.json`, `state.json`, токены, `_bak`, скачанные MP4/PNG, истории,
журналы, исходные шаблоны VK и профиль не копируются и не удаляются.
Никакого `npm install` или повторной публикации установка не запускает.

Проверить только синтаксис без нового запуска публикаций:

```powershell
cd C:\\TRASH\\NotebookLMBot
node --check .\worker.js
node --check .\notebooklm-source-ui.js
node --check .\video-footer.js
node --check .\scheduled-worker.js
node --check .\dzen-safe-notices.js
node --check .\full-worker.js
node --check .\dzen-article-link.js
node --check .\dzen-article-video.js
node --check .\dzen-publish-direct.js
node --check .\vk-stage.mjs
node --check .\vk-text.mjs
```

После подтверждённой проверки можно удалить **только** скачанный внешний
ZIP-артефакт, внутренний ZIP и временную папку распаковки. Папку с
резервными копиями и исходные operator-owned данные оставлять до
проверенного автоматического выпуска. Никакие `_bak`, media, state,
конфигурацию или логи при уборке не удалять.

## Локальная заставка видео (опционально)

Для будущих новых скачиваний скопировать картинку в
`C:\\TRASH\\NotebookLMBot\\downloads\\_footer-vid.png` и установить
`bin\\ffmpeg.exe` плюс `bin\\ffprobe.exe`. Присутствие PNG включает
обработку только новых загрузок; отсутствие PNG сохраняет прежний путь.
После скачивания сохраняется `downloads\\ИИ-Сводка YYYY-MM-DD-original.mp4`,
а обработанный `downloads\\ИИ-Сводка YYYY-MM-DD.mp4` появляется с
пятисекундным беззвучным финальным кадром. До проверки финального
MP4 не ставится DONE и не начинается FTP/Дзен/VK. Исходный MP4 и PNG
не удаляются. При сбое `DOWNLOADED` позволяет продолжить локально;
при конфликтующем существующем результате требуется ручная проверка,
перезаписи нет. Старые `DONE` не изменяются. Планировщик не трогать.

## 1. Предварительные требования

Нужны:

- Windows;
- Node.js;
- установленный Яндекс.Браузер;
- доступ к RSS выпуска;
- отдельный рабочий профиль Яндекс.Браузера с действующей Google/NotebookLM
  сессией, ZeroOmega и необходимым прокси;
- разрешённый внешний IP для браузерной проверки;
- при использовании FTP — отдельная FTP-учётка.

Защищённый профиль браузера является локальным runtime-активом. Он не хранится
в Git и не создаётся `setup-local.ps1`.

### Обязательное исключение антивируса до установки

Рабочую папку локального образа NotebookLMBot необходимо **сразу после её
создания и до копирования, восстановления, `npm ci` или первого запуска**
добавить в исключения активной антивирусной программы.

Для текущего рабочего развёртывания:

```text
C:\TRASH\NotebookLMBot
```

Если используется другой `TargetDir`, исключение должно указывать только на этот
фактический рабочий каталог. Поведенческие эвристики антивирусов могут помещать
в карантин или удалять `worker.js`, npm runtime-файлы, исполняемые зависимости
вроде `ffmpeg.exe` и другие части локального образа, после чего установка может
выглядеть частично рабочей, но ломаться на отдельном этапе.

Не отключать антивирус целиком и не исключать весь диск, весь пользовательский
профиль или `C:\Program Files`. Требуется узкое исключение только для рабочей
папки NotebookLMBot. Защищённый профиль Яндекс.Браузера находится отдельно и не
добавляется в это исключение автоматически.

Если антивирус уже вмешивался в папку, сначала добавить рабочий каталог в
исключения, затем восстановить канонические файлы и зависимости и только после
этого выполнять проверочный запуск.

Это требование также вынесено в `НАСТРОЙКИ.txt`, который должен находиться рядом
с локальными runtime-файлами.

## 2. Получение исходников

Клонировать основной репозиторий и перейти в:

```text
automation/notebooklm-video/
```

В каталоге должны присутствовать одновременно `package.json` и
`package-lock.json`. Lockfile является частью канонического переносимого
комплекта и фиксирует полное npm-дерево зависимостей.

Не копировать из Git никакие реальные секреты: их там быть не должно.

## 3. Автоматическая подготовка рабочего каталога

Пример:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\setup-local.ps1 `
  -TargetDir "C:\TRASH\NotebookLMBot" `
  -BrowserProfile "C:\Users\<USER>\NotebookLMBot-test\yandex-profile" `
  -ConfigureFtp
```

Перед выполнением этой команды целевой `TargetDir` уже должен быть добавлен в
исключения активного антивируса.

Скрипт:

1. копирует переносимые runtime-файлы, включая `worker.js`, `full-worker.js`,
   `scheduled-worker.js`, Dzen browser-upload/collections/article-video runtime,
   `package.json`, `package-lock.json` и `НАСТРОЙКИ.txt`;
2. создаёт `config.json` из `config.example.json`;
3. подставляет локальные каталоги;
4. запрашивает разрешённый внешний IP, если он не передан параметром;
5. выполняет `npm ci --no-audit --no-fund` строго по committed lockfile;
6. выполняет syntax checks основных worker/Dzen entrypoints;
7. при необходимости запускает интерактивное создание `ftp-access.json`.

`npm ci` намеренно не обновляет dependency tree. Если `package.json` и
`package-lock.json` расходятся, установка завершается ошибкой. При успешном
запуске существующий `node_modules` заменяется содержимым, соответствующим
lockfile.

После этого вручную проверить параметры `config.json`, особенно:

- `browserExecutable`;
- `browserProfile`;
- `allowedIp`;
- `minimizeBrowserWindow`;
- `ftpUpload.enabled`;
- `ftpUpload.publicBaseUrl`;
- `dzenUpload.automaticEnabled`;
- `dzenUpload.channelName`;
- `dzenUpload.verificationTimeoutMs`.

Подборки не требуют дополнительных локальных секретов или URL в `config.json`:
две разрешённые цели являются фиксированным production-контрактом
`dzen-collections.js`.

## 4. Локальный FTP-доступ

Использовать:

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File `
  C:\TRASH\NotebookLMBot\configure-ftp-access.ps1
```

Скрипт создаёт локальный файл с `protocol=0`. На ближайшем запуске worker при
включённой FTP-доставке переведёт его в `protocol=1` средствами Windows DPAPI
`CurrentUser`, даже если текущий выпуск уже полностью доставлен.

Защищённое значение нельзя переносить как рабочее между разными Windows-
пользователями. При смене машины/профиля создать локальный файл заново.

## 5. Защищённый профиль Яндекс.Браузера

Профиль должен содержать действующие:

- Google session;
- NotebookLM session;
- cookies/local data;
- ZeroOmega;
- proxy configuration;
- Dzen session нужного канала.

Его нельзя автоматически заменять обычным профилем Яндекс.Браузера. При переносе
проверить вручную, что профиль запускается, NotebookLM открывается без повторного
ввода учётных данных и Dzen Studio открывает нужный канал.

## 6. Ручная проверка до Планировщика

Если исходники только что получены или зависимости были обновлены, сначала
выполнить в каталоге подпроекта:

```powershell
npm ci --no-audit --no-fund
node --check .\worker.js
node --check .\full-worker.js
node --check .\scheduled-worker.js
node --check .\dzen-collections.js
node --check .\dzen-article-video.js
node --check .\dzen-article-link.js
npm test
```

Для наблюдения за полным scheduled flow временно установить
`minimizeBrowserWindow=false`, затем запустить именно production-entrypoint:

```cmd
cd /d C:\TRASH\NotebookLMBot
run-worker.cmd
```

`node worker.js` допустим только как NotebookLM-only диагностика и сам Dzen-фазы
не запускает. `node scheduled-worker.js` допустим только как диагностика первых
двух фаз и намеренно обходит третью фазу подборок и четвёртую article-video фазу.

Проверить: browser стартует с нужным защищённым профилем; IP совпадает; RSS и
NotebookLM доступны; после готового MP4/PNG и optional FTP первый browser закрыт;
затем Dzen duplicate guard подтверждает вкладку `Видео`. Для уже опубликованного
выпуска он обязан завершиться без upload. После `PUBLISHED` третья фаза должна
найти только две same-day цели и добавить их в свои подборки либо подтвердить,
что они уже добавлены. После `dzenCollections=COMPLETE` четвёртая фаза должна
вставить видео в same-day статью и завершиться `dzenArticleVideo=COMPLETE/VERIFIED`
либо безопасным `SKIPPED_EXISTING`.

Если при публикации появится проверка человека, оператор обрабатывает её
самостоятельно. `dzen-browser-runner.js` не распознаёт и не ожидает такие
окна. `dzen-safe-notices.js` обрабатывает только точно известные безопасные
информационные уведомления в течение 45 секунд наблюдения после одного
клика публикации. Неустановленный результат не допускает второго upload/click.

## 7. Планировщик Windows

Рабочая цепочка:

```text
Task Scheduler -> wscript.exe -> run-worker-hidden.vbs
               -> run-worker.cmd -> full-worker.js
               -> scheduled-worker.js
               -> worker.js -> NotebookLM -> MP4/PNG -> optional FTP
               -> Dzen duplicate guard -> optional fresh publish
               -> optional manual «Я не робот» wait -> verification
               -> dzen-collections.js
               -> video -> «Видеосводки по ИИ»
               -> digest -> «Сводки по ИИ»
               -> dzen-article-video.js
               -> article: «Видеосводка» -> Dzen video -> «Мировые лидеры ИИ»
               -> public verification
```

Рекомендуемый production-контракт текущего развёртывания сохраняется: ежедневно,
каждые 10 минут примерно с 06:30 до 11:00 Europe/Moscow, только при входе
пользователя, без видимого console window, с запрещёнными параллельными
экземплярами и выполнением пропущенного запуска после входа. Компьютер
автоматически не пробуждается.

`full-worker.lock` защищает всю четырёхфазную цепочку, поэтому новый 10-минутный
trigger не может войти в следующий browser этап, пока предыдущий full run ещё
работает. Внутри него существующий `scheduled-worker.lock` дополнительно защищает
проверенные NotebookLM/FTP + Dzen publish фазы. Если post-click challenge требует
ручного подтверждения, lock остаётся занятым на всё время ожидания и не допускает
параллельный scheduled run.

После создания задачи выполнить один ручной запуск из Task Scheduler и проверить
`worker.log` и `state.json`.

Fresh setup больше не создаёт пустые `temp/` и `traces/`: эти каталоги не используются active runtime. На существующей машине их можно удалить только если они пустые; worker заново их не создаст.

При первом запуске после обновления runtime автоматически создаётся общий `archive/`. В нём JSON-history хранится помесячно и бессрочно, а ротация text logs складывает `worker-*.log`/`error-*.log` с отдельным retention 7/30 дней. Log-cleanup удаляет только эти `.log`-маски и не трогает JSON-history. Если остался прежний sibling-каталог `logs/`, известные архивы `worker-*.log`/`error-*.log` автоматически переносятся в `archive/`, obsolete `.rotation-state.json` удаляется, а пустой `logs/` убирается. В active `state.json` и `_СКАЧАННЫЕ_ВИДЕО.json` остаётся 14-дневное окно независимо от статуса. Все датированные более старые jobs, включая ошибки и неопределённые checkpoint, переносятся целиком в бессрочный помесячный JSON-архив. При явной операторской операции восстановленный из архива старый job временно остаётся в active до записи всех checkpoint; следующий штатный запуск повторно архивирует его. Текстовый `worker.log` проверяется на day/size rotation до append общими writers. Day-boundary определяется по timestamp уже записанных строк; повторные запуски в один день должны накапливаться в одном active log.

### Состояние подборок и повторные запуски

После каждого подтверждённого назначения `dzen-collections.js` атомарно сохраняет
отдельную цель в существующем job:

```text
job.dzenCollections.video.status = ADDED
job.dzenCollections.digest.status = ADDED
```

Агрегат:

```text
PENDING  = ни одна цель не подтверждена
PARTIAL  = подтверждена одна цель
COMPLETE = подтверждены обе цели
```

При `COMPLETE` `full-worker.js` завершает третью фазу **до запуска
`dzen-collections.js`**, поэтому защищённый browser для подборок вообще не
открывается. При `PARTIAL` дочерний worker дополнительно отфильтровывает уже
`ADDED` цель до browser launch и обрабатывает только недостающую.

Если публикация этого дня ещё отсутствует в Studio, цель остаётся `PENDING` и
следующий scheduled trigger попробует снова. Если UI дал блокирующую ошибку,
worker пишет её в логи, закрывает browser и не делает второй автоматический клик.

Live-тест 29.08.2026 подтвердил idempotency marker уже добавленной подборки:
точный title имеет `rgba(6, 6, 15, 0.6)`. Alpha `<= 0.70` трактуется как
already-added и повторный click не выполняется.

Начиная с live-изменения Дзен 13.09.2026, exact target может находиться ниже
видимой части внутреннего scroll-контейнера. Перед единственным collection click
worker выполняет `scrollIntoViewIfNeeded`, повторно проверяет геометрию относительно
модалки/viewport и подтверждает hit-test через `elementFromPoint`. Если target не
является фактическим элементом под рассчитанной точкой, клик запрещён.

После клика общий page-wide success-text считается только диагностикой и сам по
себе не переводит target в `ADDED`. Нужен target-local selected/muted state
(`alpha <= 0.70`) либо такой же exact-target state после повторного открытия
модалки. Повторное открытие выполняется только для verification и не даёт права
на второй collection click.

Live-run 13.09.2026 подтвердил этот путь на обеих целях: digest успешно прошёл
scroll/hit-test; video после единственного click показало общий success-text,
который не был принят как доказательство, после чего exact `Видеосводки по ИИ`
при повторном открытии стало `rgba(6, 6, 15, 0.6)` и только тогда state стал
`ADDED`, а агрегат `COMPLETE`.

## 8. Что переносить со старой машины

По необходимости переносить отдельно от Git:

- защищённый профиль Яндекс.Браузера;
- рабочий `config.json` только как справочник, затем проверить пути;
- `state.json` и каталог `archive/`, если нужно продолжить незавершённую генерацию, публикацию или сохранить старую operator-accessible историю;
- `downloads/_СКАЧАННЫЕ_ВИДЕО.json` вместе с `archive/downloaded-videos-*.json`, если нужно сохранить полную историю уже скачанных выпусков и idempotency lookup;
- локальные MP4/PNG только если они нужны для недовыполненной FTP-доставки.

`node_modules` переносить между машинами не требуется и не рекомендуется: на
целевой машине зависимости восстанавливаются через `npm ci` из committed
`package-lock.json`.

Не следует просто переносить `protocol=1` как универсальный секрет между
Windows-пользователями. На новом профиле локальный доступ создаётся заново.

## 9. Проверка после переноса

```powershell
npm ci --prefix C:\TRASH\NotebookLMBot --no-audit --no-fund
node --check C:\TRASH\NotebookLMBot\worker.js
node --check C:\TRASH\NotebookLMBot\full-worker.js
node --check C:\TRASH\NotebookLMBot\scheduled-worker.js
node --check C:\TRASH\NotebookLMBot\dzen-collections.js
Get-Content -Raw C:\TRASH\NotebookLMBot\config.json | ConvertFrom-Json | Out-Null
```

Затем проверить фактические результаты, а не только exit code:

- `worker.log`;
- `state.json`;
- реестр скачиваний;
- локальный MP4/PNG;
- FTP `video/`;
- отсутствие повторной обработки NotebookLM `DONE`;
- `job.dzenAutomation.status` и отсутствие второго upload/click после `PUBLISH_ARMED`;
- при появлении post-click `Я не робот` ручное подтверждение без автоматического
  checkbox-click и последующее продолжение verification;
- подтверждение `PUBLISHED` через Studio `Видео` после успешного live publish;
- `job.dzenCollections.video.status` и `job.dzenCollections.digest.status`;
- при scrollable collections modal target должен быть прокручен в видимую область
  и hit-test подтверждён до единственного click;
- page-wide success-text без target-local muted/selected state не должен давать
  `ADDED`;
- при `dzenCollections.status=COMPLETE` отсутствие новых запусков browser для
  этапа подборок.

## 10. Обновление npm-зависимостей

Если меняется любая запись `dependencies` в `package.json`, в том же pull request
обязательно обновляется `package-lock.json` штатным npm. После обновления нужно
проверить чистую установку `npm ci` и dependency-free `npm test`.

Обычное развёртывание и helper `install-ftp-support.cmd` не должны выполнять
`npm install`: они используют только `npm ci` и не переписывают lockfile.

## 11. Ручная диагностика article-video

Dry-run без изменения статьи:

```cmd
run-dzen-article-video-dry-run.cmd --date=YYYY-MM-DD
```

Apply:

```cmd
run-dzen-article-video-apply.cmd --date=YYYY-MM-DD
```

Штатный Task Scheduler эти entrypoints напрямую не вызывает: четвёртую фазу
запускает `full-worker.js` только после `dzenAutomation=PUBLISHED` и
`dzenCollections=COMPLETE`.

Resolved public article URL записывается в `downloads/_ИИ-Сводка.txt` только
вместо exact второй заглушки `- https://` под `Этот выпуск:`. Если заглушки
уже нет, файл считается вручную заполненным и не меняется.

После `PUBLISH_ARMED`, `CONFIRMATION_ARMED` или `CLICKED_UNVERIFIED`
повторный editor/publish/save click запрещён; разрешена только public verification.
Подробности: [`DZEN_ARTICLE_VIDEO.md`](DZEN_ARTICLE_VIDEO.md).

## 12. Ручная диагностика подборок

Имена ручных команд намеренно совпадают с файлами, использованными при live-debug,
чтобы обновление рабочего каталога происходило поверх существующих файлов:

```cmd
run-dzen-collections-debug.cmd --date=YYYY-MM-DD
run-dzen-collections-apply.cmd --date=YYYY-MM-DD
```

Первая команда выполняет dry-run без клика по collection tile. Вторая применяет
тот же код `dzen-collections.js`, который используется автоматической третьей
фазой.

## 13. Откат

Перед заменой рабочего runtime всегда сохранять резервную копию исходников, если
в локальном каталоге были незакоммиченные изменения. Git хранит канонический
исходник подпроекта, включая manifest и lockfile, но локальный runtime может иметь
ещё не перенесённые настройки. При откате менять только код/шаблоны и не удалять
защищённый профиль браузера, `state.json`, реестр или скачанные медиа.

## REELS

При установке короткой ветки отдельное состояние `short-video-state.json` и его `.pending` сохраняются, как и все существующие локальные данные. Автоматика выключена по умолчанию. REELS пишет в штатные worker/error logs; старые checkpoint переносятся в `archive/short-video-state-YYYY-MM.json` по существующему окну historyRetention (14 дней по умолчанию). MP4, скриншоты и архивы не удаляются. Контролируемый запуск и критерии активации: [REELS.md](REELS.md).

## VK Clips

Отдельный runtime `vk-clips-stage.js` и hook в full-worker. Не заменять `vk-clips-state.json`, `.pending`, настройки или медиа. После принятия PR, при остановленном расписании: `node vk-clips-stage.js --check`, затем по разрешению владельца `node vk-clips-stage.js --enable` (локальная резервная копия config, меняется только vkClips.automaticEnabled), повторный check, прежнее расписание. Пилотные vk-clips-pilot.cjs / vk-clips-inspect.cjs больше не запускать. [Контракт](VK_CLIPS.md).

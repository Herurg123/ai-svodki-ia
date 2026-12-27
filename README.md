# ИИ-Сводки

Production-репозиторий ежедневных аналитических выпусков об искусственном
интеллекте. GitHub хранит код конвейера, редакционный архив и публикуемый
статический сайт; успешный выпуск собирается, проверяется, фиксируется в `main`
и только затем синхронизируется на FTP.

Публичные адреса:

- [Дзен](https://dzen.ru/rybv)
- [сайт выпусков](https://rybalka.one/posts/)
- [RSS](https://rybalka.one/posts/rss.xml)
- [sitemap](https://rybalka.one/posts/sitemap.xml)

В новых HTML-выпусках и RSS после ссылки на архив Дзена автоматически
добавляется навигация «ИИ-Поиск по статьям» со ссылками на поиск и подписку,
затем постоянный баннер канала. Уже опубликованные выпуски не изменяются.

**Editorial safety:** ранее опубликованный URL без доказанного `update`
исключается из нового исследовательского пула с фиксацией причины, вместо
блокировки других пригодных сюжетов. Оплаченная редактура при восстановлении
использует исходный архивный контекст, подтверждённый SHA-256 журнала;
поддержаны и удаление старых записей, и проверенная пересборка старой записи
из RSS в metadata/stories без изменения сюжетов и источников. Повторный
запрос при неизвестном исходе API запрещён.

**Editorial safety:** одно событие не может появиться дважды в виде разных
HTML-абзацев без блокировки. Проверяется фактическое положение сюжетов в
мировом/китайском/российском разделах; каждый raw Editorial ответ сохраняется
отдельно. Конкретная историческая починка 21 октября привязана к точным
хешам и не является общей автодедупликацией. См.
[архитектуру](automation/ARCHITECTURE.md).

## Где читать устройство проекта

- [`automation/ARCHITECTURE.md`](automation/ARCHITECTURE.md) — каноническая
  подробная архитектура: data flow, retrieval, freshness, editorial, recovery,
  publication, cleanup/hygiene, CI и video boundary.
- [`automation/README.md`](automation/README.md) — рабочая карта `automation/`,
  active entrypoints, ключевые production-инварианты и команды проверки.
- [`AGENTS.md`](AGENTS.md) — обязательные правила изменения репозитория.
- [`automation/notebooklm-video/README.md`](automation/notebooklm-video/README.md)
  — локальный Windows downstream NotebookLM/Dzen/VK. С 18.10.2026 реальный ручной цикл VK и story-only ретест подтверждены оператором; 19.10.2026 первый автоматический VK запустил видео/пост, а история после нестабильного PNG upload восстановлена отдельно. Исправление допускает только ограниченный retry PNG до stories.save; с 20.10.2026 VK-история получает отдельный 1080×1920 PNG с размытым фоном (`ИИ-Сводка YYYY-MM-DD-vk.png`), сохраняя исходный 16:9 PNG для остальных этапов. С 24.10.2026 VK не зависит от публикации видео Дзена, но требует проверенные MP4/PNG текущего дня и опубликованную статью-сводку Дзена: URL независимо проверяется через Studio/публичную страницу и фиксируется на весь VK job. Для Дзена добавлено 45 секунд read-only наблюдения за финальной публикацией без второго клика. Шаблон config.example.json остаётся с выключенным пятым этапом.

README намеренно остаётся обзорным. Детальные implementation/recovery contracts
не дублируются здесь, если для них уже есть канонический architecture/spec
документ.


## Исторические сравнения моделей

Исходные протоколы и результаты платного сравнения **Terra vs Sol Primary**
за **22–24 октября 2026 года** собраны в
[архиве эксперимента](automation/audits/experiments/terra-sol-primary-2026-10-22-24/README.md).
Там находятся ссылки на [результат 22 октября](automation/audits/experiments/2026-10-22-sol-api-shadow/RESULT.md),
[23 октября](automation/audits/experiments/2026-10-23-sol-shadow/RESULT.md) и
[24 октября](automation/audits/experiments/2026-10-24-sol-shadow/RESULT.md),
исторические проверочные скрипты, идентификаторы восьми оригинальных
GitHub Actions ZIP, их SHA-256 и сроки хранения.

Это **исторические материалы**, а не часть действующего production и не
разрешение на новые платные API-вызовы. По явному разрешению владельца
в публичном архиве находятся также [все восемь оригинальных ZIP](automation/audits/experiments/terra-sol-primary-2026-10-22-24/originals/)
с полными ответами и техническими журналами. Для независимой проверки
использовать [реестр SHA-256](automation/audits/experiments/terra-sol-primary-2026-10-22-24/ORIGINAL_ZIP_MANIFEST.json)
и [проверочный скрипт](automation/audits/experiments/terra-sol-primary-2026-10-22-24/verify_original_zips.py),
а не восстановленные из отчётов JSON.

## Исследование Terra 5.6 / Terra 6.1 от 28 октября 2026 года

Историческое [A/B-сравнение](automation/audits/experiments/2026-10-28-terra56-vs-terra61/RESULT.md) сохраняет результаты и ограничения методологии. **Полный оригинальный ZIP** штатной Terra 5.6 утрачен (артефакт `12786364155`); его не восстанавливали. Три побайтово неизменённых ZIP отдельных checkpoints Research, Coverage и Image сохраняют лишь **частичные исходные доказательства**. Оригинальный ZIP Terra 6.1 shadow сохранён полностью.

Четыре доступных оригинальных ZIP упакованы без изменения байтов в [архив доказательств](automation/audits/experiments/2026-10-28-terra56-vs-terra61/original-evidence/terra28-original-evidence-bundle-2026-11-08.zip); [манифест](automation/audits/experiments/2026-10-28-terra56-vs-terra61/original-evidence/MANIFEST.json) содержит исходные SHA-256 и идентификаторы Actions. SHA-256 объединённого ZIP: `a55ea17c0cab6cb013e5c2409cfe3cfab9d6e06dd4ae7b68bf30518c501dcc95`. Этот архив не заменяет отсутствующий полный ZIP 5.6. Публикация оригинальных результатов согласована владельцем; других платных вызовов не выполнялось.

## Архив закрытого редакторского эксперимента Sol 6.1

**Эксперимент остановлен 1 ноября 2026 года.** Начиная с выпуска
**2 ноября**, в ежедневном GitHub Actions нет дополнительных вызовов
`gpt-6.1-sol`: остаётся только прежний конвейер Terra 5.6,
без изменений поиска, Coverage, редакторского решения, обложки,
публикации, RSS или FTP.
Скрипты Sol V1/V2 сохранены как **неактивный** исторический код;
автоматический job удалён, сбор дополнительных редакторских
входных данных прекращён. Возобновление возможно лишь по новому PR
и отдельному разрешению владельца на платные вызовы.

Даты эксперимента: 29–31 октября (компактный отбор V1),
1 ноября (два полных Editorial-прогона V2 на идентичных Terra prompts).
Итоги, замечания к методике, контрольные суммы, API usage и протокол
восстановления сохранены в
[закрытом аудите](automation/audits/experiments/2026-10-29-sol61-editorial-shadow/RESULTS_AND_RESTART.md).
Четыре оригинальных ZIP (V1: 29–31 октября, V2: 1 ноября)
сохранены побайтово в [объединённом архиве](automation/audits/experiments/2026-10-29-sol61-editorial-shadow/original-evidence/sol61-editorial-evidence-2026-10-29_2026-11-01.zip)
в Git. SHA-256 объединённого ZIP: `5a6fb1ce1dd0c01c747c3c851e7cf4384c19dd9a5f3ddfc9a076c1bc60c19c84`.
Срок хранения исходных GitHub Actions artifacts ограничен, но копия
в истории Git сохраняется независимо от их retention.

## Основные части

| Часть | Назначение |
|---|---|
| `automation/` | Production-конвейер: retrieval, freshness, editorial, recovery, validators, archive, audits и configuration. |
| `posts/` | Публичный статический сайт, article/image RSS, sitemap и постоянные assets. |
| `automation/notebooklm-video/` | Независимый локальный Windows downstream после публикации выпуска: NotebookLM → MP4/PNG → optional FTP → native Dzen → collections → video-in-article; independent optional VK on today's local MP4 (video, playlist, post, story). |
| `automation/archive/video-rss-enrichment-2026-08/` | Inert reference-only архив закрытого Video → RSS эксперимента. |
| `.github/workflows/` | PR Gate, Main CI, Video CI, production, deploy и maintenance workflows. |

## CI и production

В репозитории восемь постоянных GitHub Actions workflow:

- `pr-gate.yml` — always-on PR Gate и единый `Required PR Gate`;
- `ci.yml` — Main CI для основного production-кода;
- `video-ci.yml` — отдельный Video CI для NotebookLM-video;
- `daily-production.yml` — ежедневный выпуск;
- `deploy-posts.yml` — проверяемая синхронизация актуального `posts/` commit на FTP с повторами; готовый выпуск при ошибке FTP не генерируется заново;
- `repository-cleanup.yml` — 32-дневная очистка tracked/public content и
  отдельная FTP-video retention стадия;
- `repository-hygiene.yml` — безопасная уборка классифицированных GitHub
  objects;
- `knowledge-maintenance.yml` — отдельная read-only проверка инженерной памяти, без production API.

Video-only PR не должен тянуть Main CI; mixed/cross-cutting изменение проходит
оба домена. Подробная ownership boundary находится в
[`automation/ARCHITECTURE.md`](automation/ARCHITECTURE.md#4-github-actions).

Все управляемые проектом сообщения для оператора в GitHub Actions выводятся по-русски:
manual-input descriptions, Summary, annotations, явные ошибки/предупреждения и
recovery guidance. Английскими могут оставаться названия workflow/jobs/steps,
технические идентификаторы и сырые сообщения GitHub или сторонних actions.

Обычные изменения проекта идут через отдельную ветку, pull request, CI и review
diff. Техническая возможность direct push в `main` сама по себе не является
дефектом проекта. Nightly production и retention cleanup имеют отдельную
документированную automated-writer boundary; GitHub-side hardening описан в
[`automation/MAIN_PROTECTION.md`](automation/MAIN_PROTECTION.md).

## Production-контракт в одном экране

Подробные числа, состояния и compatibility layers поддерживаются в
`automation/ARCHITECTURE.md`; здесь остаются только границы, полезные при
навигации:

- fresh Primary имеет 12 Web Search operations, Coverage — до 7 Coverage search
  operations; седьмой резервный поиск допустим только после шести обязательных
  направлений и проверки фактической пригодности кандидатов теми же правилами,
  что при окончательном объединении, при свободном бюджете;
- Hybrid обычно ограничен четырьмя search operations; ровно один conditional
  fifth search разрешён только при одновременных Search-derived gaps Russia +
  China/Asia;
- обычный whole-pipeline потолок — 24 search operations, double-gap потолок — 25;
- Event Freshness и Source Freshness являются разными gates; доказанно старое
  событие не омолаживается свежей перепечаткой;
- редакционные ошибки размещения по разделам исправляются локально по главному
  действующему лицу события, без повторного API-вызова; если рубрика неоднозначна,
  используется мировой раздел с явным предупреждением в диагностике;
  проверки источников, дубликатов, фактической свежести и структуры статьи
  остаются обязательными;
- Source Pulse и deterministic viability/health diagnostics не добавляют
  OpenAI/Web Search вызовы и не отменяют обязательный Search-derived recovery;
- recovery переиспользует наиболее полный пригодный same-day final artifact
  или durable stage checkpoint, умеет безопасно отступить к same-run checkpoint
  после непригодного final snapshot и не повторяет уже завершённые paid stages;
- production остаётся на `gpt-5.6-terra`: по проверенному 28.10.2026
  биллингу её текстовые токены целиком попали в `incentivized-tier`,
  а `gpt-6.1-terra` в официальной программе пока не перечислена.
  Исторические результаты A/B и обезличенные данные расходов:
  [архив опыта 28.10](automation/audits/experiments/2026-10-28-terra56-vs-terra61/RESULT.md).
  Это не постоянная гарантия бесплатной тарификации;
- `posts/rss.xml` остаётся article/image surface и не используется для доставки
  локального видео;
- production/API spend не используется для обычных refactor/regression работ без
  отдельного разрешения.

Точный operational contract, включая schedule, search budget, recovery states,
freshness и publication gates, находится в
[`automation/README.md`](automation/README.md) и
[`automation/ARCHITECTURE.md`](automation/ARCHITECTURE.md).

## Видео и RSS: закрытая ветвь

Video → RSS enrichment признан нерабочим способом получения нативной Dzen-video
публикации и удалён из active production. `posts/rss.xml` не должен содержать
локальные video payloads, `/posts/video/`, `medium="video"` или
`type="video/*"`.

Историческая реализация сохранена только под
[`automation/archive/video-rss-enrichment-2026-08/`](automation/archive/video-rss-enrichment-2026-08/)
как reference-only evidence. Возврат к этому пути требует нового изолированного
эксперимента и отдельного архитектурного изменения.

Рабочий NotebookLM-video downstream независим от nightly production и публикует
video через локальный browser path. Его детали находятся в
[`automation/notebooklm-video/README.md`](automation/notebooklm-video/README.md).

## 32-дневная очистка

`repository-cleanup.yml` компактирует старые `automation/content/YYYY-MM-DD/`,
удаляет истёкшие public dated pages/images после validation и затем отдельно
чистит FTP `video/` от exact-pattern `ai-svodka-YYYY-MM-DD.mp4/.png`, если их
дата строго раньше общего cutoff.

FTP-video cleanup не выводит inventory из RSS, не требует пары MP4/PNG и не
трогает другие remote names/directories. Manual cleanup по умолчанию dry-run;
scheduled cleanup применяет validated deletion автоматически. Полный contract —
в `automation/ARCHITECTURE.md`.

## Правила инженерной уборки GitHub

`repository-hygiene.yml` не чистит tracked source или опубликованный content.
Он работает только с GitHub objects, которые policy доказуемо классифицировала
как безопасные для mutation. Перед destructive operation состояние и SHA
проверяются повторно.

Операторский результат: `Actions → Repository hygiene → последний запуск →
Summary`. Диагностические JSON artifacts имеют `retention: 2 дня`.
Покинувшие `main` одноразовые workflows могут автоматически отключаться
после удаления их временной ветки; удалить старый run разрешено только
при наличии его пути в явном списке безопасных технических операций,
спустя 14 дней и без прикреплённых artifacts. Платные Terra/Sol
и доказательства экспериментов не входят в этот список.
Отключение workflow не обязано убрать его строку из GitHub UI.

Классификация, protected objects и retry/delete boundaries описаны в
[`automation/ARCHITECTURE.md`](automation/ARCHITECTURE.md) и
[`AGENTS.md`](AGENTS.md).

## Локальный NotebookLM-video

Подпроект стартует после уже опубликованного выпуска и живёт на Windows-машине
оператора. Один scheduled entrypoint ведёт NotebookLM/MP4 (опционально с локальной пятисекундной PNG-заставкой до доставки)/PNG/optional FTP,
native Dzen publication (с сохранением и восстановлением exact remote draft ID при долгой обработке без дублей), две Dzen collections и insertion опубликованного видео
в same-day статью. Production article-video выполняет video paste внутри browser
page через synthetic paste event и не зависит от Windows desktop clipboard;
publish разрешён только после подтверждённого Dzen preview.

Его state, browser profile, реальные configs, FTP credentials, logs и downloaded
media не коммитятся. Точные state machines, manual entrypoints, deployment и
browser safety описаны в:

- [README подпроекта](automation/notebooklm-video/README.md)
- [DEPLOYMENT.md](automation/notebooklm-video/DEPLOYMENT.md)
- [локальных правилах](automation/notebooklm-video/AGENTS.md)

## Разработка и изменения

Изменения поведения или структуры должны обновлять
`automation/ARCHITECTURE.md` и затронутые entry-point README/AGENTS в том же PR.
Retrieval/search изменения дополнительно проходят независимую validation matrix и
не используют пользовательский production API budget без отдельного разрешения.

Исторические audits/fixtures сохраняются как evidence и regression assets; их не
следует переписывать только ради сокращения живой документации.

В Windows-подпроекте NotebookLM/Dzen обработка опубликованного видео теперь
сверяет точный ID публичной ссылки для ранее сохранённого Dzen draft ID;
разрешённые информационные окна обрабатываются централизованно через
`dzen-safe-notices.js` **во время** 45-секундного наблюдения после публикации.
Runner универсален: не ожидает CAPTCHA и прочих проверок человека, пользователь
подтверждает их самостоятельно. Защита от второго upload/click сохранена.

### Надёжность коротких выпусков

Coverage сохраняет обычный предел семи поисковых операций. Начальный предел ответа — 8000 выходных токенов, включая защищённый дополнительный проход; повтор того же направления после подтверждённого `max_output_tokens` получает 12000. Защищённый слот не повторяет неопределённый платный вызов. Hybrid использует 8000 выходных токенов без изменения числа поисков. Оборванные ответы не используются как подтверждение полноты. Одноразовые механизмы 14 и 17 декабря сняты после публикации; история и доказательства указаны в [отчёте закрытия инцидентов](automation/audits/experiments/2026-12-14-17-incident-closure.md).

## Долговременная память проекта

[knowledge/INDEX.md](knowledge/INDEX.md) — навигатор по каноническим
источникам, записям, состоянию и handoff. Это не редакционный archive/dedupe
и не зависимость production. Формальная ежедневная проверка и отдельный
смысловой review описаны в [регламенте](knowledge/maintenance/OPERATIONS.md).
Изменения знаний проходят обычный PR/CI; schedule активируется после merge.

### Coverage: ограничение скорости API (TPM)
Обычные запросы Coverage выполняются с SDK max_retries=0. Только структурированный HTTP 429 (tokens/rate_limit_exceeded) без признаков полученного ответа допускает ограниченный повтор внутри одной логической попытки: максимум три отправки, ожидание полного серверного интервала с запасом, до 65 секунд за ожидание и 120 секунд суммарно. При неизвестном исходе, ошибке квоты, запрете сервера или исчерпании повторов автоматическая повторная отправка направления запрещена. История отказов и usage не теряется. Лимит семи логических попыток/поисков и защищённый седьмой слот не меняются. Текст старой ошибки 429 при включённых SDK-повторах сам по себе не доказывает исход всех отправок; старый бюджет не освобождается автоматически. Остальные стадии не изменены.

### Одноразовое восстановление 27 декабря

**Последнее продолжение 27 декабря (после run 52078421131).** Предыдущий этап использовал один из двух разрешённых поисков; единственный кандидат не прошёл Source Freshness (HTTP 403), а сохранённый редакторский ответ завершился пустым пулом. Только ручной main dispatch `publication_date=2026-12-27`, `recovery_run_id=52078421131`, `publish=true`, `force_fresh_research=false`, attempt 1. Пин последнего artifact 17963112457 и SHA-256 manifest 94 файлов, в том числе исходные 78 файлов внутри сохранённого ZIP. Сохранить восемь попыток и шесть подтверждённых поисков, прежний редакторский журнал/ответ и учёт расходов. Резервировать ровно одну новую отправку до API; только штатный нулевой recall sentinel, без SDK/429-повторов. Старый кандидат исключается только по точному совпадению с сохранённой проверкой; новый редакторский intent разрешён только после проверки нового ненулевого пула. При нуле после последнего поиска не вызывать редактор/обложку/публикацию. Не повторять dispatch. Обычная архитектура и лимиты не меняются; временный вход удалить после закрытия.

Исторический уже использованный вход (не повторять): владелец отдельно разрешил продолжение после двух неопределённых исторических SDK-исходов. Был разрешён только main / ручной запуск `publication_date=2026-12-27`, `recovery_run_id=52041968923`, `publish=true`, `force_fresh_research=false`, attempt=1. Исходный artifact 17949152638 проверяется по SHA-256 manifest всех 78 файлов; сохраняются семь старых попыток и пять подтверждённых поисков, ни одна старая попытка не освобождается. Долговечное резервирование до API; максимум две новые отправки с SDK max_retries=0 и max_tool_calls=1, без повторов по 429. Только general_coverage_gaps и при нулевом пригодном пуле штатный recall sentinel. Подтверждение ровно одного search и счётчика провайдера=1 на ответ. Любой неопределённый исход блокирует продолжение. Обычный лимит поисков 7, штатная редактура, свежесть, публикация или корректный editorial_stop. Не повторять ручной запуск. После закрытия удалить временные входы, сохранить доказательства.

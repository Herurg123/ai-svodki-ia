# Автоматизация ИИ-Сводок

`automation/` содержит основной production-конвейер ежедневной ИИ-Сводки,
редакционный archive/dedupe context, recovery, offline regressions и
эксплуатационные инструменты.

Каноническая подробная архитектура находится в
[`ARCHITECTURE.md`](ARCHITECTURE.md). Этот README является operational map:
он показывает каталоги, active entrypoints, ключевые production-инварианты и
команды проверки, но не повторяет implementation history каждого retrieval
слоя.

Активный P0 durable Coverage editorial-repair recovery отдельно специфицирован в
[`P0_EDITORIAL_REPAIR_ARCHITECTURE.md`](P0_EDITORIAL_REPAIR_ARCHITECTURE.md).

## Карта каталога

- `content/YYYY-MM-DD/` — структурированные материалы текущего retention window;
- `archive/index.json` — active редакционная память и dedupe/material-update context;
- `archive/search-baselines/` — permanent retrieval baseline manifests;
- `archive/video-rss-enrichment-2026-08/` — inert reference-only архив закрытого Video → RSS эксперимента;
- `archive/documentation-snapshots/` — inert snapshots живой документации перед явно выполненными consolidation/refactor работами; не являются current contract;
- `audits/independent-audit-journal.md` — канонический независимый audit journal;
- `audits/experiments/` — controlled experiments, incident/remediation evidence;
- `config/` — production/editorial/site/image/Source Pulse configuration;
- `prompts/` — active и preserved legacy prompts;
- `fixtures/recall/` — machine-readable retrieval/recovery regression fixtures;
- `specs/` — редакционные и технические спецификации и validation matrices;
- `scripts/` — orchestration, retrieval, freshness, recovery, publication, cleanup и validators;
- `tests/` — основной offline regression suite;
- `notebooklm-video/` — отдельный local Windows downstream;
- `preview/` и `recovery/` — ignored runtime/diagnostic directories;
- `fixtures/research/.runtime/` — единый ignored trusted ingress для Primary,
  Hybrid и временного Coverage `.coverage-audit-YYYY-MM-DD.json` (включая
  P0 recovery); durable saved research и Editorial Repair journal остаются
  в `preview/production-daily/`. В соседнем `fixtures/research/` неожиданные
  файлы не игнорируются и блокируют Git publish.

## Основные entrypoints

| Контур | Active entrypoint | Назначение |
|---|---|---|
| Оркестрация | `scripts/run_digest_preview.py` | fresh/recovery research → editorial → publication preparation |
| Primary | `scripts/primary_recall_search.py` | stable Primary Recall, затем zero-paid Source Pulse supplement |
| Agency rescue | `scripts/agency_discovery_rescue_v6.py` через stable compatibility surface | максимум один Reuters-only rescue slot + observability |
| Agency viability | `scripts/agency_health_viability.py` | zero-network post-filter viability перед rescue |
| Event Freshness | `scripts/event_freshness.py` | deterministic event-age gate по сохранённому evidence |
| Source Freshness | `scripts/source_freshness.py` | active v3 page/source proof с preserved compatibility layers |
| Source Pulse | `scripts/source_pulse_supplement_v14.py` | bounded Tier-A supplemental discovery без OpenAI/Web Search |
| Regional viability | `scripts/regional_health_viability.py` | zero-paid one-way re-open раннего false-healthy regional state |
| Hybrid | `scripts/hybrid_search_completeness.py` | stable Hybrid v3 и conditional double-gap fifth search |
| Coverage | `scripts/ensure_story_coverage.py` | mandatory directions + bounded optional seventh-slot recovery |
| Recovery | `scripts/recover_digest_artifact.py` | reuse exact same-day saved bundle без повторения completed paid stages |
| Editorial section normalization | `scripts/editorial_policy.py` | deterministic principal-actor placement; ambiguous world/China signals go to World with warnings; safely source-mapped stories only, no new API calls |
| Discovery health | `scripts/discovery_health.py` | zero-network diagnostics пяти discovery lanes |
| Production summary | `scripts/summarize_production_status.py` | pipeline status + Discovery Health в Actions Summary |
| Site | `scripts/build_site.py` + validators | canonical article/image site и RSS; публикационный подвал с ИИ-поиском, ссылками подписки и баннером только для новых выпусков |
| Content cleanup | `scripts/cleanup_repository_content.py`, `cleanup_public_posts.py` | 32-day tracked/public retention |
| FTP delivery/recovery | `scripts/publication_gate.py`, `scripts/deploy_posts.py` | независимое подтверждение сайта, три попытки и redeploy без API |
| FTP video cleanup | `scripts/cleanup_video_ftp.py` | strict remote `video/` exact-pattern retention |
| GitHub hygiene | `scripts/repository_hygiene.py` | policy-based cleanup только GitHub objects |

Preserved `*_vN.py`, `*_base.py`, `*_pre_p0.py` и related wrappers являются
compatibility/recovery/replay assets, а не произвольными дубликатами. Условия их
refactor/removal заданы в `ARCHITECTURE.md` и root `AGENTS.md`.

Закрытые `video_rss_enrichment.py` и
`repository_hygiene_video_rss_runs.py` существуют только внутри
`archive/video-rss-enrichment-2026-08/` как reference material.

### Закрытый редакторский эксперимент Sol 6.1 (29.10–01.11.2026)

**Неактивен с выпуска 02.11.2026.** В штатном
`daily-production.yml` нет `sol61_editorial_shadow` и Sol API;
в `generate_digest_preview.py` больше нет экспериментальной
пассивной записи `editorial-input-snapshots`. Работает только
существующая Terra 5.6 со всеми обычными проверками, Coverage,
обложкой и публикацией.

Сценарий V1 (29–31 октября) сравнивал короткий независимый отбор;
V2 (1 ноября) повторил оригинальные полные Editorial-промпты Terra
и записал альтернативные статьи, валидацию и расход токенов.
Скрипты `sol61_editorial_shadow_once.py` и
`sol61_full_editorial_shadow.py` оставлены **только** для изучения
и возможного воспроизведения по новым инструкциям.
Архив исходных тестов, hashes, имена GitHub Artifacts,
результаты и инструкция по безопасному восстановлению:
[RESULTS_AND_RESTART.md](audits/experiments/2026-10-29-sol61-editorial-shadow/RESULTS_AND_RESTART.md).
Оригинальные ZIP имеют ограниченный срок хранения в GitHub Actions,
но побайтовые копии всех четырёх файлов включены в [объединённый архив](audits/experiments/2026-10-29-sol61-editorial-shadow/original-evidence/sol61-editorial-evidence-2026-10-29_2026-11-01.zip)
под контролем версий Git; его SHA-256: `5a6fb1ce1dd0c01c747c3c851e7cf4384c19dd9a5f3ddfc9a076c1bc60c19c84`.
Оригиналы остаются историческими данными и не запускают Sol в production.

## Production contract summary

Этот раздел сохраняет компактные маркеры, которые нужны оператору и
documentation-contract tests. Полная логика находится в `ARCHITECTURE.md`.

### Schedule и continuity

`daily-production.yml` имеет ровно один native schedule: `23:17 UTC`
(`02:17 Europe/Moscow`). Внутрисуточных GitHub retry cron нет. Резервный
cron-job.org вызывает `workflow_dispatch`, поэтому backup run остаётся
отличимым от scheduled run.

Publication time нормализуется к 06:00 МСК. Continuity anchor —
`search_cutoff_at` последнего успешно опубликованного выпуска. Внутри уже
выполненного Primary pass `open_page` и `find_in_page` являются навигацией, а
не новыми search operations.

Recovery выбирает наиболее полный пригодный exact same-day artifact и сохраняет
bundle identity через compatibility wrappers. Completed paid stages не
повторяются только ради восстановления или regression. Если automatic recovery
уже выбрал same-day artifact, но скачать или безопасно восстановить его не
удалось, production останавливается до fresh Research; новый полный paid Research
в таком случае возможен только через явный `force_fresh_research=true`.
Для каждого продолжающегося production запуска SDK OpenAI устанавливается
даже при `reused=true, text_api_needed=false`: восстановленный Coverage
всё ещё может вызвать отложенный Editorial Repair. Установка SDK не запускает
платный запрос и не ослабляет durable at-most-once recovery.

Для защиты от потери уже оплаченной работы production дополнительно сохраняет
14-дневные stage checkpoints после завершённого fresh Research/editorial,
завершённого Coverage/editorial completion и готового Image artifact. Automatic
и manual recovery могут выбрать самый полный checkpoint, если финальный
`daily-production-<date>` artifact отсутствует. Если automatic recovery выбрал
более поздний final snapshot, а public recovery отверг его, разрешён один
same-run/same-rank fallback к checkpoint только при доказанном отсутствии
следующего paid-stage attempt. Сам recovery по-прежнему проверяет содержимое
каждого bundle и не считает имя checkpoint доказательством корректности.

Редакционный quality gate не удаляет произвольные схожие новости:
сопоставление каждого h3 с candidate identity по сохранённым ссылкам
позволяет обнаружить **одно событие, повторенное разными словами**. Для
разных candidate IDs проверка высокоуверенного совпадения
organization/event_type/title/event_summary даёт fail-closed
с диагностикой, а не автоматическое объединение или deletion.
Все h3 обязаны находиться под правильным h2, в том числе китайские
организации с geography=world; проверка продублирована в public artifact
validator. Исключение для старого выпуска 21.10.2026 ограничено exact
raw/article/block/journal hashes и только переносит ранее утверждённый
содержательный блок MiniMax в китайский раздел. Разные по содержанию
парафразы никогда не обрабатываются общей автоудаляющей эвристикой.

Первичные raw provider outputs каждой Editorial попытки сохраняются до
парсинга в production-daily/editorial-attempts/<date> и не исчезают
при пересоздании dated preview. Для saved response не меняются prompt,
model, request seal, archive hash или replay contract.

Перед artifact validation exact public marker `Meta*` детерминированно
нормализуется до `Meta` только в **производных** служебных JSON-полях; public `article_html`
и image prompt не переписываются.

### Search budget

- fresh Primary: 12 Web Search operations;
- Agency Rescue: максимум 1 existing Reuters-only slot;
- Hybrid: baseline максимум 4, conditional maximum 5 только при одновременных Search-derived Russia + China/Asia gaps;
- Coverage: до 7 Coverage search operations;
- ordinary whole-pipeline ceiling: 24 search operations;
- единственный approved double-gap extension: 25 search operations.

Source Pulse, Event Freshness, regional/agency viability, Discovery Health и
диагностические reducers не добавляют Web Search/OpenAI calls. P3b может занять
только существующий optional seventh Coverage slot; восьмой Coverage search не
разрешён.

### FTP-восстановление

Если выпуск уже в GitHub, но сайт не подтверждён, следующий daily/backup вызывает только deploy. Ручной запуск: **Deploy posts to rybalka.one**, `ref=main`; не запускайте повторно старый production run. Итог и попытки находятся в Summary и artifact `ftp-publication-*`. Спецификация: [FTP publication recovery](specs/ftp-publication-recovery.md).

### Coverage и publication gates

Обязательные Coverage ids:

- `security_world`
- `security_russia`
- `security_asia`
- `legal_copyright_scraping`
- `curiosity`
- `general_coverage_gaps` — авторитетный last-mile sweep оставшихся gaps.

`partial`, `budget_exhausted` и `error` блокируют Image API, commit и deploy.
Если Coverage вернул противоречивые `time_precision=datetime` + `published_at=null`,
допускается только консервативное восстановление `time_precision=date`:
подтверждённые event-origin и дата страницы должны совпадать, а весь календарный
день целиком лежать внутри exact search window. Источник времени не выдумывается;
пограничные даты и неподтверждённые события остаются fail-closed.
Для нового/восстанавливаемого Editorial `sanitize_research_candidates`
исключает кандидата с архивным primary URL без доказанного `archive_status=update`
из transient research, заносит `reason_code=archived_primary_without_update`
в `research-filtered-out.json` и **не** переписывает первичный paid research.
Существующие строго подтверждённые `update` и другие сюжеты сохраняются.
При recovery v2 после ночной retention-очистки сохраняется и используется
**точная исходная версия archive**, извлечённая из сохранённого Editorial
prompt и сверенная с подписанным SHA. Допустимы удаления идентичных записей
возрастом от 32 дней; также допускается строго подтверждённая пересборка
сохранённого старого выпуска из RSS-представления в `meta.json`/`stories.json`,
когда он удалён из RSS и удалён `run-info.json`: измениться могут только
`summary` и `search_cutoff_at`, строго в соответствии с сохранёнными meta.
Список новостей, источники, заголовки и все другие поля должны полностью
совпадать. Добавление/редактирование событий, недоказанный оригинал,
неизвестный исход API и изменения свежих выпусков остаются fail-closed.

Durable Editorial Repair допускает повтор legacy-операции только при
доказанной остановке **до** provider admission (сохранился случай
`ModuleNotFoundError: No module named 'openai'` до вызова провайдера).
При неизвестном исходе API-вызова автоматический повтор запрещён; нормальное
восстановление из проверенного durable journal остаётся штатным.
Разовые исключения pre-admission для выпуска 02.11.2026 удалены
после успешной публикации и сохранены только в истории PR #239–240.
Evidence-rich source-neutral resolution может завершиться
`complete_with_gaps` только по documented fail-closed contract; недоказанный
сюжет не становится публикационно пригодным.

Короткий выпуск сохраняет публичную пометку «Новостей сегодня меньше, чем обычно».
Полностью завершённый нулевой candidate pool является normal successful `no-publish`, а не production failure. Technical partial/error audits remain fail-closed. Нулевая остановка требует актуальный `high_signal_recall_sentinel` версии 8 и завершённые обязательные quality/search стадии.
Перед решением о седьмом Coverage search используется **тот же** `story_coverage.merge_candidates`, что и в окончательной стадии: проверяются дата, источник, verified/freshness, значимость, dedupe и ограничения пула на копии данных. Голые метки `include/consider` не означают пригодность. Если после полного 6/6 Coverage и этой проверки пул равен нулю, свободен один search slot и нет уже выполненного sentinel, разрешён **только один** fallback; никаких восьмых поисков. При пригодной новости или исчерпанном бюджете fallback не вызывается.

### Freshness и supplemental discovery

Event age и cited-source publication age проверяются независимо. Надёжно
доказанное stale event evidence отклоняется до editorial; unknown event origin
сохраняет recall, но не обходит fail-closed Source Freshness.

Source Pulse v1.4 использует fixed registry и ordinary HTTPS, допускает к
publication influence только bounded Tier-A `official`/`trusted_news`
`pulse_only` leads как `consider` и не закрывает Search-derived regional gaps.
Точные Yandex/trusted-feed adapters, source roles и saved-proof recovery описаны
в `ARCHITECTURE.md`, конфиге registry и соответствующих audits.

### Retrieval quality layers

- P3a сохраняет qualified Primary `weak_source` product/model signal как evidence-only unresolved row без нового search obligation;
- P3b выполняет exact authoritative binding downstream в Coverage и только через свободный существующий optional seventh slot;
- provider labels, fuzzy identity и неподтверждённые lifecycle/version matches не являются proof;
- `request_started` с неизвестным outcome не ретраится;
- saved response/result reuse требует durable request/response/bundle/result provenance;
- P4 regional viability и agency-health viability могут только восстановить достижимость уже существующего recovery slot, но не создают новые slots.

Подробности этих contracts находятся в `ARCHITECTURE.md`, specs и
`audits/experiments/`. Audit README сохраняются как historical evidence, а не
копируются сюда целиком.

### Сбои и повторные запуски Coverage

Если Coverage завершился после сохранения `editorial-repair-YYYY-MM-DD.json`,
повторный запуск обязан использовать неизменённый same-day artifact. При
завершённом audit ноль новых кандидатов не меняет `research_notes` и SHA-256
сохранённого research. Наличие sealed Editorial Repair journal запрещает
перезаписывать различающийся `coverage-audit-merged-candidates-YYYY-MM-DD.json`:
вместо этого выпуск останавливается до нового обращения к API.

Сохранённый ответ Editorial `status:error` с нулём выбранных проверенных
сюжетов означает **нет материала для выпуска**. Это не дефект HTML: повторение
точно того же ответа без новых подтверждённых источников не создаст статью.
Нельзя включать исключённых/неподтверждённых кандидатов ради публикации и
нельзя сбрасывать `response_saved`/делать force-fresh без отдельного решения
о затратах и новых доказательствах. Исходные артефакты и SHA сохраняются.

Для инцидента 2026-12-08 разрешён узкий hash-bound replay сохранённого
Editorial: одна отсутствующая ссылка на Cognition добавляется к уже имеющейся
атрибуции в производном HTML через `editorial_dec08_link_repair.py`. Raw
provider response и research не переписываются. После merge восстановление
запускается на main с `publication_date=2026-12-08`,
`recovery_run_id=47967932344`, `publish=true`,
`force_fresh_research=false`. Все обычные проверки и seal остаются обязательными;
обложка генерируется штатно, если ещё не сохранена.

### Runtime defaults

Ручной production dispatch имеет `publish=false` по умолчанию и отдельный
`recovery_run_id`. Current production defaults: `gpt-5.6-terra` для
text/search и `gpt-image-2` для cover generation.

Usage accounting остаётся diagnostic-only: `usage_observer.py` и
`usage_ledger.py` объединяют observed current/recovery usage без повторного
счёта копий; unknown/missing evidence не превращается в нулевую стоимость и не
меняет retrieval/publication policy.

## Workflows

`PR Gate` классифицирует changed paths и вызывает reusable Main CI, Video CI
или оба домена. `Required PR Gate` остаётся единым стабильным required status.

`daily-production.yml` не зависит от локального NotebookLM-video runtime.
Video-only изменения под `notebooklm-video/**` не должны запускать Main CI.

Управляемая проектом operator-facing диагностика GitHub Actions русскоязычная:
`workflow_dispatch` descriptions, Actions Summary, annotations, явные ошибки и
recovery guidance. Названия workflow/jobs/steps и машинные/сторонние сообщения
могут оставаться английскими.

Video → RSS integration закрыта. Active workflows не добавляют MP4/PNG в
`posts/rss.xml`; historical implementation сохранена только в
`archive/video-rss-enrichment-2026-08/`.

`repository-cleanup.yml` объединяет tracked/public retention и отдельный
FTP-video job, но последний не использует RSS как media inventory и входит только
в hard-confined remote `video/`.

Полный workflow inventory, automated writers, concurrency и ruleset boundary
описаны в `ARCHITECTURE.md` и `MAIN_PROTECTION.md`.

## Repository hygiene

`repository-hygiene.yml` является отдельным operational workflow и не заменяет
32-day content/public/video retention. Он управляет только GitHub objects, которые
policy классифицирует как safe, с повторной проверкой перед destructive mutation.

Операторская диагностика находится в Actions Summary и JSON artifacts.
Завершённые временные workflows, чьи no-PR ветки уже удалены, допускаются
к отключению. Старые runs удаляются только при совпадении с явным техническим
allowlist, по истечении 14 дней, без прикреплённых Actions artifacts и после
повторной проверки GitHub API. Это не очистка платных экспериментов,
исходного evidence и произвольных CI runs. Отключённые workflows ещё могут
отображаться в UI GitHub: отключение и удаление истории являются разными операциями.

Специальная retention policy закрытого Video → RSS workflow удалена из active hygiene и
сохранена только в reference archive.

Подробные classification/retention/mutation boundaries — в
`ARCHITECTURE.md` и root `AGENTS.md`.

## Бесплатная локальная проверка основного проекта

~~~bash
python -m compileall automation/scripts automation/tests
python -m unittest discover -s automation/tests -v
python automation/scripts/validate_editorial_contract.py
python automation/scripts/validate_archive.py
~~~

Точный CI-набор задаётся `.github/workflows/ci.yml`.

Video-подпроект проверяется отдельно командами из
[`notebooklm-video/README.md`](notebooklm-video/README.md) и
`.github/workflows/video-ci.yml`.

## Изменение архитектуры

При изменении стадий, search budgets, freshness, recovery, publication,
workflow boundaries, cleanup/hygiene или video integration сначала обновляется
`ARCHITECTURE.md`, затем affected README/AGENTS/specs и regression tests.

Semantic retrieval/search change требует независимого baseline-vs-proposal
эксперимента по `specs/search-change-validation-matrix.md`. Production API
budget не используется для таких проверок без отдельного разрешения.

Живые README должны оставаться картами и operator entrypoints. Историческая
доказательная информация остаётся в audits/fixtures/archive, а детальный
current-state contract — в `ARCHITECTURE.md`; не следует снова размножать один
и тот же implementation narrative по нескольким README.

### Лимиты вывода и восстановление

Обычный лимит Coverage — семь поисковых операций; начальный предел 8000 выходных токенов, включая защищённый дополнительный слот. Повтор того же направления после `max_output_tokens` — 12000, только если остаётся обычный поисковый слот. Защищённый слот не повторяется автоматически, старый raw replay сохраняет исходный cap. Hybrid использует предел 8000 без расширения поискового бюджета. Разовые механизмы 14/17 декабря закрыты; см. [доказательства и историю](audits/experiments/2026-12-14-17-incident-closure.md).

## Инженерная память

[knowledge/INDEX.md](../knowledge/INDEX.md) — внешний к production контур.
scripts/knowledge_maintenance.py выполняет offline check/search без
вызовов моделей, а knowledge-maintenance.yml формирует ежедневный
read-only отчёт. См. [регламент](../knowledge/maintenance/OPERATIONS.md).
Не путать с редакционным archive/index.json.

Knowledge maintenance: инвентаризация метаданных Issues/PR использует `gh api --paginate --slurp | jq` (отдельный процесс jq). Тот же read-only этап выполняется в PR, manual и schedule; ошибка API/JSON блокирует успешный checkpoint. Регрессия выполняет фактический shell-блок workflow на fixture.

### Coverage: ограничение скорости API (TPM)
Обычные запросы Coverage выполняются с SDK max_retries=0. Только структурированный HTTP 429 (tokens/rate_limit_exceeded) без признаков полученного ответа допускает ограниченный повтор внутри одной логической попытки: максимум три отправки, ожидание полного серверного интервала с запасом, до 65 секунд за ожидание и 120 секунд суммарно. При неизвестном исходе, ошибке квоты, запрете сервера или исчерпании повторов автоматическая повторная отправка направления запрещена. История отказов и usage не теряется. Лимит семи логических попыток/поисков и защищённый седьмой слот не меняются. Текст старой ошибки 429 при включённых SDK-повторах сам по себе не доказывает исход всех отправок; старый бюджет не освобождается автоматически. Остальные стадии не изменены.

### Одноразовое восстановление 27 декабря

Офлайн-регрессия `automation/tests/dec27_final_recovery_replay.py` использует точный архив редакторской попытки из artifact 17963112457: проверка 94-файлового manifest, canonical SHA журнала и копирование оригинальных байтов только во временный detached worktree. Не строить исторический тестовый архив из текущих RSS/content. Отдельный отрицательный сценарий изменённого архива вызывает штатный `prepare` и обязан блокироваться до резервирования/транспорта. Проверка production seal и ежедневный bootstrap не меняются. Тест не является разрешением на повторный dispatch.

Владелец отдельно разрешил продолжение после двух неопределённых исторических SDK-исходов. Только main / ручной запуск `publication_date=2026-12-27`, `recovery_run_id=52041968923`, `publish=true`, `force_fresh_research=false`, attempt=1. Исходный artifact 17949152638 проверяется по SHA-256 manifest всех 78 файлов; сохраняются семь старых попыток и пять подтверждённых поисков, ни одна старая попытка не освобождается. Долговечное резервирование до API; максимум две новые отправки с SDK max_retries=0 и max_tool_calls=1, без повторов по 429. Только general_coverage_gaps и при нулевом пригодном пуле штатный recall sentinel. Подтверждение ровно одного search и счётчика провайдера=1 на ответ. Любой неопределённый исход блокирует продолжение. Обычный лимит поисков 7, штатная редактура, свежесть, публикация или корректный editorial_stop. Не повторять ручной запуск. После закрытия удалить временные входы, сохранить доказательства.

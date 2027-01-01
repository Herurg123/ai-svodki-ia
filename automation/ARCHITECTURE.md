# Архитектура проекта ИИ-Сводки

Этот файл является каноническим подробным описанием текущей архитектуры
репозитория `Herurg123/ai-svodki-ia`. README-файлы дают короткую навигацию, а
`AGENTS.md` задаёт обязательные правила изменений. Если подробное описание
системы расходится с README, исправляется эта архитектура и затем entry-point
README; если изменение затрагивает обязательный запрет или safety invariant,
одновременно обновляется соответствующий `AGENTS.md`.

## 1. Границы системы

Проект состоит из двух связанных, но технически независимых контуров и отдельной
maintenance-операции над уже опубликованным FTP `video/`. Ранее существовавший
Video → RSS post-publication bridge закрыт и сохранён только как inert archive.

### 1.1. Основной GitHub production

Основной контур формирует ежедневную ИИ-Сводку:

```text
scheduled/manual trigger
  -> previous-release / recovery gate
  -> Primary Recall
  -> Source Pulse v1.4 fixed-source supplemental discovery
  -> deterministic Event Freshness + Source Freshness Proof for trusted Primary + Pulse research
  -> first editorial
  -> deterministic post-filter major-agency health viability
  -> conditional agency discovery rescue v6 + additive observability
  -> Event Freshness + Source Freshness Proof for rescue additions
  -> saved Source Pulse snapshot/fusion reuse
  -> deterministic post-filter regional-health viability refresh (false -> true only)
  -> Hybrid completeness v3
       -> normal: up to 4 searches
       -> both Russia + China/Asia gaps: up to 5 searches
  -> editorial rerun when rescue/Hybrid adds a candidate
  -> fallback Coverage when required
       -> active P3b v7 recovery preflight before complete/prior-report reuse shortcuts
       -> preserved v6 exact authoritative binding when its existing optional seventh slot is free
  -> Event Freshness + Source Freshness Proof for merged trusted research
  -> final editorial when Coverage adds a candidate or v7 invalidates a stale complete snapshot
  -> cover
  -> site/RSS/sitemap
  -> validators
  -> commit to main
  -> final volume-independent Discovery Health v1 / pipeline status
  -> FTP deploy of posts/
```

### 1.1.1. Редакционная проверка событий, секций и durable raw (October 2026)

Editorial response сохраняется в исходном `editorial-output-raw.json` без
изменения provider bytes.
Начиная с исправления инцидента 14.11.2026 `normalize_digest_artifact.py`
применяет отображаемые маркеры `Meta*` и обязательные ограничения промпта
обложки **только к производным JSON (`digest.json`, `editorial-output.json`)
и `image-prompt.txt`**, никогда к `editorial-output-raw.json`.
`validate_digest_artifact_base.py` проверяет маркеры на производных
service-полях; raw остаётся hash-bound свидетельством ответа провайдера.
`editorial_repair_guard.publication_safe()` по-прежнему сверяет точный
канонический SHA-256 raw JSON с сохранённым validated response и
блокирует любую их несогласованность. Каждый raw `response.output_text` дополнительно
фиксируется **до JSON parsing** под индивидуальным provider response ID в
`automation/preview/production-daily/editorial-attempts/<date>/`; этот каталог
не удаляется при пересоздании dated preview последующей Editorial попытки и
попадает в обычные stage/final artifacts. Повтор того же ID с иными байтами
означает integrity error, а не overwrite. Эти копии предназначены для
диагностики и не разрешают новый платный вызов.

После raw сохранения и до первого `order_candidates_by_article_links`
работает `editorial_reconciliation.py`. Исторический ответ 21 октября 2026
может подвергаться **единственному точно разрешённому исправлению**: при
совпадении raw, article, двух source-bound story fingerprints,
selected IDs и sealed journal/request/pool/archive переместить полный
содержательный сюжет MiniMax из world под китайский h2 вместо его парафраза.
Содержание остальных сюжетов, исходный provider response, durable request/
journal и source pool неизменны. Никакого общего auto-dedup парафразов нет.

Для сохранённого ответа 8 декабря 2026 (runs 47967932344 / 47976130241)
`editorial_dec08_link_repair.py` допускает только одну точечную правку:
в первом сюжете cand-001 обрамить существующее слово «компании» ссылкой
`https://devin.ai/blog/red-teaming` (официальный primary source Cognition).
Правило активируется только для точной даты, raw/article/story SHA-256,
sealed response file и journal identity (request, intent, research, candidate
pool, archive, window, post-freshness), неизменных selected/excluded и sources,
единственного verified/fresh source owner и существующей ссылки Axios в том же
сюжете. Проверяется exact output HTML SHA-256; видимый текст и другие поля
не изменяются. Весь обычный Editorial/HTML/source validation и journal raw
seal продолжают действовать; новых API-вызовов или обобщённого исправления
недостающих ссылок нет. Не применяется к другим ответам или датам. После
завершения инцидента сохраняется для exact replay исторического артефакта;
при исчезновении зависимости проверяется возможность retirement по AGENTS.
Оригинальные ZIP, fingerprints и результаты проверки описаны в PR инцидента.

Для будущих ответов модуль независимо распознаёт повторную вставку
одного candidate/event через подтверждённые source-to-candidate identities:
один и тот же event может быть написан разными словами. Для двух **разных**
кандидатов используется только консервативная event-signature диагностика
(организация, event_type, заголовки и event_summary); подозрение блокирует
публикацию, но не разрешает слияние или deletion. Общий URL не является
доказательством идентичности двух событий. Этот bounded deterministic signal
не является полной универсальной семантической моделью; его recall ограничен
метаданными исследовательских кандидатов. Обнаруженные совпадения записываются
в `editorial-event-identity.json`. Search, prompts, модели и paid-call
расписание не меняются.

`editorial_policy.PolicyHTMLParser` хранит фактический parent h2 каждого h3,
а `validate_article_policy` проверяет section ownership по действующему
`tracked_asia_organizations` и `geography=russia`. Независимый public
`validate_digest_artifact_pre_p0.validate_story_mapping` повторяет такую
проверку по persisted candidate/selection/story/article без доверия к
`editorial-reconciliation.json` и legacy `stories[].section`. Отсутствующая
и пустая региональная секция теперь fail-closed. Региональные квоты не вводятся.

Для восстановления saved `response_saved` прежде всего должен успешно пройти
обычный guard identity; текущий исторический archive/window нельзя заменять
прошлым saved prompt ради обхода hash mismatch. Если runtime bootstrap
не восстанавливает сохранённую semantic archive identity, recovery блокируется
до отдельного архитектурного решения. Image/Publish только после всех
действующих validation gates. Это **не** команда запускать оплаченные API.

Source Pulse v1.4 intentionally supplements fresh Primary **before the first
editorial call**. V1.4 preserves the v1.3 Yandex publication-date repair and adds
one narrower saved first-party feed publication proof for explicitly approved
Tier-A official RSS/Atom items. This placement allows the second discovery plane
to influence the normal editorial selection without introducing a dedicated
model/search call. The later Hybrid stage reuses the saved Pulse snapshot only for
fusion diagnostics and never silently repolls the mutable source set.

Immediately before the existing Reuters-only Agency Rescue v6, a zero-paid
agency-health viability bridge reconstructs Search-derived `major_agencies`
provenance from `primary-recall.json` and compares the exact Primary agency rows
that survived the Primary final cap with the current post-freshness/editorial
`candidates.json`. Early `raw=0`/`accepted=0` remain direct triggers. When early
accepted count was positive, it suppresses rescue only while at least one exact
Primary agency candidate still has a viable `include|consider` survivor. If all
provenance is complete and none survives, the already-existing one Reuters slot
may open with reason `major_agencies_no_viable_survivor_after_filtering`.
Shared source URL is authoritative identity when both rows expose URLs; title is
only a compatibility fallback when one side lacks source identity. Pulse-only or
unrelated later candidates cannot impersonate Primary agency health. Ambiguous or
unmatched provenance preserves the prior no-search state. The bridge itself uses
0 OpenAI calls and 0 Web Search operations.

P2 Agency observability does not create a new discovery stage or change this
trigger. Active v6 runs the same one-slot Reuters request contract inherited from
v5, but persists a bounded redacted request contract before transport and a
bounded sanitized response capture before parsing. The final report records
transport/parse state, provider source metadata as
`missing|null|empty|nonempty|malformed|mixed|unknown`, model candidate/rejection
counts, route/host rejection, merge schema/window validation, dedupe/cap and final
addition as independent axes. Missing diagnostics never become a zero and never
authorize a retry.

P3a weak-source signal retention changes only Primary diagnostic provenance. A
qualified product/model `reason_code=weak_source` rejection may now survive in
`unresolved_signals` when it has HTTPS source provenance plus organization,
version/model and lifecycle/action anchors. The row remains evidence-only:
`resolution_required=false`, `candidate_eligible=false` and
`additional_search_operations=0`. It is not a candidate, does not reserve the
Coverage seventh slot, does not weaken the weak-source publication exclusion and
does not claim that an authoritative event identity was found.

P3b exact authoritative binding is active downstream in Coverage and does not
change the P3a evidence-only contract. Public orchestration is active P3b v7 over
preserved v6. V7 adds only a deterministic production recovery preflight/postflight
around the historical Coverage main; binder semantics, durable optional-slot
identity and search allocation remain owned by preserved v6. P3b may examine at
most one qualified P3a signal only through the already-existing optional seventh
Coverage slot after all six mandatory directions. Existing required high-signal
`unverified` resolution has priority. Positive admission requires a fetched
authoritative non-weak page, exact organization, every retained version/model
anchor, exact lifecycle/action, deterministic Event/Source Freshness and
archive/dedupe checks; fuzzy same-company matching and provider labels are not
proof. Binder remains `weak_source_exact_binding_v4.py`, durable request contract
remains `VERSION=2`, and current semantic proof remains `EVIDENCE_VERSION=6`.
Runtime v7 intentionally does not bump that evidence version because it changes
recovery placement, not the semantic proof itself.

If the optional slot is occupied, already spent or transport is ambiguous, the
signal remains unresolved/deferred and no eighth Coverage search is created.
Durable P3b slot state remains
`reserved → request_started → response_saved → processed`; `request_started`
never auto-retries, while `response_saved` keeps the established offline replay
path and current `processed` reuse additionally requires durable provenance of
the exact processed bytes. The common slot writer records hashes for saved
result/processed snapshots and binds them to the same request-contract hash,
saved-response hash and pre-optional bundle identity. A current transition to
`processed` additionally requires proven parsed-result lineage and stores the
exact `result_snapshot_sha256`; a processed snapshot without that link is not
current reusable state. Reservation identity is
not reconstructed from the post-request Coverage plan or the final research
`candidates.json`: both have a different lifecycle shape. Historical processed
journals without current snapshot provenance remain readable for deterministic
migration/sanitation but cannot silently become current reusable proof; the slot
stays consumed and no provider/search/page-refetch I/O is reopened. Active v7
также перепроверяет saved parsed result детерминированным replay уже сохранённого
raw response и требует exact equality, поэтому `raw A + parsed B` не проходит
recovery. Для processed legacy `unverified_resolution` preflight пересчитывает
current request contract из current signal/model/archive/search-window context;
stable signal id без совпадения полного request identity не разрешает early
complete/prior reuse. Эти проверки выполняются offline до preserved child
shortcuts. Если higher-priority required `unverified` появляется при доказанном
exact unstarted
P3b reservation, preserved v6 под тем же optional-slot lock, который защищает
request admission, атомарно заменяет полный P3b request/bundle contract на полный
legacy reservation. Отдельного release-then-reserve окна без durable owner нет;
started/response/consumed/foreign/mismatched state такой transfer не разрешает.

V7 закрывает отдельную recovery-дыру над `execute_audit_plan`: stale positive
processed proof evidence-v1..v5 не может пережить invalidation только потому, что
production решил переиспользовать complete digest или prior Coverage report до
вызова v6. До этих shortcut'ов v7 читает journal без его переписывания, применяет
тот же exact signal-bound provenance predicate, санирует current research и
reusable report и, если затронут publishable complete snapshot, сначала атомарно
пишет durable marker `coverage-p3b-v7-revocation-<DATE>.json` со state `pending`,
затем сохраняет forensic backups и убирает old `stories.json` из publishable
artifact. `pending` и `blocked` переживают crash; `completed` разрешён только
после clean rebuilt `candidates.json`/report/`stories.json`. Report-only stale
provenance очищается offline без ненужной инвалидизации чистого complete digest.
Preflight выполняет 0 provider calls, 0 Web Search operations, 0 retries и 0
mutable-page refetches и не возвращает consumed seventh slot.

Immediately before fresh Hybrid retrieval P4 performs a zero-paid viability
refresh over the saved Primary provenance and the current post-freshness/editorial
candidate pool. It may only re-open an early healthy Russia/China-Asia region when
the exact Primary regional candidates that survived the Primary final cap no
longer have a viable `include|consider` survivor. An already-open Search-derived
gap can never be closed by this step; Pulse-only or unrelated later candidates do
not become evidence that Primary was healthy. Ambiguous provenance preserves the
prior state rather than spending an extra search.

Hybrid v3 сохраняет обычный четырёхоперационный потолок и имеет только одно
одобренное платное исключение: если effective Search-derived `regional_health`
одновременно показывает gaps для Russia и China/Asia, разрешается один пятый
Hybrid search. Это нужно, чтобы не отнимать общий broad slot: выполняются три
broad passes плюс два раздельных regional health-check. Пятый search не является
новой ежедневной нормой и не активируется при одном или нуле региональных gaps.
P4 не создаёт новый slot; он только делает уже существующий double-gap branch
достижимым, когда ранний healthy-флаг стал ложным после filtering.

После production mutation финальный `summarize_production_status.py` вычисляет
**Discovery Health v1** только из уже сохранённых Primary, Source Pulse, Agency
Rescue, Hybrid и Coverage diagnostics. Story count намеренно не входит в
health-scoring: полный 7+ story release может быть `degraded`. V1 имеет три
состояния `healthy | degraded | indeterminate`, сохраняется внутри
`pipeline-status.json` и показывается в Actions Summary. Это purely diagnostic
layer: он не меняет editorial, Image API, commit/deploy decision, public short-
digest marker или recovery semantics и выполняет 0 OpenAI calls, 0 Web Search
operations и 0 network calls.

Production работает из GitHub Actions, хранит результаты в репозитории и
использует `posts/` как публичный deploy tree.

### 1.2. Локальный NotebookLM-video downstream

`automation/notebooklm-video/` находится в том же репозитории только для общей
версии исходников, документации и понимания связей. Он:

- запускается на Windows-машине пользователя, а не в nightly production;
- читает уже опубликованный выпуск через RSS;
- автоматизирует Gemini Notebook (бывший NotebookLM) через отдельный Яндекс.Браузер/Playwright профиль; current home UI создаёт выпуск через `+ Новый блокнот` / `Мои блокноты`, с fallback на legacy `Создать` / `Недавние блокноты`. При добавлении источника сначала пытается обнаружить прямое поле URL или точный пункт `Сайты` **только внутри подтверждённого диалога импорта источников**; иначе открывает control `+ Источники` (с fallback на `Добавить источники` / `Добавить источник`, включая icon ligature `add_2`); после UUID ожидает распознаваемую поверхность импорта или кнопку до 15 секунд в пределах UI timeout, нажимает кнопку открытия не более одного раза за попытку и ожидает диалог до 15 секунд, затем выбирает точный тип `Сайты`/`Ссылки`/`Website` внутри этого диалога. С 20.12.2026 одноимённая кнопка `Сайты` в Студии запускает генерацию интерактивного сайта, а не импорт: поиск пункта по всей странице запрещён. При отсутствии подтверждённого диалога импорт останавливается без вызова Studio/chat. Подтверждённая скриншотами форма `Ссылки на видео YouTube и сайты` использует многострочный textarea и отдельную кнопку `Добавить`: вводить/отправлять только в пределах этого диалога, без Enter-fallback (иначе добавится новая строка) или повторного click при неопределённом результате. Поле интернет-поиска никогда не используется для URL. Сразу ДО клика создания записывает `notebookCreateArmedAt`, затем игнорирует транзитный `/notebook/creating` и сохраняет постоянный UUID в `notebookUrl` **сразу при появлении адреса, до загрузки оболочки** (кнопка источников иногда называется `add_2 Источники`). Для same-day `NEW` с вооружённым create-click, но без UUID, выполняет read-only поиск на главной: только единственная ничем не занятая карточка с точным заголовком `Блокнот без названия`, той же датой выпуска и `0 источников` может быть закреплена; карточка может быть DIV без href, в таком случае разрешена только навигация в эту карточку с проверкой постоянного UUID и его отсутствия в других jobs. Поиск по названию помогает с длинными/виртуализированными списками. Если подходящих кандидатов ровно ноль, разрешён ровно один дополнительный create-click с долговечным `notebookCreateRetryArmedAt` ДО remote click; после этого третий create-click запрещён даже при неопределённом результате. При нескольких подходящих кандидатах retry блокируется. Перед remote submit URL записывает `sourceSubmitArmedAt`; при обрыве не выполняет третий create-click и не повторяет неопределённый submit. Старые пустые блокноты не удаляет автоматически;
- скачивает MP4; если найден локальный `downloads/_footer-vid.png`, сохраняет `-original.mp4`, checkpoint `DOWNLOADED`, рендерит 5-секундную беззвучную заставку через FFmpeg/ffprobe, проверяет финальный MP4 и только после этого ставит `DONE`, допускает FTP/Дзен/VK. `DOWNLOADED` возобновляется без скачивания, существующие `DONE` не меняются;
- создаёт PNG первого кадра;
- при включённой настройке доставляет media только в FTP-каталог `video`;
- после успешного локального этапа автоматически выполняет native Dzen browser-upload через тот же защищённый профиль, но в отдельной последовательной browser-сессии; до upload сохраняет UPLOAD_ARMED, после remote draft creation закрепляет draftId в DRAFT_CREATED, после однократного подтверждения metadata/cover/tags переводит в DRAFT_PROCESSING. Длительная обработка продолжится в следующих 10-минутных циклах на том же проверенном черновике без повторной загрузки. Первый publish click разрешён только после финальной готовности; CLICKED_UNVERIFIED сохраняется ДО клика. В пределах того же календарного дня после минимум трёх минут допускается ровно одна дополнительная попытка только для существующего exact draftId после проверки публикации, URL/metadata/готовности и durable RECOVERY_CLICK_ARMED до клика. Третий клик и новый upload запрещены. Проверка учитывает exact public ID; неоднозначный результат не означает успех;
- весь штатный Windows-комбайн выбирает только текущий календарный выпуск для автоматических NotebookLM/Dzen video/collections/article-video/VK; старые незавершённые задания не подхватываются и остаются для ручного оператора, при сохранении старого state/archive. При переходе суток последующие этапы прошлого дня пропускаются;
- после подтверждённого `PUBLISHED` выполняет отдельную post-publication фазу Дзен-подборок: same-day видео назначается в `Видеосводки по ИИ`, а same-day ежедневная сводка — в `Сводки по ИИ`; подтверждение хранится раздельно по обеим целям в локальном `state.json`;
- после `dzenCollections.status=COMPLETE` выполняет четвёртую post-publication фазу `dzen-article-video.js`: получает public URL same-day статьи/видео через Studio DOM/page-side capture с Windows clipboard только fallback; выбирает уникальную строку по отдельной дате и exact заголовку сводки (обычное видео — с ` | `), без ложных дублей родительских контейнеров, проверяет сохранённые URL и повторно URL статьи непосредственно перед открытием редактора; при наличии exact placeholder записывает article URL в локальный `downloads/_ИИ-Сводка.txt`, вставляет video preview перед H2 `Мировые лидеры ИИ` под новым H2 `Видеосводка`, выполняет двухэтапное `Опубликовать` -> `Сохранить изменения` с at-most-once state и завершает только после public verification. Runtime не читает clipboard ради сохранения пользовательского содержимого и не восстанавливает его после работы; Windows clipboard используется только как operational fallback для получения public URL из Studio; video paste в production выполняется browser-side через synthetic paste event с `DataTransfer`, а publish разрешён только после существующего real-preview oracle. Terminal `ERROR` не ретраится, кроме трёх production one-shot fail-closed классов и отдельного browser-paste migration recovery: (1) доказанный pre-edit link-resolution сбой без resolved links/editor/publish markers; (2) нестабильный exact пункт «Редактировать»/«Отредактировать» или точная старая ошибка отсутствия пункта «Отредактировать» при `failedFromPhase=LINKS_RESOLVED`, валидных article/video URL и отсутствии editor/embed/publish markers; (3) pre-publish clipboard-related сбой с resolved links, но без publish markers. Для единственной видимой exact команды редактирования допустим один physical click fallback при уникальном видимом target, подтверждённом elementFromPoint, и отсутствии уже начавшейся навигации. Перед новым изменением live editor инспектируется; сохранённая partial связка heading+embed продолжает только H2 formatting без повторного embed. Recovery каждого класса строго одноразовый и только в пределах текущей даты; publish/final-save uncertainty не ретраится;
- общий локальный text-log path ротируется shared writers через `log-utils.js` до append: day-boundary определяется по timestamp уже записанных log entries, а не по mtime/sidecar; повторный запуск в тот же день не имеет права ротировать предыдущие same-day строки. `worker.log` хранится 7 дней, error-log 30 дней, размерный порог 25 МБ. Rotated logs складываются в тот же локальный `archive/`, что JSON-history; cleanup text logs ограничен `worker-*.log`/`error-*.log` и не затрагивает JSON. Legacy sibling `logs/` автоматически мигрирует только известные rotated logs и obsolete sidecar. `dzen-browser-runner.js` намеренно остаётся прямым writer; если он первым запишет строку нового дня в старый active log, shared logger архивирует только старый префикс и сохраняет current-day suffix активным;
- unused `temp/` and `traces/` are not provisioned by active runtime or fresh setup; legacy empty directories may be deleted manually;
- active JSON state bounded: `state.json` и `downloads/_СКАЧАННЫЕ_ВИДЕО.json` держат 14 календарных дней независимо от статуса. Все датированные более старые jobs и registry records, включая `ERROR`, незавершённые и неопределённые at-most-once publication checkpoints, перемещаются без потери полей в локальный бессрочный `archive/` по месяцам. Архив не разрешает повтор неопределённой live-операции; duplicate/idempotency lookup и explicit old-date recovery сохраняются. Rehydrated старый job временно закрепляется в active на протяжении процесса для сохранения всех checkpoint и повторно архивируется при следующем штатном запуске.

Video runtime не является prerequisite, stage, fallback или recovery-компонентом
основного production. Ошибка video worker, collections или article-video stage не
должна менять статус ежедневной ИИ-Сводки и не должна блокировать её публикацию.

### 1.3. RSS boundary и архив Video → RSS

`posts/rss.xml` является article/image publication surface. Активные production
workflow и scripts не должны использовать RSS как канал доставки локальных видео
и не должны добавлять туда локальные video payloads или ссылки, включая:

```text
/posts/video/
medium="video"
type="video/*"
```

Контролируемый эксперимент выпуска `2026-08-27`, который добавлял Media RSS
`media:group` после появления публичной пары MP4+PNG, закрыт. Эксперимент не дал
нужной нативной публикации видео в Дзене, поэтому его production workflow,
script, tests и специальная retention-политика Actions runs удалены из active
paths.

Для сохранения наработки точные исходники перенесены в
`automation/archive/video-rss-enrichment-2026-08/`. Этот каталог reference-only:
он не находится в `.github/workflows/`, `automation/scripts` или
`automation/tests/`, не импортируется active runtime и не участвует в cron/test
discovery. Повторное использование требует нового изолированного эксперимента,
актуальной проверки платформы, architecture review и отдельного PR.

### 1.4. FTP video retention maintenance

Удаление старых MP4/PNG не является частью RSS semantics и не зависит от наличия
video metadata в content или RSS. В `repository-cleanup.yml` существует отдельный
downstream job, который после успешной основной cleanup-цепочки работает только с
уже опубликованным FTP-каталогом `video`.

Канонический entrypoint — `automation/scripts/cleanup_video_ftp.py`. Он получает
тот же `reference_date` и `retention_days`, которые использовала public cleanup,
входит только в hard-coded remote directory `video` и управляет только basename,
строго совпадающими с:

```text
ai-svodka-YYYY-MM-DD.mp4
ai-svodka-YYYY-MM-DD.png
```

При `cutoff_date = reference_date - retention_days` удаляется только media с
`publication_date < cutoff_date`; сама граничная дата сохраняется. Пара MP4+PNG
не является prerequisite: просроченный orphan одного из двух типов удаляется
независимо. Неизвестные файлы, расширения и каталоги игнорируются. Весь managed
inventory валидируется до первого DELETE; после apply выполняется повторный
listing и проверяется отсутствие всех удалённых targets.

## 2. Источники истины

| Область | Канонический источник |
|---|---|
| Подробная архитектура | `automation/ARCHITECTURE.md` |
| Репозиторные правила изменений | `/AGENTS.md` |
| Правила video-подпроекта | `automation/notebooklm-video/AGENTS.md` |
| Пользовательская карта проекта | `/README.md` |
| Карта production automation | `automation/README.md` |
| Editorial policy | `automation/specs/editorial-policy.md` и соответствующие validators |
| Production configuration | `automation/config/production-daily.json` и связанные config files |
| Независимые аудиты | `automation/audits/independent-audit-journal.md` |
| Controlled experiments | `automation/audits/experiments/` |
| Retrieval regression contracts | `automation/fixtures/recall/` |
| P3b permanent 20-case matrix | `automation/specs/p3b-exact-authoritative-binding-matrix.md` |
| P3b v7 recovery/rollback | `automation/P3B_V7_RECOVERY.md` |
| Video runtime/deployment | `automation/notebooklm-video/README.md` и `DEPLOYMENT.md` |
| Dzen collections runtime | `automation/notebooklm-video/dzen-collections.js` и `DZEN_COLLECTIONS_DEBUG_README.txt` |
| Dzen article-video runtime | `automation/notebooklm-video/dzen-article-video.js` и `DZEN_ARTICLE_VIDEO.md` |
| RSS no-video boundary | `automation/tests/test_rss_video_boundary.py` |
| Retired Video → RSS reference | `automation/archive/video-rss-enrichment-2026-08/` |
| FTP video retention | `.github/workflows/repository-cleanup.yml` и `automation/scripts/cleanup_video_ftp.py` |
| Final retrieval observability | `automation/scripts/discovery_health.py` и `pipeline-status.json` |
| Agency rescue observability | `automation/scripts/agency_discovery_rescue_v6.py` и `agency-discovery-rescue-transport*.json` |
| Weak-source retention regression | `automation/fixtures/recall/weak-source-signal-retention-2026-09-11.json` и matrix D6 |

Документация должна описывать реализованный код, а не предполагаемую будущую
схему.

## 3. Репозиторная структура

### 3.1. `automation/`

- `content/YYYY-MM-DD/` хранит структурированные материалы выпусков;
- `archive/index.json` хранит редакционную память и dedupe/material-update
  context;
- `archive/search-baselines/` хранит manifests постоянных search baselines;
- `archive/video-rss-enrichment-2026-08/` хранит inert reference-only snapshot
  закрытого Video → RSS эксперимента;
- `audits/` хранит независимые проверки и controlled experiments;
- `config/` содержит production/editorial/site/image/Source Pulse config;
- `prompts/` содержит active и исторические prompts;
- `fixtures/recall/` содержит machine-readable retrieval regressions;
- `fixtures/research/.runtime/` является ignored trusted ingress для внутреннего
  fresh research;
- `scripts/` содержит orchestration, retrieval, recovery, publication, cleanup и
  validators, включая `event_freshness.py`, active `source_freshness.py` v3,
  preserved `source_freshness_v2.py`/`source_freshness_v1.py`, active
  `source_pulse_supplement_v14.py`, preserved v1.3/v1.2 Pulse layers,
  `source_pulse_shadow.py`, `agency_discovery_rescue_v6.py`, preserved
  `agency_discovery_rescue_v5_base.py`, `agency_health_viability.py`,
  `regional_health_viability.py`, `discovery_health.py`, versioned Hybrid v2/v3,
  active P3b Coverage v7 with preserved v6/v5/v4/v3/v2 layers,
  shared `coverage_slot_handoff.py` and FTP-retention `cleanup_video_ftp.py`;
- `tests/` содержит основной Python offline regression suite, включая event/source
  freshness, Source Pulse Yandex/trusted-feed regressions, provider routing,
  Agency observability/viability/recovery, P3a weak-source retention, active P3b
  exact-binding/durable recovery/v7 preflight/20-case matrix, P4 regional
  viability, Discovery Health, no-video RSS boundary и retrieval budget/regional
  regressions;
- `notebooklm-video/` является отдельным локальным downstream-подпроектом;
- `preview/` и `recovery/` являются временными ignored runtime directories.

### 3.2. `posts/`

`posts/` является deployable public tree. Он включает страницы выпусков, RSS,
sitemap, изображения и постоянные assets. `posts/_footer-scr.png` является
постоянным production asset и не относится к dated retention cleanup.

Публичный FTP-каталог `video` не является tracked subtree `posts/` репозитория:
его MP4/PNG создаёт локальный downstream. RSS не используется для доставки этих
video assets и не должен ссылаться на локальный `/posts/video/` payload. Отдельный
retention job может удалять из `video` только строго классифицированные
просроченные MP4/PNG по контракту раздела 1.4; никакой другой FTP path в его
mutation scope не входит.

### 3.3. `.github/workflows/`

Содержит только постоянные production/maintenance/CI workflow. Закрытый
`video-rss-enrichment.yml` не входит в active inventory и хранится только под
`automation/archive/`. One-shot, emergency и patch workflow после выполнения
задачи в постоянном inventory не остаются.

## 4. GitHub Actions

Постоянный workflow inventory состоит из восьми файлов.

| Workflow | Ответственность | Может менять production state |
|---|---|---|
| `pr-gate.yml` | Always-on PR routing и единый required gate | Нет |
| `ci.yml` | Main CI, offline проверки основного production-кода | Нет |
| `video-ci.yml` | Video CI, dependency-free offline проверки video-подпроекта | Нет |
| `daily-production.yml` | Ежедневный retrieval/editorial/build/publish pipeline | Да, по production contract |
| `deploy-posts.yml` | FTP-синхронизация точного `posts/` выбранного commit | Да, только public deploy |
| `repository-cleanup.yml` | 32-day repository/public cleanup и отдельная FTP-video retention стадия | Да, только documented retention scope |
| `repository-hygiene.yml` | Уборка безопасно классифицированных GitHub objects | Да, только GitHub-object policy scope |
| `knowledge-maintenance.yml` | Read-only инженерная память, формальные проверки и review candidate | Нет |

Operator-facing слой Actions стандартизирован на русском языке. Названия workflow,
jobs/steps, технические идентификаторы и сырые сообщения GitHub/сторонних actions
могут оставаться английскими, но управляемые репозиторием dispatch-описания,
Summary, annotations, явные ошибки/предупреждения, recovery guidance и итоговый
статус должны быть русскоязычными. Каждый активный workflow оставляет русский
Summary на своей actionable границе; regression contract проверяет этот инвариант.

### 4.1. PR Gate

`pr-gate.yml` запускается для каждого pull request в `main` без `paths` filter.
Он сравнивает base/head commit, классифицирует changed paths и вызывает reusable
domain workflows:

- Main CI для production/shared paths;
- Video CI для `automation/notebooklm-video/**` и `video-ci.yml`;
- оба домена для изменения самого `pr-gate.yml` и mixed PR.

Финальный job всегда называется `Required PR Gate`. Именно он является
стабильным required status ruleset. Path-dependent Main CI и Video CI нельзя
делать required напрямую: когда workflow пропущен по path routing, required
status не появляется как успешный check и merge может зависнуть.

### 4.2. Main CI

Main CI является reusable workflow для PR Gate и сохраняет `workflow_dispatch`
и push-to-main проверку. Его push path filter исключает:

- `automation/notebooklm-video/**`;
- `.github/workflows/video-ci.yml`.

Video-only PR не становится зависимым от Python production CI. Изменения общей
архитектуры, production workflow/tests и других main-domain paths, включая RSS
boundary и FTP-video retention, маршрутизируются PR Gate в Main CI.

Main CI выполняет compileall, Python unit regressions и ключевые validators
editorial/archive/production/RSS/sitemap/structured-data contracts.

### 4.3. Video CI

Video CI является reusable workflow для PR Gate и сохраняет manual/push режимы.
На PR он вызывается только для video-domain changes. Текущий CI намеренно
dependency-free: он не выполняет `npm install` или `npm ci`, не запускает
браузер, NotebookLM, FTP или Windows DPAPI. Он использует Node.js для syntax
checks и offline contract smoke tests, которые работают только со встроенными
Node modules и committed files.

Полное npm-дерево video runtime при этом воспроизводимо: `package.json` и
committed `package-lock.json` являются одной версионируемой единицей, а локальные
setup/dependency entrypoints устанавливают зависимости через `npm ci`. Изменение
npm-зависимостей должно обновлять lockfile в том же PR и отдельно доказывать
чистую `npm ci` установку; обычный Video CI от npm registry по-прежнему не зависит.

Collections promotion добавляет два offline contracts: один проверяет
per-target `ADDED`/`PENDING` persistence, fixed collection targets, already-added
no-click marker и фильтрацию завершённых целей до browser launch; второй защищает
ordering `scheduled-worker.js` -> `dzen-collections.js`, outer full-flow lock и
no-browser skip после `COMPLETE`.

### 4.4. Enforcement CI boundary

`automation/tests/test_video_ci_boundary.py` проверяет разделение production/video,
`automation/tests/test_rss_video_boundary.py` запрещает video payload в committed
RSS и повторное подключение закрытого Video → RSS production path, а
`automation/tests/test_pr_gate_and_main_protection.py` проверяет always-on gate,
reusable domain CI, узкий automated-writer secret scope и canonical ruleset.
`automation/tests/test_video_ftp_cleanup.py` проверяет strict 32-day cutoff,
dry-run/apply, orphan semantics, MLSD/NLST listing, pre-delete validation,
post-delete verification и hard `video` boundary без RSS/local-runtime dependency.
Retrieval tests отдельно защищают Event/Source Freshness, Source Pulse safety,
provider routing, Agency observability/post-filter viability/recovery, P3a
weak-source evidence retention, P3b exact authoritative binding/durable recovery,
P3b v7 complete/prior-report reuse quarantine, P4 regional viability, Discovery
Health truthfulness, regional Hybrid allocation, search ceilings и compatibility
wrappers.

`automation/notebooklm-video/tests/video-boundary-smoke.js` проверяет hard FTP
boundary и ignore rules. `lockfile-contract-smoke.js` проверяет синхронизацию
`package.json`/`package-lock.json` и локальный `npm ci` contract.
`dzen-collections-contract-smoke.js` защищает третью Dzen-фазу, `dzen-article-video-contract-smoke.js` — универсальную дату, exact placeholder/manual-link preservation и article-video at-most-once markers, а `full-worker-contract-smoke.js` защищает ordering всех четырёх фаз и no-browser terminal skips.

### 4.5. Защита `main` и automated writers

Канонический desired ruleset хранится в
`automation/config/main-branch-ruleset.json`. Он нацелен только на default branch
и требует:

- pull request для обычных изменений;
- успешный `Required PR Gate` на актуальном base;
- linear history с merge через squash/rebase;
- resolved review threads;
- запрет удаления `main` и force-push.

Число обязательных approvals равно 0: репозиторий персональный, поэтому правило
не должно требовать невозможного self-approval. Bypass actor только `DeployKey`.
Нельзя заменять его repository-admin role или всем GitHub Actions App: это
расширило бы прямой write bypass на несвязанные workflows.

Два легитимных automated writer контура имеют direct-push по архитектурной
необходимости:

- `daily-production.yml` публикует validated release;
- `repository-cleanup.yml` фиксирует validated retention cleanup.

Только их финальные commit steps получают secret `MAIN_PUSH_DEPLOY_KEY` и
вызывают `automation/scripts/push_protected_main.sh HEAD:main`. Helper отвергает
другой refspec, использует отдельный SSH key только на время push и pin'ит
официальный GitHub Ed25519 host key.

FTP-video retention не является ещё одним Git writer: его job получает только
`contents: read`, использует существующие FTP credentials непосредственно в
cleanup step и не получает `MAIN_PUSH_DEPLOY_KEY`.

Пока deploy-key secret не установлен и ruleset ещё не активирован, helper может
использовать существующий authenticated `origin` как переходный fallback. Перед
активацией ruleset write deploy key и repository secret обязаны быть установлены;
после активации fallback больше не является рабочим путём. Repository hygiene,
Video CI, Main CI, PR Gate и deploy-posts этот secret не получают.

### 4.6. RSS no-video safety

Удаление Video → RSS bridge является production boundary, а не временным
отключением schedule. Ни один active workflow не должен:

- запускать archived `video_rss_enrichment.py`;
- проверять `/posts/video/` ради последующей мутации RSS;
- коммитить video metadata в `posts/rss.xml`;
- получать `MAIN_PUSH_DEPLOY_KEY` ради RSS-only video enrichment.

Committed RSS проверяется offline regression test на отсутствие local video URLs,
`medium="video"` и MIME `video/*`. Архив может содержать эти строки, потому что
он сознательно хранит историческую реализацию, но archive path не входит в active
workflow/runtime/test discovery.

### 4.7. FTP video cleanup ordering и safety

`repository-cleanup.yml` сначала выполняет обычный repository/public cleanup и,
если public tree изменился, его deploy. Job `video_ftp_cleanup` запускается только
когда `cleanup` успешен и `deploy` либо успешен, либо закономерно skipped из-за
отсутствия public изменений. Если public deploy упал, дополнительная удалённая
mutation в `video/` не выполняется.

Manual `workflow_dispatch` сохраняет общий `apply=false` default: FTP-video job в
этом режиме только строит remote plan. Scheduled cleanup и manual `apply=true`
передают `--apply`. Cleanup получает exact `reference_date` из результата public
cleanup и тот же `retention_days`, поэтому tracked content, public pages и FTP
media не имеют независимых календарных cutoffs.

Remote safety contract:

- FTP directory hard-coded как `video`; пользовательский remote path не принимается;
- MLSD предпочтителен, NLST используется как совместимый fallback;
- DELETE получает только безопасный basename, никогда полный/относительный path;
- managed filename contract ровно `ai-svodka-YYYY-MM-DD.(mp4|png)`;
- невозможная календарная дата в managed-shaped имени блокирует весь apply до
  первого DELETE;
- unknown names, extensions и directories игнорируются;
- после DELETE выполняется повторный listing и presence verification;
- partial remote failure безопасно повторяем: следующий run планирует только
  оставшиеся старые assets;
- скрипт не читает RSS, local worker state или OpenAI API.

### Завершённый эксперимент Sol 6.1: V1/V2 (29.10–01.11.2026)

**С 02.11.2026 ежедневная архитектура снова полностью Terra-only**.
Опциональный `sol61_editorial_shadow` удалён из
`.github/workflows/daily-production.yml`; у job нет никакого
условия запуска, поскольку самой стадии **не существует**.
Отдельного Sol API-вызова после продакшен-публикации больше нет.
В `generate_digest_preview.py` удалена V2-инструментация
`production-daily/editorial-input-snapshots`; штатная редактура
Terra не модифицируется ради экспериментальных артефактов.
Производственная модель остаётся `gpt-5.6-terra`, требования
к редактуре, Source Pulse, Hybrid, Coverage, поиск, Image API,
RSS, FTP, recovery, конкуренция writer и единственный cron
не изменены.

Исторические V1 и V2 получили настоящие Sol responses и были
проверены: V1 (29–31 октября) сравнивал независимый **компактный**
отбор с укороченным context и известной ошибкой выбора архивных
записей, V2 (1 ноября) сравнивал два полных редакторских прогона Sol
на оригинальных байтах Terra prompts и той же `EDITORIAL_SCHEMA`,
оба прошли изолированную валидацию, но **не полный**
publication/Coverage/recovery replay.
По расходам V2 существенно больше V1; сервисный tier не гарантирует
постоянной бесплатности. Статистика V1 и V2 неоднородна.

Скрипты `automation/scripts/sol61_editorial_shadow_once.py`
и `automation/scripts/sol61_full_editorial_shadow.py` оставлены
как **неактивный справочный код** для будущего разрешённого
восстановления; их тесты перемещены из active discovery
в исторический audit. Чтобы возобновить Sol, потребуется
новый PR с продуманным бюджетом и тестами. Actions variable
`SOL_EDITORIAL_AUDIT_ENABLED` не может запустить отсутствующий job.

**Неизменённые оригиналы и отчёты**:
[RESULTS_AND_RESTART.md](audits/experiments/2026-10-29-sol61-editorial-shadow/RESULTS_AND_RESTART.md)
и [evidence-index.json](audits/experiments/2026-10-29-sol61-editorial-shadow/evidence-index.json).
Там сохранены ID GitHub Actions runs, original artifact ZIP SHA-256,
внутренние manifests, выбранные candidate IDs, usage, методологические
ограничения, исходные PR и порядок восстановления. Все четыре оригинальных ZIP побайтово помещены в [объединённый архив](audits/experiments/2026-10-29-sol61-editorial-shadow/original-evidence/sol61-editorial-evidence-2026-10-29_2026-11-01.zip)
в публичной истории Git, SHA-256: `5a6fb1ce1dd0c01c747c3c851e7cf4384c19dd9a5f3ddfc9a076c1bc60c19c84`.
Срок хранения исходных GitHub Actions artifacts остаётся ограниченным;
архив Git не является входом production, recovery или Sol workflow.

## 5. Nightly production и временная непрерывность

Canonical continuity anchor равен `search_cutoff_at` последнего успешно
опубликованного выпуска и никогда не двигается назад.

Fresh discovery может использовать bounded healing overlap до 24 часов перед
anchor, чтобы восстанавливать важные события, пропущенные предыдущим выпуском.
Exact source URL уже опубликованного события отсекается до merge, а downstream
semantic archive dedupe остаётся обязательным.

Exact `search_window.end_at` является authoritative current-time boundary для
Primary, Source Pulse, conditional agency rescue, Hybrid, Coverage и sentinel.
Model/system calendar date не может переопределить эту временную границу.

Retrieval queries используют короткую date-free relative-freshness формулировку.
Exact timestamp window применяется после retrieval как eligibility boundary.

## 6. Retrieval pipeline

### 6.1. Primary Recall

Stable public entrypoint: `automation/scripts/primary_recall_search.py`.
Preserved implementation currently sits behind it as a versioned engine.

Fresh production выполняет ровно 12 mandatory search operations:

1. `global_breaking`;
2. `major_agencies`;
3. `models_products_agents`;
4. `infrastructure_chips_cloud`;
5. `business_investment_partnerships`;
6. `china_asia_models`;
7. `china_asia_integrations`;
8. `russia`;
9. `developer_tools`;
10. `security_safety`;
11. `legal_regulation`;
12. `independent_missing_events`.

Каждый mandatory pass выполняет ровно одну `action.type=search` operation и один
logical query. Navigation calls после поиска не считаются дополнительными search
operations. Primary candidate cap применяется после завершения всей матрицы, а
не инкрементально.

`major_agencies` является отдельным Reuters/AP/Bloomberg/FT high-signal route.
Broad catch-all routes остаются source-neutral. China/Asia model и
integration/business routes не схлопываются; Russia остаётся отдельным mandatory
slot.

Paid retrieval strict schema хранит page publication time отдельно от
event-origin evidence. `published_date`/`published_at`/`time_precision` относятся
к цитируемой странице. Nullable поля `event_date`, `event_at`,
`event_time_precision`, `event_origin_url`, `event_evidence_kind` и
`event_date_evidence` относятся к событию. Retrieval не обязан выдумывать origin:
при неоднозначном доказательстве event fields возвращаются как `unknown`/`null`.
Before the optional seventh Coverage Web Search, `ensure_story_coverage_v8._validated_eligible_pool` performs a **zero-network read-only preflight** using the same `story_coverage.merge_candidates` rules as final admission (window/freshness/verification, URL duplicate and candidate cap). Existing admitted Primary candidates are preserved; rejected raw `include|consider` audit hits do **not** suppress the fallback. Source-health rescue targeting is based on this validated pool too. With 6/6 directions complete, one free Coverage operation and zero validated candidates, recall-sentinel may use **exactly the existing seventh slot**; completed/reused sentinel or exhausted budget still block extra transport. No changes to query wording, 7-call Coverage maximum, 24/25 whole-pipeline ceilings, daily publisher, or journal-bound recovery. Independent replay of frozen 2026-11-02 evidence and offline regression cover both verified Chat/Work (no seventh call) and a controlled unverified negative (one mock seventh call).

Coverage `story_coverage.validate_audit_candidate` ремонтирует только ошибочную
метку `time_precision=datetime` при `published_at=null`, если
проверенное событие имеет ту же документированную дату и весь этот день целиком
находится внутри точного временного окна. Она понижает точность до `date`,
фиксирует причину в notes, не придумывает точное время, не допускает пограничные
дни и не обходит обязательную верификацию. Это исправляет восстановление
сохранённых Coverage candidates, в частности отклонение сообщения Chat/Work
от 01.11.2026 в запуске 41375795360, без повторных paid searches.

Исторически выпуск 02.11.2026 восстанавливался через два строго
идентифицированных pre-admission исключения, добавленных PR #239–240.
После успешной публикации эти **разовые** исключения удалены из
`editorial_repair_guard.py`: они больше не влияют на production.
Штатный durable Editorial Repair по-прежнему восстанавливает проверенный
journal/response без повторной оплаты. Legacy pending с неизвестным
provider admission остаётся fail-closed; из legacy pre-request evidence
сохранилось только исходное правило для ошибки отсутствующего SDK OpenAI.

Retrieval Quality P3a расширяет только сохранение rejection evidence. Для
`reason_code=weak_source` row должен иметь HTTPS source URL, явный или
консервативно извлечённый organization prefix, хотя бы один product/model version
anchor и lifecycle/action anchor. Тогда сохраняются исходный URL/reason и эти
identity hints как `signal_class=weak_source_product`. Это не авторитетная
identity: row остаётся `status=unresolved`, `resolution_required=false`,
`candidate_eligible=false`, `additional_search_operations=0` и
`resolution_eligibility=deferred_exact_authoritative_binding`. Неполный
weak-source row по-прежнему не попадает в queue. Existing high-signal
`unverified` scoring/resolution semantics не меняются.

После того как versioned Primary engine вернул trusted runtime research, public
wrapper запускает Source Pulse v1.4 supplement на том же exact saved window и
только затем возвращает research в `run_digest_preview.py` для Event Freshness +
Source Freshness Proof и первого editorial. Source Pulse promotion не имеет права
закрывать Search-derived `regional_health` gap. После freshness/editorial P4 может
только переоткрыть ранний false-healthy регион по exact Primary provenance; это
не является пересчётом здоровья по Pulse-кандидатам.

### 6.2. Conditional agency discovery rescue v6

После первого editorial и перед Hybrid может выполняться bounded missing-event
rescue. Early Search-derived trigger сохраняется: технически завершённый
`major_agencies` с `raw_count == 0` или `accepted_count == 0` открывает rescue
независимо от общего количества candidates/stories. Положительный early
`accepted_count`, однако, больше не является постоянным доказательством здоровья.

Перед paid rescue active v6 вызывает `agency_health_viability.py`. Bridge берёт
raw candidates только из original Primary `major_agencies`, пересекает их с
`primary_report.final_candidates`, а затем сопоставляет эти exact Primary agency
rows с текущим post-freshness/editorial `candidates.json`. Если accepted Primary
agency candidate выпал из final cap либо все его доказуемые current matches стали
непригодны (`recommendation` не `include|consider`, explicit
`event_freshness_status=stale` или `freshness_status=old_reprint`), trigger
получает `major_agencies_no_viable_survivor_after_filtering`. Если хотя бы один
exact viable Primary agency survivor остаётся, rescue подавляется.

Identity deliberately conservative. Когда обе стороны имеют source URLs, нужен
shared URL; same-title на другом источнике недостаточен. Title fallback разрешён
только если у одной стороны отсутствует source identity. Если часть expected
Primary agency provenance не сопоставляется однозначно, prior no-search state
сохраняется: неоднозначность сама по себе не разрешает paid call. Source Pulse,
Hybrid/Coverage или иной later candidate не может выдать себя за здоровье
Search-derived `major_agencies` только благодаря общей теме/заголовку. Agency
health bridge выполняет 0 OpenAI calls и 0 Web Search operations.

Разрешена максимум одна дополнительная Web Search operation. Active provider
route в v6 остаётся тем же Reuters-only route, который был доказан в v5, и
acceptance требует прямого `reuters.com` primary URL. Syndication/aggregator URL
не заменяет прямой источник. Rescue не повышает significance и не гарантирует
публикацию.

P3 вернул единственному rescue slot global publisher-route роль. Query v6
побайтно сохраняет v5 global source-neutral формулировку по тематике AI
models/research/business/infrastructure; Search-derived Russia/China-Asia gaps
сохраняются только в diagnostics и больше не подменяют query словом Russia/Asia.
Новый post-filter health trigger и P2 observability не меняют query,
domain/provider routing или число slots. Preserved v4 и побайтно сохранённый
`agency_discovery_rescue_v5_base.py` остаются replay/rollback implementations.
Rescue использует ту же strict event-origin schema, что и Primary, и не получает
отдельного freshness search.

State сохраняется до и после paid call. `search_started` автоматически не
ретраится, потому что consumption единственного search может быть неизвестен.
`search_completed`/`merge_failed` могут продолжить merge из сохранённого response
без второго search. Единственное исключение для старого terminal-looking state —
saved `not_triggered`, который доказуемо имеет `executed=false`, reserved=0 и
`search_operation_count_contribution=0`: его разрешено только детерминированно
переоценить по current agency-health contract. Если новый health trigger красный,
используется ранее не потраченный единственный slot. Любой started/spent/failed/
completed/indeterminate search остаётся at-most-once и не получает повторной
операции.

P2 observability сохраняет исторический `validated_count` без изменения
семантики и публикует его явный alias `pre_merge_eligible_count`. Отдельный
`post_validation_count` отражает кандидатов после schema/window validation до
последующего dedupe/cap. Provider source metadata не сворачивается в bool: report
различает missing, explicit null, explicit empty list, nonempty list, malformed и
unknown. Transport capture диагностический, а не replay journal: legacy/injected
пути без capture остаются `legacy_or_injected_unobserved`, что не разрешает новый
wire call.

### 6.3. Source Pulse v1.4 supplemental discovery и shadow fusion

Source Pulse состоит из двух связанных режимов над одним сохранённым snapshot.

**Pre-editorial supplement.** После fresh Primary public wrapper вызывает
`source_pulse_supplement_v14.py`. V1.4 является узким versioned wrapper поверх
сохранённого v1.3. Он использует фиксированный registry, обычный bounded HTTPS
polling и **0 OpenAI / 0 Web Search operations**. V1.3 сохраняет Yandex
publication-date repair поверх v1.2; v1.4 добавляет только trusted first-party
feed publication fallback для явно одобренных Tier-A official RSS/Atom items.

Базовые свойства, унаследованные из v1.2/v1.3:

- source-aware обработка распространённых Russian/English/Chinese date shapes;
- узкие host-specific response caps для известных крупных first-party/news
  indexes вместо глобального безлимитного увеличения;
- явная диагностика HTTP-success с parsed items, но без пригодной date evidence;
- `complete_with_gaps`, когда transport/parser/source health деградирован;
- Tier-A `trusted_news` как отдельная роль, не равную официальному источнику
  компании;
- Yandex first-party URL+visible-date repair остаётся узким и source-specific.

JSON-LD, RSS/Atom и `<time datetime>` semantics исходного collector сохраняются.

P2 Yandex adapter намеренно не расширяет generic Source Freshness parser. Для
Yandex IR/company-news article допустимы только одобренные first-party URL shapes,
где URL/id содержит валидную дату `DD-MM-YYYY`. Эта дата становится пригодным
fallback только при втором независимом first-party сигнале: совпадающей видимой
дате в локальном index item/neighborhood или в верхней части direct article page.
Если старый parser уже заполнил конфликтующую ненулевую дату, наличие значения
само по себе не даёт ему приоритет; без corroboration конфликт становится
undated/fail-closed. Existing generic machine-readable publication metadata
остаётся authority и не заменяется Yandex fallback.

P1 trusted-feed repair v1.4 разрешает saved feed timestamp как publication proof
только для источника, явно одобренного в коде и всё ещё зарегистрированного как
Tier-A `official` + `rss_atom`. Начальный allowlist содержит только
`openai_news_rss`; допустимы RSS `pubDate` и Atom `published`, но не Atom
`updated`. Feed и item должны быть HTTPS exact same-host, normalized
`source_item_id` обязан совпасть с normalized item URL, timestamp должен быть
aware и попадать в exact saved window. Direct page publication metadata остаётся
authority; конфликт даты или redirect/canonical drift fail-closed отклоняют
fallback. Feed для этого доказательства повторно не запрашивается.

Candidate influence разрешён только по узкому контракту:

- lead обязан иметь fusion disposition `pulse_only`;
- только Tier A с `role=official` или `role=trusted_news`;
- Tier B остаётся `lead_only` и никогда не мутирует candidate pool;
- lead URL повторно открывается обычным HTTPS;
- final URL для `trusted_news` обязан остаться в source allowlist;
- publication evidence обязан детерминированно попадать в exact saved window;
- title/page summary обязан пройти deterministic AI relevance gate;
- candidate входит только как `recommendation=consider`;
- Source Pulse не назначает `include`, legal/curiosity privilege или высокий
  significance; supplemental score остаётся консервативным;
- обычный `story_coverage.merge_candidates` применяет schema/window/exact-URL
  validation и общий candidate cap.

Российский registry включает Yandex IR, MWS и VK как Tier-A official surfaces.
ТАСС включён как Tier-A `trusted_news`, прежде всего через
`https://tass.ru/tag/iskusstvennyi-intellekt`; это не делает ТАСС «official
company source» и не даёт автоматического `include`. При антиботе/403 такой
источник обязан отображаться как degraded/unavailable diagnostic, а не как
успешно проверенный. CNews остаётся Tier-B `lead_only` и не может напрямую влиять
на publication.

China/Asia registry включает first-party Baidu, Alibaba Group/Alibaba Cloud,
XPeng и DeepSeek surfaces; IT之家 остаётся Tier-B lead-only. Alibaba Cloud имеет
bounded community fallbacks, чтобы HTML/payload drift одного index не означал
автоматический нулевой discovery.

После supplement штатный trusted-runtime Event Freshness + Source Freshness v3
**ещё раз** проверяет merged Primary+Pulse research до первого editorial. Source
Freshness v3 сохраняет direct-page/first-party v2 behavior и отдельно валидирует
candidate-local persisted trusted-feed proof против текущего registry и exact
primary URL. Feed при этом не repoll'ится. Source Pulse deterministic candidates,
которые не имеют отдельного event-origin evidence, получают
`event_freshness_status=unknown`, сохраняют recall и всё равно обязаны пройти
fail-closed source proof. Следовательно, внутренний Pulse parser не является
единоличным публикационным authority и не обходит freshness boundary.

**Поздний shadow/fusion.** Hybrid продолжает вызывать
`source_pulse_shadow.py`, но normal fresh run находит уже сохранённый
`source-pulse-<DATE>.json` и переиспользует snapshot без второго polling. Этот
этап не добавляет новых Pulse candidates. После Hybrid тот же snapshot снова
сравнивается с merged research для `fusion_post_hybrid`.

Source Pulse никогда не закрывает Search-derived regional gap и не может
имитировать Search-derived `major_agencies` health. P4 pre-Hybrid regional
viability refresh и agency-health bridge используют только exact Primary
provenance. Pulse-only или unrelated later candidates не могут сделать
соответствующий Primary route healthy и не могут подавить conditional recovery.
Поэтому двухплоскостная discovery architecture сохраняется.

Runtime diagnostics в `preview/production-daily/source-pulse-<DATE>.json`
содержат transport/parser/source health, v1.4 counters, v1.3 Yandex repair
следы, trusted-feed publication evidence, pre-promotion fusion, per-lead
promotion/rejection disposition, page freshness evidence, promoted URLs, merge
rejections, post-promotion fusion, reuse flag и later post-Hybrid fusion. Весь
`production-daily/` уже входит в обычный Actions artifact.

Source/network/parser/promotion error fail-open только для уже валидного Primary:
ошибка Pulse не должна превращать успешные обязательные Search passes в
production failure. Она обязана остаться в diagnostics. Same-day recovery не
repoll'ит mutable Pulse sources. V1.4 может детерминированно использовать только
сохранённый snapshot/proof: v1.3 Yandex normalization исправляет сохранённый
URL/title date evidence и exact-window filtering, а trusted-feed path валидирует
уже сохранённое exact-item доказательство. Ни один из путей не делает новый feed
polling или paid retrieval.

### 6.4. Hybrid completeness v3

Stable public entrypoint: `hybrid_search_completeness.py`. Public wrapper сидит
поверх preserved Hybrid implementations, включая V2/V3, чтобы не ломать stable
imports, saved-artifact recovery и monkeypatch-oriented tests.

Перед вызовом preserved v3 stable wrapper запускает
`regional_health_viability.py`. Он читает `primary-recall.json` и текущий
post-freshness/editorial `candidates.json`, берёт raw candidates только из
original Primary region directions и пересекает их с `final_candidates`, поэтому
ранний per-direction accepted count не может скрыть candidate, выпавший из
Primary final cap. Exact Primary regional candidates затем сопоставляются по
normalized title или shared source URL с текущим pool. Если все доказуемо
сопоставлены и viable `include|consider` survivors нет, ранний healthy-флаг
переоткрывается. `event_freshness_status=unknown` сам по себе не делает candidate
непригодным. При неполной provenance/identity прежнее состояние сохраняется и
новый search из одной неоднозначности не разрешается.

Это strictly one-way safety transform: `health_check_needed=false` может стать
true; true никогда не становится false. Таким образом Source Pulse или поздняя
fusion не могут замаскировать слабый Search route. P4 не меняет query text,
provider/domain routing, candidate schema, editorial ranking, Coverage directions
или search ceilings и выполняет 0 OpenAI/Web Search operations.

Базовый контракт Hybrid остаётся прежним: три fixed one-search passes и максимум
один optional adaptive/regional health slot, то есть обычный hard ceiling равен
**4 Hybrid Web Search operations**. API domain filter для Hybrid отсутствует.
Russia/Asia health check не является publication quota.

Regional allocation:

- **нет effective Search-derived regional gap** — штатные три broad passes и
  только прежний adaptive fourth slot при обычной cluster-gap необходимости;
- **один gap** (`russia` или `asia`) — три broad passes + один dedicated regional
  health-check, максимум 4 Hybrid searches;
- **оба gaps одновременно** — единственный одобренный paid extension: три broad
  passes + dedicated China/Asia + dedicated Russia = максимум 5 Hybrid searches.

Пятый search существует именно для сохранения третьего broad pass. Старый
zero-budget компромисс `2 broad + Asia + Russia` больше не является production
allocation на double-gap path. Завышенный caller limit, например 99, не может
создать шестой search. Пониженный baseline limit не активирует conditional
extension автоматически.

China/Asia и Russia используют разные source-neutral queries. Russia query
русскоязычный; China/Asia query не объединяется с Russia в один англоязычный
поисковый запрос. P3 representative anchors Tencent/Hunyuan/Qwen/DeepSeek/GLM и
Яндекс/Сбер/VK/МТС/copyright-training-data сохраняются. Названия компаний в hints
не являются AND/whitelist contract.

Lifecycle-dedupe prompt отдельно запрещает склеивать разные материальные стадии
только из-за общей сущности и даты: раскрытие автора анонимного preview не равно
финальному именованному релизу; объявление финансирования не равно закрытию
сделки; preview не равно публикации весов/production availability. Обычная
schema/window/archive validation chain сохраняется и остаётся publication
authority. Hybrid strict schema и prompt используют тот же event-origin contract,
не меняя search query или budget.

Новые candidates проходят обычную validation/dedupe chain. Editorial rerun
происходит только после реально принятого rescue/Hybrid candidate. Pulse не
требует отдельного rerun, потому что его bounded promotion происходит до первого
editorial. Hybrid failure не должен уничтожать уже пригодный Primary/Pulse/rescue
artifact.

Hybrid report хранит отдельно P4 `regional_health_viability`,
`conditional_paid_extension`, effective budget и `retrieval_health`. Выпуск может
быть volume-full и одновременно иметь `complete_with_regional_gaps`; это
диагностическая truthfulness, а не требование добивать регион квотой.

### 6.4a. Editorial section placement is recoverable, not a new paid stage

After exact candidate-to-story source-link matching and event-repeat checks, the
local editorial normalizer may move intact `<h3>` story blocks between the
canonical world, China/Asia and Russia `<h2>` sections. It uses the main event
actor (the first semicolon-separated organization, or headline-leading company)
and explicit Russia geography, not incidental mentions of vendors in lists.
A story citing Moonshot as an attacker tool does not become a China-company
story when CyberCartel is the principal actor. If leading China/world identity
conflicts, or the China name is only incidental, World is the safe fallback,
with an explicit nonblocking warning in validation, policy-normalization and
editorial_notes. A missing World h2 may be reconstructed when all story blocks
remain structurally sound and unambiguously source-mapped. Relocation preserves
the whole story HTML and source links; candidate selection order is re-bound from
source links after movement, without another provider request.

Normalizing a heading is not permission to alter factual prose, invent sources,
remove stories, ignore semantic event repeats, or bypass source/age/archive
freshness gates. Ambiguous candidate-to-source mapping and malformed structural
HTML still fail closed. Saved editorial responses are immutable and replayed
from the same protected recovery bundle; normalization writes only the derived
editorial artifact and auditable `policy-normalization.json`/editorial notes.
This is zero-paid presentation repair, not a change to Primary/Hybrid/Coverage
search budgets or editorial content selection.

### 6.5. Fallback Coverage

Stable public entrypoint: `ensure_story_coverage.py`. Active public implementation
is P3b v7 over preserved v6; direct `execute_audit_plan()` semantics remain the
preserved v6 hardened path, while production CLI additionally runs v7 recovery
preflight/postflight around the historical Coverage policy.

Coverage содержит шесть mandatory directions и максимум семь search operations.
Седьмой slot является bounded adaptive slot и не превращается в дополнительный
неограниченный поиск. Technical partial/error audit fail-closed. Полностью
завершённый search с пустым publishable pool может завершиться успешным
`editorial_stop` без искусственного наполнения выпуска.

2026-11-22 replay hardening: при повторном применении завершённого Coverage
над уже объединённым исследованием ноль вновь принятых кандидатов **не**
дописывает `Targeted coverage audit добавил кандидатов: 0.` в `research_notes`.
Пул, ID и диагностические поля остаются hash-identical, что обязательно для
sealed `Editorial Repair` v2. Если уже существует
`editorial-repair-YYYY-MM-DD.json`, `ensure_story_coverage_policy.py` до
перезаписи проверяет **весь** полученный research JSON против сохранённого
`coverage-audit-merged-candidates-YYYY-MM-DD.json`: несовпадение или
отсутствующий durable input являются fail-closed, существующие файлы не
переписываются. Только после точного совпадения P0 journal guard проверяет
research/candidate/archive/window identity, saved response и разрешение
на транспорт; `response_saved` может только replay, не новый платный запрос.

Сохранённый Editorial `status:error` с нулём selected и пустым `article_html`
является явным отказом из-за отсутствия подтверждённых сюжетов: генератор
фиксирует raw immutable response, сообщает `Редакционная остановка без публикации`
**до** HTML-нормализации и не выдаёт сбивающую с толку ошибку h2/h3. Он
по-прежнему возвращает nonzero, не создаёт статью, изображение или publish;
этот путь не следует автоматически превращать в разрешение повторной
оплачиваемой Editorial или ослаблять Source Freshness. Существующий green
`editorial_stop` допускается только по собственной строгой zero-pool
процедуре (completed 6/6 и сохранённые доказательства).

Coverage normal/resolution candidate schema получает те же nullable event-origin
fields, что Primary/Hybrid/rescue. Это не создаёт нового search. Надёжный stale
event будет отсеян deterministic freshness gate до editorial; неизвестный origin
не становится автоматическим false negative и продолжает к source-page proof.

Retrieval Quality использует свободный седьмой slot для одного source-neutral
resolution search по high-signal evidence. `unverified` не становится
`verified` и не попадает в publication. Но завершённый resolution считается
`bounded_unverified_exhausted`, если каждый required signal поддержан минимум
тремя matching `unverified` rejection с трёх разных source hosts, search
завершил ровно одну operation, сохранил ровно один query и не использовал
domain filter. Один/два host, same-host repetition, unrelated evidence,
multiple search operations или technical/API ambiguity остаются fail-closed.
Same-day recovery детерминированно переиспользует такой сохранённый seventh
slot без повторной Web Search operation.

P3a weak-source rows намеренно не входят в legacy resolution admission. Они
сохраняются для диагностики с `resolution_required=false`, поэтому существующий
`_required_signals()` их игнорирует. Сам P3a не связывает внешний authoritative
reference и не расходует slot.

Preserved P3b v6 является semantic/slot consumer того же optional seventh slot и
использует binder `weak_source_exact_binding_v4.py`. Durable request identity
остаётся совместимым `VERSION=2`, а binder v4 отдельно маркирует current positive
semantic proof через `EVIDENCE_VERSION=6`. Active v7 не повышает этот marker:
его scope находится над binder и касается production reuse ordering. Evidence v6
сохраняет previous fail-closed lifecycle/replacement hardening и fifth-review
semantics, но делает history relation-local для самой lifecycle relation.
Unrelated old full date или background не может скрыть current
negation/state/foreign attribution; old cancellation/state, доказуемо связанный с
historical relation, не veto'ит отдельную current exact claim; old year/date до
или после lifecycle action остаётся historical только через clean relation
bridge. Unicode wrappers, включая `«…»`, `‹…›` и fullwidth `（…）`, не скрывают
separate trailing foreign `by` attribution. Historical/background claim сам по
себе никогда не становится current positive proof. Выбирается максимум один
qualified weak-source signal. Admission требует реальной authoritative non-weak
страницы, exact organization, всех retained version/model anchors,
lifecycle/action, deterministic Event/Source Freshness и archive/dedupe.
Provider/model labels, fuzzy same-company matching, similar version, preview/GA,
benchmark/release и old/current совпадения proof не являются.

Required legacy `unverified` resolution имеет приоритет. Если current P3b journal
доказан как exact тот же intent и всё ещё `reserved` без wire-attempt, response,
snapshot или consumed/ambiguous evidence, preserved v6 передаёт slot не удалением
reservation, а `coverage_slot_handoff.transfer_reserved_slot`: под тем же
inter-thread/inter-process slot lock, который защищает `prepare_slot` и
`activate_slot`, exact expected source journal заменяется полным legacy
request/bundle contract одним atomic replace. Crash после transfer оставляет
полный legacy `reserved`; crash после admission оставляет `request_started`.
Concurrent mutation, started/response-bearing, foreign, invalid или mismatched
journal transfer запрещают и оставляют fail-closed.

Durable states P3b slot journal остаются
`reserved → request_started → response_saved → processed`. `request_started`
означает неизвестный consumption/outcome и автоматически не ретраится.
`response_saved` replay и compatible current-evidence `processed` reuse
выполняются offline без нового provider search; mutable authoritative page при
saved replay повторно не открывается. Positive `processed` snapshot с evidence-v1,
evidence-v2, evidence-v3, evidence-v4 или evidence-v5 predates current binder
evidence v6, не переиспользуется как современное proof и деградирует fail-closed
без нового поиска. Stale-proof revocation остаётся preserved-v6 postcondition для
каждого direct `execute_audit_plan()` result даже при drift current
model/archive/request hash: obsolete signal-bound P3b candidate удаляется,
unrelated durable candidates сохраняются, optional seventh slot остаётся
consumed, а provider search, retry и page refetch не открываются.

V7 добавляет тот же revocation invariant **до** production shortcuts, которые
могут не вызвать `execute_audit_plan` вообще. При stale positive processed proof
v1..v5 reusable `coverage-audit.json` санируется до `prior_complete` reuse. Если
stale provenance присутствует в current `candidates.json` или complete
`stories.json`, v7 до historical policy атомарно фиксирует recovery marker
`pending`, делает first-write-only forensic backups, удаляет exact stale
signal-bound candidate, выводит old `stories.json` из publishable path и тем самым
запрещает `existing_full_digest` и old-snapshot editorial fallback. Child failure
оставляет `pending`; child success без нового clean `stories.json` или с
возвращённым revoked id/title/source переводит marker в `blocked` и возвращает
non-zero. Только postflight без stale provenance переводит marker в `completed`.
Повторный run после crash сохраняет первый original SHA/backup и продолжает
fail-closed даже если исходный optional-slot journal позже недоступен. Если stale
provenance находится только внутри reusable report, sanitation выполняется
двухфазно offline; clean complete digest не инвалидируется. V7 никогда не
переписывает optional-slot journal и не открывает provider/search/page-fetch I/O.
Canonical rollback/quarantine procedure: `automation/P3B_V7_RECOVERY.md`.

`reserved` не может восстановить optional capacity, если prior runtime уже
доказывает семь consumed Coverage operations: временный six-call routing clamp не
имеет права стереть этот факт. Если seventh slot уже занят обязательным resolution
или другим разрешённым контрактом, signal остаётся unresolved/deferred; восьмой
Coverage search не появляется.

Fresh-agency source health использует тот же свободный seventh slot только когда
ненулевой пригодный пул одновременно (a) не имеет свежего прямого
Reuters/AP/Bloomberg/FT primary source и (b) содержит событие, которое уже
разрешено узким corroboration selector: funding/M&A/investment,
data-center/infrastructure/chips или partnership. Сам факт отсутствия agency
primary не расширяет selector и не превращает legal/model/coding событие в
обязательный Reuters-target. Если source-health gap существует, но допустимого
target нет, rescue фиксируется как `not_applicable`, seventh search не выполняется
и уже завершённые шесть mandatory Coverage directions остаются пригодным
доказательством полноты. Если допустимый target есть, обычный bounded one-search
rescue остаётся обязательным; его technical/API failure по-прежнему fail-closed.
Active source-health contract version — 8.

Отдельные 1–2 regional Coverage searches только потому, что после Hybrid
`regional_health` всё ещё красный, **не входят в active contract**. P4 намеренно
чинит существующий Hybrid regional recovery, а не превращает Coverage в новый
региональный breadth layer. Дополнительные Coverage searches остаются future
option и требуют нового аудита плюс отдельного разрешения на spend.

Редакционный отбор не превращает найденный региональный lead в обязательный
сюжет. В `generate_digest_preview.validate_editorial` предварительные research
`include|consider` и score ≥ 3 для невыбранных российских карточек дают только
предупреждение с ID. Это согласует runtime с `regional_story_quotas_enabled=false`:
содержательный отказ, включая недостаток проверяемых деталей Pulse lead, не
блокирует остальные валидные сюжеты. Выбор и текст редактора не переписываются.
Проверки пустого выпуска, partition IDs, exclude, diversity, ссылок, числа
сюжетов и раздела выбранных российских новостей сохраняются. Поисковые бюджеты,
freshness gates, workflow и recovery этим исправлением не меняются.

### 6.6. Search ceiling

Обычный theoretical maximum:

```text
12 Primary
+ up to 1 conditional agency discovery
+ up to 4 Hybrid
+ up to 7 Coverage
= 24 Web Search operations
```

Единственный одобренный условный paid extension:

```text
12 Primary
+ up to 1 conditional agency discovery
+ up to 5 Hybrid, only when Russia AND China/Asia Search gaps are open
+ up to 7 Coverage
= 25 Web Search operations
```

Разница между двумя потолками всегда не более одной Search operation. Пятый
Hybrid search не должен становиться обычным default через config/caller drift.
Шестой Hybrid search архитектурно запрещён текущим контрактом. P4 может увеличить
фактическую частоту уже разрешённого fifth slot только в случае доказанного
false-healthy второго региона; theoretical ceiling не меняется. Agency-health
viability может увеличить фактическую частоту уже существующего единственного
Reuters rescue только после доказанной поздней потери Primary agency survivor;
она не создаёт второй rescue slot и не меняет theoretical ceiling. P2 Agency
observability только записывает evidence вокруг этого существующего вызова и
также не меняет theoretical ceiling. P3a weak-source retention также является
zero-search diagnostic transform: он сохраняет evidence, но не открывает slot и
не меняет theoretical ceiling. Active P3b v7 также не повышает ceiling: v7 сам не
выполняет search, а preserved v6 может занять только существующий optional seventh
Coverage slot, причём legacy required `unverified` resolution имеет приоритет, и
отдельного восьмого slot нет.

Source Pulse не входит в search-operation budget: collector, parser и
page/freshness verification используют только обычный HTTPS и не вызывают
OpenAI/Web Search. Event Freshness Proof, P4 regional viability, agency-health
viability и Discovery Health также являются локальными deterministic операциями
над уже сохранёнными полями и не вызывают OpenAI/Web Search. Discovery Health
дополнительно не открывает сеть. Navigation hosted calls не повышают этот
search-operation ceiling.

Отдельный LLM semantic-event matcher для сложного dedupe сейчас не активирован.
Он остаётся future option после следующих аудитов. Его внедрение требует нового
architecture review и отдельного разрешения на оплачиваемые model calls.

### 6.7. Discovery Health v1

Stable implementation: `automation/scripts/discovery_health.py`. Production
integration находится в уже существующем финальном
`summarize_production_status.py`; новый workflow/job не добавляется.

Health reducer читает пять сохранённых lane reports:

- `primary-recall-<DATE>.json`;
- `source-pulse-<DATE>.json`;
- `agency-discovery-rescue-<DATE>.json`;
- `hybrid-completeness-<DATE>.json`;
- `coverage-audit.json`.

Статусы:

- `healthy` — текущие обязательные diagnostics не доказывают retrieval defect;
- `degraded` — есть явное завершённое evidence деградации, например Source Pulse
  `complete_with_gaps`/degraded sources, незавершённый mandatory search или
  unresolved Hybrid regional retrieval gap;
- `indeterminate` — lane health невозможно честно установить из saved evidence,
  например report отсутствует, agency provenance неоднозначна или выполненный
  Reuters rescue не получил provider source metadata.

Overall policy: явный `degraded` имеет приоритет над `indeterminate`; если
explicit degradation нет, но хотя бы одна lane indeterminate, overall становится
`indeterminate`; только полностью determinate набор без degradation даёт
`healthy`.

Primary `raw_candidates=[]` сам по себе **не** является degradation: тихий
направленческий проход возможен. Coverage historical `audit_status=complete_with_gaps`
также не обязан делать Discovery Health красным, если audit state
`completed_usable`, все mandatory directions checked, partial/unchecked пусты и
current Retrieval Quality имеет `status=complete`.

Story count, `short_digest` и число selected stories не участвуют в reducer. Это
ключевой результат production audit 2026-09-02: полный 7-story выпуск имел
материальные independently verified hard misses и одновременно явные saved
Source Pulse/Hybrid gaps. Поэтому volume нельзя использовать как proxy discovery
health.

V1 publication-neutral. Он только встраивается в финальный `pipeline-status.json`
и GitHub Actions Summary. Использование `discovery_health` как будущего gate для
public `low_news_volume`, Image API, commit/deploy или recovery является отдельным
policy change и требует отдельного PR/audit.

## 7. Event/source freshness и editorial

### Отдельный офлайн-инвентарь вклада Source Pulse

`scripts/source_pulse_value.py` — автономный читатель сохранённого Pulse report,
не импортируемый production. Он сохраняет source health отдельно от количества
leads и подтверждает promotion только точным совпадением `record.url` с
`accepted_candidate_urls`, как текущий v1.4 merge contract. Fetch `final_url`
сам по себе не заменяет идентичность кандидата. Опциональный `--release-dir`
включает `source_pulse_trace.py`: exact Pulse title/URL/provenance → unique
candidate → consistent editorial ID partition → story с совпавшими ID, source,
содержательными organization/topic/event type и валидной датой. Равенство null
не является идентичностью. Перенумерованный или конфликтующий ID не
доказывает отбор. Сохранённые source/event freshness states читаются без повторной
проверки страниц; unknown не превращается в ноль. Собранные stories не означают
publication, это поле пока `null`. `source_value_publication.py` по явным repo/SHA
читает canonical committed artifacts и страницу из истории локального
`origin/main`; input Pulse связывается побайтно, каждый заголовок и все его exact
source URLs проверяются в своём видимом `<h3>` блоке, в порядке stories.
Hidden markup, script/style/template, навигация и соседний сюжет не дают proof.
Узкая нормализация display marker `Meta*` повторяет действующую editorial policy.
Только эта ветка CLI заполняет `repository_published`; наличие draft в worktree
или unmerged commit не подтверждает публикацию. FTP delivery остаётся unknown.
CLI не выполняет сеть, не меняет входной report, source
registry, budget, freshness, prompts, recovery или publication. Повреждённые,
дублирующиеся и несогласованные disposition/accepted URL records дают gaps и
null downstream. Нули unavailable collector сохраняются отдельно как raw
reported_counts и не становятся доказательством отсутствия новостей.

`source_value_identity.py` вычисляет source observation ID по точному содержимому
publication date, snapshot и promotion; изменяемые later fusion/reuse diagnostics
в него не входят. Trace ID связывает этот source observation с final bundle.
`source_value_period.py` агрегирует v3 reports максимум один раз на дату выпуска.
Конфликты snapshots или final traces сохраняются unknown; проверенная repository
publication имеет приоритет над draft trace. Observed sums сопровождаются числом
observed/unknown releases, complete_total остаётся null при неполноте. Ни один
наблюдаемый выпуск означает observed_total=null, а не ноль. Данные этих reports
не являются рейтинговой функцией, не отключают источники и не меняют production.
Независимая приёмка этого автономного diagnostic scope пройдена 9 сентября:
16 controls Terra, полный offline gate и шесть saved observations. Controlled
evidence находится в `audits/experiments/2026-09-09-step05-acceptance/`.

### Непрерывность доказательства даты первоисточника

После generic HTML publication metadata source v2 допускает узкие fallback
adapters из `publication_evidence_adapters.py`. Yandex использует тот же
`extract_yandex_publication_evidence`, что и Pulse v1.3: датированный URL плюс
подтверждающая видимая дата. Requested/final HTTPS URL обязаны относиться к одной
и той же статье (host/path/query); чужая страница или другой same-day release не
могут передать дату. Дополнительного запроса для Yandex нет.

Для точного `https://github.com/OWNER/REPO/releases/tag/TAG` без query/fragment,
если успешная HTML-страница не содержит generic даты, допускается один derived
public Releases API fetch `/repos/OWNER/REPO/releases/tags/TAG` через существующий
safe bounded fetcher и его retry policy. API redirect запрещает proof; совпасть
должны html_url, tag_name, draft=false и timezone-aware published_at. created_at
не считается датой публикации. API error остаётся source diagnostic error,
не открывает paid search и не превращается в healthy. HTML 403 этим изменением
не обходится. Это дополнительный публичный HTTP, но 0 OpenAI/Web Search calls.

V2 передаёт per-call evidence_resolver в preserved v1.verify_candidate; default
None сохраняет историческую семантику без глобальных monkeypatch. Generic дата
имеет приоритет; Event Freshness stale блокируется прежде любого fetch. Existing
source selection, exact-window arithmetic, date-only boundary, source report и
candidate diagnostic fields переиспользуются. Evidence locator сохраняет тип
и API endpoint. Неподтверждённые утверждения модели не являются доказательством.

Dependency review: затронут только source proof после уже найденного источника;
query/routing, candidate cap, health triggers, budget 24/25, archive dedupe,
editorial, publication и recovery planners не меняются. Existing exclude не
оживляется. Совместимые сохранённые artifacts по-прежнему принимаются прежними
entrypoints. Reusable fixtures и независимый baseline replay находятся под
`automation/fixtures/recall/` и `automation/audits/experiments/` (2026-09-07).

### Формат контекста и повторное использование кэша

`prompt_context.py` уплотняет JSON только на входе редактора и обычного Coverage:
убирает форматирующие пробелы, сохраняя все ключи, значения, порядок массивов,
внутренние пробелы строк, URL, даты и exclude-кандидатов. Canonical artifacts,
их hashes и recovery compatibility используют прежний pretty JSON. Coverage
проверяет оставшиеся `{{VARIABLE}}`, а не соседние закрывающие скобки JSON.

Для `gpt-5.6-terra` редакционный transport передаёт то же содержимое одним user
message в двух input_text blocks с явной cache boundary после ARCHIVE_CONTEXT_END.
Implicit mode сохраняется: полный одинаковый запрос по-прежнему может быть
переиспользован, а при изменении кандидатов доступен общий архивный prefix.
Роли и порядок текста не повышаются/не меняются; schema, reasoning, retries,
max_output_tokens, search budgets и recovery decisions прежние. Другие модели
или неоднозначный marker используют прежнюю строку. Production SDK 2.45.0
передаёт cache options через extra_body; offline MockTransport проверяет wire JSON.

Это не обещание денежной экономии: tokenizer replay измеряет proxy token count,
а фактический cache read/write и USD контролируются реестром пункта 1. Редактор
остаётся стохастическим; равенство данных не доказывает тождество нового ответа
модели. Legacy research, sentinel и прочие discovery lanes не изменены.

### Наблюдаемый расход API: независимая диагностика

`usage_observer.py` охватывает существующие Responses API transports Primary,
agency rescue, Hybrid, Coverage, legacy research/editorial и Images transport.
Opt-in `AI_DIGEST_USAGE_DIR` включён только в production job; дата берётся из
`AI_DIGEST_PUBLICATION_DATE`. Наблюдатель передаёт исходные kwargs без изменений,
вызывает transport ровно один раз и возвращает исходный объект/исключение. Он не
меняет SDK retry policy. Метаданные attempt сохраняются атомарно перед вызовом и
сразу после ответа, до JSON/editorial validation, поэтому поздний сбой не должен
уничтожать usage. Промпты, тексты ответов, credentials и image base64 не пишутся.
Ошибка записи диагностируется предупреждением и не вызывает новый платный запрос.

Always-run шаг `Account for observed release and recovery usage` перед финальной
сводкой запускает `usage_ledger.py`. Он читает только локальные текущие и уже
скачанные выбранные same-day recovery roots, переносит предыдущий canonical ledger
для полной цепочки recovery, исключает чужие даты и дедуплицирует response IDs.
Image provider request ID, либо уникальный UUID попытки `usage_attempt_id`,
связывает живое наблюдение с копиями image report. Локальный номер выпуска
не является ключом дедупликации оплаченных вызовов. Неидентифицируемый historical image
остаётся явно неопределённым. Реестр также восстанавливает usage старых артефактов
без нового observer; это read-only совместимость с сохранёнными оплаченными данными.

`preview/production-daily/usage-ledger.json` содержит записи, provenance, итог по
стадиям, input/output/cache-read/cache-write, число завершённых search operations,
сценарную оценку USD и accounting gaps. В нём нет account-invoice утверждения:
незагруженные runs, SDK retries без возвращённого usage и оборванные вызовы могут
иметь неизвестный расход. Начатый вызов без ответа, неверные cache counts,
неизвестная модель/тариф, повреждённый JSON и конфликтующие копии не трактуются как
нулевые расходы. Standard list-price reference версионирован датой в `PRICING`;
неизвестные цены остаются null. Для Terra учитывается надбавка после 272K input.

Шаг добавляет 0 OpenAI calls, 0 Web Search, 0 network requests. Он не участвует в
search-slot allocation, freshness, dedupe, editorial, recovery planning, Image
admission, commit или deploy и не блокирует исходный результат. Журнал входит в
уже существующий production artifact. Public content и локальный video downstream
не меняются. Версионированные transports сохраняют прежние import/test hooks;
их lifecycle не изменён, требуется тот же preserved recovery compatibility.

Trusted internal research перед editorial проходит два независимых freshness
слоя.

**Event Freshness Proof** не открывает сеть и не вызывает модель. Он использует
структурированные event-origin fields:

- `event_date`, `event_at`, `event_time_precision`;
- `event_origin_url`, `event_evidence_kind`, `event_date_evidence`.

Надёжным origin evidence считается официальный announcement/release/research,
filing/court docket/release note/changelog, однозначный first-party timestamp или
authoritative secondary evidence, если первичный origin недоступен. Если такой
origin однозначно находится раньше/после exact saved window, candidate получает
`event_freshness_status=stale`, rejection code `event_freshness_stale` и
исключается до editorial и до source fetch.

Если origin отсутствует, неоднозначен, ненадёжен или доступна только календарная
дата на partial exact boundary day, Event Freshness возвращает `unknown`.
`unknown` **не отклоняет candidate автоматически**: это recall-preserving
состояние, а не доказательство свежести. Оно специально не позволяет превратить
неполные origin metadata в false-negative machine.

**Source Freshness Proof** остаётся отдельным fail-closed слоем. Stable
`source_freshness.py` v3 сохраняет preserved direct-page/first-party v2 semantics
поверх `source_freshness_v2.py`/`source_freshness_v1.py` и добавляет только
candidate-local проверку сохранённого trusted-feed proof. Generic page verifier
по-прежнему является authority для safe HTTPS fetch, machine-readable publication
parsing и exact window comparison. `published_date`, `published_at`,
`time_precision` относятся к цитируемой source/article page; `dateModified` не
заменяет publication date.

Для кандидата с trusted-feed evidence v3 сначала валидирует exact proof against
current registry/primary URL. При direct fetch failure или undated direct page
валидный saved RSS `pubDate`/Atom `published` может дать synthetic publication
proof только для одобренного exact same-host item. Parseable direct page date
остаётся authority; conflict и redirect/canonical drift fail-closed. Feed не
repoll'ится, Atom `updated` не является original-publication evidence.

Outside-window source исключается как stale/old reprint. Отсутствие проверяемой
source date evidence блокирует публикацию. Supporting source может стать primary,
если именно он доказывает source freshness. После source proof diagnostics отдельно
хранят `source_published_date`, `source_published_at`, source evidence и event
freshness status, поэтому page timestamp больше не используется как доказательство
возраста события.

Порядок является принципиальным: reliable stale event origin отсекается без
source fetch; fresh/unknown event origin передаётся в прежний fail-closed source
gate. Таким образом свежая перепечатка не может омолодить старое доказанное
событие, а отсутствие event-origin evidence не может само по себе уничтожить
recall.

Для fresh run первый двухслойный gate выполняется после Primary+Source-Pulse
supplement и до первого editorial. Agency-health viability после первого
editorial использует уже полученный post-filter state, но сама не меняет
freshness evidence. Rescue/Hybrid/Coverage merged inputs проходят тот же contract
до соответствующего editorial rerun. P1 не добавляет ни LLM call, ни Web Search,
ни платный second pass.

Editorial применяется после discovery/validation. Короткий выпуск допустим:
нельзя вводить искусственные региональные или тематические quotas только ради
числа сюжетов. Source Pulse, agency-health viability, P4 regional viability и
regional Hybrid health-check не имеют отдельной publication quota и не могут
обязать editorial выбрать promoted/returned `consider`. Discovery Health вообще
исполняется после production mutation и не участвует в editorial selection.

Publisher diversity нормализуется только zero-paid deterministic seam и никогда
не меняет selected IDs. Preserved compatibility-base по-прежнему обрабатывает
только genuinely short baseline-eligible pool. Active wrapper дополнительно
обрабатывает complementary short-selection case, когда baseline-eligible pool
достигает обычной цели, но editorial явно возвращает 1–6 story `short_digest`:
нужны non-empty `low_news_volume`, полный selected/excluded partition, сохранение
всех baseline-eligible `include`, ровно один publisher на один story выше soft
cap и разные primary subjects/URLs у этой группы. Любая неоднозначность остаётся
fail-closed. Этот seam не меняет retrieval, query/provider routing, Freshness,
Coverage/Hybrid obligations, selected stories или search ceilings 24/25.

Подробные правила находятся в `specs/editorial-policy.md`.

## 8. Recovery

Stable public recovery entrypoint: `recover_digest_artifact.py`.

Coverage создаёт промежуточный `.coverage-audit-YYYY-MM-DD.json` **только**
в `automation/fixtures/research/.runtime/`. Это тот же ignored trusted ingress,
который уже используют Primary/Hybrid. Fresh Coverage передаёт этот файл
`run_digest_preview.py` для Editorial, а P0 recovery пересоздаёт точную
копию из сохранённого research; P0 удаляет копию после попытки, включая
ошибку. `run_digest_preview._trusted_runtime_research_path` не доверяет
бывшему соседнему пути `automation/fixtures/research/.coverage-audit-*.json`:
скрытое имя файла вне `.runtime/` больше не обходит проверку effective
search window и Source Freshness. Обычные caller fixtures остаются под
штатными строгими правилами; `generate_digest_preview.resolve_research_input`
по-прежнему ограничивает весь вход деревом `fixtures/research/`.

Durable `coverage-audit-merged-candidates-YYYY-MM-DD.json`, raw response,
`editorial-repair-YYYY-MM-DD.json` journal, signed source/archive evidence и
API checkpoints сохраняются только в `automation/preview/production-daily/`
и датированных recovery/artifact корнях. Старое исключение
`.coverage-audit-????-??-??.json` из `.gitignore` удалено: появление
неожиданного файла в sibling fixture теперь намеренно fail-closed. Сам
`.runtime/` игнорируется целиком, включая прерванные `.part`/`.tmp` и
несколько дат. `validate_publish_changes.py` без изменений разрешает
только `posts/`, `automation/content/<publication_date>/` и
`automation/archive/index.json`, отклоняя прочие staged/untracked/tracked
изменения до commit. Offline регрессия проверяет реальные P0 wrapper
copy/cleanup + trusted ingress + Git publish gate и матрицу соседних файлов.
Search budgets 12/7/24(25), URL dedupe, Event/Source Freshness policy,
at-most-once Editorial Repair и публикационный порядок не меняются.

SDK `openai==2.45.0` устанавливается для любого нетерминального
`daily-production.yml`, включая `reused=true` и `text_api_needed=false`:
после восстановления завершённого Coverage может возникнуть отложенный
Editorial Repair. Флаги ожидания API-вызовов не должны отключать локальную
SDK-зависимость следующего public entrypoint. Терминальный editorial stop
по-прежнему пропускает SDK, а наличие библиотеки само по себе не разрешает
новые платные вызовы, повтор request_started или нарушение recovery journal.

Основной принцип: уже успешно оплаченная стадия не повторяется автоматически из-
за ошибки более поздней стадии. Recovery выбирает наиболее полный валидный
same-day artifact и продолжает с первого незавершённого этапа. Если
`daily-production.yml` уже выбрал same-day artifact для automatic recovery, то
ошибка его скачивания или `recover_digest_artifact.py` является fail-closed:
workflow не превращает `reused=false` в разрешение на новый paid Research и
завершается до fresh retrieval. Обычный fresh Research разрешён, когда
recovery-resolver не выбрал artifact, либо при явном ручном
`force_fresh_research=true`; этот override остаётся отдельным осознанным
операторским решением.

После каждого уже существующего крупного paid-stage boundary workflow создаёт
отдельный durable GitHub artifact checkpoint: после fresh
`Run full research and editorial`, после успешно завершённого Coverage/editorial
completion и после успешно сгенерированного или повторно валидированного Image
artifact. Checkpoint сохраняет те же `production-daily/` и dated runtime
каталоги, которые читает public `recover_digest_artifact.py`; retrieval/editorial
код и search budgets ради checkpointing не дробятся и не меняются. Final
`daily-production-<date>` artifact с `if: always()` остаётся последним,
наиболее поздним snapshot для обычных process/validation failures.

Recovery-resolver рассматривает final artifact и stage checkpoints как один
same-day candidate set. Полнота доказывается не одним именем artifact: выбранный
run обязан иметь успешный production step соответствующего уровня
(research=1, Coverage=2, Image=3). При одинаковом ранге выбирается более поздний
artifact; final snapshot имеет tie-break priority над checkpoint с тем же
timestamp, потому что может содержать частичное состояние следующего этапа.
Manual `recovery_run_id` использует тот же ranking внутри указанного run.
Если automatic resolver сначала выбирает более поздний final snapshot, но public
recovery отвергает его, workflow может один раз отступить к checkpoint **того же
run и того же завершённого paid-stage rank**. Fallback разрешён только когда
GitHub step history доказывает, что следующий paid stage не был начат
(Research→Coverage и Coverage→Image), либо когда Image уже является последней
paid boundary. Fallback никогда не смешивает bundles: первый download удаляется,
checkpoint скачивается в чистый recovery root и заново проходит public
`recover_digest_artifact.py`. Любой ambiguous/failed next-provider attempt
запрещает такой откат. Checkpoint не является разрешением повторить
ambiguous/started provider work: все существующие `request_started`,
`response_saved`, same-bundle и fail-closed recovery contracts сохраняются.

16.11.2026: в research sanitizer применяется fail-safe отбор архивных
primary URL: кандидат без `update` с URL, уже присутствующим в архиве,
исключается с `archived_primary_without_update` до строгой валидации.
Это не санкционирует повторное событие: `validate_research` и Editorial
по-прежнему блокируют архивные URL и unproven update, а raw paid research,
поисковые запросы и budgets не меняются. Сохраняются другие пригодные
кандидаты, чтобы один generic listing URL не останавливал весь выпуск.

После retention-очистки архивного корпуса v2 durable journal теперь
может выбрать точный сохранённый архив из оригинального Editorial prompt
(или из `editorial-repair-YYYY-MM-DD.archive.json`), только если совпадает
его подписанный `archive_sha256`. Проверяются два безопасных варианта:
(1) удаление старых записей ≥32 дней при неизменном порядке остальных;
(2) пересборка старой записи ≥32 дней из RSS в retained `meta.json` и
`stories.json` после удаления записи из RSS и `run-info.json`: допустимы
только `summary` и `search_cutoff_at` со строго доказанными значениями
из meta; сюжетные объекты и все source URLs должны совпадать полностью.
Единый pinned path применяется **и в parent guard, и в дочернем Editorial
генераторе**. Подмена/новые/изменённые или свежие удалённые записи,
ошибки provider outcome и любые остальные изменения bound inputs — fail-closed.
Точный snapshot при создании нового journal сохраняется в `production-daily`
только когда его SHA совпадает с intent; recovery переносит snapshot из
исходного bundle. Для старых журналов v2 без snapshot допускается доказательство
из оригинального `editorial-prompt-input.txt`, если его SHA совпадает.

P0 editorial
repair journal v2 использует semantic archive identity без служебного
`generated_at`, и тот же volatile field исключён из нового editorial prompt.
Legacy v1 `response_saved` допускается только при exact hash proof исходного
archive context и старого полного request contract. Recovery сначала переносит
saved editorial prompt из exact selected bundle в immutable для текущего runtime
`production-daily` proof, чтобы dated prompt не мог уничтожить доказательство при
повторной генерации. Timestamp-only request drift разрешён лишь когда
реконструированный request с этим proof даёт exact saved `request_sha256`;
model/schema/policy/candidates или любой semantic archive drift остаются
fail-closed. Exact same-bundle identity обычно фиксируется P0 `choose_source`. Если layered compatibility wrapper
не вернул transient in-memory marker, P0 разрешено восстановить evidence root
только из exact `selected_source`, который уже записал нижний recovery engine,
после проверки существования и containment внутри запрошенного recovery root.
Поиск sibling bundle по дате, глобальный fallback и смешивание state между run
запрещены.

Known-bad normalization/validation artifacts не переиспользуются, кроме узких
детерминированно revalidatable validator-классов. Для public display marker
`Meta*` normalizer удаляет только точный маркер из служебных JSON-строк,
сохраняя `article_html`, `html` и `image_prompt`; поэтому исторический
`meta_star_service_field` может быть восстановлен и заново проверен текущим
validator без нового provider call. Modern saved Primary повторно проходит current
source-health. Legacy saved candidates без
`event_*` fields считаются `event_freshness_status=unknown`: они не отклоняются
только из-за отсутствия нового metadata и не заставляют повторять уже оплаченный
research. Existing source freshness/reuse checks сохраняются.

P3a weak-source evidence само по себе не создаёт recovery obligation. Оно
является частью сохранённого Primary diagnostic report и может переиспользоваться
вместе с ним, но `resolution_required=false` не понижает recovery mode и не
резервирует Coverage slot.

Active P3b recovery/publication orchestration is v7 over preserved v6. Durable
optional-slot journal по-прежнему принадлежит v6 и имеет состояния
`reserved → request_started → response_saved → processed`. Reservation сохраняет
exact request/bundle identity до wire call. `request_started` считается
consumed/ambiguous и никогда не получает automatic retry. `response_saved`
переигрывается offline из сохранённого response/result без нового provider search
или mutable-page refetch, а compatible current-evidence `processed` snapshot
переиспользуется. Positive processed evidence-v1/evidence-v2/evidence-v3/evidence-v4/
evidence-v5 snapshot считается stale относительно current evidence v6. Его
signal-bound candidate обязан быть отозван как preserved-v6 direct recovery
postcondition даже при изменившемся current request hash/model/archive context;
unrelated durable candidates сохраняются, optional slot остаётся consumed, новый
provider search/retry/page refetch не разрешается. Invalid, foreign или mismatched
journal не переписывается догадкой. Уже потраченный seventh slot не
восстанавливается из-за повторного budget calculation; P3b не может создать
восьмой Coverage search при recovery.

V7 дополнительно защищает production recovery до любого complete/prior-report
shortcut. При доказанном stale positive evidence-v1..v5 он санирует exact
signal-bound provenance в current research и reusable Coverage report, не меняя
journal. Если stale candidate мог попасть в complete editorial snapshot, до
mutation записывается durable marker
`coverage-p3b-v7-revocation-<DATE>.json` со state `pending`, затем first-write-only
backups сохраняют исходные `candidates.json`, Coverage report и `stories.json`, а
old `stories.json` удаляется из publishable artifact. Crash не может вернуть old
complete shortcut: `pending`/`blocked` являются активной recovery obligation даже
если исходный journal позже недоступен. Child error оставляет marker pending;
ложный success без нового stories или с revoked id/title/source становится
`blocked`; только clean postflight записывает `completed`. Report-only stale
provenance очищается двухфазно: pending marker записывается до sanitized report, а
completed только после его atomic write. Все эти операции zero-provider,
zero-Web-Search и zero-page-refetch. Backup не является automatic fallback и
может использоваться только для forensic investigation по процедуре
`P3B_V7_RECOVERY.md`.

Когда required legacy `unverified` должен получить ещё не начатый exact P3b slot,
preserved v6 использует atomic transfer вместо release + последующей reservation.
Shared slot lock проверяет exact source journal identity и отсутствие
admission/response/consumption evidence, после чего одним replace сохраняет полный
target legacy request/bundle contract. Поэтому процессный stop непосредственно
после handoff оставляет recoverable `reserved`, а stop после `request_started`
оставляет consumed/ambiguous state; ни один путь не разрешает второй provider
search.

Coverage recovery сохраняет уже завершённые mandatory direction attempts и не
повторяет их только из-за смены source-health contract. После загрузки same-day
artifact текущая deterministic source-health логика заново решает, применим ли
fresh-agency corroboration к сохранённому пулу. Если gap есть, но permitted target
нет, старые six-pass evidence переиспользуются и новый search не выполняется. Если
permitted target есть, остаётся доступен только штатный свободный seventh slot и
он не разрешает повторять уже оплаченные mandatory passes.

Conditional agency rescue соблюдает собственную at-most-once state machine.
Новые rescue rows на recovery проходят текущий Event + Source Freshness Proof;
report хранит event fresh/unknown/stale counters. Если saved rescue имеет
`state=not_triggered`, `executed=false`, reserved=0 и нулевой search contribution,
recovery может заново вычислить current agency health по saved Primary provenance
и текущему post-filter `candidates.json`. Если прежний accepted agency candidate
теперь доказуемо не имеет viable survivor, full artifact понижается до
`partial_editorial`, чтобы normal text runtime выполнил первую и единственную
попытку ранее неиспользованного Reuters slot. Это не retry оплаченной операции.
`search_started`, spent/completed/failed и indeterminate states никогда не
получают второй search; `search_completed`/`merge_failed` могут только продолжить
сохранённый merge без нового search.

P2 transport/source-metadata capture не меняет эту state machine. Capture может
помочь установить, вернулся ли response и как выглядел provider metadata, но он
не является новой authority для расхода search slot и сам не разрешает replay.
Legacy report без capture остаётся наблюдательно неполным. Stable v5 compatibility
surface и private `_persist_report` hook сохранены, а active v6 использует тот же
saved report/state lifecycle.

Сохранённый Source Pulse v1.4 snapshot считается mutable-source evidence того же
artifact и не repoll'ится при обычном same-day recovery; later fusion использует
сохранённый snapshot. V1.3 Yandex repair разрешает только deterministic
normalization уже сохранённого URL/title date evidence и exact-window filtering;
trusted-feed proof также валидируется из сохранённого candidate evidence без
нового feed poll.

P4 viability refresh сам не выполняет paid operation и не является разрешением
повторять Hybrid. Он применяется на fresh path непосредственно перед первым
Hybrid retrieval. Если Hybrid уже завершён и recovery продолжает более позднюю
стадию, сохранённый Hybrid result остаётся authoritative; recovery не запускает
новый regional search только потому, что текущая deterministic логика могла бы
иначе оценить старый pre-Hybrid flag.

Hybrid v3 обязан сохранять в report, использовался ли conditional fifth search.
Recovery не должен трактовать уже выполненный пятый double-gap search как
разрешение на шестой или повторный региональный paid pass. Compatibility wrappers
сохраняют historical stable imports и existing recovery hooks.

Discovery Health не меняет recovery planning. На recovered artifact финальный
status может классифицировать отсутствующую/legacy lane как `indeterminate`, но
сам reducer не repoll'ит Pulse, не повторяет paid stages и не понижает/повышает
recovery mode.

Manual `force_fresh_research=true` является отдельным operator override после
retrieval hotfix. Он не эквивалентен обычному rerun и не является разрешением на
любой новый production API spend. Одобрен только текущий условный пятый Hybrid
search; остальные новые paid stages требуют отдельного решения владельца.

## 9. Publication и public deploy

После успешного text/image/site validation формируется `posts/`. Публикуемый
commit является источником для FTP sync; deploy не должен собирать произвольное
локальное состояние поверх другого commit.

Предварительный gate вызывает `scripts/publication_gate.py`: наличие выпуска в
RSS GitHub и подтверждённая доставка являются независимыми состояниями. Для
готового выпуска проверяются HTML, PNG, главная, RSS, sitemap, footer и
завершающая квитанция `_publication-state.json` (SHA-256 канонического дерева
`posts/`, не источник истины). При несовпадении содержимого/недоступности
разрешён только redeploy; при полном совпадении — no-op. Неполный локальный
выпуск блокирует paid stages. Отсутствие сегодняшнего выпуска в RSS и его
локальных файлов разрешает существующий production/recovery flow.

`scripts/deploy_posts.py` — единственный транспортный entrypoint. Он сохраняет
исходный SamKirkland FTP Action v4.4.0 (проверяемый Git blob
`b6ee5717d164f6394319d78ae58be8c6e5612ee9`) для передачи листовых файлов.
Каждая попытка сверяет SHA с актуальным main, читает реальные FTP-файлы,
пересоздаёт ограниченный leaf-манифест из подтверждённых SHA-256 при drift,
и не доверяет старому манифесту. Успешные файлы не передаются повторно.
Перед мутациями квитанция помечается неполной; статья, обложка, footer
проверяются по FTP и HTTP до обновления главной, sitemap и RSS (RSS последний).
Удаляются только canonical dated index.html/PNG, отсутствующие в текущем
Git tree, без рекурсивного удаления и без доступа к video. Затем HTTP-проверки
и запись/проверка квитанции. Это последовательность операций, не транзакция.
Передача по существующему FTP протоколу остаётся прямым STOR; RNTO поверх
существующего файла не предполагается без подтверждения возможностей хоста.

Три попытки, новые соединения, timeout 120 секунд, задержки 180/300 секунд.
Permanent auth/config/access и изменение main прерывают повтор. Ручной
deploy с ref=main использует writer group daily-production-main; reusable
вызовы daily/cleanup уже держат её и используют отдельную deploy group.
Внешние изменения main проверяются до мутаций и после проверки; это не
распределённая транзакционная блокировка произвольных внешних писателей.
Подробнее — [спецификация](specs/ftp-publication-recovery.md).

`posts/_footer-scr.png` является постоянным asset, проверяется по содержимому,
восстанавливается независимо от старого манифеста, никогда не удаляется cleanup.

Начиная с новых выпусков, `scripts/build_site.py` добавляет к неизменяемому
редакционному HTML отдельный публикационный подвал: после обязательных
«Все ИИ-Сводки» и ссылки на архив Дзена следует `h2` «ИИ-Поиск по статьям»,
два обычных абзаца со ссылками на поиск/подписку и затем существующий баннер
`_footer-scr.png`. Один и тот же подвал добавляется в HTML-страницу и
`content:encoded` нового RSS item; предыдущие выпуски, сохранённые RSS items
и исходный `article.html` не переписываются. Новые ссылки не требуют
стилей или дополнительных изображений.

RSS публикует article/image данные основного выпуска. Video assets, их нативная
публикация и post-publication Dzen collections являются отдельным downstream и не
должны изменять RSS. Любое active production изменение, которое снова добавляет
local video payload в `posts/rss.xml`, считается архитектурным изменением и должно
быть заблокировано current no-video regression contract.

Discovery Health v1 является post-production diagnostic и не отменяет уже
validated publication. `degraded` или `indeterminate` в v1 должны быть видны
оператору и сохранены в artifact, но не являются автоматическим Image/commit/deploy
blocker. Автоматический blocker потребует нового policy decision.

FTP-video cleanup не является publish path: он ничего не создаёт и не меняет в
RSS/content. Это maintenance над уже опубликованными remote media после истечения
retention window.

## 10. Cleanup и repository hygiene

Это два разных механизма.

### 10.1. Content/public/video retention cleanup

32-day cleanup:

- compact'ит старые `automation/content/YYYY-MM-DD/`, сохраняя `meta.json` и
  `stories.json`;
- удаляет expired public dated pages/images согласно validation contract;
- считает `posts/images/` обязательным;
- принимает публичные dated pages только в canonical `posts/YYYY-MM-DD/`;
- не использует `.gitkeep` как замену корректной validation semantics;
- после успешной основной cleanup/deploy цепочки независимо чистит FTP `video/`
  от exact-pattern MP4/PNG, дата которых строго раньше общего cutoff.

FTP media не выводятся из RSS и не требуют presence соответствующего RSS item.
Это намеренно делает storage retention независимым от placement semantics.
Scheduled mode применяет удаление автоматически; manual mode по умолчанию dry-run.
Если public deploy нужен и завершился ошибкой, FTP-video cleanup не запускается.

### 10.2. Repository hygiene

Repository hygiene работает с GitHub objects, а не с tracked production files.
Он может удалять только объекты, которые policy доказуемо классифицировал как
safe: stale merged/closed refs, safe artifacts и отдельные orphan workflow
objects/runs.

Специальная retention-политика для runs бывшего `video-rss-enrichment.yml`
удалена из active `repository-hygiene.yml` вместе с закрытием workflow. Её
реализация сохранена только в reference-only архиве и не вызывается ежедневной
hygiene.

Осиротевший workflow, удалённый из `main`, после удаления его временной
ветки **без PR** теперь становится кандидатом на отключение, даже если ранее
был `review_only` по отсутствию PR. Пока ветка существует, есть активный
run, свежий неслитый PR либо Pages/canonical path, защита сохраняется.
Отключение workflow само по себе **не** удаляет историю запусков GitHub.

Удалять runs можно **только** для явно перечисленных одноразовых технических
экспортов/очисток из `SAFE_EPHEMERAL_RUN_WORKFLOW_PATHS`, спустя минимум
14 дней после создания завершённого запуска. Наличие любого прикреплённого
Actions artifact защищает run, включая артефакты с исследовательскими
материалами; непосредственно перед DELETE повторно проверяются workflow ID/path,
срок, текущие runs и `/actions/runs/{run_id}/artifacts`. Ошибка чтения
артефактов означает fail-closed. Платные Sol/Terra эксперименты, архивный
import-процесс, все неизвестные workflow-пути, permanent branches и
production/CI не входят в allowlist удаления runs. Добавление нового
одноразового пути требует явного изменения policy и тестов через PR.

Перед destructive phase заново проверяются SHA `main`, актуальная policy и
отсутствие активного Daily production run. Retry разрешён только для idempotent
read-only GET после documented transient transport failures/HTTP
`500/502/503/504`. Destructive DELETE/PUT автоматически не повторяются.

Tracked files, RSS, FTP media, локальный NotebookLM runtime и production API в
mutation scope repository hygiene не входят. Permanent archive branches, `main`,
releases, tags и published/editorial content также не входят в scope
автоматической hygiene mutation.

## 11. Permanent search baseline и audits

Состояние непосредственно до hybrid completeness сохранено навсегда:

- branch `archive/search-baseline-pre-hybrid-2026-08-09`;
- commit `d926a3abf8b9443f58f303d984ef79fdc289fc3e`;
- manifest `automation/archive/search-baselines/2026-08-09-pre-hybrid.md`.

Этот ref нельзя перемещать, repurpose или удалять.

Независимые production-quality наблюдения ведутся в
`audits/independent-audit-journal.md`. Controlled retrieval experiments хранятся
в `audits/experiments/`, regression windows в `fixtures/recall/`.

Один retrieval miss является evidence, но не автоматическим разрешением менять
архитектуру. Сначала формируется независимый reference set, затем bounded
experiment, dependency audit и regression proof. Для conditional fifth Hybrid
search controlled experiment и architecture-wide audit датированы 2026-08-28 и
выполнены на assistant-owned resources без пользовательского production API.

P1 Event Freshness controlled replay за 2026-08-29 сохранён в
`audits/experiments/2026-08-29-event-freshness-p1.md`, а machine-readable controls
в `fixtures/recall/event-freshness-2026-08-29.json`. Replay использует saved
production artifact SHA-256
`b44c096424badb504e9e04be83db589f98cd80699ad4125cbedc051f0b6fe4e0` и не
вызывает пользовательский production Search/API.

P2 Yandex Source Pulse date replay использует тот же сохранённый production
artifact, fixture `fixtures/recall/source-pulse-yandex-2026-08-29.json` и audit
`audits/experiments/2026-08-29-yandex-source-pulse-date-p2.md`. Он фиксирует
восемь Yandex rows, ошибочно получивших одну дату в v1.2, и требует, чтобы семь
старых releases после deterministic repair не попадали в окно, а свежий Yandex
Sim 28 августа мог пройти page freshness. P2 не использует production API.

P3 provider/source-routing replay сохранён в
`audits/experiments/2026-08-29-provider-routing-p3.md`, fixture
`fixtures/recall/provider-routing-2026-08-29.json`. Он отделяет provider
source-pool misses от post-retrieval rejection, фиксирует v5 global Reuters route
и representative Primary/Hybrid query anchors при неизменном числе search slots.
P3 не использует production API.

P4 regional-health viability replay и architecture-wide non-regression audit
сохранены в `audits/experiments/2026-08-29-regional-health-viability-p4.md`,
fixture `fixtures/recall/regional-health-viability-2026-08-29.json`. Replay
проверяет false-healthy Asia, положительный viable survivor, already-open gap,
Primary final-cap drop и ambiguous identity. P4 использует только сохранённые
артефакты и 0 production API/Web Search.

Aug-30 source-health targetability replay сохранён в
`audits/experiments/2026-08-30-source-health-targetability.md`. Он использует
saved run `33285232043` / artifact `9724285083`, воспроизводит противоречие
`source_health_rescue_needed=true` при нулевом permitted corroboration target и
проверяет исправленный `not_applicable` путь без седьмого search. Replay выполнен
на assistant-owned resources, без production API/Web Search/Terra spend.

Sep-1 post-freshness agency-rescue A/B сохранён в
`audits/experiments/2026-09-01-post-freshness-agency-rescue-ab.md`. Saved release
показал lifecycle defect: early `major_agencies accepted_count=1` подавлял
Reuters rescue, хотя поздний Source Freshness исключал тот Primary agency
candidate. Controlled zero-paid replay проверяет альтернативу, где exact
post-filter Primary agency viability заново открывает ранее неиспользованный
rescue slot. Эта правка не требует live production API для доказательства trigger
семантики.

Sep-2 full-release audit сохранён в
`audits/2026-09-02-independent-release-audit.md`. Run `33577674132` подтвердил оба
Sep-1 P0 в production, но независимо verified reference set дал bounded recall
`7/11 = 63.6%`: полный 7-story выпуск всё ещё имел четыре hard upstream misses.
Это production evidence для разделения story volume и retrieval health.
Controlled zero-paid replay Discovery Health v1 сохранён в
`audits/experiments/2026-09-02-discovery-health-v1.md`.

Sep-12 OpenAI trusted-feed freshness P1 сохранён в
`audits/experiments/2026-09-12-openai-feed-freshness-p1/`, fixture
`fixtures/recall/openai-feed-freshness-2026-09-11.json`. Он воспроизводит
двухворотный loss path direct 403/undated page в Source Pulse и Source Freshness,
доказывает exact same-host saved RSS publication proof и negative controls без
нового feed polling, OpenAI call или Web Search.

Sep-12 Agency observability P2 сохранён в
`audits/experiments/2026-09-12-agency-observability-p2/`, fixture
`fixtures/recall/agency-observability-2026-09-11.json`. Historical Sep6-Sep11
matrix сохраняет missing report/diagnostics_missing как unknown evidence, а
offline wire controls различают missing/null/empty/nonempty/malformed source
metadata. Этот audit не утверждает provider cause и не разрешает routing/query
change; он фиксирует диагностический baseline при нулевом дополнительном spend.

Sep-12 weak-source signal retention P3a сохранён в
`audits/experiments/2026-09-12-weak-source-signal-retention-p3a/`, fixture
`fixtures/recall/weak-source-signal-retention-2026-09-11.json`. Saved Sep11
DeepSeek rejection воспроизводит baseline `weak_source` + `unresolved_signals=[]`.
Proposed deterministic replay сохраняет qualified evidence, но оставляет
`resolution_required=false`, `candidate_eligible=false` и 0 новых Web Search.
Permanent matrix case D6 фиксирует принцип queue-positive != retrieval-positive.
Assistant-side Terra в этой сессии не exposed; P3a не меняет query/routing/ranking,
поэтому live substitute search не выполнялся и production API не расходовался.

Sep-12 active P3b exact authoritative binding audit сохранён в
`audits/experiments/2026-09-12-p3b-exact-authoritative-binding/README.md`.
Permanent acceptance contract находится в
`specs/p3b-exact-authoritative-binding-matrix.md` и содержит ровно 20 identity,
freshness, lifecycle, archive, ordering и durable-slot cases. Whole-project audit
проверяет путь Primary → Source Pulse → Event Freshness → Source Freshness →
editorial → Agency Rescue → Hybrid → Coverage → archive/recovery/publication.
Terra в среде реализации не был exposed, поэтому search-side acceptance выполнен
на deterministic fixtures/saved artifacts/offline replay без production API
пользователя и без paid Web Search. Перед merge final exact head дополнительно
требует отдельный независимый Astra review final diff; одноимённые regression
tests не являются заменой reviewer verdict.

Sep-14 P3b v6 / Astra third-review remediation сохранён в
`audits/experiments/2026-09-14-p3b-astra-third-review/README.md`. Он фиксирует
active v6 + binder v4 topology, atomic P3b→legacy reservation transfer под общим
slot/admission lock, crash immediately-after-transfer и after-admission recovery,
passive attribution, conditional/rumor/history lifecycle controls, punctuation
version continuations, GA/preview contradiction, mutable numeric direction и
positive processed evidence-version migration. Этот remediation не меняет
query/routing или search ceilings; acceptance выполнен offline без production
spend.

Sep-14 P3b Astra fourth-review remediation сохранён в
`audits/experiments/2026-09-14-p3b-astra-fourth-review/README.md`. Он фиксирует
независимый `REQUEST CHANGES` на exact head `926e2f66...`, regression-first
красный Gate #397, suffix/modal/uncertain lifecycle counterexamples,
межclaim GA/preview contradiction, перевязку canonical 20-case matrix с
historical binder v2 на active binder v4 и переход positive semantic proof на
`EVIDENCE_VERSION=2`. Query/routing, Freshness policy, durable slot capacity и
ceilings 24/25 этим remediation не меняются; acceptance остаётся offline без
production spend.

Sep-14 P3b replacement passive-attribution hotfix сохранён в
`audits/experiments/2026-09-14-p3b-replacement-passive-attribution-hotfix/README.md`.
Он закрывает foreign trailing-agent counterexample для replacement claims,
сохраняет durable request `VERSION=2`, переводит current positive semantic proof
на `EVIDENCE_VERSION=3` и делает evidence-v1/evidence-v2 positive processed
snapshots stale без нового provider search или page refetch. Query/routing,
Freshness policy, durable slot capacity, ranking и ceilings 24/25 не меняются.

Sep-15 повторный Astra final-review remediation сохранён в
`audits/experiments/2026-09-15-p3b-astra-final-review-remediation/final-review-four-blockers-remediation.md`.
Он фиксирует четыре воспроизводимых blocker'а final review: stale candidate при
request-hash/context drift, nested/stacked trailing-agent separators, comma-list
agent truncation и historical foreign-attribution veto над отдельной current
claim. Regression-first head `8b917650...` дал ожидаемо красный PR Gate #444 до
production-исправлений. Active remediation сохраняет durable request `VERSION=2`,
переводит current positive semantic proof на `EVIDENCE_VERSION=4`, считает
positive evidence-v1/v2/v3 stale и не меняет query/routing, P3a, Coverage capacity
или ceilings 24/25. Проверки выполняются offline без production API/Web Search.

Sep-15 Astra fifth-review remediation сохранён в
`audits/experiments/2026-09-15-p3b-astra-final-review-remediation/fifth-review-three-blockers-remediation.md`.
Он фиксирует independent `REQUEST CHANGES` на exact head
`1d54a1556952c82ea13636515ef5bbdc26837210`: unrelated old year маскировал current
cancellation, quote/curly/mixed wrappers скрывали trailing foreign attribution, а
historical passive lifecycle мог veto'ить отдельную корректную current exact
claim. Regression-first head `c66862290eea325f6a23f7cecde96d937028cc54`
дал ожидаемо красный PR Gate #457; последующая runtime remediation также выявила
и исправила collateral regression старых historical controls. Current contract
сохраняет durable `VERSION=2`, переводит positive semantic proof на
`EVIDENCE_VERSION=5`, считает positive evidence-v1/v2/v3/v4 stale, сохраняет
canonical 20-case matrix, Coverage 7 и whole-pipeline ceilings 24/25. Проверки
выполняются offline без production API, paid Web Search или Terra; fresh
independent Astra review final exact head всё ещё обязателен.

Sep-15 Astra sixth-review remediation сохранён в
`audits/experiments/2026-09-15-p3b-astra-final-review-remediation/sixth-review-three-groups-remediation.md`.
Он фиксирует independent `REQUEST CHANGES` на exact head
`e332e8b60a0adcb748af1b14c07cbae0a2712048`: unrelated historical full-date
background скрывал current negation/attribution, historical cancellation veto'ил
отдельную current exact claim, а Unicode wrappers `«…»`, `‹…›`, `（…）` скрывали
trailing foreign agent. Regression-first head
`97b1b6034fc3031c282aa4d5b1ae7dfa9faa9e20` дал ожидаемо красный PR Gate #468.
Intermediate Gate #470 подтвердил новые fixes, но выявил два collateral old-year
historical controls; они были сохранены как fail-closed historical relations и не
ослаблены. Current contract сохраняет durable `VERSION=2`, переводит positive
semantic proof на `EVIDENCE_VERSION=6`, считает positive evidence-v1/v2/v3/v4/v5
stale и сохраняет canonical 20-case matrix, Coverage 7 и whole-pipeline ceilings
24/25. Проверки выполняются offline без production API, paid Web Search или Terra;
fresh independent Astra review final exact head остаётся обязательным.

Sep-17 P3b v7 recovery-preflight remediation сохранена в
`audits/experiments/2026-09-17-p3b-v7-recovery-preflight/README.md`. Она закрывает
post-merge integration gap над v6: `existing_full_digest` и reusable
`prior_complete` больше не могут обойти stale-positive evidence-v1..v5 revocation.
Runtime v7 сохраняет preserved v6 binder/slot semantics и `EVIDENCE_VERSION=6`,
добавляя только zero-I/O preflight/postflight, durable quarantine marker и
rollback runbook. Search query/routing, Coverage 7 и whole-pipeline ceilings 24/25
не меняются; live Terra/production API для этой orchestration remediation не
используются.

## 12. Совместимость и versioned реализации

Некоторые stable public files являются wrappers над сохранёнными versioned
implementations, например:

- `primary_recall_search.py` над `primary_recall_search_v2.py`;
- `source_freshness.py` v3 над preserved `source_freshness_v2.py` и v1;
- `agency_discovery_rescue_v5.py` как stable compatibility surface над active v6
  и побайтно сохранённым `agency_discovery_rescue_v5_base.py`;
- `hybrid_search_completeness.py` над preserved Hybrid v2/v3 implementations;
- `ensure_story_coverage.py` над active P3b v7 с preserved v6/v5/v4/v3/v2/v1/P3a
  compatibility/recovery layers;
- `recover_digest_artifact.py` над preserved recovery implementation.

Это не случайные дубликаты. Причины сохранения:

- stable imports для production/tests;
- historical monkeypatch surfaces;
- saved-artifact recovery compatibility;
- source-inspection contract tests, которые защищают search/output budgets;
- возможность semantic overlay без переписывания proven engine в том же change.

Event Freshness P1 следует этому принципу: existing source-page parser/fetch/
fail-closed logic сохранён в `source_freshness_v1.py`; v2 добавил event-age
orchestration и first-party adapters. Sep-12 Source Freshness v3 сохраняет
побайтно прежний v2 engine и накладывает только candidate-local trusted-feed proof
для Source Pulse v1.4. Это отделяет новый correctness fallback от proven network/
publication-date parsing и уменьшает regression surface.

Source Pulse v1.4 следует тому же принципу: active production wrapper добавляет
trusted first-party feed proof поверх preserved v1.3. Сам v1.3 добавляет узкий
Yandex publication-date repair поверх preserved v1.2, который остаётся wrapper
поверх hardened collector/V1.1 logic. Исходный collector, v1.2/v1.3 и shadow
surface сохраняются для rollback, replay, saved snapshots и regression hooks.
Generic Source Freshness parser при этом не переписывается.

Agency topology также сохраняет compatibility layers. Historical v3/v4 rescue
implementations не переписываются; exact former v5 хранится как
`agency_discovery_rescue_v5_base.py`. Stable `agency_discovery_rescue_v5.py`
временно является compatibility shim для Hybrid/recovery consumers и направляет
active runtime в v6. V6 накладывает только instrumentation/diagnostic fields на
тот же one-slot request/state contract и сохраняет private `_persist_report` hook.
Удалять shim/base можно только отдельным semantic-neutral refactor после
переезда consumers и saved-artifact compatibility audit; review не ранее
2026-10-12.

Hybrid v3 также не уничтожает v2/regional-v1 implementations: stable public
entrypoint переключает production semantics на v3, а preserved layers остаются
compatibility/recovery assets. P3 routing и P4 pre-Hybrid viability добавлены в
stable wrapper, не переписывая proven v2/v3 engines. Это особенно важно для
saved-artifact recovery и старых tests, которые monkeypatch'ят исторические hooks.

Coverage P3b следует тому же правилу. Public `ensure_story_coverage.py` сохраняет
historical import/monkeypatch API и направляет active runtime в v7. V7 владеет
production stale-reuse preflight/postflight и quarantine marker, но делегирует
direct `execute_audit_plan()` preserved v6. V6 остаётся владельцем atomic
P3b→legacy optional-slot transfer, current binder v4 processing и
processed-evidence migration; v5 сохраняет second-review orchestration
compatibility, v4/v3/v2/v1 и P3a остаются replay/regression boundaries. Active
semantic binder `weak_source_exact_binding_v4.py` сохраняет durable request
`VERSION=2`/mode и `EVIDENCE_VERSION=6` для current positive proof. Runtime v7 не
изменяет evidence marker. Positive processed snapshots evidence-v1/evidence-v2/
evidence-v3/evidence-v4/evidence-v5 считаются stale и не разрешают новый provider
search или mutable-page refetch. Stale candidate revocation остаётся обязательным
v6 postcondition на direct execute path и дополнительно обязательным v7 preflight
invariant до production complete/prior-report reuse. Generic sync не имеет права
заменить active binder legacy matcher'ом, снять durable occupied-slot guard или
изменить identity-sensitive historical exports. V7 rollback обязан сохранять
sanitized production state; quarantine backups не являются automatic fallback.

Discovery Health не создаёт новую versioned retrieval engine: это отдельный
post-production reducer над saved reports. Он не monkeypatch'ит retrieval runtime
и потому не меняет compatibility/recovery topology существующих engines.

Удаление или схлопывание versioned files требует отдельного semantic-neutral
refactor с полным offline regression доказательством. Нельзя одновременно
менять retrieval semantics и compatibility topology, иначе невозможно отделить
регрессию алгоритма от регрессии загрузки/recovery.

Доказательство по датам: 18.10.2026 основной ручной запуск пятого этапа
создал video `456239139`, плейлист `1`, wall `206` и story `456239131`;
операторский снимок выявил **пустое изображение истории при API COMPLETE**.
Последующий независимый story-only ретест подтвердил, что неизменённый
`downloads/ИИ-Сводка YYYY-MM-DD.png` видим вместе со стикером
существующего поста и ссылкой «Читать». Production закрепляет именно
передачу исходных PNG-байтов; публикационные API-поля не заменяют
визуальную проверку Stories. Одноразовые диагностические исполняемые
файлы не являются частью штатного runtime; локальная очистка допускается
по точному перечню, без удаления `state.json`, `.vk-upload-state`,
`downloads` или `vk-access.json`.

### VK fifth stage (локально, независимо от Dzen-видео)

Необязательный пятый этап `vk-stage.mjs` находится в Windows downstream,
под управлением существующего `full-worker.js` и его общей блокировки.
Он допускается при проверенном локальном MP4/PNG **текущей даты** и
подтверждённом URL опубликованной same-day **статьи-сводки Дзена**.
Не требуется dzenAutomation.status=PUBLISHED, COMPLETE подборок или
dzenArticleVideo.status=COMPLETE. Даже если видео осталось черновиком,
read-only `dzen-article-link.js` разрешает ссылку в Studio →
«Опубликованные» → «Статьи», затем проверяет публичную страницу
по точному заголовку/дате. Ссылка записывается отдельно в
`job.dzenPublishedArticle.{status:"VERIFIED",url,...}` и требуется
до любой сетевой VK-мутации. `job.publicationUrl` (rybalka.one) и
`/video/watch/` никогда не подменяют URL Dzen-статьи.
Параметр `vkPublish.automaticEnabled` по умолчанию false.

Последовательность: VK Video upload/publish, включение в точный
плейлист сообщества, отдельный wall.post с вложением видео, история
сообщества с отдельным вертикальным `YYYY-MM-DD-vk.png` (1080×1920:
размытый фон и чёткая исходная 16:9 PNG по центру), post sticker
и ссылкой на опубликованную Dzen-статью. Исходный PNG не изменяется. Состояние каждой мутации
пишется в `job.vkPublication` через существующий state/history/logging
contract **до** потенциально необратимого сетевого запроса.
Неоднозначный ответ блокирует автоматическое повторение; успех Дзена
не откатывается при ошибке VK. Архивирование незавершённого VK checkpoint
запрещено. Отдельного Планировщика, профиля или RSS-video пути нет.

`vk-publication-template.txt` является отдельным шаблоном пятого этапа.
Он не совпадает с прежним операторским `downloads/_ИИ-Сводка.txt`,
который переписывают NotebookLM и Dzen. Готовый текст и его hash входят
в checkpoint, даты и публичные URL берутся из авторитетного job.
Ссылка статьи фиксируется в `job.vkPublication.articleUrl` с первого
checkpoint, любые последующие расхождения блокируют автоматическое
продолжение. При отсутствии статьи VK не запускается и второй upload
или publish click не производится.
Ключ сообщества сохраняется локально в DPAPI `vk-access.json` с путем
в общем `config.json`, не коммитится и не дублируется в .env после
проверенного переноса.

Подробный контракт: `automation/notebooklm-video/VK_PUBLICATION.md`.
Стык с внутренним недокументированным VK Video API требует контроля:
успешные экспериментальные вызовы 17.10.2026 не доказывают стабильность
эндпоинтов, полноценный native repost и произвольный текст ссылочного
стикера в историях.

## 13. NotebookLM-video подробнее

Video worker использует:

```text
RSS
 -> Windows Task Scheduler
 -> run-worker-hidden.vbs / run-worker.cmd
 -> full-worker.js
 -> scheduled-worker.js
 -> existing worker.js
 -> Yandex Browser + dedicated profile
 -> Playwright CDP
 -> NotebookLM
 -> original MP4 -> optional validated five-second FFmpeg footer -> final MP4
 -> PNG preview via ffmpeg-static
 -> optional FTP video/
 -> close NotebookLM browser/CDP
 -> Dzen duplicate guard
 -> fresh native upload only when missing
 -> one publish click
 -> verification-only confirmation -> PUBLISHED
 -> dzen-collections.js
 -> same-day video -> «Видеосводки по ИИ»
 -> same-day digest -> «Сводки по ИИ»
 -> per-target persistent ADDED/PENDING state
 -> dzen-article-video.js
 -> same-day article: H2 «Видеосводка» -> Dzen video -> H2 «Мировые лидеры ИИ»
 -> public verification -> COMPLETE/VERIFIED
 -> independent read-only dzen-article-link.js (if VK enabled and URL absent)
 -> verified public same-day Dzen article URL -> vk-stage.mjs
 -> VK video + playlist + wall post + portrait Story (with pinned Dzen article link)
```

Runtime state, real config, FTP access, logs, media и browser profile не хранятся
в Git. Локальный `.gitignore` является частью safety contract.

`full-worker.lock` является внешним lock всего четырёхфазного scheduled flow и не
допускает, чтобы следующий 10-минутный trigger вошёл в новый browser этап до
завершения предыдущего. Внутри него существующий `scheduled-worker.lock` остаётся
защитой первых двух проверенных фаз. После успешного `worker.js` выбирается самый
свежий локальный `DONE` job с датой не позже текущей, поэтому delayed/catch-up
выпуск предыдущего дня не теряется, а future-dated state не принимается.
Состояния `PUBLISH_ARMED`, `CLICKED_UNVERIFIED` и `BLOCKED_AMBIGUOUS` разрешают
только verification: новый upload и второй publish click запрещены. Fresh retry
допустим лишь при явном `publishClicked=false`.

Третья фаза допускается только для `dzenAutomation.status=PUBLISHED`. Она
обрабатывает ровно две потенциальные same-day публикации и не заменяет отсутствующую
цель любой другой строкой Studio. Ее локальный state:

```text
job.dzenCollections.video.status  = PENDING | ADDED
job.dzenCollections.digest.status = PENDING | ADDED
job.dzenCollections.status        = PENDING | PARTIAL | COMPLETE
```

`ADDED` записывается только после одного подтверждённого UI click либо после
подтверждения, что target tile уже находится в muted already-added state.
Live-тест 29.08.2026 показал точный marker этого состояния: title коллекции имеет
`rgba(6, 6, 15, 0.6)` даже при формально рабочем hit-test и отсутствии обычных
`disabled`/ARIA атрибутов. Поэтому title alpha `<= 0.70` является доказательством
`already-added`, и второй click не выполняется.

Если обе цели `ADDED`, `full-worker.js` завершает третью фазу до запуска
`dzen-collections.js`, то есть browser для подборок не открывается вообще. Если
`ADDED` только одна, child также фильтрует завершённую цель до browser bootstrap и
обрабатывает лишь вторую. Missing/error цель остаётся `PENDING` и может быть
проверена следующим scheduled trigger. Ошибка логируется, browser закрывается,
а автоматический второй click после неоднозначного результата запрещён.

Четвёртая фаза разрешена только когда video уже `PUBLISHED`, коллекции
`COMPLETE`, а предыдущие фазы текущего full run успешны. Ее state хранится в
`job.dzenArticleVideo`: `COMPLETE`, `SKIPPED_EXISTING` и `ERROR` являются
terminal; `PUBLISH_ARMED`, `CONFIRMATION_ARMED` и `CLICKED_UNVERIFIED`
verification-only и запрещают повторное редактирование/публикационный click.
`ERROR` не ретраится автоматически.

Runtime не зависит от конкретной календарной даты: `full-worker.js` передаёт
`--date=YYYY-MM-DD` выбранного job. Article URL записывается в локальный
`downloads/_ИИ-Сводка.txt` только если второй bullet блока `Этот выпуск:`
остаётся exact placeholder `- https://` (или configured placeholder). Если
placeholder отсутствует, файл трактуется как вручную заполненный и не
перезаписывается. При наличии placeholder первая ссылка обязана соответствовать
`job.publicationUrl`, иначе фаза fail-closed останавливается до mutation статьи.

После вставки Dzen preview H2 `Видеосводка` подтверждается через floating
toolbar. Publish gate ждёт одновременно `Сохранено ...` и
`Есть неопубликованные правки` минимум 8 секунд без `Идёт сохранение`.
Далее выполняется ровно один click `Опубликовать` и ровно один native
`BUTTON` `Сохранить изменения`. Navigation после final click считается
ожидаемым success-path. `COMPLETE/VERIFIED` сохраняется только после публичного
порядка H2 `Видеосводка` -> video preview -> H2 `Мировые лидеры ИИ`.

Переносимые npm dependencies являются частью versioned runtime contract:

- `package.json` фиксирует direct dependency versions;
- `package-lock.json` фиксирует полное транзитивное дерево;
- `setup-local.ps1` и `install-ftp-support.cmd` используют `npm ci`, а не
  `npm install`;
- dependency change обязан обновлять manifest и lockfile одним PR и проходить
  clean-install proof;
- обычный Video CI проверяет lockfile contract офлайн и не устанавливает npm
  dependencies.

FTP boundary реализован defense-in-depth:

- example/default `remoteDir` равен `video`;
- worker отвергает другое configured значение;
- FTP runtime явно создаёт/использует `video`;
- worker не должен удалять или модифицировать другие remote paths.

Ошибка локального video worker не должна инициировать recovery основного
production, а repository cleanup/hygiene не должны управлять локальным runtime
state пользователя. Video downstream читает RSS только как источник уже
опубликованного выпуска, но не пишет video metadata или collection state обратно
в RSS. FTP retention также не читает локальный runtime: он видит только remote
listing `video/` и удаляет уже опубликованные exact-pattern assets после общего
32-day cutoff.

## 14. Правило изменений архитектуры

Любая material architecture change должна отвечать на четыре вопроса:

1. Какие компоненты и saved artifacts зависят от изменяемой границы?
2. Какие offline regressions доказывают отсутствие побочного изменения?
3. Требуется ли controlled external/retrieval experiment и каким ресурсом он
   выполняется?
4. Какие `ARCHITECTURE.md`, README, AGENTS и contract tests должны измениться в
   том же PR?

Для закрытия Video → RSS dependency audit затрагивает workflow inventory,
protected-main writer scope, committed RSS, Repository hygiene и historical
implementation. Active bridge и его special-run retention удалены, RSS возвращён
к article/image состоянию, а исходники сохранены как inert archive. No-video RSS
regression запрещает обратное подключение без отдельного архитектурного решения.
Nightly retrieval/editorial, search budgets, recovery, FTP-video retention и
локальная native-browser публикация не меняются.

Для FTP-video retention dependency audit показал только maintenance boundary:
`repository-cleanup.yml`, существующие FTP credentials, remote `video` и общий
32-day cutoff. Workflow inventory, protected-main writer set, RSS/content model,
retrieval/editorial, local video worker и deploy-posts payload не меняются.
Offline fake-FTP regressions проверяют deletion scope и failure semantics; реальный
FTP при разработке не используется.

Для post-publication Dzen collections dependency audit ограничен локальным
NotebookLM-video downstream: `run-worker.cmd`, новый outer `full-worker.js`,
существующий `scheduled-worker.js`, `browser-session.js`, локальный `state.json`,
Studio `Публикации` и две фиксированные collection targets. Nightly GitHub
production, RSS, FTP delivery semantics, retrieval/editorial, paid API budgets и
защищённый browser profile не меняются. Live evidence получено на целевой Windows
среде 29.08.2026: обе новые назначения прошли одним кликом, а повторный apply
подтвердил alpha=0.6 already-added state без второго клика. Offline contracts
защищают ordering, state persistence и no-browser skip после COMPLETE.

Для post-publication Dzen article-video dependency audit также ограничен локальным
NotebookLM-video downstream: `full-worker.js`, `dzen-article-video.js`,
`browser-session.js`, локальные `state.json` и `downloads/_ИИ-Сводка.txt`,
Studio/Public article UI и существующие video/collections state. Nightly GitHub
production, RSS, site/FTP publication, retrieval/editorial и paid API budgets не
меняются. Live clean acceptance 20.09.2026 прошёл полный one-run путь включая
stable autosave, unique native `Сохранить изменения`, ожидаемую navigation и
public verification. Offline contracts защищают date-generic behavior,
manual-link preservation, terminal/verification-only markers и fourth-phase
ordering.

Для Source Pulse v1.4 dependency audit затрагивает fresh Primary wrapper,
фиксированный source registry, trusted runtime research, Event/Source Freshness
Proof, первый editorial, сохранённый Pulse snapshot и позднюю Hybrid fusion.
V1.4 сохраняет v1.3 Yandex repair и добавляет narrow exact-item trusted-feed proof;
generic RSS bypass отсутствует. Search query/routing, search budget,
regional-health publication semantics и editorial policy не меняются. Same-day
recovery использует только сохранённый snapshot/proof и не repoll'ит feed/source
ради fallback. Tier B не получает candidate influence, Tier-A trusted-news
остаётся `consider` only после deterministic gates.

Для P3 provider-routing dependency audit затрагивает Primary query contracts,
stable Hybrid query overlay, один Reuters rescue route, same-day rescue recovery,
provider metadata diagnostics и saved routing fixtures. P3 не добавляет search
slot: Primary остаётся 12, rescue максимум 1, Hybrid 4/5, Coverage максимум 7.
V4 сохраняется для replay/rollback, Reuters route остаётся global и regional gaps
не подменяют его query. Current v6 только наблюдает этот route и не меняет P3
query/provider contract. Generic freshness/editorial и Coverage semantics P3 не
меняет.

Для post-freshness agency-health fix dependency audit затрагивает active rescue
v6 поверх preserved v5/v3/v4 state machine, saved `primary-recall.json`,
post-filter `candidates.json`, first editorial/freshness handoff, pre-Hybrid
integration, `recover_digest_artifact.py`, recovery entry, README/architecture и
offline regressions. Query text, Reuters domain route, candidate schema,
Source/Event Freshness, regional P4, Hybrid allocation и Coverage не меняются.
Bridge выполняет 0 OpenAI/Web Search operations и может только сделать
существующий один rescue slot достижимым после доказанной потери exact Primary
agency survivor. Saved zero-spend `not_triggered` разрешено deterministic
re-evaluate; любая started/spent/indeterminate operation остаётся at-most-once.
Sep-1 A/B использует saved evidence и не расходует production API.

Для Sep-12 Agency observability P2 dependency audit затрагивает stable
`agency_discovery_rescue_v5.py` import surface, active v6 wrapper, exact preserved
v5 base, provider metadata extraction, persisted Agency diagnostics, Hybrid
consumer и same-day recovery hook. Request query, Reuters domain filter,
`max_tool_calls`, include/source metadata contract, SDK retry setting, candidate
schema, agency-health trigger, Freshness, ranking, Hybrid/Coverage allocation и
ceilings 24/25 не меняются. Bounded sanitized raw response сохраняется до parse,
но не является retry authority. Regression fixture сохраняет Sep6-Sep11 missing/
unknown evidence и offline transport controls. Любая будущая query/routing правка
остаётся отдельным search architecture change и требует equal-budget empirical
validation; P2 её не предрешает.

Для Sep-12 weak-source signal retention P3a dependency audit затрагивает только
post-Primary extraction `unresolved_signals`, saved Primary diagnostics, existing
Coverage `_required_signals` boundary, retrieval validation matrix, docs и offline
regressions. Search query, provider/domain routing, Primary 12-pass execution,
candidate pool/cap, Event/Source Freshness, archive dedupe, editorial ranking,
regional/agency health, Hybrid/Coverage allocation и ceilings 24/25 не меняются.
Qualified weak-source evidence остаётся `resolution_required=false` и
`candidate_eligible=false`; поэтому P3a сам не создаёт paid recovery obligation.
Controlled Sep11 replay использует saved DeepSeek evidence и 0 production API/Web
Search. Новая prescriptive норма в `AGENTS.md` не потребовалась: действующий
retrieval compatibility/search-matrix contract уже запрещает расширение budget
без отдельной проверки.

Для active P3b exact authoritative binding dependency audit затрагивает Coverage
optional seventh-slot arbitration, P3a diagnostic handoff, exact binder,
Event/Source Freshness, archive/dedupe, durable slot journal/recovery, production
complete/prior-report reuse, compatibility wrappers, docs и regression matrix.
Active public runtime — v7 over preserved v6. Semantic binder остаётся
`weak_source_exact_binding_v4.py` при durable request `VERSION=2` и current
positive `EVIDENCE_VERSION=6`; v7 не объявляет v6 positive proof stale. Preserved
v6 сохраняет relation-local lifecycle/attribution hardening, exact stale-proof
revocation на direct `execute_audit_plan()` path и atomic P3b→legacy transfer под
общим slot/admission lock. V7 закрывает только более высокий production recovery
bypass: до complete/reusable shortcuts он санирует evidence-v1..v5 exact
signal-bound provenance, записывает crash-safe `pending|blocked|completed`
quarantine marker, запрещает old complete snapshot fallback и требует clean
postflight before publication. Optional-slot journal bytes/consumption не
переписываются, query/routing, Event/Source Freshness, candidate ranking, P3a,
regional/agency health, Source Pulse, Hybrid allocation и candidate caps не
меняются. P3b не создаёт восьмой Coverage search и не меняет ceilings 24/25.
Permanent acceptance содержит canonical 20 cases плюс earlier Astra regressions и
`test_p3b_v7_recovery_preflight.py`; rollback/data-quarantine contract находится в
`P3B_V7_RECOVERY.md`, remediation evidence — в
`audits/experiments/2026-09-17-p3b-v7-recovery-preflight/`. Terra/live search для
этой правки не использовались, потому что search semantics не меняются; validation
идёт по saved/offline artifacts и PR Gate без production spend. До merge требуется
fresh independent Astra review final exact-head diff.

Для Hybrid v3 conditional paid extension dependency audit затрагивает stable
Hybrid entrypoint, preserved v2/v3 layers, `regional_health` из Primary,
pre-Hybrid rescue/Pulse reuse, merged research handoff, recovery metadata,
Coverage boundary, README/AGENTS и audit/experiment contracts. Primary остаётся
12, agency rescue остаётся максимум 1, Coverage остаётся максимум 7, Source Pulse
остаётся 0 Search. Обычный потолок остаётся 24, conditional double-gap потолок
равен 25. Дополнительные regional Coverage searches и LLM semantic-event matcher
в этот change не входят и сохранены только как deferred future options.

Для P1 Event Freshness dependency audit затрагивает strict candidate schema и
prompts Primary/agency/Hybrid/Coverage, Source Pulse handoff, stable
`source_freshness.py`, preserved v1 source proof, recovery bridge, editorial
handoff, README/AGENTS и regression fixtures. P1 не меняет search query,
retrieval routing, candidate cap или paid budget. Reliable stale origin блокируется
до editorial; unknown origin сохраняет recall и передаётся существующему
fail-closed source gate; legacy saved artifacts без event fields остаются
reusable. Controlled replay 2026-08-29 доказывает три stale-event negatives,
три positive/recall controls, exact boundary и no-paid-call semantics.

Для P4 regional-health viability dependency audit затрагивает stable Hybrid
entrypoint, saved `primary-recall.json`, post-freshness/editorial `candidates.json`,
Primary final-cap provenance, Source Pulse non-masking boundary, existing Hybrid
double-gap allocation, recovery at-most-once semantics, README/AGENTS и
regression fixtures. P4 не меняет ни одного query/provider/domain filter,
Coverage direction, candidate schema, freshness/editorial policy или budget.
One-way transform может только переоткрыть false-healthy gap; ambiguous identity
сохраняет prior state. Production-derived replay 2026-08-29 и neighboring
controls подтверждают 0 новых search slots, обычный максимум 24 и double-gap 25.

Для Aug-30 source-health targetability dependency audit затрагивает только
Coverage v8 supplemental orchestration, source-health diagnostics, same-day
Coverage recovery и соответствующие offline regressions/docs. Selector scope не
расширяется, Primary/agency-discovery/P1/P2/P3/P4/Hybrid semantics не меняются,
mandatory Coverage directions остаются шестью, максимум Coverage остаётся семь,
а whole-pipeline ceilings остаются 24/25. Saved six-pass Coverage evidence можно
переиспользовать после current deterministic applicability check; Source Pulse не
repoll'ится. Technical failure применимого agency corroboration остаётся
fail-closed, а отсутствие permitted target больше не является технической
ошибкой. Controlled replay 2026-08-30 использует saved artifact и 0 production
API/Web Search/Terra spend.

Для Discovery Health v1 dependency audit затрагивает только saved diagnostic
artifacts пяти retrieval lanes, новый zero-network reducer,
`summarize_production_status.py`, final `pipeline-status.json`, Actions Summary,
README/architecture и offline regressions. Daily workflow topology, retrieval
queries/routing, Event/Source Freshness, editorial, Image API, commit/deploy,
recovery modes и ceilings 24/25 не меняются. Production-derived replay
2026-09-02 проверяет full-volume-but-degraded case; neighboring controls защищают
healthy, indeterminate, zero-raw и bounded Coverage semantics. Использование этого
status как будущего publication/short-volume gate намеренно не входит в v1.

Controlled experiment для Hybrid v3 обязан отдельно доказать:

- no-gap path не получает пятый search;
- single-gap path не получает пятый search;
- double-gap path выполняет максимум 5 Hybrid searches;
- lowered baseline не включает paid extension;
- oversized caller limit не создаёт шестой search;
- Source Pulse, P4 viability, agency-health viability, Discovery Health и recovery
  не создают скрытого дополнительного spend.

Search/retrieval изменения сначала проверяются на assistant-owned resources.
Production API пользователя не расходуется без явного разрешения. Для текущей
архитектуры отдельное разрешение относится только к одному conditional fifth
Hybrid search на double-gap path; любые иные новые paid calls требуют нового
решения владельца.
### Browser-runner / Dzen-notice subsystem boundary (2026-10-26)

The local Windows `dzen-browser-runner.js` manages child process lifetime,
single-run timeouts, browser-profile locking and diagnostics, but does **not**
detect, wait on, or interact with person-verification windows. Generic
`dzen-safe-notices.js` owns the allowlist of non-security notification
handlers. Its sole interaction is an exact-text click on the preference
`Больше не показывать такие сообщения` when the upload-speed notification
`Видео загружено за N сек` is visible. It does not search challenge text,
target generic checkbox roles/inputs or bypass overlays. If the exact label
cannot be clicked normally, it stops without fallback. `dzen-publish-direct.js`
polls the handler from the existing bounded 45-second post-publish-click
observation loop, including when the editor page has closed; it does not
prolong the run for unknown prompts.
The verified public video ID and saved draft ID still govern transition
to `PUBLISHED`; an uncertain click cannot authorize another upload/click.

### Лимиты выходных токенов Coverage и Hybrid

Обычный лимит Coverage — 7 поисковых операций: шесть обязательных направлений и один условный слот. Начальный предел ответа — 8000 выходных токенов (включая reasoning), в том числе для protected optional slot, source-health resolution и exact weak-source binding. Только разрешённый повтор незавершённого направления после подтверждённого `max_output_tokens` использует 12000. Защищённый слот сохраняет reservation, одну попытку, SDK max_retries=0, исходный raw response и snapshot; увеличение предела ответа не расширяет поиск и не разрешает повтор неопределённого вызова. Исторический replay сохраняет фактический cap исходного ответа. Оборванный JSON не принимается; прежний незавершённый ответ может быть перекрыт только полноценным более поздним ответом того же направления с доказательством поиска, исходные статусы и usage остаются в журнале. Лимит 7 проверяется также на уровне reducer.

Hybrid использует 8000 выходных токенов вместо прежних 3500 в общем действующем транспорте. Число проходов, навигационный allowance, критерии допуска, маршрутизация и обработка ошибок не изменены. Primary (6000) и Agency (5000) остаются без изменений: отдельные контракты.

Одноразовые механизмы 14 и 17 декабря выведены из рабочего кода после подтверждённой публикации. Обычный publication gate no-op/redeploy продолжает защищать уже опубликованные выпуски. Исторические PR, replay, SHA-256, артефакты и границы доказательства перечислены в [отчёте закрытия](audits/experiments/2026-12-14-17-incident-closure.md).

## 15. Инженерная долговременная память

Корневой [knowledge/INDEX.md](../knowledge/INDEX.md) агрегирует навигацию,
ссылки на канонические документы/аудиты и дополнительные typed records.
Это отдельный engineering/maintenance контур, не вход/выход/зависимость
retrieval, editorial, publication, FTP, cleanup или Windows runtime.
Редакционный archive/index.json остаётся в своей прежней роли. Оригиналы
экспериментов и archive refs не переносятся и не изменяются. AGENTS остаётся
единственным repository-wide prescriptive contract; records — данные.

Knowledge maintenance имеет отдельный read-only token, независимое
concurrency, 09:13 UTC schedule и ручной/PR validation режим. Не получает
production secrets и не создаёт main commit. Проверяет Git delta,
локальные ссылки, schema/ID, structured conflicts, известные evidence
digests и формирует candidate catalog/report; не заявляет semantic review.
Предыдущий successful main-run — контрольная точка; full fallback при её
отсутствии. Смысловые изменения проходят обычный PR/CI и отдельный review.
Подробный operational contract: [maintenance](../knowledge/maintenance/OPERATIONS.md).

Уточнение инженерной памяти (повторный аудит 20.12.2026): отдельная PR-проверка охватывает изменения канонических документов, specs, audit/evidence; Main CI проверяет текущее дерево. Проверяется предыдущий реестр оригиналов (все форматы, включая non-ZIP), запрещается удаление records вместо архивирования. Daily tasks delta использует run_started_at последнего успешного schedule/manual main-run с включительной границей; изменение задач не требует нового Git commit для обнаружения.

Эксплуатационное уточнение 20.12.2026: Knowledge maintenance собирает только метаданные Issues/PR через paginated read-only GitHub API, с отдельным jq после `gh api --paginate --slurp`; живой вызов выполняется также при PR-проверке. Ошибка получения/разбора блокирует успешную контрольную точку. Production не зависит от этого вызова.

### Coverage: ограничение скорости API (TPM)
Обычные запросы Coverage выполняются с SDK max_retries=0. Только структурированный HTTP 429 (tokens/rate_limit_exceeded) без признаков полученного ответа допускает ограниченный повтор внутри одной логической попытки: максимум три отправки, ожидание полного серверного интервала с запасом, до 65 секунд за ожидание и 120 секунд суммарно. При неизвестном исходе, ошибке квоты, запрете сервера или исчерпании повторов автоматическая повторная отправка направления запрещена. История отказов и usage не теряется. Лимит семи логических попыток/поисков и защищённый седьмой слот не меняются. Текст старой ошибки 429 при включённых SDK-повторах сам по себе не доказывает исход всех отправок; старый бюджет не освобождается автоматически. Остальные стадии не изменены.

Закрытие инцидента 27 декабря: временные входы сняты. Штатный `editorial_stop` при доказанном нулевом пуле без редакторского журнала и файлов релиза сохраняется; публикация остаётся запрещённой. [Отчёт о закрытии](audits/experiments/2026-12-27-incident-closure.md).

Сборка и финальная проверка сайта используют исходные выбранные записи `candidates.json` в порядке `selection.json`, сопоставляя их с `stories.json`. Исходный `title` участвует в единой редакционной классификации раздела (не подменяется переписанным заголовком статьи); при несовпадении идентичности проверка блокируется. Повторный платный вызов для ошибки рубрикации не требуется.

### Optional local short-video branch

The optional Windows-only reels branch starts under `full-worker.lock` after the existing five phases; it is disabled unless `shortVideo.automaticEnabled === true`. A pinned ordinary notebook UUID is the only readiness coordination (avoids claiming the same untitled notebook); no long-video completion prerequisite. It uses today's exact RSS title and source, distinct `-rells` notebook, `-reels.mp4` filename in existing downloads, separate `short-video-state.json` with durable at-most-once checkpoints, portrait validation, normal Dzen video upload followed by exact reel classification, existing tags/audience, first autogenerated cover, final processing readiness, exact published ID and `Видеосводки по ИИ` membership. No FTP, preview PNG, closing card, article mutation or VK. The old full-worker result is independent of reel failures; legacy row/duplicate selection excludes explicit ` (кратко)` suffix. REELS uses the ordinary NotebookLM home, create-button bounded wait, UUID, source-import, video-status polling and download-menu primitives (same UI/download timeouts, reel-ready labels only in reel mode); it does not reload the same newly pinned notebook shell or retry an uncertain create. The server-side generations may overlap but browser access is sequential. No changes to daily production/RSS/FTP retention. See `automation/notebooklm-video/REELS.md` for test/rollout limitations.

REELS Dzen recovery accepts the observed channel-dashboard editor URL and the canonical publications draft URL via the shared direct publisher. Explicit operator recovery of an UPLOAD_ARMED job without ID requires the logged exact draft ID, current date, unchanged MP4 SHA and matching default/final description in the reel editor; no fresh upload. DRAFT_CREATED resumes the pinned editor and either prepares untouched metadata or verifies previously attempted metadata read-only. Fields and auto-cover have bounded readiness waits; processing remains six minutes per pass, post-click observation 45 seconds, exact ID verification and collection membership reuse the ordinary flow. Legacy state and default video calls are unchanged.

For a published reel without a direct DOM href, identity verification and both collection passes reuse the canonical Studio same-row copy-link path, requiring a unique exact-description/date row and the pinned public video ID before collection mutation. The ordinary video and article defaults remain unchanged.

REELS operational maintenance shares worker/error log rotation and reports its own outcome, without changing ordinary exit status. Older dated reel checkpoints use the shared history-retention cutoff but separate verified monthly short-video-state archives; no deletion of local media, diagnostics or archived state. The live controlled test confirmed the short publication and collection membership; a fresh unattended Windows run and ordinary-route regression remain activation gates.

### Independent VK Clips downstream

After REELS, under the same full-worker lock, opt-in `vk-clips-stage.js` uses the confirmed same-day portrait MP4 and exact short description without modifying REELS/Dzen or ordinary VK state. `vkClips.automaticEnabled` defaults false. The separate pilot-compatible vk-clips-state.json retains upload/metadata/publish intents, prior known clip IDs and exact new public ID. Only the validated VK clip browser editor is used; cover and other toggles are unchanged; the approved story switch is enabled once only if semantically confirmed OFF, with a durable intent and separate UNVERIFIED story evidence. Loaded-list baseline mismatch and unresolved intent stop mutations; no second upload/publish. A list-confirmed publication is terminal for at-most-once, COMPLETE additionally requires exact public viewer evidence. Independent shared logging and archive-first confirmed history; ordinary flow exit status unchanged. See `automation/notebooklm-video/VK_CLIPS.md` for pilot evidence, limitations and rollout.

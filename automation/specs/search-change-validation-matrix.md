# Матрица независимой проверки изменений поиска и сбора новостей

Этот документ задаёт обязательный минимальный стенд для любых изменений, которые
могут изменить набор найденных новостей, их provenance, порядок, полноту,
региональное покрытие, freshness, dedupe/fusion, search budget или условия
запуска дополнительных retrieval-веток.

Матрица является минимальным baseline. Её разрешено и ожидается расширять, когда
новый инцидент, эксперимент или архитектурное изменение обнаруживает ранее не
учтённое состояние. Сокращать обязательное покрытие без отдельного явного
решения владельца проекта нельзя.

## 1. Когда матрица обязательна

Независимый прогон нужен до production use и до утверждения изменения, если PR
затрагивает хотя бы один из следующих аспектов:

- построение поисковых запросов, их число, порядок, provider/model или routing;
- Primary Recall, Agency Rescue, Hybrid, Coverage или другой search-derived
  discovery path;
- логику regional/agency health, которая открывает или закрывает search slot;
- объединение результатов разных проходов, dedupe, event identity или URL
  provenance;
- source ranking, candidate caps, promotion/suppression и правила, которые могут
  изменить candidate pool;
- Event/Source Freshness, если изменение способно повлиять на сохранение или
  исключение найденных кандидатов;
- recovery/replay поисковых стадий, если возможен повтор paid retrieval или
  другое поведение на сохранённом artifact;
- новый supplemental discovery-plane, если он способен влиять на editorial
  candidate pool.

Чистые refactor/documentation/test-only изменения без semantic effect на
retrieval не требуют нового полного прогона, но должны доказать отсутствие
semantic delta существующими regressions.

## 2. Правила выполнения

1. Сравниваются **текущая production baseline** и **предлагаемая версия** на
   одинаковых controlled inputs, saved artifacts или assistant-owned данных.
2. Нельзя проверять только один happy path. Для затронутых измерений выполняется
   pairwise coverage, а известные опасные трёхсторонние пересечения проверяются
   отдельными critical-combination cases.
3. Если production retrieval использует Terra и assistant-side Terra доступна,
   поисковые эксперименты выполняются через Terra. Если Terra в текущей среде не
   exposed, это явно фиксируется в отчёте; пользовательский production API budget
   для компенсации этого ограничения не расходуется без отдельного разрешения.
4. Paid stages не повторяются ради regression. Используются сохранённые
   production artifacts, assistant-owned resources и zero-paid deterministic
   replays.
5. Для каждого case заранее фиксируются ожидаемые invariants и допустимый semantic
   delta. Неожиданное расхождение baseline/proposed считается результатом
   эксперимента, а не автоматически «улучшением».
6. Обязательно проверяются search ceilings, fail-closed mandatory stages,
   continuity window, event/source freshness, archive dedupe и recovery
   at-most-once semantics.
7. Результат сохраняется под `automation/audits/experiments/`; reusable
   machine-readable случаи добавляются в `automation/fixtures/recall/` и/или
   offline tests.
8. Новый production incident, связанный с retrieval, обязан добавить в эту
   матрицу новый постоянный case или расширить существующий, чтобы тот же класс
   ошибки больше не оставался невидимым.

## 3. Минимальная матрица состояний

| ID | Измерение | Обязательный case | Что должно проверяться |
|---|---|---|---|
| V1 | Объём | 0 релевантных результатов | Normal no-publish не превращается в technical failure; mandatory stages завершены. |
| V2 | Объём | 1–3 достойных кандидата | Short digest не стимулирует фиктивное добирание слабых новостей. |
| V3 | Объём | 4–6 кандидатов | Короткий выпуск сохраняет качество, provenance и отсутствие региональных квот. |
| V4 | Объём | Нормальный пул 7–12 | Обычный editorial/retrieval контракт не меняется случайно. |
| V5 | Объём | Dense pool выше candidate cap | Ranking/cap не теряет high-signal события и не создаёт publisher/topic flood. |
| O1 | Пересечения | Один URL встречается у нескольких кандидатов | Shared source URL не ломает identity mapping и не маскирует cross-candidate contamination. |
| O2 | Пересечения | Один event представлен разными URL/издателями | Dedupe объединяет событие по смыслу, не по одному URL. |
| O3 | Пересечения | Несколько разных событий одной организации | Event dedupe не схлопывает самостоятельные релизы. |
| O4 | Пересечения | Один supporting source используется в нескольких кандидатах | Supporting evidence остаётся допустимой, но не подменяет identity другого кандидата. |
| O5 | Пересечения | Один event найден несколькими search passes | Cross-query/cross-stage duplicate не раздувает candidate pool. |
| O6 | Пересечения | Identity принадлежит невыбранному кандидату | Unselected candidate не может загрязнить provenance выбранного сюжета. |
| O7 | Пересечения | Один publisher/topic доминирует в dense pool | Source/ranking pressure не уничтожает независимые достойные события. |
| O8 | Event identity / attribution | Exact replacement anchors и signal organization присутствуют в claim, но после полного directed replacement span стоит explicit foreign trailing agent (`... old was replaced by new by ForeignOrg`) | Replacement attribution fail-closed: foreign trailing agent не может быть приписан signal organization; корректный `... by SignalOrg` и replacement без отдельного trailing agent остаются positive controls. |
| O9 | Event identity / claim segmentation | Complete replacement span отделён от следующего `by ForeignOrg` только wrappers/punctuation и natural semicolon (`... [old was replaced by new]; by ForeignOrg`) | Claim segmentation не имеет права отрезать непосредственный trailing agent до attribution-check; foreign agent остаётся fail-closed, `; by SignalOrg` остаётся positive control, substantive words между span и `by` не перепрыгиваются. |
| O10 | Event time / reporting time | Current/non-past reporting date и historical lifecycle date находятся в одной claim через `said`, `reported`, `according to`, `citing`, `based on`, `referencing` или `per` | Reporting-time дата не омолаживает старое событие; relation-bound historical date даёт `historical_event_context`. Обратный control: old cited/report date не может скрыть реально current negation, когда current evidence относится к lifecycle relation. |
| O11 | Event identity / cross-claim veto | Отдельная clean current-positive claim сосуществует с historical negated/noncurrent claim того же identity через reporting predicate | Historical/background contradiction не становится global current veto; genuine current negation/noncurrent claim по тому же identity по-прежнему veto'ит clean duplicate. |
| O12 | Event identity / attribution separator | Complete replacement span отделён от direct `by ForeignOrg` underscore-separator (`... ] _ by ForeignOrg` или `...]_by ForeignOrg`) | Python `\w` semantics не должны скрывать foreign trailing agent: underscore считается neutral separator только для непосредственного trailing attribution, `by SignalOrg` остаётся positive control, matcher не перепрыгивает substantive words. |
| O13 | Event time / future boundary | Valid full date позже текущей даты управляет lifecycle relation до или после action | Future relation не является current exact proof и не создаёт current contradiction: positive и negated future assertions дают `lifecycle_noncurrent`; today остаётся current, yesterday historical, invalid calendar date не становится current/future marker; reporting-time future date не омолаживает отдельное historical event-time. |
| O14 | Event identity / P3a lifecycle morphology | P3a канонизировал inflected weak-source lifecycle wording (`releases/released`, `introduces/introduced`, `unveils/unveiled`, `ships/shipped`, `rolls/rolled out`, `retires/retired/discontinues/discontinued`) в canonical action anchor | Active P3b binder обязан принимать ту же relation morphology на exact authoritative surface без fuzzy expansion за пределы P3a semantics; passive `... by ForeignOrg` для вновь распознанных families остаётся fail-closed; historical v2/v3 compatibility source contract не мутируется. |
| E1 | Редакционная рубрикация | Мировой security-сюжет о CyberCartel упоминает Moonshot AI как сторонний инструмент | Не переопределять China только по второстепенному названию в `organization` / `title`; saved response должен пройти локальную проверку без повторного provider call. |
| E2 | Редакционная рубрикация | Китайский/российский кандидат расположен под мировым h2 | При однозначном source mapping перенести целый h3 block и синхронизировать selected_candidate_ids; сохранить URL/текст и strict validation. |
| E3 | Редакционная безопасность | HTML повреждён или story-to-source mapping неоднозначен | Локальный auto-placement не маскирует ошибки структуры, attribution, semantic duplicate, source freshness и публикационного контракта. |
| E4 | Неоднозначная рубрика | Организация и заголовок дают конфликт China/World | World fallback и явные warning в валидаторе и итоговой редакционной диагностике, без платного вызова. |
| E5 | Неоднозначная рубрика | China-вендор упомянут во второстепенных участниках | World fallback с записью причины в audit и сохранением текста и URL. |
| E6 | Отсутствует World h2 | Story однозначно привязан к источникам, но HTML содержит только China h2 | Вставка World и перенос целого h3; неподтверждённая идентичность/повреждённый HTML по-прежнему fail closed. |
| R1 | Регион | Russia healthy, China/Asia healthy | Дополнительные regional slots не открываются. |
| R2 | Регион | Только Russia gap | Сохраняется контракт 3 broad + 1 regional Hybrid. |
| R3 | Регион | Только China/Asia gap | Сохраняется контракт 3 broad + 1 regional Hybrid. |
| R4 | Регион | Одновременно Russia + China/Asia gaps | Разрешается только утверждённый double-gap path: 3 broad + 2 regional, максимум 5 Hybrid searches. |
| R5 | Регион | Регион был early healthy, но viable survivor исчез после filtering | P4 может только re-open gap по exact Primary provenance. |
| R6 | Регион | Pulse-only кандидат существует при Search-derived gap | Supplemental plane не закрывает Search gap. |
| R7 | Регион и editorial | Нормальный пул плюс российский Pulse lead с include/consider, отклонённый по содержанию | Предварительная оценка не создаёт региональную квоту публикации; отбор остальных сюжетов сохраняется, отказ виден в warning. Контроль: `2026-09-09-editorial-regional-stop.json`. |
| A1 | Agency | Early accepted agency candidate остаётся viable | Reuters rescue не тратится. |
| A2 | Agency | Early agency accepted, но все exact survivors отфильтрованы | Открывается только существующий один rescue slot. |
| A3 | Agency | Agency provenance ambiguous/unmatched | Неоднозначность не разрешает новый paid search. |
| S1 | Supplemental routing | Paid search пропустил high-signal first-party event, но bounded Tier-A official Source Pulse route видит его | На том же historical corpus source visibility/recall может вырасти без нового OpenAI/Web Search; Pulse-кандидат остаётся `consider`, direct Source Freshness обязателен, Search-derived regional gaps не закрываются, recovery не repoll'ит mutable source. Контроль: `source-pulse-global-official-2026-09-09.json`. |
| F1 | Freshness | Event точно внутри окна, source свежий | Кандидат сохраняется. |
| F2 | Freshness | Event точно вне окна, source свежий reprint | Fresh reprint не делает старое событие новым. |
| F3 | Freshness | Event origin unknown, source свежий | Recall сохраняется, Source Freshness остаётся независимым gate. |
| F4 | Freshness | Date-only event на partial boundary day | Неоднозначная граница остаётся unknown, а не ложно stale/fresh. |
| F5 | Freshness | Source page stale при свежем/unknown event | Source Freshness fail-closed не обходится. |
| F6 | Freshness | Material update старого event | Update не смешивается с old reprint и проходит archive/material-update contract. |
| F7 | Freshness | Timezone-aware source timestamp на календарной границе | Exact instant сохраняется; ручной model-side conversion не может создать ложный +1-day `outside_window`; окончательное exact-window решение остаётся за deterministic Source Freshness. |
| D1 | Degradation | Mandatory search возвращает 0 | Ноль отличается от technical error и отражается в diagnostics. |
| D2 | Degradation | Mandatory search timeout/error | Fail-closed stage не маскируется пустым successful result. |
| D3 | Degradation | Partial provider/tool result | Partial/budget_exhausted/error не допускают ложный complete. |
| D4 | Degradation | Source/network/parser/anti-bot error | Degraded diagnostics остаются видимыми и не превращаются в healthy. |
| D5 | Degradation | Один discovery-plane degraded, другой даёт кандидатов | Второй plane не маскирует health первого. |
| D6 | Degradation / weak source | Qualified product/model `weak_source` rejection имеет HTTPS provenance, organization, version/model anchor и lifecycle/action anchor | Evidence сохраняется как unresolved, но queue-positive не становится retrieval-positive: без exact authoritative binding нельзя ставить `resolution_required`, делать candidate eligible или тратить новый search. Контроль: `weak-source-signal-retention-2026-09-11.json`. |
| B1 | Budget | Caller передал oversized Hybrid limit | Шестой Hybrid search не появляется. |
| B2 | Budget | Baseline Hybrid limit понижен | Conditional fifth slot не активируется тайно. |
| B3 | Budget | Double-gap + oversized caller limit | Whole-pipeline ceiling остаётся в утверждённых пределах. |
| B4 | Budget / Coverage optional slot | Optional seventh request уже `request_started`, `response_saved`, `processed` или legacy-spent | Semantic cleanup/recovery не возвращает slot; effective Coverage consumption остаётся 7, восьмой search невозможен. |
| C1 | Continuity | Exact start/end timestamps | Поиск не создаёт дыру и не перечитывает уже закрытое окно без причины. |
| C2 | Continuity | Пограничная дата без точного времени | Date-only evidence не подменяет exact continuity timestamp. |
| P1 | Recovery | Research-only saved artifact | Recovery не повторяет уже оплаченный search без необходимости. |
| P2 | Recovery | Partial editorial saved artifact | Search state переиспользуется, downstream может быть завершён отдельно. |
| P3 | Recovery | Coverage добавил кандидата | Rerun editorial использует merged research без повторения завершённых retrieval passes. |
| P4 | Recovery | Saved artifact старой совместимой версии | Compatibility adapter сохраняет provenance и paid at-most-once semantics. |
| P7 | Recovery / Coverage optional slot | Crash между reservation, provider admission, raw-response fsync и semantic apply | `reserved` допускает только тот же exact intent; `request_started` без saved response не retry'ится; saved raw/parsed response replay'ится offline; same-date foreign bundle не смешивается. |
| P5 | Ordering | Порядок кандидатов/результатов provider изменён | Смысловой результат не зависит от случайного порядка, кроме явно ranking-зависимых мест. |
| P6 | Ordering | Duplicate результаты приходят в разном порядке | Dedupe/fusion остаются детерминированными. |

## 4. Обязательные critical combinations

Минимум следующие пересечения прогоняются как совместные состояния, а не как
изолированные строки таблицы:

- sparse pool + shared supporting source;
- dense pool + cross-query duplicates + publisher/topic flood;
- both regional gaps + degraded/empty regional search;
- stale event + fresh reprint/source publication;
- date-only boundary + recovery from saved artifact;
- **timezone-aware source timestamp + boundary date + model-side conversion + deterministic Source Freshness**: exact instant обязан сохраниться, ложный календарный rollover не должен стать final rejection, а реально outside-window source по-прежнему должен блокироваться downstream;
- unselected candidate identity + supporting-source contamination;
- provider ordering perturbation + multi-URL same-event duplicate;
- double regional gap + oversized caller budget;
- agency candidate lost after filtering + simultaneous regional gap;
- Search-derived regional gap + Pulse-only candidate;
- paid-search hard miss + Pulse-only Tier-A official recovery + simultaneous Search-derived regional gap + same-day recovery;
- mandatory-stage partial/error + same-day recovery;
- short digest + one degraded discovery-plane;
- qualified weak-source product signal + occupied Coverage seventh slot: signal remains unresolved/deferred and cannot create an eighth Coverage search or displace an already-required obligation;
- qualified weak-source product signal + same-company/different-event or preview-vs-GA ambiguity: company overlap alone cannot close event identity;
- qualified weak-source product signal + exact replacement claim + foreign trailing passive agent: exact anchors and signal organization in the same claim must still fail closed when the complete directed replacement span is followed by `by ForeignOrg`; the same saved optional-slot state with an evidence-v2 positive snapshot must migrate to unresolved under the new evidence version without a paid retry or page refetch;
- qualified weak-source product signal + replacement span + natural semicolon + foreign trailing agent: `... [old was replaced by new]; by ForeignOrg` must remain one attribution surface for fail-closed identity checks, while `; by SignalOrg` remains positive and intervening substantive words are never skipped;
- qualified weak-source product signal + current reporting date + historical lifecycle date + reporting predicate (`said/reported/according to/citing/based on/referencing/per`): reporting time cannot promote the old event; the reciprocal current-negation case with an old cited/report date must still veto positive admission;
- qualified weak-source product signal + clean current positive claim + historical negated/noncurrent background claim: historical background cannot create a global veto, while an actually current contradiction must veto a clean duplicate;
- qualified weak-source product signal + replacement span + underscore separator + foreign trailing agent: `... ] _ by ForeignOrg` and `...]_by ForeignOrg` must fail closed, corresponding `by SignalOrg` controls remain positive, and substantive words are never skipped;
- qualified weak-source product signal + valid future event date + positive/negated lifecycle relation: future relation is `lifecycle_noncurrent`, not current proof/veto; today/yesterday/invalid-date controls keep their distinct semantics; a future reporting timestamp cannot promote an old event-time;
- qualified weak-source product signal + P3a canonical lifecycle morphology + passive attribution: every Primary-detected morphology for `release/introduce/unveil/ship/rollout/retire` must bind the same canonical relation on the authoritative page, while `... by ForeignOrg` remains `organization_event_attribution_mismatch`; active Coverage/Freshness admission must agree with direct binder output and no query/search-budget delta is permitted;
- qualified weak-source product signal + authoritative reference visible outside the active binding path: queue evidence alone cannot become a candidate;
- optional Coverage slot `request_started` + unknown provider outcome + same-day recovery: slot stays consumed/ambiguous and automatic retry is forbidden;
- optional Coverage raw response fsynced + crash before parser/result snapshot: the same raw response is reparsed offline and no second provider search is opened;
- selected recovery bundle without optional-slot state + another same-date bundle with state: foreign journal/response is ignored rather than globally merged;
- selected optional-slot state + divergent target journal/response: recovery fails closed before overwrite.

Для изменения, которое одновременно затрагивает несколько перечисленных
измерений, matrix должна покрывать pairwise combinations всех релевантных
измерений. Полный декартов продукт не требуется, если он не несёт дополнительного
риска, но известный incident shape или plausible three-way interaction нельзя
выкидывать ради сокращения числа тестов.

### Permanent regression: 2026-09-05 timezone rollover

Production run `33934617471` добавил постоянный F7 incident-case. Два source
instant (`2026-09-04T09:21:00-07:00` и `2026-09-04T07:47:00-07:00`) находились
внутри exact saved window, но model-side reasoning ошибочно перенесло их на 5
сентября и вернуло `outside_window` до candidate normalization. Reusable fixture:
`automation/fixtures/recall/primary-temporal-boundary-2026-09-05.json`; offline
contract: `automation/tests/test_primary_temporal_boundary_guard.py`.

Для этого case baseline/proposed сравниваются на одном exact artifact corpus:
baseline имеет `2/2` ложных calendar-rollover rejection, proposed prompt contract
запрещает manual conversion как final authority и передаёт иначе пригодный exact
instant в существующий deterministic freshness layer. Query delta = 0, Primary
search-budget delta = 0. Assistant-side Terra в этой сессии не exposed; это не
мешает deterministic timezone proof, поскольку treatment не меняет query/ranking,
но любые последующие query wording changes всё равно требуют отдельного
Terra-equivalent A/B по правилу раздела 2.

### Permanent regression: 2026-09-09 global official source-pool misses

Sep-6 through Sep-9 independent audits show repeated upstream hard misses even
near or at the paid search ceiling. The conservative union contains `13` strict
high-signal controls: production baseline found `6/13`, while the bounded P5
Source Pulse treatment exposes four additional controls/clusters through three
first-party routes (OpenAI RSS, Qualcomm newsroom, NSA AI-tagged news), for
`10/13`, without a paid search delta.

S1 is not permission to add arbitrary company feeds. A route must be Tier-A,
first-party, bounded by host/item filters, independently tied to a recorded
high-signal miss, and remain behind the existing direct-page Source Freshness and
AI-relevance gates. Source failure/anti-bot remains degraded; `consider` is the
maximum automatic recommendation; Search-derived regional health is unchanged;
same-day recovery reuses the saved snapshot and never repolls. Reusable fixture:
`automation/fixtures/recall/source-pulse-global-official-2026-09-09.json`; offline
contract: `automation/tests/test_source_pulse_global_official_p5.py`; controlled
report: `automation/audits/experiments/2026-09-09-source-pulse-global-official-p5.md`.

### Permanent regression: 2026-09-11 weak-source evidence loss

Sep11 saved Primary evidence contains a DeepSeek V4.1 Flash rejection with
`reason_code=weak_source`, original aggregator URL and an explicit reason that the
official release note was not obtained. The production baseline preserves the
rejection but produces `unresolved_signals=[]`, so a meaningful weak-source clue
becomes invisible to later deterministic diagnostics.

D6 requires qualified product/model weak-source evidence to survive as an
**evidence-only unresolved row** with source/reason provenance, organization,
version/model anchors and lifecycle/action anchors. Retention alone must keep
`resolution_required=false`, `candidate_eligible=false` and zero additional
search operations. It does not authorize exact authoritative binding, does not
reserve the Coverage seventh slot and does not change the 24/25 pipeline ceilings.
Reusable fixture: `automation/fixtures/recall/weak-source-signal-retention-2026-09-11.json`;
offline contract: `automation/tests/test_weak_source_signal_retention_p3.py`;
controlled report: `automation/audits/experiments/2026-09-12-weak-source-signal-retention-p3a/README.md`.

Any later authoritative-binding treatment is a separate semantic boundary. It
must prove exact event identity against same-company/different-event, old release,
similar version, preview-vs-GA, duplicate, false-alias, missing-source-proof,
ordering and occupied/spent seventh-slot negatives before production activation.
A queue-positive result is not evidence of retrieval uplift.

### Permanent regression: 2026-09-12 Coverage optional-slot refund / crash recovery

The pre-treatment optional seventh Coverage operation could be represented only
by semantic attempt/completed-call state. If the provider request had already
been admitted but parsing/cleanup/recovery lost that semantic attempt, later
logic could incorrectly see `remaining_calls=1` and refund the slot. That is an
at-most-once violation and is unsafe for P3b.

B4/P7 require a durable reservation journal outside rollback-prone semantic
state. The request must be persisted as `request_started` before provider
transport; that state cannot automatically retry. A durably fsynced raw response
must be reparsed/replayed offline after interruption. Recovery may restore the
journal/response only from the exact selected artifact bundle; corrupt state or a
divergent existing target fails closed before overwrite. The six mandatory
Coverage passes and the overall maximum of seven Coverage searches are unchanged.
Offline contracts:
`automation/tests/test_coverage_optional_slot_guard.py` and
`automation/tests/test_coverage_optional_slot_recovery.py`; controlled report:
`automation/audits/experiments/2026-09-12-coverage-optional-slot-reservation/README.md`.

### Permanent regression: 2026-09-16 P3b relation-local reporting/attribution

Independent review of exact P3b evidence-v6 head found three adjacent event-
identity failures after authoritative retrieval: a current reporting date could
promote an explicitly old lifecycle event through reporting predicates omitted
from the active attribution boundary; a natural semicolon could split `; by
ForeignOrg` away before trailing-agent validation; and a historical negated claim
could be reclassified as a current global veto for a separate clean current claim.

O9/O10/O11 make these incident shapes permanent. Treatment is zero-query and
zero-paid: active v4 must apply one shared reporting boundary for event-time
ownership and veto classification, preserve only the immediate `; by <agent>`
attribution surface before inherited claim splitting, and keep historical
background non-vetoing without weakening genuine current contradictions. Direct
binder checks are paired with the active P3b processor so a helper-level result
cannot diverge from candidate admission. The canonical 20-case P3b matrix remains
unchanged; these cases are supplemental retrieval-safety regressions. Offline
contract: `automation/tests/test_p3b_astra_ninth_review.py`.

### Permanent regression: 2026-09-16 P3b underscore/future-date boundaries

A later independent review of the exact ninth-review final head found two more
active-binder boundaries. First, `_` is a Python word character, so a matcher based
on `\W*` could miss direct foreign attribution in `] _ by ForeignOrg` and
`]_by ForeignOrg`. Second, treating every valid full date `>= today` as current
collapsed future event-time into current exact proof/current contradiction.

O12/O13 make these boundaries permanent. Active v4 treats underscore as a neutral
separator only for a direct trailing `by <agent>` surface and still refuses to
jump substantive words. Full dates are split into past/today/future semantics:
past remains historical when relation-bound, today can be current evidence,
future relation-time fails closed as `lifecycle_noncurrent`, and reporting-time
future dates do not promote old event-time. Invalid calendar dates do not become
current/future markers. Direct binder checks are paired with the active P3b
processor. `VERSION=2`, `EVIDENCE_VERSION=6`, the canonical 20-case P3b matrix,
search budgets and zero-new-I/O recovery semantics remain unchanged. Offline
contract: `automation/tests/test_p3b_astra_tenth_review.py`.

### Permanent regression: 2026-09-16 P3b P3a lifecycle morphology alignment

Independent blind review of the exact tenth-review head found that P3a canonical
action anchors and active binder morphology were not fully aligned. The concrete
blocker was `released -> release`: P3a retained canonical `release`, but inherited
v2/v3 lifecycle groups stored `release/releases/released` only under `launch`, so
normal authoritative `released` or `releases` wording failed exact binding before
Freshness. Architecture-wide comparison exposed the same root class for
`introduce`, `unveil`, `ship`, `rollout` and `retire`/`discontinue` morphology.

O14 makes the class permanent. Active v4 now overlays only its private compatibility
instance with morphology groups matching the exact P3a canonicalization contract,
while historical v2/v3 source behavior stays unchanged. The v3 lifecycle-word
boundary is expanded in the same private instance so a newly recognized relation
cannot borrow anchors across another lifecycle predicate. Passive attribution is
also extended to the newly recognized families, preventing the recall repair from
accepting `... by ForeignOrg` surfaces. A zero-paid 34-case baseline/proposed
morphology comparison found 16 repaired production-reachable false negatives and
0 regressions on already-supported morphology. Query delta = 0, paid-search delta
= 0, Terra was not used because no search/query behavior changes. Direct binder
checks are paired with real Coverage + authoritative-page + deterministic Source
Freshness admission. `VERSION=2`, `EVIDENCE_VERSION=6`, the canonical 20-case P3b
matrix, 7-call Coverage ceiling, 24/25 pipeline ceilings and zero-new-I/O recovery
semantics remain unchanged. Offline contract:
`automation/tests/test_p3b_astra_eleventh_review.py`.

## 5. Критерий допуска

Изменение поиска/сбора новостей считается проверенным только когда:

- baseline и proposed version прогнаны независимо по релевантной матрице;
- все инварианты и ожидаемые deltas зафиксированы;
- неожиданные потери recall, ложные duplicates, provenance contamination,
  freshness regressions и budget/recovery нарушения устранены либо отдельно
  одобрены владельцем проекта;
- reusable regressions добавлены в репозиторий;
- в PR перечислены реально выполненные cases, использованный provider/tooling и
  любые ограничения стенда.

Green CI без такой независимой матрицы не является достаточным доказательством
безопасности semantic retrieval/search architecture change.

### Permanent regression: 2026-09-07 first-party proof handoff

F1/F4/F5/F7 and D4/P4 include saved Yandex URL+visible-date proof and exact GitHub
release published_at. Wrong host/article/tag, draft, missing timezone, created_at
only, redirect, stale generic metadata and old event with fresh page remain
negative controls. Sparse/dense + regional data + shared URL/status combinations
compare complete baseline/proposed payloads. Artifacts:
`publication-proof-2026-09-05.json`, `yandex-date-proof-2026-09-04.html`; replay:
`replay_publication_proof_2026_09_07.py`. Only previously unproved fresh source
dates gain eligibility; no query, paid search slot, quota or recovery change.

### Permanent regression: 2026-11-02 sentinel preflight vs final merge

Original run `41375795360` saved six complete Coverage directions, raw two
`consider` candidates, zero accepted at the time, and one unused seventh slot.
The before/after matrix uses the frozen exact Nov 2 window and distinguishes
historical pre-PR238 metadata rejection from **current** verified date-only
Chat/Work admission. Positive current replay admits Chat/Work and correctly
skips a paid seventh search. A controlled `verification_status=unconfirmed`
negative on that same saved story leaves zero eligible despite two raw
`consider` recommendations and must reserve exactly one sentinel call.
Budget exhausted, incomplete mandatory audit, current sentinel reuse, duplicate
candidate and unchanged saved evidence are strict negative controls. Source
and Event Freshness, 7 Coverage, 24/25 total, P3b optional-slot ownership and
paid-request journal replay are invariant. Independent no-network original-ZIP
policy-equivalence stand evidence:
`automation/audits/experiments/2026-11-02-coverage-seventh-slot-eligibility/RESULTS.md`.
Production-code tests:
`automation/tests/test_recall_sentinel.py`. No model/routing/query changes,
so no Terra search comparison is claimed.

### 2026-11-16: strict archived primary URLs and durable archive-replay pin

Original `43790005874` after saved Research/Editorial and 7/7 Coverage operations: `cand-006` used the reused Startrise generic model-catalog primary URL with `archive_status=none`, stopping the protected Editorial *before provider admission*. The deterministic research sanitizer must record `archived_primary_without_update` and exclude only that invalid row, not auto-relabel it `update` or allow its URL into the final article. Other fresh candidates must survive. The saved Research and source/freshness guards stay untouched.

For a sealed v2 pending completion, exactly matching original Editorial prompt archive is reused only if current archive differs through retention-only removal of unchanged entries aged at least 32 days, in preserved order. Signed archive hash, candidate pool, model, request schema, prompt proof, and all nonarchive intents remain strict; a different/new/reordered/recently removed story fails closed. Pending request admission after an ambiguous response is never retried. Same hash-verified snapshot is used by guard **and** actual child generator. Verify real regression via `automation/tests/test_nov16_retention_bound_editorial_repair.py`, offline frozen-ZIP oracle protocol at `automation/audits/experiments/2026-11-16-safe-editorial-archive-replay/RESULTS.md`. No added search operations or provider calls in validation.

### 2026-11-16 follow-up: old RSS release converted to retained meta/stories

The real run `43803313965` on PR #252 did not spend new API operations but failed strict retention-only archive validation. Regenerated archive has the **same 121 records**, with the former RSS record for Oct 14 reconstructed from retained meta/stories, changing ONLY `summary` and `search_cutoff_at`. Add a positive regression using the original frozen Oct14 row plus original retained metadata, and negative regressions for live RSS link, surviving run-info, missing or tampered metadata, altered sources/stories, recent record mutation, changed cutoff/summary and unknown paid provider outcome. Signing and replay of the journal remain strict. No extra search/model/paid budget. Original immutable ZIP and exact SHA details in `automation/audits/experiments/2026-11-16-safe-editorial-archive-replay/RESULTS.md`.

### Coverage output truncation and search/navigation accounting

Permanent offline regressions exercise a completed search with `incomplete_details.reason=max_output_tokens`, same-direction retry at the larger output cap, continued rejection of unfinished/foreign-direction/overrun responses, original attempt accounting, and rejection of an eighth search at the ordinary reducer boundary. Protected optional Coverage and Hybrid use 8000 output tokens; test one search plus navigation, incomplete response, and unchanged search budget. Protected slot remains reserved/no SDK retry and records raw and snapshot even on truncation. Historical raw replay preserves the original cap without transport. Do not reintroduce the retired date-specific recovery paths. Original Dec14/Dec17 incident tests and exact evidence references remain in Git history and the [closure record](../audits/experiments/2026-12-14-17-incident-closure.md). No paid regression tests.

### Coverage TPM admission refusal (27 December 2026)
Exercise structured HTTP 429 token-rate-limit refusal then success, milliseconds/seconds/headers, persistent refusal, stop header, excessive wait, insufficient quota, response evidence, unknown outcome after refusal and legacy exhausted recovery. Compare the same production-shaped saved mandatory directions on baseline and treatment; no new searches in recovery with ambiguous historical SDK sends. Assert unchanged seven logical attempt/search ceilings and unchanged protected slot semantics. Offline SDK/HTTP only; no paid regression calls.

### Dec27 owner-authorized one-time continuation
On the exact original saved 78-file bundle, test public recovery and Coverage CLI: preserve all seven original attempts, allow only missing general plus conditional zero-pool sentinel, at most two actual new sends with no SDK retry; reject wrong bundle, repeat reservation/start, wrong direction, provider overrun, incomplete/unknown response; test editorial/freshness and healthy zero-pool stop offline. No real paid regression transport.

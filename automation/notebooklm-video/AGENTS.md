# NotebookLM video subproject instructions

This directory is an independently maintained local Windows downstream subproject.
The repository-level relationship and CI boundary are canonical in
[`../ARCHITECTURE.md`](../ARCHITECTURE.md). This file contains prescriptive
local rules; operator/runtime explanation belongs in `README.md`,
`DEPLOYMENT.md` and the dedicated DZEN documents.

## Scope and CI

- Scope is RSS detection, protected Yandex Browser/Playwright automation,
  NotebookLM generation, MP4/PNG handling, local state/logging, restricted FTP
  delivery to `video`, scheduled native Dzen publication, Dzen collections and
  same-day article video insertion.
- It is not part of nightly retrieval/editorial GitHub production.
- PR Gate routes video-domain changes to dedicated **Video CI**. **Main CI** must
  remain unnecessary for video-only changes; cross-cutting architecture changes
  may require both.
- Video CI stays offline with respect to NotebookLM, FTP, Dzen, production APIs,
  Windows DPAPI and npm dependency installation.
- Keep `package.json` and `package-lock.json` synchronized. Dependency changes
  must prove clean `npm ci`; setup/deployment uses `npm ci`, not
  `npm install`.
- Do not modify this directory as a side effect of unrelated retrieval,
  editorial, RSS/site, main deploy, cleanup, audit or hygiene tasks. Conversely,
  video work does not authorize unrelated production changes.

## Documentation ownership

- Keep operator/runtime overview in `README.md`.
- Keep Windows installation/migration in `DEPLOYMENT.md`.
- Keep native upload details in `DZEN_NATIVE_UPLOAD.md`.
- Keep article-video details in `DZEN_ARTICLE_VIDEO.md`.
- Keep experiment chronology and negative results in
  `DZEN_VIDEO_EXPERIMENTS.md`.
- Keep this file prescriptive. Do not duplicate exact selectors, dated live-test
  narratives or long implementation walkthroughs here when the dedicated
  document already owns them.
- Historical experiment evidence must not be silently discarded or later
  re-presented as an established solution.

## Repository and runtime data

Commit only portable source, safe templates, tests, dependency lockfiles and
documentation. Never commit real configuration, access data, state, logs,
downloaded media, screenshots, browser profiles or other machine-local state.

Use committed example configs and setup scripts for portable deployment. Real FTP
access remains protected by Windows DPAPI `CurrentUser`.

`tempDir` and `tracesDir` are not active runtime surfaces. Do not precreate
empty `temp/` or `traces/` directories or restore them to fresh config unless
a real producer/consumer is added with tests and documentation.

## Local closing card (verified on Windows, 2026-10-26)

For a fresh NotebookLM download, local `downloads/_footer-vid.png` enables
a five-second silent closing card. Preserve the original `-original.mp4`,
save `DOWNLOADED` before rendering, verify the final dated MP4 and only
then set `DONE` and deliver it to FTP/Dzen/VK. Existing DONE jobs are immutable;
failed footer rendering blocks downstream. Never commit source media/state.

## Browser/session safety

All NotebookLM and Dzen browser automation reuses the protected persistent Yandex
Browser profile and the project CDP lifecycle. Never delete/recreate the profile,
cookies, Google session, Dzen session or profile session files.

NotebookLM and Dzen must not operate concurrently through competing browser
sessions. The scheduled orchestration closes the NotebookLM browser before the
Dzen phase.

Human verification challenges are manual-only. Automation must not click or
attempt to bypass a Dzen/Google captcha or `Я не робот` challenge.

## Пятый этап VK

Не считать `stories.save` и `stories.getById` достаточными для
визуального успеха истории. Исходный 16:9 PNG сохранять нетронутым
для NotebookLM/FTP/Дзена. Для VK Story разрешён только отдельный
`ИИ-Сводка YYYY-MM-DD-vk.png` (1080x1920): размытая копия на фоне,
резкое исходное изображение целиком по центру. Без текстовых наложений,
без обрезки центрального изображения. Генерация до сетевой стадии
stories.getPhotoUploadServer; существующие checkpoint/retry и запрет
повторного stories.save не менять. После реальной публикации требуется
визуальный контроль изображения и обеих ссылок.
Все одноразовые VK-тестовые модули считаются временными и подлежат
точечной, не рекурсивной очистке только после переноса в штатный код.
`automaticEnabled` не включать при тестовой очистке.



VK является **только** дополнительным локальным downstream по проверенным
MP4/PNG текущего дня и URL **опубликованной статьи-сводки Дзена**.
Видео Дзена, подборки и вставка видео в статью не являются VK-gate; ошибки
этих этапов не блокируют VK, если статья уже опубликована. Независимый
read-only этап проверяет опубликованную статью через Studio и публичную
страницу и пишет job.dzenPublishedArticle.url. Без статуса VERIFIED VK
не допускается. Rybalka.one и Dzen /video/watch запрещены вместо статьи.
Закреплённый URL в vkPublication не заменять даже при поздней смене состояния.
Автоматически включать VK до отдельного разрешения владельца запрещено.
Для VK используются общий full-worker.lock,
state.json, log-utils.js, архивирование и существующий браузерный профиль.
Файлы downloads/ и Dzen-publication state нельзя изменять ради VK.
Проверка успешности и восстановление при неоднозначных сетевых мутациях
описаны в VK_PUBLICATION.md. После 19.10.2026 разрешён ограниченный
повтор только pre-save PNG staging (STORY_UPLOAD_REQUESTED/ACK):
не более трёх сохранённых попыток на job. После STORY_SAVE_REQUESTED
запрет любого автоматического stories.save остаётся абсолютным.
HTTP-диагностика не должна включать upload URL/response body/upload_result.
Токен сообщества и временный .env в Git
не попадают; штатное хранение токена — локальный Windows DPAPI.

## Locks, logging and retained state

`full-worker.lock` covers the complete scheduled sequence. The inner
`scheduled-worker.lock` remains the guard for NotebookLM/FTP + native Dzen
publication and must not be bypassed by the normal scheduled entrypoint.

Shared text logging uses `log-utils.js` rotation before append. Day-boundary
detection comes from timestamps already in the active log, not mtime or mutable
sidecar state. Repeated same-day runs must remain in the same active log.

`dzen-browser-runner.js` intentionally remains a direct-writer exception. Do
not modify it merely to normalize logging. If it writes the first current-day
entry into an older log, shared rotation must archive only the older prefix and
preserve the current-day suffix.

Active JSON history is bounded by `history-utils.js`:

- keep the most recent 14 calendar days active in `state.json` and
  `_СКАЧАННЫЕ_ВИДЕО.json`;
- archive **every** older dated job or registry record regardless of job status,
  including errors, incomplete work and uncertain publication checkpoints;
  archive the complete record unchanged in monthly local `archive/` JSON;
- never auto-delete the archive, and never interpret archival as permission to
  repeat an uncertain live API mutation;
- keep archived registry rows in duplicate/idempotency lookup;
- when explicitly rehydrating an old job, retain it during that process so all
  checkpoints are durable; the next normal compaction archives it again;
- explicit old-date operator commands must safely rehydrate archived state.

Rotated text logs share local `archive/` but have independent 7/30-day
retention. Text-log cleanup must match only `worker-*.log` /
`error-*.log` and must never delete JSON history. A legacy `logs/` directory
may migrate only known rotated log names plus obsolete rotation sidecar state,
preserving unknown files.

## Gemini Notebook source-import safety

Since 2026-12-20 Studio exposes its own `Сайты` / `Website` generator.
Never search for a website source option at page scope: accept the exact
label only inside a recognized visible source chooser dialog (source-specific
upload/copied-text/chooser markers). Otherwise poll for a recognized surface
or named sources control, including singular `Добавить источник`; UUID alone
is not proof of control readiness. Keep the wait bounded and click the opener
at most once per attempt, then await the confirmed import surface;
if no confirmed import dialog or direct URL field appears, fail closed. Never
click the Studio generator or use chat/research as a source import fallback.

The canonical `worker.js` is a browser automation of Gemini Notebook
(formerly NotebookLM). It must only enter the exact requested publication URL
in a confirmed web-URL import form, never in the general Internet/Drive
research search field. Support `+ Источники`, direct URL input and the old
`Добавить источники` / `Сайты` dialog by exact visible controls; unrecognized
source UI must fail closed with diagnostic visible buttons. The November
2026 dialog `Ссылки на видео YouTube и сайты` uses a multiline textarea:
find it only inside its named dialog, retain the verified locator, and submit
only with the exact dialog-local `Добавить` button. Never use Enter as a
fallback: Enter creates another URL line, and a click timeout may represent
an already submitted remote mutation.

Persist `notebookCreateArmedAt` **before** the remote notebook create click.
When the URL becomes a permanent UUID (never `/notebook/creating`), immediately
persist `notebookUrl` **before waiting for shell readiness**. If a same-day
`NEW` job has an armed creation but no URL, inspect the Notebook home and
optionally filter by the notebook search input. Use ONLY one unique unclaimed
card whose **exact** title is the untitled placeholder, whose card metadata
carries the job's local calendar date and whose source count is explicitly zero.
Do not assume the card is an `<a>` or has `aria-labelledby`: it may be a
clickable DIV. If the card has no href, one **navigation-only** click on its
verified title is allowed to obtain the permanent UUID; verify that URL is
not already claimed BEFORE saving to state. Browser search/navigation must never resubmit a source. If the bounded
same-day scan returns **zero** eligible notebook candidates, exactly **one**
additional remote notebook-create attempt is allowed for the current daily
job. Persist `notebookCreateRetryArmedAt` BEFORE this second click and preserve
original `notebookCreateArmedAt` for audit. A third click is forbidden, even
if the retry crashes or its result is uncertain. If multiple eligible cards
exist, stop instead; never guess, reuse a claimed or personal notebook, reset
state, recover old days or delete notebooks in bulk.
The button may expose a Material icon ligature (`add_2 Источники`). A same-day
`NEW` retry with a pinned URL must reopen that exact notebook. Persist
`sourceSubmitArmedAt` before website URL submission, never blindly resubmit
an ambiguous remote mutation. Preserve all protected browser, FTP/Dzen/VK,
source-readiness, download and publication invariants.

## Native Dzen publication safety

The historical Video → RSS route is closed. Do not mutate production RSS to
obtain native Dzen video without a new isolated experiment, architecture review
and explicit approval.

Scheduled native publication begins with a pre-upload duplicate guard. It must
reliably confirm the Studio Video view and expected same-day title prefix before
upload. If an existing video is confirmed, stop without child/upload/draft/click.
If the guard cannot prove the Video surface, fail closed before upload.

If no published duplicate exists, a fresh upload is allowed only for a truly
new PENDING job without a saved draft ID. Persist UPLOAD_ARMED before upload,
then save the exact remote draft ID as DRAFT_CREATED immediately after it appears.
After metadata/cover/tags have all been confirmed, save DRAFT_PROCESSING.
A long-running Dzen processing operation ends the current pass without click
and resumes the SAME pinned draft in the next scheduled run. Never infer
fresh-upload permission merely from publishClicked=false. An incomplete or
ambiguous draft is manual-only; no automatic re-upload/rewrite.

After the single publish click, run bounded 45-second observation without
re-navigation, duplicate upload or second publish click. The only permitted
UI interaction is a precisely allowlisted informational notification handled
by `dzen-safe-notices.js`. Unknown verification dialogs remain operator-owned;
only the exact public video ID in a published Studio row confirms success.

The scheduled orchestrator persists UPLOAD_ARMED before the live upload child.
The child persists CLICKED_UNVERIFIED BEFORE dispatching the first publish
click. For a pinned CLICKED_UNVERIFIED draft on the SAME calendar day, at least
3 minutes after the first attempt, a single additional publish click may be
armed with RECOVERY_CLICK_ARMED before dispatch, only after exact draft URL,
title, description, readiness and published-row verification. The armed state
is verification/manual-only; no third click, second upload or uncertain-ID
fallback. Old-day jobs are never automatically selected for any phase; no
backlog or cross-date DRAFT_PROCESSING resume.

Remote drafts are never deleted automatically. The exact
videoEditorPublicationId is a persistent identity, NOT by itself evidence of
a ready/valid editor: resume must confirm URL, visible editor and saved exact
title/description before any action. After a click, verify that the exact saved draft ID matches the public
`/video/watch/<ID>` URL in its published Studio row. Never reopen the
old editor to infer whether the draft disappeared. Missing or different
IDs remain verification-only and do not authorize another upload/click.
The 2026-10-25 incident remains manual-only; past-date jobs are not eligible
for automatic recovery, and old state remains retained.

Readiness is status-driven; do not treat an early partial-ready message as final
readiness. Dzen tags remain mandatory and must resolve to the configured visible
tag chips before publish.

Normal scheduled publication is owned by `scheduled-worker.js`.
`run-dzen-publish.cmd` and `run-dzen-dry-run.cmd` remain explicit
operator/diagnostic entrypoints.

Deep selector, tag, readiness and live evidence contracts are in
[`DZEN_NATIVE_UPLOAD.md`](DZEN_NATIVE_UPLOAD.md) and
[`DZEN_VIDEO_EXPERIMENTS.md`](DZEN_VIDEO_EXPERIMENTS.md).

## Dzen collections safety

The collections stage operates only on two exact targets for the selected job
date: video → `Видеосводки по ИИ` and digest → `Сводки по ИИ`.
Zero or one visible target is valid; never substitute an unrelated publication.

Completion is persisted independently under `job.dzenCollections.video` and
`job.dzenCollections.digest`. A target becomes `ADDED` only after a
confirmed one-click UI success or a confirmed existing/already-added state.
Aggregate state is `PENDING`, `PARTIAL` or `COMPLETE`.

If both targets are `ADDED`, future scheduled runs skip collections before
browser launch. If only one target is complete, only the unresolved target may be
retried.

A collection apply may perform at most one physical click on the confirmed exact
target tile. Page-wide success text alone is not proof. Target-local
selected/already-added confirmation is required; ambiguous outcome must not cause
a second automatic click.

Any blocking error must be logged, capture a diagnostic screenshot when possible,
close the browser and leave only unresolved work retryable.

`run-dzen-collections-debug.cmd` and `run-dzen-collections-apply.cmd` remain
manual diagnostic/operator entrypoints with intentionally stable filenames.
Canonical implementation is `dzen-collections.js`.

## Article-video safety

Resolve the unique same-day row from its deepest exact digest title (or native long-video title with ` | `) and a separate visible date cell, not a date substring in the title. Do not climb past an already identified row or a wrong-date row; true duplicates fail closed. Resolve article/video links with existing helpers, compare all available saved identity checkpoints, and verify the row's article URL again before opening the editor. Dry-run applies the same pinned identity checks. An exhausted one-shot recovery remains exhausted.

The article-video stage may run only after native video publication is confirmed
and aggregate collections state is `COMPLETE`. It is date-generic and must
resolve the exact same-day article and video; never hard-code a calendar date or
publication URL.

Before editing, the resolved Dzen article URL may replace only the exact second
placeholder in `downloads/_ИИ-Сводка.txt`. If the placeholder is absent, treat
the file as operator-edited and do not rewrite it. If present, the first link must
still match the selected job's publication URL or the stage fails closed.

Insertion must create exactly one `Видеосводка` H2 and one confirmed Dzen video
embed immediately before exact H2 `Мировые лидеры ИИ`. Production video
insertion must not depend on the Windows desktop clipboard: dispatch the paste
inside the editor page and require the existing real-preview oracle before any
publish action. Windows clipboard remains only a last-resort Studio URL fallback
and is never preserved/restored.

Publishing is at-most-once. Persist armed states before the corresponding
publish/save actions. `PUBLISH_ARMED`, `CONFIRMATION_ARMED` and
`CLICKED_UNVERIFIED` are verification-only: later runs must not reopen the
editor or repeat mutation/publish/save actions.

Exact pre-existing H2 `Видеосводка` is terminal `SKIPPED_EXISTING` with no
mutation.

`dzenArticleVideo.status=ERROR` is terminal by default. Only these narrow
one-shot scheduled recovery classes are permitted:

1. proven pre-edit link-resolution failure with no resolved URLs/editor/publish markers;
2. exact Studio article edit-action locator instability («Редактировать» or legacy «Отредактировать»), or the exact legacy missing-label error, only from
   `failedFromPhase=LINKS_RESOLVED` with resolved article/video URLs and no
   editor/embed/publish markers. Require a single visible exact edit action across both labels; a new dual-label absence or ambiguity is terminal, not recovery-eligible. Re-resolve the exact visible target; one
   physical fallback requires an elementFromPoint hit-test and must not run
   after observed navigation. A prior menu-click recovery blocks this class;
3. pre-publish clipboard-related failure with resolved URLs but no publish
   markers, after inspecting the live draft before new mutations;
4. isolated browser-side paste migration for legacy clipboard errors, with
   separately bounded recovery history.

The latter two classes may resume a confirmed plain heading + embed only from
H2 formatting and never insert a second embed. Each recovery class is
at-most-once; scheduled recovery applies to the current day only. Any
publish/final-save uncertainty remains manual-only.

Stable manual entrypoints are
`run-dzen-article-video-dry-run.cmd` and
`run-dzen-article-video-apply.cmd`.
Full details are in [`DZEN_ARTICLE_VIDEO.md`](DZEN_ARTICLE_VIDEO.md).

## FTP boundary

FTP access is hard-confined to remote directory `video`. The worker may manage
only the documented current dated MP4/PNG names. It must not delete, rename or
overwrite unrelated remote paths.

Existing managed file with the expected size is already delivered. Size conflict
fails instead of destructive overwrite.

Broadening this boundary requires an explicit architecture decision, not a
configuration-only change.

## Experiments and promotion

Any Dzen delivery experiment must be isolated and documented before promotion to
production behavior. Record observed results, including failures, in
`DZEN_VIDEO_EXPERIMENTS.md`.

Do not promote incident-only reset/retest scripts or one-off local artifacts as
production assets.

All repository changes still follow the root repository workflow and safety
rules. A video-local task does not override root `AGENTS.md`.

## Published-video identity and non-security notifications (2026-10-26)

- If a publish click has been attempted and the exact saved draft ID exists,
  confirm success by a matching public `/video/watch/<ID>` URL extracted from the
  **same visible published-video Studio row**. A title match is not sufficient.
  Never reopen the old editor URL to prove disappearance: it may remain
  addressable after publication and produce an ambiguous `UNKNOWN`.
- If a published row lacks an exact public identity or contains a different ID,
  fail closed. No repeat upload, publish click or publication confirmation.
- An *informational* notification specifically reporting
  `Видео загружено за N сек` may have its exact preference text
  `Больше не показывать такие сообщения` clicked once, verifying the result.
  Never target a generic `checkbox` role or call `.check()` on an input: the
  current Dzen DOM can retarget those locators to unrelated controls. No
  human-challenge text scans are needed; act only on the exact preference text.
  If its normal click is intercepted, stop without force, alternate controls
  or repeated attempts. Unknown dialogs remain operator-owned.

## Boundaries for popup handling (2026-10-26 refactor)

- Keep `dzen-browser-runner.js` generic: it supervises child process,
  session and logs only. Do not add CAPTCHA/challenge names, selectors,
  timeouts, manual-wait loops or Windows focus restoration to it.
- Only `dzen-safe-notices.js` owns allowlisted informational popup selectors.
  `dzen-publish-direct.js` calls its dispatcher once per post-click observation
  tick (45 seconds total), even when the original editor page has closed.
- Unknown dialogs are user-managed: no automatic interaction or
  dedicated waiting in the automation. Missing publication confirmation
  must remain fail-closed, at most one upload and one publish click.

## Optional reels boundary

Keep reels independently checkpointed in `short-video-state.json`, never write the legacy job/registry/description or upload reels to FTP/ordinary VK. The separately approved VK Clips downstream is the only VK exception. No common browser concurrency: run under the existing full-worker lock, after the ordinary phases. Do not start until the long notebook UUID is pinned; generation itself must not require long-video readiness. The opt-in is false unless explicitly true. Reuse shared notebook primitives and safe informational notice helper without altering ordinary behavior. Exact short-format UI, own notebook UUID, portrait MP4, short-editor heading, exact draft/public identity and collection membership are mandatory; ambiguous remote actions are never retried automatically. Do not activate before operator-controlled Windows validation. ` (кратко)` must be excluded from legacy publication lookup; test the ordinary article/video and short together.

REELS must reuse canonical Dzen duplicate/radio, upload, readiness, post-click and collection helpers with explicit format parameters; do not introduce independent tab DOM/geometry selectors. Legacy calls retain their default video behavior. The optional draft-list route is derived from the existing pinned editor URL and must fail closed if the live URL/filter is not confirmed.

REELS draft recovery must use the shared pinned-editor route. Accept only the exact channel's observed dashboard/editor URLs, one pinned 24-character ID, and the expected default filename or final description; an explicit operator --resume-draft is required for UPLOAD_ARMED without ID. Never authorize a second MP4 upload. Persist DRAFT_CREATED before metadata readiness; retain the browser until an explicit reel MP4 transfer acknowledgement before metadata (bounded by the ordinary processingTimeoutMs); an empty pinned draft/file picker is operator-owned and never an automatic re-upload; wait for fields/auto-cover, reuse ordinary tag/comment/ready/publish-observation helpers, verify the exact published ID and membership. Ambiguous metadata or cover actions are read-only on retry.

Use the captured reel modal DOM (aria-modal, exact heading, labeled wrapper and visible Quill editor); never fall back to comment textareas. Scope tag and comment helpers to their actual fields, confirm publish-btn, distinguish custom cover picker from three auto covers. Dismiss only the identified early-publish tooltip, not arbitrary confirmation dialogs. Do not commit raw operator diagnostics.

For REELS with a missing direct public href, reuse the canonical Studio row copyPublicationUrl menu path on the unique same-day exact-description row; the copied /shorts/<ID> (observed reel route) or compatible /video/watch/<ID> must match the pinned draft. Accept shorts only in explicit reel mode; ordinary video/article URL validators remain unchanged. Verify that same row again before collection mutation and membership recheck. Multiple candidates, conflicting or missing identity, or a replaced row must fail closed. Never mark published by title alone or repeat upload/publish. Ordinary article/collection defaults stay unchanged.

REELS must persist its own progress, original error stack and terminal pass outcome in the canonical rotated worker/error logs. Archive dated old REELS jobs in separate monthly short-video-state archives using shared historyRetention; verify archive before removing active entries, never overwrite a conflicting record or delete MP4/screenshots. Do not introduce a hard scheduler timeout that aborts an in-progress upload; overlapping full-worker launches are excluded by the existing lock. Activation requires owner-controlled regression and a fresh automatic run.

## Optional VK Clips

Keep VK Clips under the existing full-worker lock after REELS, using only the verified same-day portrait MP4/SHA and exact REELS description. Separate vk-clips-state.json, independent opt-in default false. Use the validated pilot UI; never change cover, other toggles, other metadata, ordinary VK API or Dzen state; the owner-approved story toggle may be enabled once only when exact label and semantic OFF state are confirmed. Unknown state never authorizes a blind click. Clip COMPLETE does not establish a story; retain separate UNVERIFIED evidence. Before upload require the prior confirmed clip ID in the loaded community list and all returned IDs known to the previous confirmed baseline; unknown list or uncertain local intent stops all mutations. No parallel manual same-date upload; this preflight is not a full search of VK drafts. Persist UPLOAD_ARMED/METADATA_ARMED/PUBLISH_ARMED before actions; verify exact new clip ID in a fresh list; COMPLETE requires public viewer read-back. PUBLISHED_LIST_CONFIRMED prevents repeats even when viewer is not confirmed. Preserve state, .pending and archive. Use shared rotated logs and separate monthly confirmed history. Owner controls activation; see VK_CLIPS.md.

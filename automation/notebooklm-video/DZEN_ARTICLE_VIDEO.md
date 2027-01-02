# Dzen article-video stage

## Назначение

После того как нативное видео текущего выпуска уже опубликовано в Дзен и обе
same-day публикации подтверждённо добавлены в свои подборки, локальный Windows
downstream добавляет это видео в уже опубликованную статью того же дня.

Канонический runtime: `dzen-article-video.js`.

Scheduled ordering:

```text
NotebookLM/MP4/PNG/FTP
  -> native Dzen video publication
  -> Dzen collections
  -> Dzen article-video
```

Четвёртая фаза разрешена только при:

- `job.dzenAutomation.status=PUBLISHED`;
- `job.dzenCollections.status=COMPLETE`;
- отсутствии terminal `dzenArticleVideo=COMPLETE|SKIPPED_EXISTING`; `ERROR` допускается только для отдельного guarded recovery path, описанного ниже.

## Универсальный same-day flow

Дата не зашита в коде. Scheduled worker передаёт `--date=YYYY-MM-DD` выбранного
job; ручной запуск без `--date` использует текущую дату в configured timezone.

Для выбранной даты runtime:

1. Studio -> `Публикации` -> `Статьи` и находит exact заголовок
   `ИИ-Сводка на <дата>`.
2. Находит единственную строку по exact заголовку сводки или заголовку обычного видео с разделителем ` | ` и отдельной видимой дате публикации; вложенные title/container не считаются отдельными строками, настоящий дубль блокирует переход. Получает public article URL из same-day Studio row: сначала DOM/href/attributes, затем page-side capture операции `Скопировать ссылку`, и только затем Windows clipboard fallback.
3. Studio -> `Видео` и находит exact заголовок
   `ИИ-Сводка на <дата> | Подпишись, чтоб получать свежее!`.
4. Тем же fail-closed способом получает public video URL.
5. Синхронизирует article URL в `downloads/_ИИ-Сводка.txt` только когда в блоке
   `Этот выпуск:` второй bullet всё ещё является exact placeholder
   `- https://` (или configured `descriptionSecondUrlPlaceholder`).
6. Открывает статью в редакторе.
7. Перед exact anchor H2 `Мировые лидеры ИИ` создаёт обычную строку
   `Видеосводка`.
8. На следующей строке вставляет video URL реальным `Ctrl+V`, сохраняя и затем
   восстанавливая исходный Windows clipboard.
9. Ждёт реальный Dzen video preview/embed и исчезновение plain URL.
10. Выделяет exact `Видеосводка`, находит H2 в floating toolbar по semantic/UI
    сигналам, делает один physical click и проверяет применённый heading.
11. Ждёт одновременно `Сохранено ...` + `Есть неопубликованные правки` и
    минимум 8 секунд стабильности без `Идёт сохранение`.
12. Сохраняет `phase=PUBLISH_ARMED` до первого click `Опубликовать`.
13. Ждёт modal `Публикация`, выбирает единственный native `BUTTON`
    `Сохранить изменения`, сохраняет `phase=CONFIRMATION_ARMED` до final click
    и нажимает его ровно один раз.
14. Navigation после final Save Changes считается ожидаемым success-path, а не
    ошибкой Playwright.
15. Публично проверяет строгий порядок:
    H2 `Видеосводка` -> Dzen video preview -> H2 `Мировые лидеры ИИ`.
16. Только после этого сохраняет `status=COMPLETE; phase=VERIFIED`.

## Защита ручной ссылки в _ИИ-Сводка.txt

Это часть существующего project contract, а не новая эвристика.

Если exact placeholder второй ссылки отсутствует, файл **не изменяется**. Это
означает, что оператор мог уже вручную заполнить ссылку. Runtime не пытается
«исправить», нормализовать или заменить такую строку.

Когда placeholder присутствует, первая ссылка блока `Этот выпуск:` дополнительно
обязана совпасть с `job.publicationUrl`. Несовпадение блокирует этап до любого
редактирования статьи.

## State и at-most-once

`job.dzenArticleVideo.status`:

- `PENDING`
- `COMPLETE`
- `SKIPPED_EXISTING`
- `ERROR`

Основные phases:

- `PENDING`
- `LINKS_RESOLVED`
- `EDITING`
- `PUBLISH_ARMED`
- `CONFIRMATION_ARMED`
- `CLICKED_UNVERIFIED`
- `VERIFIED`
- `EXISTING_DETECTED`
- `ERROR`

`PUBLISH_ARMED`, `CONFIRMATION_ARMED` и `CLICKED_UNVERIFIED` являются
verification-only. После неопределённого результата автоматизация не возвращается
в editor и не делает второй publish/final-save click.

Если exact H2 `Видеосводка` уже существует до изменений, runtime ничего не
меняет и фиксирует `SKIPPED_EXISTING`.

`ERROR` terminal и не разрешает обычный automatic retry. Есть **три** узких production one-shot recovery-класса и отдельный migration recovery для старых clipboard-related ERROR: (1) `--recover-pre-edit-link-error` только для pre-edit link-resolution ERROR без resolved URLs/editor/publish markers; (2) `--recover-pre-editor-menu-click-error` только для подтверждённого `locator.click` timeout на exact «Редактировать»/«Отредактировать» при нестабильности элемента или точной старой ошибки отсутствия пункта «Отредактировать», `failedFromPhase=LINKS_RESOLVED`, с корректными article/video URL и без editor/embed/publish markers. Новая ошибка отсутствия обеих команд или неоднозначность не разрешают recovery; (3) `--recover-prepublish-clipboard-error` только для clipboard-related ERROR с resolved URLs и без publish/terminal markers; (4) `--recover-browser-paste-migration` для legacy pre-publish clipboard ERROR. Все recovery-классы допускаются не более одного раза каждый и только при сохранении fail-closed-инвариантов; full-worker выбирает только текущий день. Перед новой mutation всегда выполняется live editor inspection: CLEAN допускает обычную вставку, RESUMABLE_PART продолжает только с H2 formatting без второго embed, неоднозначное состояние блокируется. Для единственной видимой exact команды «Редактировать» или «Отредактировать» при динамической перерисовке меню разрешён **один** физический fallback после проверки unique exact text и elementFromPoint, но только если не наблюдалось открытия редактора или навигации. Publish/final-save clicks никогда не повторяются при неопределённости; legacy clipboard recovery-history не расходует отдельный migration recovery.

Production video-paste путь не использует Windows desktop clipboard: после создания пустого блока внутри DraftJS runtime dispatch'ит browser-side `paste` event с `DataTransfer(text/plain=<videoUrl>)`. Publish по-прежнему запрещён, пока существующий preview oracle не подтвердит реальный Dzen video embed и исчезновение plain URL. Windows clipboard остаётся только последним fallback при получении public URL из Studio. Для старого clipboard-related `ERROR` разрешён отдельный one-shot `--recover-browser-paste-migration`; он не расходуется старой recovery-history и всегда сначала инспектирует live draft.

## Live acceptance 2026-09-25: locked Windows session

Browser-side paste подтверждён реальным scheduled run при заблокированной Windows-сессии.

Наблюдаемый production flow:

- `full-worker.js` разрешил один migration recovery для старого pre-publish clipboard ERROR;
- article/video URL были получены напрямую из same-day Studio rows без Windows clipboard;
- editor открыл exact anchor `Мировые лидеры ИИ` и создал plain `Видеосводка`;
- browser page dispatch выполнил `ClipboardEvent("paste")` с `DataTransfer(text/plain=<videoUrl>)`; наблюдалось `isTrusted=false`, `defaultPrevented=true`, exact payload совпал;
- Windows clipboard для video paste не использовался;
- Dzen создал реальный `typeYandexZenVideo` embed, подтверждённый existing preview oracle;
- H2 был применён через floating toolbar и подтверждён oracle;
- autosave оставался stable 8 секунд;
- `Опубликовать` и native `BUTTON Сохранить изменения` были нажаты ровно по одному разу;
- public verification подтвердила порядок H2 `Видеосводка` -> video preview -> H2 `Мировые лидеры ИИ`;
- итоговый state: `COMPLETE/VERIFIED`, весь `full-worker` завершился SUCCESS.

**Результат:** browser-side paste принят как штатный production-механизм вставки Dzen video. Блокировка Windows больше не должна ломать video insertion из-за недоступного desktop clipboard. Publish по-прежнему fail-closed до реального Dzen preview и сохраняет прежние at-most-once/verification-only гарантии.
## Live acceptance 2026-09-20

Финальный clean retest на реальной статье прошёл полный путь за один запуск:

- article/video URL resolved;
- video preview подтверждён;
- H2 применён;
- autosave прошёл `Идёт сохранение` и затем оставался stable 8 секунд;
- `Опубликовать` и final `Сохранить изменения` были нажаты ровно по одному разу;
- ожидаемая navigation после final click была корректно пережита;
- public verification подтвердила требуемый порядок;
- state завершился `COMPLETE/VERIFIED`.

Incident-only reset/retest entrypoints, использованные при разработке, не входят в production source. Guarded `--recover-pre-edit-link-error` является production recovery-механизмом и используется `full-worker.js` только один раз при доказанно безопасном pre-edit link-resolution ERROR.

## Ручные entrypoints

Dry-run без mutations:

```bat
run-dzen-article-video-dry-run.cmd --date=YYYY-MM-DD
```

Apply:

```bat
run-dzen-article-video-apply.cmd --date=YYYY-MM-DD
```

Normal Task Scheduler запускает только `run-worker.cmd`; отдельная scheduled
задача для article-video не нужна.

### 2027-01-01: нормализация даты Studio и безопасное восстановление

Studio показывает `01 янв`, тогда как календарный формат задания — `1 янв`. Сравниваем только отдельную валидную ячейку даты после снятия ведущего нуля и конечной точки; exact title, фильтр, геометрия, уникальность и pinned URL остаются обязательными. Оба read-only resolver и article-video используют один исправленный поиск. Отсутствие строки статьи для однозначного дня на фазе PENDING, без resolved URLs/editor/embed/publish markers, допускает существующий однократный pre-edit link-resolution recovery с сохранением истории и точным совпадением даты задания; повтор запрещён. Не расширять допуск на неоднозначные строки, EDITING или публикацию. Новогодний журнал подтвердил ошибку до открытия редактора, на момент подготовки исправления фактическое восстановление после merge ещё не было выполнено.


### 2027-01-02: свежий scheduled выпуск после PR #279/#282

Проверено без incident recovery: дата Studio `02 янв`, exact same-day article/video URLs напрямую из строк, повторная сверка pinned article URL, открытие редактора, browser-side paste, реальный embed, H2, стабильный autosave, однократные publish и final-save. Публичный порядок H2 → video preview → H2 подтверждён в 06:16:53 MSK; `COMPLETE/VERIFIED`, lastError=null. Независимый read-only resolver подтвердил ту же статью перед VK; VK COMPLETE в 06:18:02. Последующие scheduled проходы не открывали редактор и не повторяли публикацию. Это положительная эксплуатационная проверка обоих исправлений на новом выпуске, а не разрешение на восстановление старых дат.

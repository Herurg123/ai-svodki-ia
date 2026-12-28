# Закрытие аварийного восстановления 27 декабря 2026

Статус: завершённый штатный no-publish (editorial_stop), выпуск не создан. Все разовые разрешения исчерпаны. Не повторять старые dispatch; этот документ является историей, а не инструкцией для запуска.

## Проверяемая история

| Этап | Actions run | Evidence |
|---|---|---|
| Исходный production | [52041968923](https://github.com/Herurg123/ai-svodki-ia/actions/runs/52041968923) | artifact 17949152638; 78 файлов; manifest SHA-256 `43911cdc8af5f2c0cfeb8617fce7b9ecfff002e2233f31c93b899336d871397e` |
| Первое ограниченное продолжение | [52078421131](https://github.com/Herurg123/ai-svodki-ia/actions/runs/52078421131) | artifact 17963112457; 94 файла; manifest SHA-256 `1b6459290fe195a208562dacf5ec1c0c92468ea71c410677a32f7dd20d9040f0`; reservation 17963616810 |
| Проверка второго продолжения | [CI 52086124222](https://github.com/Herurg123/ai-svodki-ia/actions/runs/52086124222) | 1075 unit tests; baseline, positive, zero, blocked, unknown, overrun; реальных API-вызовов 0 |
| Последнее продолжение | [52105109669](https://github.com/Herurg123/ai-svodki-ia/actions/runs/52105109669) | artifact 17974622075; ZIP digest `sha256:7b491e83a98f24439e45ede2b28587f3cb09def39af7474d611f871c70b5a81b`; reservation 17974765588 |

[PR 272](https://github.com/Herurg123/ai-svodki-ia/pull/272), [PR 273](https://github.com/Herurg123/ai-svodki-ia/pull/273). История Git не переписывается. Actions artifacts сохраняются по обычному retention (последний ZIP до 10 января 2027); ссылки на них не являются вечным хранилищем. Исходные ZIP не добавлены в tracked files.

## Результат

Исторические семь попыток и пять подтверждённых поисков сохранены; два SDK-исхода остались неопределёнными. Первое продолжение добавило один подтверждённый поиск, кандидат не прошёл Source Freshness (HTTP 403 и не подтверждён event-origin); пустой редакторский ответ сохранён. Второе продолжение выполнило ровно один последний recall sentinel; семь подтверждённых Coverage поисков, девять логических попыток, ноль допущенных кандидатов. Редактор, обложка, commit и FTP не выполнялись на последнем продолжении. Учтённая расчётная стоимость за 27 декабря $6.8879, учёт partial, не счёт провайдера.

На следующий день независимый штатный production [52206824133](https://github.com/Herurg123/ai-svodki-ia/actions/runs/52206824133) также завершился нулевым пулом; повторные [52212464681](https://github.com/Herurg123/ai-svodki-ia/actions/runs/52212464681) и [52214306408](https://github.com/Herurg123/ai-svodki-ia/actions/runs/52214306408) переиспользовали штатный no-publish без нового платного поиска. Это не доказывает деградацию поиска.

## Граница уборки

Удаляются специальные Dec27 ingress, scopes, transport hooks, одноразовые replays и зависимость CI от Actions ZIP. Обычные workflow, search/transport/repair paths восстановлены побайтно относительно pre-incident commit `18d0bf526389094df3bad2e583bee90fb2039d67`. Исключение: сохраняется универсальная защита P0 для доказанного editorial_stop без pending journal и release files; publication_safe остаётся неизменным. Добавлен постоянный offline regression. Контент, архив и FTP не изменяются. Не меняются критерии отбора, модели, поисковые бюджеты или календарь публикаций.

## Изоляция исторической регрессии

[PR 274](https://github.com/Herurg123/ai-svodki-ia/pull/274) был влит параллельно с подготовкой уборки. Он менял только временный replay и три документа: проверенный sealed archive (160 строк, canonical SHA-256 `3b9d2ea18fd59256dcc8e5ef38085589f5e9c0b167e18f2cd439e3590c47696c`) восстанавливался во временном worktree вместо bootstrap из текущего RSS; изменённая строка должна была блокировать штатный prepare до reservation/transport. При снятии временного теста сохраняем этот результат в истории; production seal и ежедневный bootstrap не затронуты. Само исправление теста остаётся доступным в истории PR 274.

# Закрытие инцидентов 14 и 17 декабря 2026

Оба выпуска опубликованы; временные специальные входы больше не являются доступным production-сценарием. Эта запись историческая, не инструкция к повторному запуску.

## 14 декабря
- Оригинальный run [49195996754](https://github.com/Herurg123/ai-svodki-ia/actions/runs/49195996754), полный artifact 16710269579 был использован для проверок PR [263](https://github.com/Herurg123/ai-svodki-ia/pull/263), но на момент закрытия GET возвращает 404. Не считать checkpoint эквивалентом исчезнувшего полного архива.
- Доступный research checkpoint 16710063119 SHA-256 `3d9b35644270eceaa0850a863c603e894c14136b9c1d2b58e121909c78fb791f`.
- Публикация [49225161255](https://github.com/Herurg123/ai-svodki-ia/actions/runs/49225161255), artifact 16722871114 SHA-256 `9735221de208d15a801366d6e2a09c7649a01156f65dec465888574d3ee4cd50`. Reservation 16722089497, FTP proof 16723227345.
- Оригинальный [replay CI 49213875846](https://github.com/Herurg123/ai-svodki-ia/actions/runs/49213875846), [Gate 49214121473](https://github.com/Herurg123/ai-svodki-ia/actions/runs/49214121473). Код и тесты доступны в merge commit `20d954c4cb00c883fc26c49111e4eda34d383fd1`. Reviewed manifest сохранён байт-в-байт в соседнем файле `2026-12-14-reviewed-admissions.json` (Git blob b411a425a109214fbf7aea2c89a9d983fd247e84).
- Один опубликованный сюжет; повторного исследования не выполнялось.

## 17 декабря
- Исходный run [49956226974](https://github.com/Herurg123/ai-svodki-ia/actions/runs/49956226974), artifact 17073026568 SHA-256 `6e73edbe8def05941738353199d6ab4ef1fb731062f2a0b85e9128a65a428594`. 5/6 направлений Coverage завершены, два max_output_tokens при 3500.
- PR [264](https://github.com/Herurg123/ai-svodki-ia/pull/264), replay CI [49980736931](https://github.com/Herurg123/ai-svodki-ia/actions/runs/49980736931), merge `95f462236ab80323b92f0754d56c0b9caecf7b69`. Один дополнительный поиск разрешён владельцем и выполнен в run [49991331954](https://github.com/Herurg123/ai-svodki-ia/actions/runs/49991331954). Его raw completed response (2861 output tokens из 12000; search + navigation, provider meter 1) ошибочно отклонён локальной проверкой количества tool items. Artifact 17086188557 SHA-256 `c959d2b3238784b79887fc066c8dd26c3cf88947296dca51f82d03b93e7c7ecb`; reservation 17086288272.
- PR [265](https://github.com/Herurg123/ai-svodki-ia/pull/265), exact-bundle replay CI [49993639334](https://github.com/Herurg123/ai-svodki-ia/actions/runs/49993639334), Gate [49993816637](https://github.com/Herurg123/ai-svodki-ia/actions/runs/49993816637), merge `7d83bbb4296471073117746dbdea628dac3151c6`. Точный сохранённый восьмой ответ пропущен через штатный reducer без нового поиска; редактор/HTTP в offline CI синтетические.
- Фактическая публикация [49994823137](https://github.com/Herurg123/ai-svodki-ia/actions/runs/49994823137), main release `f0a20705a21155ae653665e8a91714ec6218df6e`. Artifact 17089111719 SHA-256 `d466be6fb8404b1cd097df3d568325070ee7dfe91c187857414b5f88f5db0dbc`, replay reservation 17088760992, FTP proof 17088664614. Суммарно 8 поисков Coverage, без девятого; одна дополнительная редакторская обработка и одна обложка при финальном запуске. AP candidate excluded: Source Freshness Proof фиксирует HTTP 403. Опубликован один сюжет NVIDIA.
- Исторические replay-скрипты и incident fixtures доступны в перечисленных коммитах, но не исполняются в обычном production. Постоянные регрессии адаптивного retry, no extra search, raw replay и protected slot остаются в текущем дереве.

Архивы GitHub Actions имеют ограниченный срок хранения. На дату закрытия доступные перечисленные пять ZIP скачаны без изменения и проверены на целостность ZIP, SHA-256 сохранены выше; они предоставлены владельцу отдельно от репозитория. Срок хранения оригинальных GitHub artifacts не изменялся, отсутствующий 14 декабря не реконструировался.

## Оставшиеся контракты

Обычный лимит Coverage 7, initial cap 8000, повтор после подтверждённого max_output_tokens 12000; protected optional slot 8000, no SDK retry. Hybrid 8000 вместо 3500 без изменения маршрутизации, Primary 6000, Agency 5000 не менялись. Стоимость и расширение raw tool result archival — отдельные задачи. Никаких платных вызовов для этой очистки.

"use strict";

// Read-only recognition of source surfaces plus one click on a named source
// control. Never use the research/search field for direct URL import.
const WEBSITE_SOURCE_LABEL = /^(?:Сайты|Веб[\s-]?сайты|Веб[\s-]?сайт|Ссылки|Ссылка(?: на (?:сайт|веб[\s-]?страницу))?|Веб[\s-]?страниц(?:а|ы)|Website(?:s)?|Web\s*links?|Links?|URL(?:s)?)$/i;
const SOURCE_OPEN_LABEL = /^(?:(?:add_2|add|\+)\s*)?(?:Источники|Добавить источник(?:и)?|Add sources?|Add a source|Sources)$/i;
const WEBSITE_URL_DIALOG_TITLE = /(?:Ссылки на видео YouTube и сайты|Links to YouTube videos and websites)/i;

function urlInputLocators(page) {
  return [
    // Screenshot-verified November 2026 Gemini Notebook: a large multiline
    // textarea inside the exact "Ссылки на видео YouTube и сайты" dialog.
    // Scope matters: the page also exposes an unrelated internet research box.
    page.getByRole("dialog").filter({ hasText: WEBSITE_URL_DIALOG_TITLE }).locator("textarea:visible"),
    page.locator('mat-dialog-container:visible').filter({ hasText: WEBSITE_URL_DIALOG_TITLE }).locator("textarea:visible"),
    page.locator('.cdk-overlay-pane:visible').filter({ hasText: WEBSITE_URL_DIALOG_TITLE }).locator("textarea:visible"),
    page.locator('[role="dialog"]:visible').filter({ hasText: WEBSITE_URL_DIALOG_TITLE }).locator("textarea:visible"),
    page.locator('[formcontrolname="newUrl"]:visible'),
    page.locator('input[type="url"]:visible'),
    page.getByRole("textbox", { name: /(?:url|ссылк|адрес|web\s*link)/i }),
    page.locator('input[placeholder*="URL" i]:visible, textarea[placeholder*="URL" i]:visible, input[aria-label*="URL" i]:visible, textarea[aria-label*="URL" i]:visible, input[placeholder*="ссылк" i]:visible, textarea[placeholder*="ссылк" i]:visible'),
  ];
}

// Since December 2026 Studio also has a "Сайты" generator button.
// A matching label on the notebook page is NOT a source-import option.
// Only search inside visible source chooser dialogs, never in Studio/chat.
const SOURCE_CHOOSER_MARKER = /(?:Загрузить файлы|Upload files|Скопированный текст|Copied text|Paste text|Добавить источники|Add sources|Создавайте аудиопересказы и видеообзоры|Create audio and video overviews)/i;

function websiteOptionLocators(page) {
  const scopes = [
    page.getByRole("dialog"),
    page.locator("mat-dialog-container:visible"),
    page.locator(".cdk-overlay-pane:visible"),
    page.locator('[role="dialog"]:visible'),
  ].map((scope) => scope.filter({ hasText: SOURCE_CHOOSER_MARKER }));
  return scopes.flatMap((scope) => [
    scope.getByRole("button", { name: WEBSITE_SOURCE_LABEL }),
    scope.locator("button:visible").filter({ hasText: WEBSITE_SOURCE_LABEL }),
    scope.locator('[role="button"]:visible').filter({ hasText: WEBSITE_SOURCE_LABEL }),
    scope.getByText(WEBSITE_SOURCE_LABEL),
  ]);
}

function sourceOpenLocators(page) {
  return [
    page.getByRole("button", { name: SOURCE_OPEN_LABEL }),
    page.locator("button:visible").filter({ hasText: SOURCE_OPEN_LABEL }),
    page.locator('[role="button"]:visible').filter({ hasText: SOURCE_OPEN_LABEL }),
    page.getByRole("button", { name: /^Add a source$/i }),
    page.getByText(/^(?:(?:add_2|add|\+)\s*)?(?:Добавить источник(?:и)?|Add sources?|Add a source)$/i),
  ];
}

async function firstActionable(locators) {
  for (const locator of locators) {
    const count = await locator.count().catch(() => 0);
    for (let i = 0; i < count; i += 1) {
      const candidate = locator.nth(i);
      if ((await candidate.isVisible().catch(() => false)) &&
          (await candidate.isEnabled().catch(() => false)) &&
          (await candidate.getAttribute("aria-disabled").catch(() => null)) !== "true") {
        return candidate;
      }
    }
  }
  return null;
}

async function findSourceSurface(page, waitMs) {
  const deadline = Date.now() + waitMs;
  do {
    const input = await firstActionable(urlInputLocators(page));
    if (input) return { kind: "url-input", control: input };
    const option = await firstActionable(websiteOptionLocators(page));
    if (option) return { kind: "website-option", control: option };
    if (Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
  } while (Date.now() < deadline);
  return null;
}

async function openWebsiteSourceInput(page, timeout, { log = () => {}, describeVisibleButtons = async () => [] } = {}) {
  // Some older NotebookLM versions open the source chooser automatically.
  let surface = await findSourceSurface(page, 750);
  if (!surface) {
    // UUID can arrive before the source controls have rendered/hydrated.
    // Poll read-only for a recognized surface OR a named opener before clicking.
    const openerDeadline = Date.now() + Math.min(timeout, 15000);
    let triggered = false;
    do {
      surface = await findSourceSurface(page, 0);
      if (surface) break;
      const candidate = await firstActionable(sourceOpenLocators(page));
      if (candidate) {
        // One opener click only: a second click could close a slow dialog.
        try {
          await candidate.click({ timeout: Math.min(timeout, 5000) });
        } catch (error) {
          log(`Открытие панели источников не удалось: ${error.message}`);
        }
        triggered = true;
        log('Выполнена попытка открытия источников; ожидаю подтверждённый диалог импорта.');
        surface = await findSourceSurface(page, Math.min(timeout, 15000));
        break;
      }
      if (Date.now() < openerDeadline) await new Promise((r) => setTimeout(r, 200));
    } while (Date.now() < openerDeadline);
    if (!surface) {
      const buttons = await describeVisibleButtons(page);
      throw new Error(
        `Панель источников ${triggered ? "открыта, но нет выбора веб-сайта или URL" : "не открылась"}. ` +
        `Доступные кнопки: ${JSON.stringify(buttons)}`
      );
    }
  }

  if (surface.kind === "website-option") {
    await surface.control.click({ timeout: Math.min(timeout, 5000) });
    log('Выбран источник типа «Сайты/Ссылки/Website».');
    // Only URL input is accepted; never enter the target URL into web search.
    const deadline = Date.now() + Math.min(timeout, 12000);
    while (Date.now() < deadline) {
      const input = await firstActionable(urlInputLocators(page));
      if (input) return input;
      await new Promise((r) => setTimeout(r, 200));
    }
    const buttons = await describeVisibleButtons(page);
    throw new Error(`После выбора «Сайты/Ссылки» не появилось поле URL. Кнопки: ${JSON.stringify(buttons)}`);
  }
  log("Поле URL источника открыто напрямую; отдельная кнопка «Сайты» не требуется.");
  return surface.control;
}

module.exports = {
  WEBSITE_SOURCE_LABEL,
  SOURCE_OPEN_LABEL,
  WEBSITE_URL_DIALOG_TITLE,
  urlInputLocators,
  websiteOptionLocators,
  sourceOpenLocators,
  firstActionable,
  findSourceSurface,
  openWebsiteSourceInput,
};

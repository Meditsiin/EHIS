import { administrationGroupsFor } from '../ehr/navigation.js';
// Reveal only the chart section/menu containing the requested control, using its normal UI opener.
export async function revealChartControl(control, onReveal = () => {}) {
  if (await control.isVisible()) return;
  await control.waitFor({ state: 'attached' });
  const sections = await control.locator('xpath=ancestor::details[contains(concat(" ",normalize-space(@class)," ")," chart-disclosure ") or contains(concat(" ",normalize-space(@class)," ")," specialty-shared-tools ")][not(@open)]').all();
  for (const section of sections) { await section.locator(':scope > summary').click(); onReveal(); }
  if (await control.isVisible()) return;
  const menu = control.locator('xpath=ancestor::*[@popover][1]');
  if (await menu.count() && !await menu.evaluate(element => element.matches(':popover-open'))) {
    await menu.locator('xpath=..').locator(':scope > button').click(); onReveal();
  }
}

export async function clickChartControl(control, options) {
  await revealChartControl(control);
  return control.click(options);
}

export const schedulingTimeValues = (page, id) => page.locator(`[data-scheduling-time-id="${id}"] [data-scheduling-choice]`).evaluateAll(buttons => buttons.filter(button => !button.disabled && button.dataset.schedulingChoice).map(button => button.dataset.schedulingChoice));

export const selectSchedulingTime = (page, id, value) => page.locator(`[data-scheduling-time-id="${id}"] [data-scheduling-choice="${value}"]`).click();

export async function selectStaff(page, id, userId) {
  await page.locator(`#${id}-search`).fill(userId);
  await page.locator(`[data-staff-picker="${id}"] [data-staff-choice="${userId}"]`).click();
}

// A multiple-choice popup stays open after a selection so the user can add more.
export async function selectOnlyChoice(page, id, value, onAction = () => {}) {
  const picker = page.locator(`[data-search-select="${id}"]`);
  const remove = picker.locator('[data-choice-remove]');
  for (let count = await remove.count(); count; count--) { await remove.first().click(); onAction(); }
  const input = page.locator('#' + id + '-search');
  await input.fill(value); onAction();
  await picker.locator(`[data-choice-value="${value}"]`).click(); onAction();
  await input.press('Escape'); onAction();
}

// Patients outside the current unit only appear after an explicit search.
export async function findPatient(page, id, onAction = () => {}) {
  await clickChartControl(page.locator('[data-patient-scope="all"]')); onAction();
  await page.locator('#patient-status').selectOption('all'); onAction();
  await page.locator('#patient-search').fill(id); onAction();
  await page.locator(`[data-patient="${id}"]`).first().click(); onAction();
  await page.locator('#access-form, .care-nav').first().waitFor();
}

// Administration views sit under grouped tabs: open the tab (named by its first view), then the view if the tab has a switch.
export async function openAdminView(page, view) {
  const group = administrationGroupsFor({ admin: true }).find(views => views.some(([id]) => id === view))?.[0][0] || view;
  const tab = page.locator(`[data-admin-group="${group}"]`), choice = page.locator(`[data-admin-view="${view}"]`);
  if (await tab.count()) await tab.click();
  if (group !== view && await choice.count()) await choice.click();
}

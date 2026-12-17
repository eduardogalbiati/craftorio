// A project's page (fronts/build/views/projects), for the steps of every front that read what its Settings
// tab holds (the Workflows block, the default workflow, the triggers card, the Ways of working button). The
// page opens on Summary since the project screen's tabs; data-testid="project-page" is the page (the hidden
// copies of earlier screens filtered out) and data-testid="project-tab-settings" its Settings tab. Opening the
// tab is idempotent (it stays selected), so a check that reads the Settings tab may call it first.
// #267: revealInProjectSettings opens the section of the project settings that holds a setting.
const { expect } = require('@playwright/test');

/** The visible project page. */
const projectPage = (page) => page.getByTestId('project-page').filter({ visible: true }).first();

/** Waits for the project page and selects its Settings tab. → the project page locator */
async function openProjectSettings(page, timeout = 30000) {
  const shown = projectPage(page);
  await expect(shown).toBeVisible({ timeout });
  await shown.getByTestId('project-tab-settings').click();
  return shown;
}

/** #608: the Settings tab opens on How it works; what the Workflows section holds is read there. → the project page locator */
async function openProjectWorkflows(page, timeout = 30000) {
  const shown = await openProjectSettings(page, timeout);
  await shown.getByTestId('project-settings-nav-workflows').click();
  return shown;
}

/** The visible project settings (data-testid="project-settings", fronts/analyser/views/project/project-settings.js). */
const projectSettings = (page) => page.getByTestId('project-settings').filter({ visible: true }).first();

/**
 * #267: the project settings are a page of sections (How it works, Workflows, Workflow parameters, Documents, General, Advanced),
 * one shown at a time, each opened from its item (data-testid="project-settings-nav-<id>", a list on the left
 * or pills on top). A step that reads or changes one setting (a checkbox, the check commands) finds the section
 * holding it: the open one, else each section in turn. → the target, visible
 */
async function revealInProjectSettings(page, target, timeout = 30000) {
  await expect(projectSettings(page)).toBeVisible({ timeout });
  const shown = () => target.first().waitFor({ state: 'visible', timeout: 1500 }).then(() => true, () => false);
  if (await shown()) return target;
  const items = projectSettings(page).getByTestId(/^project-settings-nav-/);
  await expect(items.first(), 'the project settings list their sections').toBeVisible({ timeout });
  const count = await items.count();
  for (let i = 0; i < count; i++) {
    await items.nth(i).click();
    if (await shown()) return target;
  }
  await expect(target.first(), 'the setting is in no section of the project settings').toBeVisible({ timeout: 1000 });
  return target;
}

module.exports = { openProjectSettings, openProjectWorkflows, projectPage, projectSettings, revealInProjectSettings };

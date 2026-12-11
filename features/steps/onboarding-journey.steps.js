// Steps of the #644 scenarios in fronts/build/features/project-wizard/*/onboarding-*.feature (onboarding step 7 of
// docs/work/first-project-onboarding/plan.md): the first start's journey from the empty Home to a ready
// project, and the no-access path. The wizard's own steps are onboarding.steps.js's; the new workspace and
// the Setup's Skip are setup.steps.js's; "the project page of {string} is open" is fronts/build's projects.steps.js.
//
// What the screens expose (the renderer's contract for these steps):
// - data-testid="home-empty": Home of a workspace with no project and no run (packages/ui-kit/views/dashboard/
//   dashboard.js), with data-testid="home-empty-create-project", a button named "Create a project", which
//   opens the new-project wizard (#644; before, the old New project dialog);
// - data-testid="wizard-error" data-error="no-access" holds data-testid="wizard-edit-repo", a button
//   ("Edit the URL"): the repository's fields open again (not readonly) for a new import.

const { expect } = require('@playwright/test');
const { When, Then } = require('./fixtures');

const LOAD_TIMEOUT = 30000;
// the access check (git ls-remote, up to 30 s in the engine)
const IMPORT_TIMEOUT = 45000;

const homeEmpty = (page) => page.getByTestId('home-empty');

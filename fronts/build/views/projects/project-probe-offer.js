/* global api, errMsg, esc, state, t */
// @ts-check
// #627 The probe's offer: right after "Activate project" (project-import.js), over the project's page, the Oracle asks
// to try the whole way (probe-offer, the shared Dialog): what the probe does, the test pull request as a choice
// (probe-offer-pr, only with a remote repository), the last probe's time and cost (probe-offer-limits), Run now
// (probe-offer-run) and Leave it for later (probe-offer-later; Escape does the same). The words, the choice and the start are
// packages/ui-kit/probe-start.js's, shared with the Probe screen, which keeps offering it afterwards.
// Run now starts one run: the dialog closes, then the launch leads the eye to the live runs (RunQueue.launch). A start
// refused, or answered with a question, stays in the dialog with its reason (probe-offer-error) and nothing moves.
// Opened through the action `offerProbe` (project id). Its look: project-probe-offer.css.

(function () {
  const ID = 'probe-offer';

  const markup = (/** @type {any} */ project) => `<div class="probe-offer">
      <span class="probe-offer-face" aria-hidden="true">${window.Robots.svg('oracle', 'done', { visor: true })}</span>
      <div class="probe-offer-card balloon-tail up">
        ${window.ProbeStart.pitchHtml(`<h2 id="probe-offer-title" class="probe-offer-title">${esc(t('probe_start.offer_title'))}</h2>`)}
        ${window.ProbeStart.choiceHtml(project, { testid: 'probe-offer-pr' })}
        <p class="probe-offer-limits" data-testid="probe-offer-limits">${esc(window.ProbeStart.limitsText(null))}</p>
        <p class="error" role="alert" data-testid="probe-offer-error" hidden></p>
        <button type="button" class="btn primary probe-offer-run" data-testid="probe-offer-run">${esc(t('probe_start.run_now'))}</button>
        <button type="button" class="link-btn probe-offer-later" data-testid="probe-offer-later" data-dialog-cancel>${esc(t('probe_start.later'))}</button>
      </div>
    </div>`;

  /** The project's record, read again when the page does not hold it yet. @param {string} id */
  async function projectOf(id) {
    const find = (/** @type {any[]} */ list) => list.find((p) => p.id === id);
    return find(state.projects) || find(await api.listProjects().catch(() => []));
  }

  /** @param {string} projectId */
  async function offer(projectId) {
    const project = await projectOf(projectId);
    // the person went elsewhere meanwhile: the Probe screen offers it
    if (!project || state.view !== 'project' || document.getElementById(ID)) return;
    const el = document.createElement('div');
    el.id = ID;
    el.className = 'modal hidden';
    el.dataset.testid = ID;
    for (const [name, value] of Object.entries({ role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'probe-offer-title' })) el.setAttribute(name, value);
    el.innerHTML = markup(project);
    document.body.append(el);
    const part = (/** @type {string} */ name) => /** @type {HTMLInputElement} */ (el.querySelector(`[data-testid="probe-offer-${name}"]`));
    const button = part('run');
    let busy = false;

    const close = (/** @type {{ restore?: boolean }} */ options = {}) => { window.Dialog.close(el, options); el.remove(); };

    async function run() {
      if (busy) return;
      busy = true;
      button.setAttribute('aria-disabled', 'true');
      part('error').hidden = true;
      try {
        const runId = await window.ProbeStart.start({ project, openPr: !!part('pr')?.checked });
        const from = button.getBoundingClientRect(); // before the dialog closes
        close({ restore: false });
        window.RunQueue.launch(runId, from);
      } catch (e) {
        part('error').textContent = errMsg(e);
        part('error').hidden = false;
        button.removeAttribute('aria-disabled');
        busy = false;
      }
    }

    button.onclick = run;
    part('later').onclick = () => { if (!busy) close(); };
    // the import that opened it is gone: the focus goes back to the menu's button, on screen with the menu open or folded
    window.Dialog.open(el, { opener: document.querySelector('[data-testid="area-menu-toggle"]'), initialFocus: button });
    const said = await api.probeReport({ projectId }).catch(() => null);
    part('limits').textContent = window.ProbeStart.limitsText(said?.limits);
  }

  window.Actions.register('offerProbe', offer);
})();

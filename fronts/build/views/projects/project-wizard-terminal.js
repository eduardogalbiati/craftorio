/* global api, esc, t, timeOf */
// #140: the wizard's step 3 analysis terminal, split out of project-wizard.js (its size cap).
// window.ProjectWizardTerminal({ cur, jobOf, jobs, renderSoon }) gives the wizard, over its own state (`cur()`: the onboarding with
// its logPath, cur().terminalOpen and cur().terminalText):
// - html(): under the phase rows, wizard-analysis-terminal-toggle ("Hide terminal" / "View terminal", aria-expanded)
//   and wizard-analysis-terminal: a read-only role="log" (data-log-path, one line per log entry, no field to type in),
//   open by default (a failed phase keeps it open), `hidden` once collapsed. '' while the state has no logPath;
// - jobTime(id): a phase row's wizard-job-time-<id>: m:ss elapsed since startedAt (it moves in place each second)
//   or its durationMs once ended; '' before it starts;
// - follow(): reads the log's tail (api.onboardingLogTail, by the project: never a path) at each state change and every
//   second while a phase runs and the terminal is drawn and open, writes it in place and scrolls to the last line (the
//   failing one when a phase failed); a read never draws the step again (the next draw uses cur().terminalText);
// - scroll(): the terminal to its last line, after each draw of the step;
// - onClick(e), before the wizard's: the toggle (cur().terminalOpen, the step drawn again); true when handled;
// - stop(): the timer, when the wizard closes.
// #606: ids ({ toggle, log }) names the toggle's test id and the log's id and test id (the new import's import-terminal);
// the wizard's by default.
// Plain text lines, not xterm: the lines stay readable (innerText) and the last one is scrolled into view.
// Uses app.js globals (api, esc, t, timeOf: the owner's time zone) and window.AgentChat.elapsed (m:ss).

(function () {
  const TICK_MS = 1000;
  // the engine's line prefix: [ISO time], shown as the local clock time
  const STAMP = /^\[(\d{4}-\d\d-\d\dT[^\]]+)\]\s?/;

  window.ProjectWizardTerminal = function ({ cur, jobOf, jobs, renderSoon, ids = { toggle: 'wizard-analysis-terminal-toggle', log: 'wizard-analysis-terminal' } }) {
    let timer = null;
    let reads = 0; // only the latest read applies

    const elapsed = (ms) => window.AgentChat.elapsed(ms);
    const logPath = () => cur()?.onboarding?.logPath || '';
    const isOpen = () => cur()?.terminalOpen !== false;
    const running = () => ['clone', ...jobs].some((id) => jobOf(id).status === 'running');

    function jobTime(id) {
      const job = jobOf(id);
      const since = Date.parse(job.startedAt);
      if (job.status === 'running' && Number.isFinite(since)) {
        return `<span class="wizard-job-time mono small muted" data-testid="wizard-job-time-${id}" data-started="${esc(job.startedAt)}">${esc(elapsed(Date.now() - since))}</span>`;
      }
      if (!Number.isFinite(job.durationMs)) return '';
      return `<span class="wizard-job-time mono small muted" data-testid="wizard-job-time-${id}">${esc(elapsed(job.durationMs))}</span>`;
    }

    function lineHtml(line) {
      const [stamp, iso] = line.match(STAMP) || [];
      const at = iso ? new Date(iso) : null;
      // #273: in the owner's time zone, as every visible time (app.js timeOf)
      const clock = at && Number.isFinite(at.getTime()) ? timeOf(iso) : '';
      const rest = stamp ? line.slice(stamp.length) : line;
      return `<div class="wizard-term-line">${clock ? `<span class="wizard-term-clock">${esc(clock)}</span> ` : ''}${esc(rest)}</div>`;
    }

    function body() {
      const lines = String(cur()?.terminalText || '').split(/\r?\n/).filter((l) => l.trim());
      return lines.length ? lines.map(lineHtml).join('') : `<div class="wizard-term-line muted">${esc(t('onboarding.terminal_empty'))}</div>`;
    }

    function html() {
      if (!logPath()) return '';
      const open = isOpen();
      return `<div class="wizard-analysis-term">
          <button type="button" class="link-btn small" data-act="terminal-toggle" data-testid="${ids.toggle}" aria-controls="${ids.log}" aria-expanded="${open}">${esc(t(open ? 'onboarding.terminal_hide' : 'onboarding.terminal_show'))}</button>
          <div class="wizard-analysis-terminal mono" id="${ids.log}" role="log" aria-live="polite" tabindex="0" data-testid="${ids.log}" data-log-path="${esc(logPath())}"${open ? '' : ' hidden'}>${body()}</div>
        </div>`;
    }

    const node = () => document.getElementById(ids.log);
    // to the last line (after each draw of the step too)
    function scroll() {
      const el = node();
      if (!el || el.hidden) return;
      el.scrollTop = el.scrollHeight;
    }
    function paint() {
      const el = node();
      if (!el) return;
      el.innerHTML = body();
      scroll();
    }

    // the log's tail into cur().terminalText, painted in place when the terminal is drawn; never draws the step
    // again (a select, the focus and the scroll of another state stay as they are): the step's next draw uses it
    function read() {
      const c = cur();
      const projectId = c?.projectId;
      if (!projectId || !logPath() || !isOpen() || !api.onboardingLogTail) return;
      const n = ++reads;
      Promise.resolve().then(() => api.onboardingLogTail(projectId))
        .then((r) => {
          if (n !== reads || cur() !== c || typeof r?.text !== 'string' || r.text === c.terminalText) return;
          c.terminalText = r.text;
          if (isOpen()) paint(); // in place: the step's controls keep their focus
        })
        .catch(() => {}); // the lines stay as they are, the next read tells
    }

    // each second: the running phases' clocks in place, then the log while the terminal is on the screen
    function tick() {
      for (const el of document.querySelectorAll('[data-testid^="wizard-job-time-"][data-started]')) {
        const since = Date.parse(el.getAttribute('data-started'));
        if (Number.isFinite(since)) el.textContent = elapsed(Date.now() - since);
      }
      follow({ shown: true });
    }

    function stop() {
      clearInterval(timer);
      timer = null;
    }

    // at each state change (the terminal may be drawn by the step's coming draw), and each second (`shown`: only
    // when the terminal is drawn)
    function follow({ shown = false } = {}) {
      if (!cur() || !logPath()) { stop(); return; }
      if (!shown || node()) read();
      if (running()) timer ||= setInterval(tick, TICK_MS);
      else stop(); // the read above says how it ended
    }

    function onClick(e) {
      const c = cur();
      if (!c || e.target?.closest?.('[data-act]')?.dataset.act !== 'terminal-toggle') return false;
      c.terminalOpen = !isOpen();
      renderSoon();
      document.querySelector(`[data-testid="${ids.toggle}"]`)?.focus?.();
      read(); // opened: the lines written while it was collapsed
      return true;
    }

    return {
      follow,
      html,
      jobTime,
      onClick,
      scroll,
      stop,
    };
  };
}());

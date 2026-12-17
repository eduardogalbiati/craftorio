// @ts-check
// Settings › Agents and accounts (#922): what used up a subscription and when it comes back. The row of a subscription, or
// of an account whose type is not confirmed, expands on its week and can switch to its 5 hours.
// settings-accounts-v2.js draws the row and passes the clicks and the control's changes on.
// - The quota left leads, with its source, then the window's start and end, the total tokens and the models in the order the
//   list gives (accounts:list, most used first). What is not known is said in words, with the reason, never as 0% or a bar.
// - The tokens are what the factory recorded, not the provider's quota: the note says so, and since when use is recorded
//   when the window started before that.
// - A window with no limit is left out, and the control with it.
// - The open rows and the window chosen in each live here, not in the markup, which every refresh replaces. A row closed
//   forgets its window, so it opens on the week again; an account that left the list and another workspace leave nothing open.
// window.SettingsAccountsUsage:
//   toggleHtml(account, usageId)           the row's expander, '' for an account with no windows
//   detailsHtml(account, usageId, since)   the details, '' while the row is closed; since: the list's recordedSince
//   isOpen(id)                             whether the row is open
//   onClick(testid, account)               a click on one of the row's buttons
//   onChange(target)                       a change of a control in the list
//   paint(list)                            before the list is drawn: forgets the rows that are no longer there
//   close()                                closes every row
// data-testid: accounts-v2-usage-toggle, accounts-v2-usage with -left, -total and -model (one per model), and the options
// of the control, -weekly and -five-hour; the expander and the options have data-account-id, to get the focus back.
(function () {
  /** @typedef {'weekly' | 'five-hour'} WindowName */
  /** @typedef {{ model: string, tokens: number, share: number }} ModelUse */
  /**
   * @typedef {{ usedPercent: number | null, leftPercent: number | null, source: string, tokens: number | null, readAt: string | null, start: string | null,
   *   end: string | null, noLimit: boolean, models: ModelUse[] | null, complete: boolean, outdated: boolean }} WindowFigure
   */
  /** @typedef {{ id: string, name: string, type: string | null, windows?: Record<string, WindowFigure> }} Account */

  const TOGGLE = 'accounts-v2-usage-toggle';
  /** @type {WindowName[]} */
  const WINDOWS = ['weekly', 'five-hour']; // the order of the control; a row opens on the first

  const say = (/** @type {string} */ key, /** @type {Record<string, any>} */ params = {}) => esc(t(`settings.accounts_v2.${key}`, params));
  const sayUse = (/** @type {string} */ key, /** @type {Record<string, any>} */ params = {}) => esc(t(`settings.accounts_v2.usage.${key}`, params));
  const page = () => window.SettingsAccountsV2;
  const label = (/** @type {WindowName} */ name) => (name === 'weekly' ? sayUse('weekly') : say('window.five-hour'));
  const hasWindows = (/** @type {Account} */ { type, windows }) => type !== 'api' && !!windows;

  /** @type {Map<string, WindowName>} */
  const open = new Map(); // the open rows, by account id, each with its window
  /** @type {unknown} */
  let root = null; // the workspace they are of

  const isOpen = (/** @type {string} */ id) => open.has(id);

  // ---------- in words ----------

  const dateOf = (/** @type {string} */ at) => TimeZone.formatLocale(at, { day: 'numeric', month: 'short' }, TimeZone.current()).replace('.', '');
  const momentOf = (/** @type {string} */ at) => page().momentOf(at, dateOf);

  // Both ends have their day, also the one that is today: "10 Dec · 09:00 to 09:00" would read as an empty window
  function spanText(/** @type {WindowFigure} */ { start, end }) {
    if (!start && !end) return sayUse('span_unknown');
    const zone = TimeZone.current();
    const isToday = [start, end].every((at) => at && TimeZone.dayKey(at, zone) === TimeZone.dayKey(Date.now(), zone));
    const write = (/** @type {string} */ at) => `${isToday ? '' : `${dateOf(at)} · `}${TimeZone.formatTime(at, zone)}`;
    const [from, to] = [start, end].map((at) => (at ? write(at) : t('settings.accounts_v2.source.unknown')));
    return sayUse(isToday ? 'span_today' : 'span', { start: from, end: to });
  }

  function totalText(/** @type {WindowFigure} */ { tokens, complete }) {
    if (tokens === null) return sayUse('total_unknown');
    return sayUse(complete ? 'total' : 'total_at_least', { tokens: I18n.formatTokens(tokens) });
  }

  // ---------- the row ----------

  function toggleHtml(/** @type {Account} */ account, /** @type {string} */ usageId) {
    if (!hasWindows(account)) return '';
    const { id, name } = account;
    return `<button type="button" class="icon-btn acv2-more acv2-toggle" data-testid="${TOGGLE}" data-account-id="${esc(id)}" aria-expanded="${isOpen(id)}" aria-controls="${usageId}" aria-label="${sayUse('toggle', { name })}">${window.Icons.icon(isOpen(id) ? 'chevron-down' : 'chevron-right')}</button>`;
  }

  // The control, or the window's name when the other one has no limit
  function windowHtml(/** @type {string} */ id, /** @type {string} */ usageId, /** @type {WindowName[]} */ names, /** @type {WindowName} */ chosen) {
    if (names.length === 1) return `<b class="acv2-usage-window">${label(chosen)}</b>`;
    return `<div class="seg sm" role="radiogroup" aria-label="${sayUse('window')}">${names.map((name) => (
      `<label><input type="radio" name="${usageId}-window" value="${name}" data-testid="accounts-v2-usage-${name}" data-account-id="${esc(id)}"${name === chosen ? ' checked' : ''} /><span>${label(name)}</span></label>`)).join('')}</div>`;
  }

  function leftHtml(/** @type {WindowFigure} */ w) {
    const known = w.usedPercent !== null;
    const left = known ? say('left', { left: page().percentText(w.leftPercent ?? 100 - Number(w.usedPercent)) }) : say('capacity_unknown');
    return `<p class="acv2-usage-quota"><b data-testid="accounts-v2-usage-left">${left}</b>${known ? ` <span class="acv2-line">${page().source(w.source)}</span>` : ''}</p>
        <p class="acv2-usage-span">${spanText(w)}</p>
        ${w.outdated && w.readAt ? `<p class="acv2-line">${sayUse('outdated', { time: momentOf(w.readAt) })}</p>` : ''}
        ${known ? '' : `<p class="acv2-line">${sayUse('percent_unknown')}</p>`}`;
  }

  // Its bar is a share of the tokens, so a full one is no warning
  const modelHtml = (/** @type {ModelUse} */ { model, tokens, share }) => `<li class="acv2-model" data-testid="accounts-v2-usage-model">
        <span class="acv2-model-name text-cut" title="${esc(model)}">${esc(model)}</span>
        ${page().bar(share * 100, false)}
        <span>${page().percentText(share * 100)}</span>
        <span>${say('tokens', { tokens: I18n.formatTokens(tokens) })}</span>
      </li>`;

  function modelsHtml(/** @type {WindowFigure} */ { models, complete }) {
    if (models?.length) return `<ul class="acv2-models">${models.map(modelHtml).join('')}</ul>`;
    return models && complete ? `<p class="acv2-line">${sayUse('none')}</p>` : '';
  }

  function noteHtml(/** @type {WindowFigure} */ { start }, /** @type {string | null | undefined} */ since) {
    const isPartial = !!start && !!since && Date.parse(start) < Date.parse(since);
    const lines = [
      sayUse('own_use'),
      isPartial ? sayUse('since', { date: dateOf(since) }) : '',
      sayUse('zone', { zone: TimeZone.current() }),
    ];
    return `<p class="acv2-note">${window.Icons.icon('info')}<span>${lines.filter(Boolean).join(' ')}</span></p>`;
  }

  function detailsHtml(/** @type {Account} */ account, /** @type {string} */ usageId, /** @type {string | null | undefined} */ since) {
    const { id, name, windows = {} } = account;
    const wanted = open.get(id);
    if (!wanted || !hasWindows(account)) return '';
    const names = WINDOWS.filter((w) => windows[w] && !windows[w].noLimit);
    const box = (/** @type {string} */ inside) => (
      `<div class="acv2-usage" id="${usageId}" role="group" aria-label="${sayUse('toggle', { name })}" data-testid="accounts-v2-usage">${inside}</div>`);
    if (!names.length) return box(WINDOWS.map((w) => `<p class="acv2-line">${say(`no_limit.${w}`)}</p>`).join(''));
    const chosen = names.includes(wanted) ? wanted : names[0];
    const figure = windows[chosen];
    return box(`<div class="acv2-usage-head">
        <div class="acv2-usage-lead">${leftHtml(figure)}</div>
        ${windowHtml(id, usageId, names, chosen)}
      </div>
      <p class="acv2-usage-total"><b>${sayUse('models')}</b> <span data-testid="accounts-v2-usage-total">${totalText(figure)}</span></p>
      ${modelsHtml(figure)}
      ${noteHtml(figure, since)}`);
  }

  // ---------- what the owner does ----------

  function onClick(/** @type {string | undefined} */ testid, /** @type {Account | undefined} */ account) {
    if (testid !== TOGGLE || !account) return;
    if (!open.delete(account.id)) open.set(account.id, WINDOWS[0]);
    page().apply();
  }

  function onChange(/** @type {HTMLInputElement} */ target) {
    const id = target.dataset.accountId;
    const name = WINDOWS.find((w) => target.dataset.testid === `accounts-v2-usage-${w}`);
    if (!id || !name || !isOpen(id)) return;
    open.set(id, name);
    page().apply();
  }

  function paint(/** @type {{ accounts: Account[] } | null} */ list) {
    if (root !== state.ws?.root) open.clear();
    root = state.ws?.root;
    if (!list) return;
    for (const id of open.keys()) {
      if (!list.accounts.some((a) => a.id === id && hasWindows(a))) open.delete(id);
    }
  }

  window.SettingsAccountsUsage = {
    close: () => open.clear(),
    detailsHtml,
    isOpen,
    onChange,
    onClick,
    paint,
    toggleHtml,
  };
})();

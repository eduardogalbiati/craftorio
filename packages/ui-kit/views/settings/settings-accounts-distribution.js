// @ts-check
// Settings › Agents and accounts › Distribution (#924): the order and the limits new work follows. The strategy leads, then
// the switching threshold and the reserve, the API policy and Limits per account. settings-accounts-v2.js owns the tab, reads
// the list and draws this panel's regions with the page's own `put`.
// - Every choice is saved at once; only the dollars of an API account have a dialog with Save and Cancel. The choice itself is
//   the engine's (domains/accounts/choice.js): this file only saves what it follows.
// - Saves go one at a time (`queue`): a change is worked out when it is sent, on the list read after the one before it, so two
//   quick changes are both kept. Until then the page is drawn with the changes still to be saved (`viewOf`), and a refused one
//   leaves the page at the saved value. A refusal drops the changes behind it: nothing is sent again by itself.
// - accounts:setLimits replaces an account's limits as a whole: each save starts from the current ones.
// - The order: a row is dragged (upper half of another row: before it, lower half: after it) or moved with its arrows, which
//   are aria-disabled at the ends, never `disabled`, to keep the focus. Only Priority has an order: with another strategy in
//   force it is locked, and with another one saved but off the first new order also saves Priority.
// - The rows are not drawn again during a drag or with the list of a row's select open: what was read is drawn at the end.
// - The limits dialog is outside the regions. What was typed stays through a refusal, a list read again and a change of
//   language; a field not touched follows the list.
// window.SettingsAccountsDistribution:
//   panelHtml(), bind(panel)   the tab's content, with its live region already there, and its listeners
//   paint(list)                the page was drawn: follows the list and the interface language
//   close()                    drops the drag, the dialog and the changes not sent yet
// data-testid: accounts-v2-dist-strategy, -threshold, -reserve, -policy (its radios have their own), -policy-help, -list, -row
// with -name, -state, -up, -down, -account-threshold and -limits (all of a row with data-account-id but the name and the state),
// -announce, -refusal, -loading, -empty, -empty-accounts, -error, -retry; accounts-v2-limits with -form, -billing,
// -min-balance, -daily, -weekly, -monthly, -refusal, -save, -cancel and -close.
(function () {
  /** @typedef {{ threshold?: number, minBalanceUsd?: number, dailyUsd?: number, weeklyUsd?: number, monthlyUsd?: number } & Record<string, number | undefined>} Limits */
  /** @typedef {{ id: string, name: string, provider: string, type: 'subscription' | 'api' | null, limits: Limits }} Account */
  /** @typedef {{ strategy: string, strategyInForce: string, threshold: number, reserve: boolean, policy: string, order: string[] }} Distribution */
  /** @typedef {{ revision: number, distribution: Distribution, accounts: Account[] }} List */
  /** @typedef {{ distribution?: Partial<Distribution>, accountId?: string, limits?: Limits }} Request */
  /** @typedef {(list: List) => Request | null} Change what to save on this list, null when there is nothing to change */
  /** @typedef {{ reason?: string, message?: string }} Refused */
  /** @typedef {{ saved: boolean, refused: Refused | null }} Outcome neither saved nor refused when there was nothing to change */
  /** @typedef {{ change: Change, request: Request | null, root: unknown, done: (outcome: Outcome) => void }} Item */
  /**
   * @typedef {{ el: HTMLElement, id: string, choosing: boolean, billing: string, values: Record<string, string>, first: Record<string, string>,
   *   errors: Record<string, string>, refused: Refused | null, saving: boolean, language: string }} LimitsDialog
   */

  const PRIORITY = 'priority';
  const STEPS = [50, 55, 60, 65, 70, 75, 80, 85, 90, 95];
  // each policy's test id, written whole, as in settings-accounts-add.js
  const POLICIES = [
    ['subscriptions-only', 'accounts-v2-dist-policy-subscriptions-only'],
    ['api-reserve', 'accounts-v2-dist-policy-api-reserve'],
    ['subscriptions-and-api', 'accounts-v2-dist-policy-subscriptions-and-api'],
  ];
  const LIMITS = 'accounts-v2-dist-limits';
  /** @type {Record<string, string>} */
  const FIELD_IDS = {
    daily: 'accounts-v2-limits-daily',
    'min-balance': 'accounts-v2-limits-min-balance',
    monthly: 'accounts-v2-limits-monthly',
    weekly: 'accounts-v2-limits-weekly',
  };
  const DIALOG_IDS = {
    cancel: 'accounts-v2-limits-cancel',
    close: 'accounts-v2-limits-close',
    refusal: 'accounts-v2-limits-refusal',
    save: 'accounts-v2-limits-save',
  };
  // the refusals said in the interface language; another one is shown as the service wrote it
  /** @type {Record<string, string>} */
  const REFUSALS = {
    'exclusive-use': 'dist.refused.exclusive-use',
    'invalid-limit': 'refused.invalid-limit',
    'invalid-order': 'dist.refused.invalid-order',
    'not-an-api-account': 'dist.refused.not-an-api-account',
    'order-not-priority': 'dist.refused.order-not-priority',
    'stale-revision': 'dist.refused.stale-revision',
    'unknown-account': 'refused.unknown-account',
  };

  const text = (/** @type {string} */ key, /** @type {Record<string, any>} */ params = {}) => t(`settings.accounts_v2.${key}`, params);
  const say = (/** @type {string} */ key, /** @type {Record<string, any>} */ params = {}) => esc(text(key, params));
  const icon = (/** @type {string} */ name) => window.Icons.icon(name);
  const page = () => window.SettingsAccountsV2;
  const form = () => window.SettingsAccountsAdd;
  const region = (/** @type {string} */ name) => /** @type {HTMLElement | null} */ (document.querySelector(`[data-acv2="${name}"]`));
  const accountOf = (/** @type {List | null} */ list, /** @type {string} */ id) => list?.accounts.find((a) => a.id === id);
  const refusalText = (/** @type {Refused} */ { reason, message }) => (reason && REFUSALS[reason] ? text(REFUSALS[reason]) : message || text('no_answer'));

  /** @type {Item[]} */
  let queue = [];
  let sending = false;
  /** @type {Refused | null} */
  let refusal = null; // of the last change made in the tab
  let refusalRoot = /** @type {unknown} */ (null);
  /** @type {string | null} */
  let dragged = null; // the account of the row being dragged
  let isBehind = false; // the rows were read again and not drawn
  /** @type {LimitsDialog | null} */
  let dialog = null;

  // ---------- saving ----------

  /** @returns {List} the list as it is once `request` is saved */
  function withRequest(/** @type {List} */ list, /** @type {Request | null} */ request) {
    if (!request) return list;
    const { distribution: given, accountId, limits } = request;
    const distribution = { ...list.distribution, ...given, ...(given?.strategy ? { strategyInForce: given.strategy } : {}) };
    let { accounts } = list;
    if (accountId && limits) accounts = accounts.map((a) => (a.id === accountId ? { ...a, limits } : a));
    const { order } = given ?? {};
    if (order) {
      const placeOf = (/** @type {Account} */ { id }) => (order.includes(id) ? order.indexOf(id) : order.length); // added meanwhile: last
      accounts = [...accounts].sort((a, b) => placeOf(a) - placeOf(b));
    }
    return { ...list, distribution, accounts };
  }

  // A change already sent keeps what was sent: worked out again on its own result, Move down would move twice
  const viewOf = (/** @type {List} */ list) => queue.reduce((view, { change, request }) => withRequest(view, request ?? change(view)), list);

  function send(/** @type {number} */ revision, /** @type {Request} */ { distribution, accountId, limits }) {
    if (accountId) return api.setAccountLimits(revision, accountId, limits);
    const { strategy, threshold, reserve, policy, order } = distribution ?? {};
    return api.saveAccountDistribution(revision, strategy, threshold, reserve, policy, order);
  }

  async function sendFirst(/** @type {Item} */ item) {
    /** @type {List | null} */
    const list = page().list();
    if (!list || item.root !== state.ws?.root) return { ok: true }; // another workspace was opened: nothing to save there
    item.request = item.change(list);
    if (!item.request) return { ok: true };
    try { return (await send(list.revision, item.request)) ?? { ok: false }; } catch (e) { return { ok: false, message: errMsg(e) }; }
  }

  async function drain() {
    if (sending) return;
    sending = true;
    while (queue.length) {
      const item = queue[0];
      const answer = await sendFirst(item);
      const ended = answer.ok ? [item] : queue.splice(0);
      // A refusal too: an old list is the reason of `stale-revision`. With Settings left, only for the revision the next change needs
      if (item.request) await page().readList({ evenHidden: queue.length > 1 });
      queue = queue.filter((i) => i !== item);
      page().apply();
      for (const { done, request } of ended) done({ saved: !!answer.ok && !!request, refused: answer.ok ? null : answer });
    }
    sending = false;
  }

  /** @returns {Promise<Outcome>} */
  const save = (/** @type {Change} */ change) => new Promise((done) => {
    queue.push({ change, request: null, root: state.ws?.root, done });
    drain();
  });

  /** A change made in the tab: drawn at once, and a refusal said above it. @returns {Promise<boolean>} whether something was saved */
  async function choose(/** @type {Change} */ change) {
    refusal = null;
    const root = state.ws?.root;
    const outcome = save(change);
    page().apply();
    const { saved, refused } = await outcome;
    if (!refused) return saved;
    refusal = refused;
    refusalRoot = root;
    page().apply();
    document.querySelector('[data-testid="accounts-v2-dist-refusal"]')?.scrollIntoView?.({ block: 'nearest' }); // the row may be far below it
    return false;
  }

  const setDistribution = (/** @type {Partial<Distribution>} */ distribution) => choose(() => ({ distribution }));

  const setThreshold = (/** @type {string} */ id, /** @type {string} */ value) => choose((list) => {
    const account = accountOf(list, id);
    if (!account) return null;
    const { threshold: _own, ...limits } = account.limits;
    return { accountId: id, limits: value ? { ...limits, threshold: Number(value) } : limits };
  });

  // ---------- the order ----------

  const isLocked = (/** @type {List} */ { distribution }) => distribution.strategyInForce !== PRIORITY;

  /** Moves an account to where `place` says, among the others, and announces it. */
  async function move(/** @type {string} */ id, /** @type {(others: string[], at: number) => number} */ place) {
    const saved = await choose((list) => {
      const order = list.accounts.map((a) => a.id);
      const at = order.indexOf(id);
      if (at < 0 || isLocked(list)) return null;
      const others = order.filter((o) => o !== id);
      const to = Math.max(0, Math.min(others.length, place(others, at)));
      if (to === at) return null;
      const { strategy } = list.distribution;
      // the service refuses an order under another saved strategy, also one whose flag is off
      return { distribution: { order: [...others.slice(0, to), id, ...others.slice(to)], ...(strategy === PRIORITY ? {} : { strategy: PRIORITY }) } };
    });
    /** @type {List | null} */
    const list = page().list();
    const account = accountOf(list, id);
    const live = region('dist-announce');
    if (saved && list && account && live) live.textContent = text('dist.moved', { name: account.name, position: list.accounts.indexOf(account) + 1, total: list.accounts.length });
  }

  const moveBy = (/** @type {string} */ id, /** @type {number} */ steps) => move(id, (_others, at) => at + steps);

  const rowAt = (/** @type {Event} */ e) => /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest?.('[data-testid="accounts-v2-dist-row"]') ?? null);
  const isLowerHalf = (/** @type {HTMLElement} */ row, /** @type {DragEvent} */ e) => {
    const { top, height } = row.getBoundingClientRect();
    return e.clientY >= top + height / 2;
  };

  function markDrop(/** @type {HTMLElement | null} */ row, /** @type {'after' | 'before'} */ where = 'before') {
    for (const el of /** @type {NodeListOf<HTMLElement>} */ (region('dist-rows')?.querySelectorAll('[data-drop]') ?? [])) if (el !== row) delete el.dataset.drop;
    if (row) row.dataset.drop = where;
  }

  function onDragStart(/** @type {DragEvent} */ e) {
    const row = rowAt(e);
    if (row?.getAttribute('draggable') !== 'true') return;
    dragged = row.dataset.accountId ?? null;
    row.dataset.dragging = '';
    if (!e.dataTransfer) return;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', dragged ?? '');
  }

  function onDragOver(/** @type {DragEvent} */ e) {
    const row = rowAt(e);
    if (!dragged || !row) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    markDrop(row.dataset.accountId === dragged ? null : row, isLowerHalf(row, e) ? 'after' : 'before');
  }

  // On the drop too: `dragend` is not told to a row that was drawn again
  function endDrag() {
    if (!dragged) return;
    dragged = null;
    markDrop(null);
    for (const el of /** @type {NodeListOf<HTMLElement>} */ (region('dist-rows')?.querySelectorAll('[data-dragging]') ?? [])) delete el.dataset.dragging;
    page().apply(); // what was read during the drag
  }

  function onDrop(/** @type {DragEvent} */ e) {
    const row = rowAt(e);
    const id = dragged;
    if (!id || !row) return;
    e.preventDefault();
    const target = row.dataset.accountId ?? '';
    const after = isLowerHalf(row, e);
    endDrag();
    // a target removed meanwhile leaves the account where it is
    if (target !== id) move(id, (others, at) => (others.includes(target) ? others.indexOf(target) + (after ? 1 : 0) : at));
  }

  // ---------- the settings ----------

  const percentText = (/** @type {number} */ percent) => page().percentText(percent);
  const stepOptions = () => STEPS.map((step) => /** @type {[string | number, string]} */ ([step, percentText(step)]));

  const strategyHtml = (/** @type {List} */ list) => `<div class="acv2-head"><div class="acv2-head-title"><h3 id="acv2-dist-title">${say('dist.title')}</h3><span class="muted small">${say('dist.title_help')}</span></div></div>
    <div class="acv2-strategies" role="radiogroup" aria-labelledby="acv2-dist-title" data-testid="accounts-v2-dist-strategy">
      <label class="acv2-strategy">
        <input type="radio" name="acv2-dist-strategy" value="${PRIORITY}" data-testid="accounts-v2-dist-strategy-priority" aria-describedby="acv2-dist-priority-help"${isLocked(list) ? '' : ' checked'}>
        <span class="acv2-strategy-name">${icon('list')}<b>${say('dist.priority')}</b></span>
        <span class="acv2-strategy-check" aria-hidden="true">${icon('circle-check')}</span>
        <span id="acv2-dist-priority-help" class="muted small">${say('dist.priority_help')}</span>
      </label>
    </div>
    ${isLocked(list) ? `<p class="acv2-note acv2-dist-locked">${icon('info')}<span>${say('dist.locked')}</span></p>` : ''}`;

  const thresholdHtml = (/** @type {Distribution} */ { threshold, reserve }) => `<div class="s-group">
      <div class="s-row">
        <div class="s-label"><b>${say('dist.threshold')}</b><span id="acv2-dist-threshold-help">${say('dist.threshold_help')}</span></div>
        <div class="s-ctrl">${window.Select.markup(`data-testid="accounts-v2-dist-threshold" aria-label="${say('dist.threshold')}" aria-describedby="acv2-dist-threshold-help"`, stepOptions(), threshold)}</div>
      </div>
      <div class="s-row">
        <div class="s-label"><b>${say('dist.reserve')}</b><span id="acv2-dist-reserve-help">${say('dist.reserve_help')}</span></div>
        <div class="s-ctrl"><label class="switch"><input type="checkbox" role="switch" data-testid="accounts-v2-dist-reserve" aria-label="${say('dist.reserve')}" aria-describedby="acv2-dist-reserve-help"${reserve ? ' checked' : ''}><span></span></label></div>
      </div>
    </div>`;

  const policyHtml = (/** @type {Distribution} */ { policy }) => `<div class="acv2-head acv2-dist-section"><h3 id="acv2-dist-policy-title">${say('dist.policy')}</h3><span class="muted small">${say('dist.policy_scope')}</span></div>
    <div class="s-group acv2-policy">
      <div class="seg" role="radiogroup" aria-labelledby="acv2-dist-policy-title" aria-describedby="acv2-dist-policy-help" data-testid="accounts-v2-dist-policy">${POLICIES.map(([value, testid]) => (
        `<label><input type="radio" name="acv2-dist-policy" value="${value}" data-testid="${testid}"${value === policy ? ' checked' : ''}><span>${say(`dist.policy.${value}`)}</span></label>`)).join('')}</div>
      <p id="acv2-dist-policy-help" class="muted small" data-testid="accounts-v2-dist-policy-help">${say(`dist.policy_help.${policy}`)}</p>
    </div>`;

  const settingsHtml = (/** @type {List} */ list) => strategyHtml(list) + thresholdHtml(list.distribution) + policyHtml(list.distribution);

  const emptyHtml = () => `<div class="empty-state" data-testid="accounts-v2-dist-empty"><b>${say('empty')}</b><p class="muted">${say('dist.empty_help')}</p>
      <button type="button" class="btn" data-testid="accounts-v2-dist-empty-accounts">${say('dist.empty_action')}</button></div>`;

  // ---------- the rows ----------

  /** @returns {string | null} how an API account is charged, by its limits; null with none */
  function billingOf(/** @type {Limits} */ limits) {
    const { CAPS, LIMIT_OF } = form();
    if (limits.minBalanceUsd !== undefined) return 'prepaid';
    return CAPS.some((/** @type {string} */ cap) => limits[LIMIT_OF[cap]] !== undefined) ? 'postpaid' : null;
  }

  function limitsText(/** @type {Limits} */ limits) {
    const { CAPS, LIMIT_OF } = form();
    const billing = billingOf(limits);
    if (!billing) return say('dist.set_limits');
    if (billing === 'prepaid') return say('dist.keep', { amount: I18n.formatCost(limits.minBalanceUsd) });
    return say('form.caps_set', { count: CAPS.filter((/** @type {string} */ cap) => limits[LIMIT_OF[cap]] !== undefined).length });
  }

  function limitHtml(/** @type {Account} */ { id, name, type, limits }, /** @type {number} */ threshold, /** @type {string} */ nameId) {
    if (type === 'api') {
      return `<button type="button" class="btn acv2-dist-limits" data-testid="${LIMITS}" data-account-id="${esc(id)}" aria-haspopup="dialog" aria-describedby="${nameId}"><span>${limitsText(limits)}</span>${icon('pencil')}</button>`;
    }
    const options = [['', text('dist.threshold_default', { percent: percentText(threshold) })], ...stepOptions()];
    return window.Select.markup(`data-testid="accounts-v2-dist-account-threshold" data-account-id="${esc(id)}" aria-label="${say('dist.own_threshold', { name })}"`, options, limits.threshold ?? '');
  }

  function rowHtml(/** @type {Account} */ account, /** @type {number} */ n, /** @type {List} */ list) {
    const { id, name, provider, limits } = account;
    const locked = isLocked(list);
    const { threshold } = list.distribution;
    const { shown, notes } = page().standingOf(account);
    const nameId = `acv2-dist-${n}-name`;
    const arrow = (/** @type {'up' | 'down'} */ way, /** @type {string} */ testid, /** @type {boolean} */ off) => {
      const label = say(`dist.${way}`, { name });
      return `<button type="button" class="icon-btn" data-testid="${testid}" data-account-id="${esc(id)}" aria-label="${label}" title="${label}"${off ? ' aria-disabled="true"' : ''}>${icon(`chevron-${way}`)}</button>`;
    };
    return `<li class="acv2-dist-row" data-testid="accounts-v2-dist-row" data-account-id="${esc(id)}" data-state="${esc(shown)}"${locked ? '' : ' draggable="true"'}>
      <div class="acv2-dist-moves">${arrow('up', 'accounts-v2-dist-up', locked || n === 0)}${arrow('down', 'accounts-v2-dist-down', locked || n === list.accounts.length - 1)}</div>
      ${page().logoHtml(provider)}
      <div class="acv2-who">
        <b id="${nameId}" class="text-cut" data-testid="accounts-v2-dist-name" title="${esc(name)}">${esc(name)}</b>
        <span class="acv2-state" data-state="${esc(shown)}" data-testid="accounts-v2-dist-state">${say(`state.${shown}`)}</span>
        ${notes.map((/** @type {string} */ note) => `<span class="acv2-line">${note}</span>`).join('')}
      </div>
      <div class="acv2-use">${page().figuresOf(account, limits.threshold ?? threshold).join('')}</div>
      <div class="acv2-dist-limit">${limitHtml(account, threshold, nameId)}</div>
    </li>`;
  }

  const rowsHtml = (/** @type {List} */ list) => `<div class="acv2-head acv2-dist-section"><div class="acv2-head-title"><h3 id="acv2-dist-accounts">${say('dist.accounts')}</h3><span class="muted small">${say('dist.accounts_help', { zone: TimeZone.current() })}</span></div></div>
    <ol class="acv2-list s-group" data-testid="accounts-v2-dist-list" aria-labelledby="acv2-dist-accounts">${list.accounts.map((a, n) => rowHtml(a, n, list)).join('')}</ol>`;

  // ---------- drawing ----------

  function refusalHtml() {
    if (refusal && refusalRoot !== state.ws?.root) refusal = null;
    if (!refusal) return '';
    return `<div class="page-alerts"><div class="alert alert-${refusal.reason ? 'warning' : 'error'}" role="alert" data-testid="accounts-v2-dist-refusal">
        <span class="alert-icon" aria-hidden="true">${icon('alert')}</span>
        <div class="alert-body"><b class="alert-title">${say('dist.not_saved')}</b><span>${esc(refusalText(refusal))}</span></div>
      </div></div>`;
  }

  // In use: a row that is dragged, or a select whose list is open, must stay the same element (select.js)
  const isHeld = () => !!dragged || !!region('dist-rows')?.querySelector('select[aria-expanded="true"]');

  function paint(/** @type {List | null} */ list) {
    const error = page().errorHtml({ testid: 'accounts-v2-dist-error', retryId: 'accounts-v2-dist-retry' });
    const view = list?.distribution ? viewOf(list) : null; // a list without it has nothing to draw here
    const empty = !view?.accounts.length;
    page().put('dist-refusal', refusalHtml());
    page().put('dist-error', error);
    if (view) page().put('dist-settings', empty ? emptyHtml() : settingsHtml(view));
    else page().put('dist-settings', error ? '' : window.ActivityLine.html({ state: 'running', text: text('loading'), testid: 'accounts-v2-dist-loading' }));
    isBehind = isHeld();
    if (!isBehind) page().put('dist-rows', empty ? '' : rowsHtml(view));
    paintDialog(list);
  }

  const panelHtml = () => `<div data-acv2="dist-refusal"></div>
    <div data-acv2="dist-error"></div>
    <div data-acv2="dist-settings"></div>
    <div data-acv2="dist-rows"></div>
    <div class="sr-only" role="status" data-acv2="dist-announce" data-testid="accounts-v2-dist-announce"></div>`;

  // ---------- what the owner does ----------

  const focusTab = (/** @type {string} */ id) => document.getElementById(`agents-tab-${id}`)?.focus({ preventScroll: true });

  function onClick(/** @type {Event} */ e) {
    const button = /** @type {HTMLElement | null} */ (/** @type {HTMLElement} */ (e.target).closest?.('button[data-testid]') ?? null);
    if (!button || button.getAttribute('aria-disabled') === 'true') return;
    const { testid, accountId = '' } = button.dataset;
    if (testid === 'accounts-v2-dist-up') moveBy(accountId, -1);
    if (testid === 'accounts-v2-dist-down') moveBy(accountId, 1);
    if (testid === 'accounts-v2-dist-retry') page().retry();
    if (testid === LIMITS) openDialog(accountId);
    if (testid === 'accounts-v2-dist-empty-accounts') {
      page().openTab('accounts');
      focusTab('accounts');
    }
  }

  function onChange(/** @type {Event} */ e) {
    const control = /** @type {HTMLInputElement} */ (e.target);
    const { testid, accountId = '' } = control.dataset;
    if (testid === 'accounts-v2-dist-threshold') setDistribution({ threshold: Number(control.value) });
    if (testid === 'accounts-v2-dist-reserve') setDistribution({ reserve: control.checked });
    if (testid === 'accounts-v2-dist-account-threshold') setThreshold(accountId, control.value);
    if (control.name === 'acv2-dist-strategy') setDistribution({ strategy: control.value });
    if (control.name === 'acv2-dist-policy') setDistribution({ policy: control.value });
  }

  function bind(/** @type {HTMLElement} */ panel) {
    panel.addEventListener('click', onClick);
    panel.addEventListener('change', onChange);
    panel.addEventListener('dragstart', onDragStart);
    panel.addEventListener('dragover', onDragOver);
    panel.addEventListener('drop', onDrop);
    panel.addEventListener('dragend', endDrag);
    // a select gets the focus back as its list closes; drawn later, because a choice in the list is told after the focus
    panel.addEventListener('focusin', (e) => {
      if (isBehind && /** @type {HTMLElement} */ (e.target).closest?.('select')) queueMicrotask(() => page().apply());
    });
  }

  // ---------- the limits dialog ----------

  const fieldsOf = (/** @type {LimitsDialog} */ { billing }) => /** @type {string[]} */ (billing === 'prepaid' ? ['min-balance'] : form().CAPS);

  // No thousands separator: amountOf refuses "1,200"
  const amountText = (/** @type {number | undefined} */ usd) => (
    usd === undefined ? '' : I18n.formatNumber(usd, undefined, { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 2 }));
  const amountsOf = (/** @type {Limits} */ limits) => /** @type {Record<string, string>} */ (
    Object.fromEntries(Object.entries(form().LIMIT_OF).map(([field, key]) => [field, amountText(limits[String(key)])])));

  const inputOf = (/** @type {LimitsDialog} */ { el }, /** @type {string} */ field) => /** @type {HTMLInputElement | null} */ (el.querySelector(`[data-field="${field}"]`));

  function dialogHtml(/** @type {LimitsDialog} */ d, /** @type {Account} */ { name, provider }) {
    const { billing, choosing, values } = d;
    const options = ['prepaid', 'postpaid'].map((b) => [b, text(`form.${b}`)]);
    const kind = choosing ? 'api' : billing;
    const help = billing === 'prepaid' ? say('form.prepaid_help') : say('form.postpaid_help', { zone: TimeZone.current() });
    return window.SettingsAccountsActions.frameHtml({
      titleId: 'acv2-limits-title',
      title: say('form.caps'),
      logo: page().logoHtml(provider),
      formAttrs: 'data-testid="accounts-v2-limits-form"',
      body: `<div class="acv2-who"><b class="text-cut" title="${esc(name)}">${esc(name)}</b><span class="acv2-line">${esc(Providers.byId(provider)?.label || provider)} · ${say(`kind.${kind}`)}</span></div>
        ${choosing ? `<div class="field"><label for="acv2-limits-billing">${say('form.billing')}</label>${window.Select.markup('id="acv2-limits-billing" data-testid="accounts-v2-limits-billing"', options, billing)}</div>` : ''}
        <div class="acv2-limit-fields">${fieldsOf(d).map((field) => form().amountHtml(field, values[field], `acv2-limits-${field}`, FIELD_IDS[field])).join('')}</div>
        <p class="acv2-line">${help}</p>`,
      saveText: say('dist.save_limits'),
      testids: DIALOG_IDS,
    });
  }

  // Everything that follows the state, in place: the field in use keeps its focus and its caret
  function syncDialog(/** @type {LimitsDialog} */ d) {
    const { el, errors, refused, saving, values } = d;
    for (const field of fieldsOf(d)) {
      const input = inputOf(d, field);
      if (!input) continue;
      if (input.value !== values[field]) input.value = values[field];
      input.readOnly = saving;
      if (errors[field]) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
      const why = el.querySelector(`#acv2-limits-${field}-error`);
      if (why) why.textContent = errors[field] ? text(`invalid.${errors[field]}`) : '';
      why?.classList.toggle('hidden', !errors[field]);
    }
    window.SettingsAccountsActions.syncFrame(el, refused ? refusalText(refused) : '', saving);
  }

  function drawDialog(/** @type {LimitsDialog} */ d, /** @type {Account} */ account) {
    const held = /** @type {HTMLElement | null} */ (document.activeElement);
    const testid = held && d.el.contains(held) ? held.dataset.testid : null;
    d.language = I18n.getLanguage();
    d.el.innerHTML = dialogHtml(d, account);
    syncDialog(d);
    if (testid) /** @type {HTMLElement | null} */ (d.el.querySelector(`[data-testid="${testid}"]`))?.focus({ preventScroll: true });
  }

  function openDialog(/** @type {string} */ id) {
    const account = accountOf(page().list(), id);
    if (!account) return;
    closeDialog();
    const el = document.createElement('div');
    el.className = 'modal hidden';
    for (const [key, value] of [['role', 'dialog'], ['aria-modal', 'true'], ['aria-labelledby', 'acv2-limits-title']]) el.setAttribute(key, value);
    const billing = billingOf(account.limits);
    const first = amountsOf(account.limits);
    /** @type {LimitsDialog} */
    const d = { el, id, choosing: !billing, billing: billing ?? 'prepaid', values: { ...first }, first, errors: {}, refused: null, saving: false, language: '' };
    dialog = d;
    document.body.appendChild(el);
    drawDialog(d, account);
    el.addEventListener('input', onDialogInput);
    el.addEventListener('change', onDialogInput);
    el.addEventListener('submit', (e) => { e.preventDefault(); saveDialog(d); });
    el.addEventListener('click', (e) => { if (/** @type {HTMLElement} */ (e.target).closest?.('[data-close]')) leaveDialog(); });
    window.Dialog.open(el);
    if (billing) inputOf(d, fieldsOf(d)[0])?.focus({ preventScroll: true });
  }

  function closeDialog() {
    if (!dialog) return;
    const { el } = dialog;
    dialog = null;
    window.SettingsAccountsActions.closeFrame(el);
  }

  function leaveDialog() {
    if (!dialog || dialog.saving) return;
    const { id } = dialog;
    closeDialog();
    form().giveFocus(LIMITS, id);
  }

  function onDialogInput(/** @type {Event} */ e) {
    const d = dialog;
    const input = /** @type {HTMLInputElement} */ (e.target);
    if (!d) return;
    if (input.dataset.testid === 'accounts-v2-limits-billing') {
      const account = accountOf(page().list(), d.id);
      if (d.billing === input.value || !account) return;
      Object.assign(d, { billing: input.value, errors: {}, refused: null });
      drawDialog(d, account);
      return;
    }
    const { field } = input.dataset;
    if (!field || d.values[field] === input.value) return;
    d.values[field] = input.value;
    delete d.errors[field];
    for (const cap of form().CAPS) if (d.errors[cap] === 'no_cap') delete d.errors[cap];
    syncDialog(d);
  }

  // The account's limits with the fields of the dialog in place: one not touched keeps its saved value, an emptied cap goes
  function edited(/** @type {Limits} */ current, /** @type {LimitsDialog} */ d, /** @type {Limits} */ typed) {
    const limits = { ...current };
    for (const field of fieldsOf(d)) {
      const key = form().LIMIT_OF[field];
      if (d.values[field] === amountText(current[key])) continue;
      delete limits[key];
      if (typed[key] !== undefined) limits[key] = typed[key];
    }
    return limits;
  }

  async function saveDialog(/** @type {LimitsDialog} */ d) {
    if (d.saving) return;
    const { errors, limits: typed } = form().checkLimits(d.billing, d.values);
    Object.assign(d, { errors, refused: null });
    const wrong = fieldsOf(d).find((field) => errors[field]);
    if (wrong) {
      syncDialog(d);
      inputOf(d, wrong)?.focus({ preventScroll: true });
      return;
    }
    d.saving = true;
    syncDialog(d);
    const { refused } = await save((list) => {
      const account = accountOf(list, d.id);
      return account ? { accountId: d.id, limits: edited(account.limits, d, typed) } : null;
    });
    d.saving = false;
    if (dialog !== d) return; // closed meanwhile: its account left the list, or the page was left
    if (!refused) { leaveDialog(); return; }
    d.refused = refused;
    page().apply(); // the fields not touched follow the list just read (paintDialog)
    if (!d.el.contains(document.activeElement)) inputOf(d, fieldsOf(d)[0])?.focus({ preventScroll: true }); // Save lost it while disabled
  }

  function paintDialog(/** @type {List | null} */ list) {
    const d = dialog;
    if (!d || !list) return;
    const account = accountOf(list, d.id);
    if (!account) {
      closeDialog();
      focusTab('distribution');
      return;
    }
    if (d.saving) return; // its own save is in the list before its answer
    const now = amountsOf(account.limits);
    for (const field of Object.keys(now)) if (d.values[field] === d.first[field]) d.values[field] = now[field];
    d.first = now;
    const billing = billingOf(account.limits);
    const isOther = !!billing && (d.choosing || billing !== d.billing); // another window said how it is charged
    if (isOther) Object.assign(d, { billing, choosing: false, errors: {} });
    if (isOther || d.language !== I18n.getLanguage()) drawDialog(d, account); else syncDialog(d);
  }

  function close() {
    queue = [];
    refusal = null;
    dragged = null;
    closeDialog();
  }

  window.SettingsAccountsDistribution = {
    bind,
    close,
    paint,
    panelHtml,
  };
})();

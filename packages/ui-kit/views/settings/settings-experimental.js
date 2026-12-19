// @ts-check
// Settings › Advanced › Experimental features (#931): the switches of the features still being tried, all off by default
// (packages/engine/domains/workspace-files/settings.js): Accounts v2 (settings.accountsV2: Agents & CLIs becomes
// Agents and accounts, settings-accounts-v2.js), and the two strategies it offers in Distribution, Alternating
// (accountsAlternating) and Smart (accountsSmart), each with a Beta badge.
// - Alternating and Smart are disabled while Accounts v2 is off, with the reason written; turning Accounts v2 off keeps
//   their saved values.
// - During exclusive use (accounts:list's exclusiveUse, read when the flag is on, again on accounts:changed) Accounts v2
//   is disabled with the reason written. The service refuses the change too (settings:set, channels/app.js): a window
//   that did not hear of the exclusive use shows the refusal under the switch and puts it back on. Nothing turns it off
//   when the exclusive use ends.
// - A press saves at once, through settings:set with only that flag: meanwhile the switch is busy and takes no second
//   press; a refusal shows the service's message and puts back the saved value. Agents & CLIs follows the flag at once
//   (SettingsAccountsV2.apply), and another window through settings:changed.
// - The note: runs in progress keep the value they started with (engine/run/accounts.js reads the flag once).
// The heading and the container are settings-markup.js's (inside data-spage="advanced"); this file draws the rest.
// window.SettingsExperimental:
//   render()   settings.js drew the page, or the settings changed: draws the group and reads the exclusive use again
// data-testid: settings-experimental (the group, settings-markup.js), settings-experimental-accounts-v2, -alternating,
// -smart (the switches' inputs), settings-experimental-beta, settings-experimental-reason-<id> (shown while its switch is
// disabled), settings-experimental-error (a refused change), settings-experimental-note.
(function () {
  /** @typedef {{ id: string, key: string, label: string, help: string, beta: boolean }} Feature */
  /** @type {Feature[]} */
  const FEATURES = [
    { id: 'accounts-v2', key: 'accountsV2', label: 'settings.experimental.accounts_v2', help: 'settings.experimental.accounts_v2_help', beta: false },
    { id: 'alternating', key: 'accountsAlternating', label: 'settings.accounts_v2.dist.alternating', help: 'settings.accounts_v2.dist.alternating_help', beta: true },
    { id: 'smart', key: 'accountsSmart', label: 'settings.accounts_v2.dist.smart', help: 'settings.accounts_v2.dist.smart_help', beta: true },
  ];
  const MAIN = 'accountsV2';

  const html = (/** @type {unknown} */ value) => String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const settings = () => (typeof state === 'object' && state.settings) || {};
  const body = () => /** @type {HTMLElement | null} */ (document.querySelector('#set-experimental-body'));

  /** @type {{ key: string, value: boolean } | null} the change being saved, drawn meanwhile */
  let pending = null;
  /** @type {{ key: string, message: string } | null} the last change the service refused */
  let refused = null;
  let exclusive = false;
  let asked = 0;

  const valueOf = (/** @type {Feature} */ f) => (pending?.key === f.key ? pending.value : settings()[f.key] === true);

  // Why a switch cannot be pressed now (a catalog key), or null
  function reasonOf(/** @type {Feature} */ f) {
    const on = settings()[MAIN] === true;
    if (f.key === MAIN) return on && exclusive ? 'settings.experimental.locked_exclusive' : null;
    return on ? null : 'settings.experimental.needs_v2';
  }

  function rowHtml(/** @type {Feature} */ f) {
    const reason = reasonOf(f);
    const busy = pending?.key === f.key;
    const disabled = !!reason || busy;
    const beta = f.beta ? `<span class="badge set-exp-beta" data-testid="settings-experimental-beta">${t('settings.accounts_v2.dist.beta')}</span>` : '';
    const why = reason ? `<span class="set-exp-reason${f.key === MAIN ? ' warn' : ''}" data-testid="settings-experimental-reason-${f.id}">${t(reason)}</span>` : '';
    const error = refused?.key === f.key ? `<span class="error set-exp-error" role="alert" data-testid="settings-experimental-error">${html(refused.message)}</span>` : '';
    return `
      <label class="s-row" data-exp-row="${f.id}"${busy ? ' aria-busy="true"' : ''}>
        <span class="s-label"><span class="set-exp-name"><b>${t(f.label)}</b>${beta}</span><span>${t(f.help)}</span>${why}${error}</span>
        <span class="switch"><input type="checkbox" data-exp-key="${f.key}" data-testid="settings-experimental-${f.id}" aria-label="${html(t(f.label))}"${valueOf(f) ? ' checked' : ''}${disabled ? ' disabled' : ''} /><span></span></span>
      </label>`;
  }

  function paint() {
    const el = body();
    if (!el) return;
    const focused = /** @type {HTMLElement | null} */ (document.activeElement);
    const refocus = focused && el.contains(focused) ? focused.dataset?.testid : null;
    el.innerHTML = `<div class="s-group">${FEATURES.map(rowHtml).join('')}</div>
      <p class="muted small set-exp-note" data-testid="settings-experimental-note">${t('settings.experimental.note')}</p>`;
    el.querySelectorAll('input[data-exp-key]').forEach((input) => {
      const f = FEATURES.find((x) => x.key === /** @type {HTMLElement} */ (input).dataset.expKey);
      if (f) input.addEventListener('change', () => save(f, /** @type {HTMLInputElement} */ (input).checked));
    });
    if (refocus) /** @type {HTMLElement | null} */ (el.querySelector(`[data-testid="${refocus}"]`))?.focus({ preventScroll: true });
  }

  async function save(/** @type {Feature} */ f, /** @type {boolean} */ value) {
    if (pending) { paint(); return; } // one change at a time: the press is undone
    pending = { key: f.key, value };
    refused = null;
    paint();
    try {
      const next = await api.setSettings({ [f.key]: value });
      if (next && typeof next === 'object') state.settings = next;
    } catch (e) {
      refused = { key: f.key, message: errMsg(e) };
    }
    pending = null;
    paint();
    window.SettingsAccountsV2?.apply(); // Agents & CLIs follows the flag in this window, with no restart
    readExclusive();
  }

  // Exclusive use, from accounts:list: only asked with Accounts v2 on (off, no accounts channel is called)
  async function readExclusive() {
    if (settings()[MAIN] !== true) {
      asked++;
      if (exclusive) { exclusive = false; paint(); }
      return;
    }
    const mine = ++asked;
    /** @type {any} */
    let answer = null;
    try { answer = await api.listAccounts(); } catch { return; }
    if (mine !== asked || !answer?.ok) return;
    const now = !!answer.exclusiveUse;
    if (now !== exclusive) { exclusive = now; paint(); }
  }

  function render() {
    paint();
    readExclusive();
  }

  function start() {
    api.onSettingsChanged?.(() => render()); // interface-language.js has put the new settings in state.settings
    api.onAccountsChanged?.(() => readExclusive());
    render();
  }

  window.SettingsExperimental = { render };
  // Settings' markup is also drawn without the frame, which then starts nothing
  window.PageBoot?.register('runs', start, { layer: 4, name: 'settings experimental' });
})();

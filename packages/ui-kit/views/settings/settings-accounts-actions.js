// @ts-check
// Settings › Agents and accounts (#921): what the owner does on a row: Pause or Resume, and the ⋯ menu with Rename and
// Remove. settings-accounts-v2.js draws the row and the page's regions, and passes the clicks on.
// - Pause is one click: Resume undoes it and the runs in progress finish. Resume waits for the engine's check of the
//   sign-in, the quota and the balance. Remove asks first; the account's folder and history stay.
// - The engine decides when the action is sent: nothing is disabled beforehand, and a refusal says why in the notice above
//   the list (a rename's, in its dialog). After `stale-revision` the list is read again and nothing is sent by itself.
// - A row is busy from the click until the list is read again. Its buttons are then aria-disabled, never `disabled`: a
//   disabled button would lose the focus.
// - The menu and the dialogs are outside the list, so a list drawn again never closes them; they find their row's button by
//   account id. They close when their account is no longer in the list.
// window.SettingsAccountsActions:
//   isBusy(id)                an action on the account is being saved
//   mainHtml(account, nameId), moreHtml(account)   Pause or Resume, and the ⋯ button
//   checkingHtml(id)          the row's line while Resume checks the account
//   noticeHtml(list)          the last action refused or failed
//   onClick(testid, account)  a click on one of the buttons above
//   paint()                   the page was drawn: follows the list and the interface language
//   close()                   closes the menu and the dialogs, with nothing sent
// data-testid: accounts-v2-pause-resume, accounts-v2-more (both with data-account-id), accounts-v2-checking,
// accounts-v2-menu with -rename and -remove; accounts-v2-rename with -name, -refusal, -save, -cancel and -close;
// accounts-v2-notice with -sign-in and -close. The removal's question is the app's confirm-modal.
(function () {
  /** @typedef {{ id: string, name: string, type: string | null, state: string }} Account */
  /** @typedef {'pause' | 'resume' | 'rename' | 'remove'} Action */
  /** @typedef {{ action: Action, id: string, name: string, root: unknown, reason?: string, reasons: string[], message?: string }} Refused */
  /** @typedef {{ id: string, name: string, el: HTMLElement, value: string, invalid: boolean, refused: Refused | null, saving: boolean, language: string }} Renaming */

  const NAME_MAX = 200;
  const TITLE_MAX = 40; // a name in the title of the app's confirm dialog, which does not cut it
  const MAIN = 'accounts-v2-pause-resume'; // one id for both, so the focus stays on the button when it changes
  const MORE = 'accounts-v2-more';
  // the reasons said in the interface language; another one is shown as the service wrote it
  const HOLDS = ['sign-in-again', 'unavailable', 'quota', 'min-balance', 'unknown-balance', 'daily-cap', 'weekly-cap', 'monthly-cap', 'no-limits'];
  const REFUSALS = ['exclusive-use', 'live-run', 'stale-revision'];

  const text = (/** @type {string} */ key, /** @type {Record<string, any>} */ params = {}) => t(`settings.accounts_v2.${key}`, params);
  const say = (/** @type {string} */ key, /** @type {Record<string, any>} */ params = {}) => esc(text(key, params));
  const page = () => window.SettingsAccountsV2;
  const icon = (/** @type {string} */ name) => window.Icons.icon(name);
  const isGone = (/** @type {string} */ id) => !!page().list() && !page().list().accounts.some((/** @type {Account} */ a) => a.id === id);
  const giveFocus = (/** @type {string} */ testid, /** @type {string} */ id) => window.SettingsAccountsAdd.giveFocus(testid, id);

  /** @type {Map<string, Action>} */
  const busy = new Map(); // the accounts an action is being saved on
  /** @type {Refused | null} */
  let notice = null;
  /** @type {{ id: string, el: HTMLElement, bound: { close: () => void } | null } | null} */
  let menu = null;
  /** @type {Renaming | null} */
  let renaming = null;
  /** @type {{ id: string, decline: any } | null} */
  let asking = null; // the removal's question; `decline` answers it, while the modal is still ours

  // ---------- the row ----------

  const attrsOf = (/** @type {string} */ id) => `data-account-id="${esc(id)}"${busy.has(id) ? ' aria-disabled="true"' : ''}`;

  function mainHtml(/** @type {Account} */ { id, state: own }, /** @type {string} */ nameId) {
    const paused = own === 'paused';
    return `<button type="button" class="btn sm btn-icon" data-testid="accounts-v2-pause-resume" ${attrsOf(id)} aria-describedby="${nameId}">${icon(paused ? 'play' : 'pause')}${say(paused ? 'action.resume' : 'action.pause')}</button>`;
  }

  const moreHtml = (/** @type {Account} */ { id, name }) => (
    `<button type="button" class="icon-btn acv2-more" data-testid="accounts-v2-more" ${attrsOf(id)} aria-haspopup="menu" aria-expanded="false" aria-label="${say('action.more', { name })}">${icon('more')}</button>`);

  const checkingHtml = (/** @type {string} */ id) => (busy.get(id) === 'resume'
    ? window.ActivityLine.html({ state: 'running', text: text('action.checking'), testid: 'accounts-v2-checking' }) : '');

  // ---------- the notice ----------

  /** @returns {string[]} */
  function whyNot(/** @type {Refused} */ { reason, reasons, message }) {
    const holds = reasons.filter((r) => HOLDS.includes(r));
    if (holds.length) return holds.map((r) => text(`held.${r}`));
    if (reason && REFUSALS.includes(reason)) return [text(`action_refused.${reason}`)];
    if (reason === 'unknown-account') return [text('refused.unknown-account')];
    return [message || text('no_answer')];
  }

  // What was said of an account no longer holds once it left the list or, for Resume, once it is no longer paused
  function isOver(/** @type {Refused} */ { action, id, root, reason }, /** @type {{ accounts: Account[] } | null} */ list) {
    if (root !== state.ws?.root) return true;
    if (!list || reason === 'stale-revision' || reason === 'unknown-account') return false;
    const account = list.accounts.find((a) => a.id === id);
    return !account || (action === 'resume' && account.state !== 'paused');
  }

  function noticeHtml(/** @type {{ accounts: Account[] } | null} */ list) {
    if (notice && isOver(notice, list)) notice = null;
    if (!notice) return '';
    const { action, id, name, reason, reasons } = notice;
    const why = whyNot(notice).map(esc);
    const account = list?.accounts.find((a) => a.id === id);
    // the app signs in to subscriptions only, as on the row
    const signIn = reasons.includes('sign-in-again') && account && account.type !== 'api'
      ? `<button type="button" class="btn sm" data-testid="accounts-v2-notice-sign-in" data-account-id="${esc(id)}">${say('sign_in_action')}</button>` : '';
    return `<div class="page-alerts"><div class="alert alert-${reason ? 'warning' : 'error'}" role="alert" data-testid="accounts-v2-notice">
        <span class="alert-icon" aria-hidden="true">${icon('alert')}</span>
        <div class="alert-body"><b class="alert-title">${say(`action_failed.${action}`, { name })}</b>${why.length > 1 ? `<ul class="acv2-waits">${why.map((w) => `<li>${w}</li>`).join('')}</ul>` : `<span>${why[0]}</span>`}</div>
        <div class="alert-actions">${signIn}<button type="button" class="icon-btn" data-testid="accounts-v2-notice-close" data-account-id="${esc(id)}" aria-label="${esc(t('common.close'))}">${icon('close')}</button></div>
      </div></div>`;
  }

  function dismiss() {
    if (!notice) return;
    const { action, id } = notice;
    notice = null;
    page().apply();
    giveFocus(['pause', 'resume'].includes(action) ? MAIN : MORE, id);
  }

  function signIn(/** @type {Account} */ account) {
    notice = null; // the sign-in has its own notices
    giveFocus(MAIN, account.id);
    window.SettingsAccountsAdd.signIn(account);
  }

  // ---------- sending ----------

  /**
   * Sends one action on the list on screen and reads the list again; the row is busy until then.
   * @param {Action} action @param {Account} account @param {(revision: number) => Promise<any>} send
   * @returns {Promise<Refused | null>} why it was not done
   */
  async function act(action, { id, name }, send) {
    const root = state.ws?.root;
    busy.set(id, action);
    notice = null;
    page().apply();
    let answer;
    try { answer = await send(page().list()?.revision); } catch (e) { answer = { ok: false, message: errMsg(e) }; }
    // a refusal too: the check of a sign-in is kept, and an old list is the reason of `stale-revision`
    await page().readList();
    busy.delete(id);
    return answer?.ok ? null : { action, id, name, root, reason: answer?.reason, reasons: answer?.reasons ?? [], message: answer?.message };
  }

  function tell(/** @type {Refused | null} */ refused) {
    if (refused) notice = refused;
    page().apply();
    // it is above the list: the row may be far below it
    if (refused) document.querySelector('[data-testid="accounts-v2-notice"]')?.scrollIntoView?.({ block: 'nearest' });
  }

  async function pauseOrResume(/** @type {Account} */ account) {
    const { id } = account;
    tell(await (account.state === 'paused'
      ? act('resume', account, (revision) => api.resumeAccount(revision, id))
      : act('pause', account, (revision) => api.pauseAccount(revision, id))));
  }

  // ---------- the menu ----------

  const moreButton = (/** @type {string} */ id) => /** @type {HTMLElement | undefined} */ (
    [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll(`[data-testid="${MORE}"]`))].find((el) => el.dataset.accountId === id));

  function closeMenu() {
    if (!menu) return;
    const { id, el, bound } = menu;
    menu = null;
    bound?.close();
    el.remove();
    moreButton(id)?.setAttribute('aria-expanded', 'false');
  }

  // Beside the ⋯ button, which may have been drawn again
  function placeMenu() {
    if (!menu) return;
    const button = moreButton(menu.id);
    button?.setAttribute('aria-expanded', 'true');
    window.Menu.place(menu.el.firstElementChild, button);
  }

  function toggleMenu(/** @type {Account} */ { id, name }) {
    const again = menu?.id === id;
    closeMenu();
    if (again) return;
    const el = document.createElement('div');
    el.innerHTML = window.Menu.menuHtml([
      { id: 'rename', iconHtml: icon('pencil'), label: text('action.rename'), testid: 'accounts-v2-menu-rename' },
      { divider: true },
      { id: 'remove', iconHtml: icon('trash'), label: t('common.remove'), danger: true, testid: 'accounts-v2-menu-remove' },
    ], { label: text('action.more', { name }), testid: 'accounts-v2-menu' });
    document.body.appendChild(el);
    const mine = { id, el, bound: /** @type {{ close: () => void } | null} */ (null) };
    menu = mine;
    placeMenu();
    mine.bound = window.Menu.bindLater(el.firstElementChild, {
      anchor: () => moreButton(id),
      onPick: (/** @type {string} */ entry) => pick(entry, id),
      onClose: (/** @type {string} */ why) => {
        closeMenu();
        if (why !== 'outside') giveFocus(MORE, id);
      },
    }, () => menu === mine);
  }

  function pick(/** @type {string} */ entry, /** @type {string} */ id) {
    closeMenu();
    giveFocus(MORE, id); // what the dialog gives the focus back to
    const account = page().list()?.accounts.find((/** @type {Account} */ a) => a.id === id); // its name now
    if (!account) return;
    if (entry === 'rename') openRename(account);
    if (entry === 'remove') remove(account);
  }

  // ---------- rename ----------

  const renameHtml = (/** @type {Renaming} */ { name, value }) => `<form class="modal-card acv2-dialog" novalidate>
      <header class="acv2-dialog-head">
        <h3 id="acv2-rename-title" class="text-cut" title="${esc(name)}">${say('action.rename_title', { name })}</h3>
        <button type="button" class="icon-btn" data-close data-testid="accounts-v2-rename-close" aria-label="${esc(t('common.close'))}">${icon('close')}</button>
      </header>
      <div class="acv2-dialog-body"><div class="field">
        <label for="acv2-rename-name">${say('form.name')}</label>
        <input type="text" id="acv2-rename-name" autocomplete="off" spellcheck="false" maxlength="${NAME_MAX}" data-testid="accounts-v2-rename-name" aria-describedby="acv2-rename-error" value="${esc(value)}">
        <p id="acv2-rename-error" class="small error hidden">${say('invalid.name')}</p>
      </div></div>
      <footer class="acv2-dialog-foot">
        <div class="page-alerts hidden" data-part="refusal"><div class="alert alert-error" role="alert" data-testid="accounts-v2-rename-refusal">
          <span class="alert-icon" aria-hidden="true">${icon('alert')}</span><div class="alert-body"></div>
        </div></div>
        <div class="modal-actions">
          <button type="button" class="btn ghost" data-close data-dialog-cancel data-testid="accounts-v2-rename-cancel">${esc(t('common.cancel'))}</button>
          <button type="submit" class="btn primary" data-testid="accounts-v2-rename-save">${esc(t('common.save'))}</button>
        </div>
      </footer>
    </form>`;

  const fieldOf = (/** @type {Renaming} */ { el }) => /** @type {HTMLInputElement | null} */ (el.querySelector('#acv2-rename-name'));

  // Everything that follows the state, in place: the field keeps its focus and its caret
  function syncRename(/** @type {Renaming} */ r) {
    const { el, invalid, refused, saving } = r;
    const field = fieldOf(r);
    if (field) field.readOnly = saving;
    if (invalid) field?.setAttribute('aria-invalid', 'true'); else field?.removeAttribute('aria-invalid');
    el.querySelector('#acv2-rename-error')?.classList.toggle('hidden', !invalid);
    const body = el.querySelector('.alert-body');
    if (body) body.textContent = refused ? whyNot(refused).join(' ') : '';
    el.querySelector('[data-part="refusal"]')?.classList.toggle('hidden', !refused);
    for (const button of /** @type {NodeListOf<HTMLButtonElement>} */ (el.querySelectorAll('[data-close], [type="submit"]'))) button.disabled = saving;
  }

  function drawRename(/** @type {Renaming} */ r) {
    const held = r.el.contains(document.activeElement);
    r.language = I18n.getLanguage();
    r.el.innerHTML = renameHtml(r);
    syncRename(r);
    if (held) fieldOf(r)?.focus({ preventScroll: true });
  }

  function openRename(/** @type {Account} */ { id, name }) {
    closeRename();
    const el = document.createElement('div');
    el.className = 'modal hidden';
    el.dataset.testid = 'accounts-v2-rename';
    for (const [key, value] of [['role', 'dialog'], ['aria-modal', 'true'], ['aria-labelledby', 'acv2-rename-title']]) el.setAttribute(key, value);
    const r = { id, name, el, value: name, invalid: false, refused: null, saving: false, language: '' };
    renaming = r;
    document.body.appendChild(el);
    drawRename(r);
    el.addEventListener('input', () => {
      Object.assign(r, { value: fieldOf(r)?.value ?? '', invalid: false });
      syncRename(r);
    });
    el.addEventListener('submit', (e) => { e.preventDefault(); saveName(r); });
    el.addEventListener('click', (e) => { if (/** @type {HTMLElement} */ (e.target).closest?.('[data-close]')) leaveRename(); });
    window.Dialog.open(el);
    fieldOf(r)?.select?.();
  }

  function closeRename() {
    if (!renaming) return;
    const { el } = renaming;
    renaming = null;
    window.Dialog.close(el, { restore: false }); // the row may have been drawn again: its button is looked for (giveFocus)
    el.remove();
  }

  function leaveRename() {
    if (!renaming || renaming.saving) return;
    const { id } = renaming;
    closeRename();
    giveFocus(MORE, id);
  }

  async function saveName(/** @type {Renaming} */ r) {
    if (r.saving) return;
    const name = r.value.trim();
    Object.assign(r, { invalid: !name, refused: null });
    syncRename(r);
    if (!name) { fieldOf(r)?.focus({ preventScroll: true }); return; }
    if (name === r.name.trim()) { leaveRename(); return; }
    r.saving = true;
    syncRename(r);
    const account = page().list()?.accounts.find((/** @type {Account} */ a) => a.id === r.id);
    const refused = await act('rename', account ?? r, (revision) => api.renameAccount(revision, r.id, name));
    r.saving = false;
    if (renaming !== r) { tell(refused); return; } // the dialog was closed meanwhile
    tell(null);
    if (refused) {
      r.refused = refused;
      syncRename(r);
      if (!r.el.contains(document.activeElement)) fieldOf(r)?.focus({ preventScroll: true }); // Save lost it while disabled
    } else leaveRename();
  }

  // ---------- remove ----------

  // The row after it, else the one before
  function neighbourOf(/** @type {string} */ id) {
    const ids = page().rowIds();
    const at = ids.indexOf(id);
    return ids[at + 1] ?? ids[at - 1] ?? '';
  }

  async function remove(/** @type {Account} */ account) {
    const { id, name } = account;
    const answer = confirmDialog(text('action.remove_title', { name: window.ToolLabels.cut(name, TITLE_MAX) }), text('action.remove_help'), t('common.remove'));
    asking = { id, decline: document.getElementById('btn-confirm-no')?.onclick };
    const yes = await answer;
    asking = null;
    giveFocus(MORE, id); // the button that opened the question may have been drawn again
    if (!yes) return;
    const next = neighbourOf(id);
    const refused = await act('remove', account, (revision) => api.removeAccount(revision, id));
    tell(refused);
    // the row took the focus with it, unless the owner moved on
    const held = document.activeElement;
    if (!refused && (!held || held === document.body || held.matches('[data-acv2-tab]'))) giveFocus('accounts-v2-row', next);
  }

  // Answers No, unless another question took the app's confirm dialog
  function decline() {
    if (asking && asking.decline && document.getElementById('btn-confirm-no')?.onclick === asking.decline) asking.decline();
    asking = null;
  }

  // ---------- the page ----------

  function onClick(/** @type {string | undefined} */ testid, /** @type {Account | undefined} */ account) {
    if (testid === 'accounts-v2-notice-close') dismiss();
    if (!account || busy.has(account.id)) return;
    if (testid === MAIN) pauseOrResume(account);
    if (testid === MORE) toggleMenu(account);
    if (testid === 'accounts-v2-notice-sign-in') signIn(account);
  }

  function paint() {
    if (asking && isGone(asking.id)) decline();
    if (renaming && isGone(renaming.id)) {
      const { id } = renaming;
      closeRename();
      giveFocus(MORE, id);
    } else if (renaming && renaming.language !== I18n.getLanguage()) drawRename(renaming);
    if (menu && isGone(menu.id)) {
      const { id } = menu;
      closeMenu();
      giveFocus(MORE, id);
    }
    placeMenu();
  }

  function close() {
    closeMenu();
    closeRename();
    decline();
    notice = null;
  }

  window.SettingsAccountsActions = {
    checkingHtml,
    close,
    isBusy: (/** @type {string} */ id) => busy.has(id),
    mainHtml,
    moreHtml,
    noticeHtml,
    onClick,
    paint,
  };
})();

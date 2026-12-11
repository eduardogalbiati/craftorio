// The view registry: a screen in `apps/desktop/renderer/views/<view>/` registers itself, so adding one only
// adds files (its folder; `npm run docs` lists its <script>/<link> lines in index.html).
// load: early (registerView exists before app.js and the views)
//   registerView({ id, nav: { label, icon, order, title, group, tab, lab }, section, menu, markup, modals, mount, show })
// `lab: true` (#215): a screen not finished yet, in the menu only in Developer mode, with a LAB badge.
// `markup` is the screen's whole `<section id="view-<id>" class="view hidden">`, added to the content
// container; `modals` its own dialogs, added to the body; `nav` an entry of the sidebar's menu
// (`.sidebar-menu`, #411), placed before the first entry with a higher `data-order`, else at the menu's end,
// or a list of entries (the Workflows tabs: each opens the screen on its `tab`). An entry's `group`
// (#254, nav-groups.js: plan, code, workflows, ai) puts it under that group's title, which folds.
// `section`: the screen is drawn in another screen's section (the Roadmap, in the Backlog's);
// `menu`: the entry lit on a screen that has none (a project's page lights Settings).
// `panel` (#255): the markup of a screen that is a tab of another one (Analytics, in Home), instead
// of `markup`: that screen places it in its own section, or draws an empty `#view-<id>` placeholder
// when the panel's screen registers later (a front's screen loads after the shell's, phase 3), which
// the panel then takes the place of.
// `mount()` runs once, right after the markup is in place; `show(opts)` each time showView opens it, with
// showView's options (#245: navigation by view id and tab, `showView('settings', { tab: 'budget' })`).
// `fromMenu()`: runs before show() when the sidebar's entry is clicked (not when another screen opens
// it): a screen with a detail of its own goes back to its top level there (Documents: the list).
// #329 the interface language: `markup` may be a function (drawn again when the language changes,
// redrawMarkup); the menu's texts come from the catalog (packages/shared/i18n.js) by key, `nav.<id>`
// (`nav.<id>.<tab>` for a tab, `nav.<id>.title` for the hover text, `nav.group.<id>` for a group's
// title), else the entry's own text, so the views keep their English `nav`; relabelNav repaints them.
// #503 the shell's own icons: index.html marks each with `<span data-icon="name">` (its bell, the drawers'
// close buttons, the terminal dock's buttons…), which fillPageIcons swaps for the kit's icon once the page is
// parsed (any name of Icons.names(); an unknown name is reported, never left empty); every menu entry gives its
// `nav.icon` as the kit's markup (Icons.icon(name)).
const viewRegistry = new Map();

function fillPageIcons(root = document) {
  const names = window.Icons.names();
  for (const el of root.querySelectorAll('[data-icon]')) {
    if (names.includes(el.dataset.icon)) el.outerHTML = window.Icons.icon(el.dataset.icon);
    else console.warn(`index.html: data-icon="${el.dataset.icon}" is not a kit icon (packages/ui-kit/icons.js)`);
  }
}
document.addEventListener?.('DOMContentLoaded', () => fillPageIcons());
const navGroupBoxes = new Map(); // a group's id → the element that holds its entries

// The catalog's text of a key, else `fallback` (a view without a catalog entry keeps its English).
function navText(key, fallback) {
  const text = window.I18n?.t(key);
  return text && text !== key ? text : fallback;
}
const navKey = (id, entry) => (entry.tab ? `nav.${id}.${entry.tab}` : `nav.${id}`);
const markupOf = (markup) => (typeof markup === 'function' ? markup() : markup);

// The first entry of `box` itself with a higher order (a group's entries belong to the group).
const navNext = (box, order) => [...box.querySelectorAll('[data-order]')]
  .find((el) => (el.parentNode || box) === box && Number(el.dataset.order) > order);

// A group's box, created with its title on the group's first entry; the title folds it (remembered).
function navGroupBox(menu, group) {
  if (navGroupBoxes.has(group.id)) return navGroupBoxes.get(group.id);
  const el = document.createElement('div');
  el.className = 'nav-group';
  el.dataset.group = group.id;
  el.dataset.order = String(group.order);
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', navText(`nav.group.${group.id}`, group.title));
  const title = document.createElement('button');
  title.type = 'button';
  title.className = 'nav-group-title';
  title.innerHTML = window.Icons.icon('chevron-down');
  const label = document.createElement('span');
  label.textContent = navText(`nav.group.${group.id}`, group.title);
  title.append(label);
  const box = document.createElement('div');
  box.className = 'nav-group-items';
  const paint = () => {
    const collapsed = window.NavGroups.isCollapsed(group.id, localStorage);
    el.classList.toggle('collapsed', collapsed);
    box.classList.toggle('hidden', collapsed);
    title.setAttribute('aria-expanded', String(!collapsed));
  };
  title.onclick = () => {
    window.NavGroups.setCollapsed(group.id, !window.NavGroups.isCollapsed(group.id, localStorage), localStorage);
    paint();
  };
  paint();
  el.append(title, box);
  menu.insertBefore(el, navNext(menu, group.order) || null);
  navGroupBoxes.set(group.id, box);
  return box;
}

// #330 a language change repaints a drawn markup in place (redrawMarkup): each text node and labelled
// attribute that still shows the previous language's text takes the new one, matched node by node with
// the markup drawn before. What the screen drew since (its lists, states, chats, terminals) stays and
// its show() draws it again, so mount() runs once. A markup whose structure changed, or a page without
// a DOM walker (the tests' stub), draws the screen again and mounts it again. A mount that adds markup
// elsewhere (a drawer in the shell, a dock in another screen) draws it with ViewRegistry.draw(container,
// () => html) to be repainted too.
const LABELLED = ['title', 'placeholder', 'aria-label', 'alt'];
const drawnMarkups = []; // { source, def (a view's own markup), html, nodes: the live nodes in document order }

// the nodes and their element and text descendants, in document order
function nodesOf(tops) {
  const out = [];
  for (const top of tops) {
    out.push(top);
    const walker = document.createTreeWalker(top, 5); // NodeFilter.SHOW_ELEMENT | SHOW_TEXT
    for (let n = walker.nextNode(); n; n = walker.nextNode()) out.push(n);
  }
  return out;
}

function parsedNodes(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  return nodesOf([...tpl.content.childNodes]);
}

/** Puts the new texts on the live nodes still showing the old ones; false when the structure differs. */
function repaintNodes(live, before, after) {
  if (live.length !== after.length || before.length !== after.length) return false;
  if (after.some((n, i) => n.nodeName !== before[i].nodeName || n.nodeName !== live[i].nodeName)) return false;
  after.forEach((n, i) => {
    const el = live[i];
    if (!el.isConnected) return;
    if (n.nodeType === 3) {
      if (el.nodeValue === before[i].nodeValue) el.nodeValue = n.nodeValue;
      return;
    }
    if (n.nodeType !== 1) return; // a comment drawn at a markup's top level: nothing to repaint
    for (const name of LABELLED) {
      const was = before[i].getAttribute(name);
      const now = n.getAttribute(name);
      if (now != null && now !== was && el.getAttribute(name) === was) el.setAttribute(name, now);
    }
  });
  return true;
}

// draws a markup (a string, or a function drawn again in a new language) at the end of container,
// remembering its nodes for a repaint; `def` when it is that view's own markup
function drawInto(container, source, def) {
  const html = markupOf(source);
  const last = container.lastChild;
  container.insertAdjacentHTML('beforeend', html);
  if (typeof document.createTreeWalker !== 'function') return;
  const tops = [];
  for (let n = last ? last.nextSibling : container.firstChild; n; n = n.nextSibling) tops.push(n);
  drawnMarkups.push({ source, def, html, nodes: nodesOf(tops) });
}

function registerView(def) {
  const { id, nav, markup, modals, panel, section } = def;
  if (markup) drawInto(document.querySelector('main.content'), markup, def);
  if (modals) drawInto(document.body, modals);
  // #255 a panel of another screen's section (Analytics in Home) registered after that screen drew
  // its placeholder `#view-<id>` (phase 3: a front's screen loads after the shell's): the panel
  // takes the placeholder's place, so the order the layers load in does not matter
  if (panel && section) {
    const placeholder = document.getElementById?.(`view-${id}`);
    if (placeholder && !placeholder.children?.length && typeof placeholder.insertAdjacentHTML === 'function') {
      placeholder.insertAdjacentHTML('afterend', markupOf(panel));
      placeholder.remove();
    }
  }
  for (const entry of [].concat(nav || [])) {
    const menu = document.querySelector('nav.sidebar .sidebar-menu'); // #411 the sidebar's scrolling part
    const group = entry.group && window.NavGroups.GROUPS.find((g) => g.id === entry.group);
    const box = group ? navGroupBox(menu, group) : menu;
    const btn = document.createElement('button');
    btn.className = 'nav-item';
    btn.dataset.view = id;
    if (entry.tab) btn.dataset.tab = entry.tab;
    btn.dataset.order = String(entry.order);
    if (entry.title) btn.title = navText(`${navKey(id, entry)}.title`, entry.title);
    btn.innerHTML = `${entry.icon || ''}<span>${navText(navKey(id, entry), entry.label)}</span>${entry.lab ? LAB_BADGE : ''}`;
    btn._navEntry = entry;
    if (entry.lab) {
      btn.dataset.lab = '1';
      btn.classList.toggle('hidden', !labShown());
    }
    box.insertBefore(btn, navNext(box, entry.order) || null);
  }
  viewRegistry.set(id, def);
  def.mount?.();
}
window.registerView = registerView;

// #215 lab screens: a view whose nav entry says `lab: true` is not finished yet; its entry shows only
// in Developer mode (app.js developerMode, read when the entry is drawn and on paintLabNav), with
// the LAB badge, and a link to it elsewhere while Developer mode is off (isLabView) shows its lab
// panel in its place (#388, app.js showView): the notice and the switch. A shortcut drawn by another screen (a Home stage or
// row, "Capture an idea", "Enrich in Documents") asks viewAvailable(id) and is left out, or disabled
// with its reason, while its screen is hidden.
// LAB is the same tag in every interface language (the badge is aria-hidden).
const LAB_BADGE = '<span class="nav-badge nav-lab" data-testid="nav-lab-badge" aria-hidden="true">LAB</span>'; // i18n-ignore
const labShown = () => typeof developerMode === 'function' && developerMode();
const isLabView = (id) => [].concat(viewRegistry.get(id)?.nav || []).some((e) => e && e.lab);
/** A screen registered and not hidden as a lab screen (#215): what a shortcut to it asks. */
function viewAvailable(id) { return viewRegistry.has(id) && (!isLabView(id) || labShown()); }
/** Shows (on) or hides the lab entries of the menu (#215). */
function paintLabNav(on) {
  for (const btn of document.querySelectorAll('.nav-item[data-lab]')) btn.classList.toggle('hidden', !on);
}

/** Repaints the menu's texts in the current interface language (#329). */
function relabelNav() {
  for (const btn of document.querySelectorAll('.nav-item[data-view]')) {
    const entry = btn._navEntry;
    if (!entry) continue;
    if (entry.title) btn.title = navText(`${navKey(btn.dataset.view, entry)}.title`, entry.title);
    const span = btn.querySelector(':scope > span');
    if (span) span.innerHTML = navText(navKey(btn.dataset.view, entry), entry.label);
  }
  for (const group of window.NavGroups.GROUPS) {
    const el = document.querySelector(`.nav-group[data-group="${group.id}"]`);
    if (!el) continue;
    const text = navText(`nav.group.${group.id}`, group.title);
    el.setAttribute('aria-label', text);
    const span = el.querySelector('.nav-group-title > span');
    if (span) span.textContent = text;
  }
}

// #23 a screen drawn again keeps what other screens drew into it with ViewRegistry.draw (the Oracle's
// dock on Home) and the classes they put on it: their live nodes move into the new element, with their
// state and handlers, since only the redrawn screen mounts again
function keepDrawnInto(old, now) {
  if (typeof document.createTreeWalker !== 'function') return; // no DOM walker (the tests' stub): nothing drawn was remembered
  for (const cls of old.classList) now.classList.add(cls);
  for (const drawn of drawnMarkups) {
    if (drawn.def) continue;
    for (const n of drawn.nodes) if (n.parentNode === old) now.appendChild(n);
  }
}

/**
 * Puts the screens whose markup or modals are functions in the new language (#329, #330): repainted in
 * place, else (structure changed, no DOM walker) the markup drawn again and mounted again; the screen
 * showing is shown again.
 */
function redrawMarkup() {
  const repainted = new Set();
  for (const drawn of drawnMarkups) {
    if (typeof drawn.source !== 'function') continue;
    const html = drawn.source();
    if (!repaintNodes(drawn.nodes, parsedNodes(drawn.html), parsedNodes(html))) continue;
    drawn.html = html;
    if (drawn.def) repainted.add(drawn.def);
  }
  for (const [id, def] of viewRegistry) {
    if (typeof def.markup !== 'function') continue;
    const old = document.getElementById(`view-${id}`);
    if (!old) continue;
    const hidden = old.classList.contains('hidden');
    if (!repainted.has(def)) {
      const html = def.markup();
      old.insertAdjacentHTML('afterend', html);
      old.remove();
      const drawn = drawnMarkups.find((d) => d.def === def);
      const now = document.getElementById(`view-${id}`);
      if (drawn && now) Object.assign(drawn, { html, nodes: nodesOf([now]) });
      if (now) keepDrawnInto(old, now);
      now?.classList.toggle('hidden', hidden);
      def.mount?.();
    }
    if (!hidden) def.show?.();
  }
}
window.ViewRegistry = {
  available: viewAvailable,
  draw: (container, source) => drawInto(container, source),
  // the registered screens' ids (the smoke checks every screen of the composition registered, scripts/smoke.js)
  has: (id) => viewRegistry.has(id),
  ids: () => [...viewRegistry.keys()],
  isLabView,
  LAB_BADGE,
  paintLabNav,
  redrawMarkup,
  relabelNav,
  repaintNodes,
};

// #245 navigation by view id and tab, out of app.js: showView opens a screen (and passes `opts`, e.g.
// `{ tab }`, to its show()), paintNav lights its menu entry, and a lab screen hidden while Developer mode
// is off shows its lab panel instead (#388, lab-panel.js; labScreenBlocked, labHiddenReason). They read the page's state
// (page-state.js) when called.
// opts (#245): what the screen opens on, passed to its show(): `{ tab }` a tab of Settings or of Workflows
function showView(view, opts) {
  // #388: a toast never follows the person to another screen
  if (view !== state.view) hideToast($('#toast'));
  // #215, #388: a lab screen hidden from the menu, reached by a link elsewhere (a Home card, a
  // notification, a deep link), shows its lab panel in its place: what it is and the switch
  const locked = labScreenBlocked(view);
  state.view = view;
  const def = viewRegistry.get(view);
  // a screen drawn in another one's section (#254: the Roadmap, in the Backlog's)
  const section = locked ? 'lab-locked' : def?.section || view;
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('hidden', v.id !== `view-${section}`));
  window.LabPanel?.toggle(locked ? view : null);
  if (!locked) def?.show?.(opts);
  paintNav();
  window.reportNotifyContext?.(); // the frame tells the engine what the window shows (app.js)
}
// The open screen's menu entry (a screen without one names it in `menu`); a Workflows entry is its tab's.
function paintNav() {
  const lit = viewRegistry.get(state.view)?.menu || state.view;
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active',
    b.dataset.view === lit && (!b.dataset.tab || b.dataset.tab === state.workflowsTab)));
}
/** True when `view` is a lab screen hidden while Developer mode is off (#215); showView then draws its lab panel (#388). */
function labScreenBlocked(view) {
  return !developerMode() && !!window.ViewRegistry?.isLabView(view);
}
/** Why a shortcut to the lab screen `view` is disabled: it names the screen and the switch (#215). */
function labHiddenReason(view) {
  const key = `nav.${view}`;
  const name = t(key);
  return t('settings.execution.developer_lab_hidden', { screen: name && name !== key ? name : view });
}

// The menu's areas (#622, replacing the folding groups of #254/#634): a thin bar of areas (Home, Plan, Build,
// Understand, Projects, Automation; Terminals and Settings at its foot) and, beside it, the menu of the chosen
// area, its screens in order. This list is the only place that says each area, its screens and their order;
// a view's `nav` entry names its area (`area: 'build'`), its label, icon and tooltip, nothing else.
// An area: `id`, `label` (an i18n key), `icon` (a kit icon, icons.js), `foot` (at the bar's foot), `project`
// (its menu shows the project selector: Plan, Build and Understand share the one of current-project.js),
// `groups` (a group's title key; `lab`: its title shows in Developer mode only), `also` (views of the area
// with no item: Analytics is a tab of Home) and `items`. An item opens `view` (on `tab`, a Settings or
// project-settings `section`); `label` (an i18n key) and `icon` name what the view's nav entry does not say
// (a project's tab, a Settings section); `group` puts it under a group's title; `lights`: the view's other
// tabs that light this item (the Workflows screen's Builder and Pipelines).
// Not here, reached another way: the run, its Artifacts and chat, the first-run Setup, the Oracle (its own
// button at the bar's foot), the Supervisor (a drawer), Write & Review and AI Arena (from Documents).
// What matters and Probe (Understand) join when their screens land.
// No DOM here: view-registry.js draws the bar and the menus; areaOf finds the area of a view.
// load: early (view-registry.js reads the areas when the views register)
// Browser: window.NavGroups; Node: module.exports.
(function (root) {
  // Settings' sections, by group: settings-markup.js draws its own menu from these items too
  const SETTINGS = [
    ['app', 'general', 'settings'],
    ['app', 'interface', 'desktop'],
    ['app', 'notifications', 'bell'],
    ['factory', 'agents', 'bot'],
    ['factory', 'execution', 'circle-play'],
    ['factory', 'backlog', 'list'],
    ['factory', 'budget', 'gauge'],
    ['factory', 'oracle', 'eye'],
    ['system', 'data', 'folder'],
    ['system', 'advanced', 'terminal'],
    ['system', 'about', 'info'],
  ];

  const AREAS = [
    { id: 'home', label: 'nav.area.home', icon: 'house', also: ['analytics'], items: [{ view: 'dashboard' }] },
    {
      id: 'plan', label: 'nav.area.plan', icon: 'pencil', project: true,
      items: [{ view: 'inbox' }, { view: 'discovery' }, { view: 'docs' }, { view: 'mockups' }],
    },
    {
      id: 'build', label: 'nav.area.build', icon: 'code', project: true,
      items: [{ view: 'backlog' }, { view: 'roadmap' }, { view: 'pulls', label: 'pulls_preview.list_label' }, { view: 'releases' }],
    },
    {
      // the project's tabs (project.js PV_TABS); Tests opens its Quality tab until it has its own
      id: 'understand', label: 'nav.area.understand', icon: 'eye', project: true,
      items: [
        { view: 'project', tab: 'summary', label: 'project.tab_summary', icon: 'info' },
        { view: 'project', tab: 'security', label: 'project.tab_security', icon: 'lock' },
        { view: 'project', tab: 'quality', label: 'project.tab_quality', icon: 'gauge' },
        { view: 'project', tab: 'quality', label: 'nav.item.tests', icon: 'circle-check' },
        { view: 'project', tab: 'runs', label: 'nav.item.activity', icon: 'history' },
        { view: 'project', tab: 'code', label: 'nav.item.code_map', icon: 'layers' },
        { view: 'project', tab: 'conflicts', label: 'project.conflict_map', icon: 'git-merge' },
        { view: 'project', tab: 'reports', label: 'project.tab_reports', icon: 'file-stack' },
      ],
    },
    {
      // All projects, then the chosen one's settings (project-settings.js SECTIONS)
      id: 'projects', label: 'nav.area.projects', icon: 'folder',
      items: [
        { view: 'projects', label: 'nav.item.all_projects' },
        { view: 'project', tab: 'settings', section: 'workflows', label: 'nav.item.how_it_works', icon: 'flow' },
        { view: 'project', tab: 'settings', section: 'general', label: 'settings.tabs.general', icon: 'settings' },
        { view: 'project', tab: 'settings', section: 'advanced', label: 'settings.tabs.advanced', icon: 'sliders' },
      ],
    },
    {
      id: 'automation', label: 'nav.area.automation', icon: 'flow',
      groups: { developer: { label: 'nav.group.developer', lab: true } },
      items: [
        { view: 'workflows', tab: 'runs' },
        { view: 'workflows', tab: 'definitions', label: 'workflows.workflows', icon: 'flow', lights: ['builder', 'pipelines'] },
        { view: 'agents' },
        { view: 'skills' },
        { view: 'nightwatch' },
        { view: 'usage' },
        { view: 'errors', group: 'developer' },
      ],
    },
    { id: 'terminals', label: 'nav.area.terminals', icon: 'terminal', foot: true, items: [{ view: 'sessions' }] },
    {
      id: 'settings', label: 'nav.area.settings', icon: 'settings', foot: true,
      groups: Object.fromEntries(['app', 'factory', 'system'].map((g) => [g, { label: `settings.nav.${g}` }])),
      items: SETTINGS.map(([group, tab, icon]) => ({ view: 'settings', tab, group, label: `settings.tabs.${tab}`, icon })),
    },
  ];

  /** The id of the area that holds `view` (an item of it, or one of its `also`), else null: a screen with no place. */
  function areaOf(view) {
    const area = AREAS.find((a) => a.items.some((i) => i.view === view) || (a.also || []).includes(view));
    return area ? area.id : null;
  }

  const api = { AREAS, areaOf };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.NavGroups = api;
})(typeof window !== 'undefined' ? window : globalThis);

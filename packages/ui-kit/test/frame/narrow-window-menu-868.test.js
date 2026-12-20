// #868: at the window's minimum width (1100 px) the bar of areas and the area menu (~280 px) left
// the screens ~820 px, so Workflows › Runs, Errors and Discovery scrolled sideways or cut their
// buttons. Below 1200 px the area menu folds on its own, without touching the saved preference
// (craftorio.menu.collapsed), and opens again when the window widens. The whole page is loaded
// (agent-chat-page-harness.js) with a fake viewport: matchMedia answers min-width / max-width
// queries from its width, and resize() fires each query's change listeners and the window's resize.
const test = require('node:test');
const assert = require('node:assert/strict');

function fakeViewport(width) {
  const view = { width, lists: [] };
  const evaluate = (query) => {
    const max = /max-width:\s*(\d+(?:\.\d+)?)px/.exec(query);
    const min = /min-width:\s*(\d+(?:\.\d+)?)px/.exec(query);
    return (!max || view.width <= Number(max[1])) && (!min || view.width >= Number(min[1]));
  };
  view.matchMedia = (query) => {
    const listeners = new Set();
    const mql = {
      media: query,
      matches: evaluate(query),
      onchange: null,
      addEventListener: (type, fn) => { if (type === 'change') listeners.add(fn); },
      removeEventListener: (type, fn) => { if (type === 'change') listeners.delete(fn); },
      addListener: (fn) => listeners.add(fn),
      removeListener: (fn) => listeners.delete(fn),
      _fire() {
        const was = mql.matches;
        mql.matches = evaluate(query);
        if (was === mql.matches) return;
        const ev = { matches: mql.matches, media: query };
        for (const fn of [...listeners]) fn(ev);
        mql.onchange?.(ev);
      },
    };
    view.lists.push(mql);
    return mql;
  };
  return view;
}

async function loadAt(width) {
  const { loadPage } = require('../agent-chat-page-harness');
  const view = fakeViewport(width);
  const page = await loadPage({ window: { innerWidth: width, matchMedia: view.matchMedia } });
  const resize = async (w) => {
    view.width = w;
    page.sandbox.innerWidth = w;
    for (const mql of view.lists) mql._fire();
    page.sandbox.dispatchEvent(new page.dom.classes.Event('resize'));
    await new Promise((r) => setTimeout(r, 0));
  };
  const toggle = page.$('[data-testid="area-menu-toggle"]');
  assert.ok(toggle, 'the area menu has its toggle (view-registry.js drawMenuControls)');
  return { page, toggle, resize, shell: toggle.closest('.shell') };
}

test('at the minimum window width (1100 px) the area menu starts folded, the saved preference untouched', async () => {
  const { page, toggle, shell } = await loadAt(1100);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false', 'the area menu is open at 1100 px: the screens get ~820 px');
  assert.ok(shell.classList.contains('menu-collapsed'), '.shell has menu-collapsed at 1100 px');
  assert.notEqual(page.sandbox.localStorage.getItem('craftorio.menu.collapsed'), '1', 'folding for the width saved the preference');
});

test('a wide window (1366 px) keeps the area menu open', async () => {
  const { toggle } = await loadAt(1366);
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
});

test('opening the menu by hand in a narrow window lasts until the width changes; the saved choice of a wide one stays', async () => {
  const { page, toggle, resize } = await loadAt(1366);
  toggle.click();
  assert.equal(page.sandbox.localStorage.getItem('craftorio.menu.collapsed'), '1', 'a wide window saves the user\'s choice');
  await resize(1100);
  toggle.click();
  assert.equal(toggle.getAttribute('aria-expanded'), 'true', 'the toggle opens the menu in a narrow window too');
  assert.equal(page.sandbox.localStorage.getItem('craftorio.menu.collapsed'), '1', 'opening it there overwrote the saved choice');
  await resize(1366);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false', 'back in a wide window the saved choice (folded) applies');
});

test('narrowing the window below 1200 px folds the menu; widening it opens the menu again', async () => {
  const { page, toggle, resize } = await loadAt(1366);
  await resize(1100);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false', 'the menu stayed open after narrowing to 1100 px');
  await resize(1366);
  assert.equal(toggle.getAttribute('aria-expanded'), 'true', 'the menu stayed folded after widening to 1366 px');
  assert.notEqual(page.sandbox.localStorage.getItem('craftorio.menu.collapsed'), '1');
});

// Scrolls an element into view when a live event may redraw it meanwhile: the roadmap's cards are drawn again
// on every event, and a plain scrollIntoViewIfNeeded then fails with "Element is not attached to the DOM".
// The locator is looked up again until the scroll lands (or `timeout` ends, with Playwright's own error).
//   await scrollTo(locator)

const { expect } = require('@playwright/test');

const scrollTo = (locator, timeout = 15000) => expect(async () => {
  await locator.scrollIntoViewIfNeeded({ timeout: 2000 });
}).toPass({ timeout });

module.exports = { scrollTo };

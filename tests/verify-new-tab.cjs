const assert = require('node:assert/strict');

module.exports = async function verifyNewTab(tab, expected) {
  // Chrome can start chrome.tabs.create navigations before Playwright attaches
  // its context routes. DNS is deliberately disabled, so in that case verify
  // the exact attempted destination before reloading through the local fixture.
  const errorPage = 'chrome-error://chromewebdata/';
  await tab.waitForURL(url => url.href === expected || url.href === errorPage);
  if (tab.url() === errorPage) {
    const session = await tab.context().newCDPSession(tab);
    const {frameTree} = await session.send('Page.getFrameTree');
    await session.detach();
    assert.equal(frameTree.frame.unreachableUrl, expected);
    assert.equal((await tab.reload()).status(), 200);
  }
  assert.equal(tab.url(), expected);
  await tab.locator('#app').waitFor({state:'attached'});
};

const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

const { FRIENDS } = h;

describe('friends', { timeout: 600000 }, () => {
  let site;
  before(async () => { site = await h.start(); });
  after(async () => { await site?.stop(); });
  afterEach(async () => { assert.deepEqual(await site.reset(), [], 'errors thrown by the pages'); });

  /** Two phones that are already friends: Ana and Rui. */
  async function pair(urlA, urlB) {
    const a = await site.phone(urlA);
    const b = await site.phone(urlB);
    const idA = await h.setNick(a, 'Ana');
    const idB = await h.setNick(b, 'Rui');
    await h.befriend(a, idA, b, idB);
    return { a, b, idA, idB };
  }

  it('keeps the nickname and code after a reload', async () => {
    const page = await site.phone();
    const id = await h.setNick(page, '  Ana   Maria  ');
    assert.match(id, /^[A-HJKMNP-Z2-9]{8}$/);
    await page.reload();
    assert.deepEqual(await h.stored(page, 'profile'), { id, nick: 'Ana Maria' });
  });

  it('shows a request, and each other online once both have added', async () => {
    const a = await site.phone();
    const b = await site.phone();
    await h.setNick(a, 'Ana');
    const idB = await h.setNick(b, 'Rui');
    await h.typeFriendCode(a, idB);
    await h.openFriends(b);
    await b.waitForSelector(`${FRIENDS} li.request`);
    await a.waitForSelector('text=Has not added you yet');
    await b.click(`${FRIENDS} li.request .add`);
    await a.waitForSelector(`${FRIENDS} li.online`);
    await b.waitForSelector(`${FRIENDS} li.online`);
  });

  it('offers the friend of an invite link', async () => {
    const a = await site.phone();
    const idA = await h.setNick(a, 'Ana');
    const b = await site.phone(`${site.HOME}?friend=${idA}&name=Ana`);
    await b.fill('#friends-nick', 'Rui');
    await b.press('#friends-nick', 'Enter');
    await b.click(`${FRIENDS} li.request .add`);
    await h.openFriends(a);
    await a.waitForSelector(`${FRIENDS} li.request`);
  });

  it('shows a friend offline once they close the page', async () => {
    const { a, b } = await pair();
    await b.close();
    await a.waitForSelector(`${FRIENDS} li.offline`);
  });

  it('lets a request to play be rejected or cancelled', async () => {
    const { a, b } = await pair(site.GAME);
    await h.closeDialogs(b);

    await h.openFriends(a);
    await a.click(`${FRIENDS} li .play`);
    await b.click('.friends-ask[open] .reject');
    await a.waitForSelector('text=Rui said no');

    await a.click(`${FRIENDS} li .play`);
    await b.waitForSelector('.friends-ask[open]');
    await a.click(`${FRIENDS} .cancel`);
    await b.waitForFunction(() => !document.querySelector('.friends-ask').open);
    await h.online(a, 'idle');
  });

  for (const [where, url] of [['the games page', 'HOME'], ['the game', 'GAME']]) {
    it(`starts a match when a request is accepted on ${where}`, async () => {
      const { a, b } = await pair(site.GAME, site[url]);
      await h.closeDialogs(b);
      await h.openFriends(a);
      await a.click(`${FRIENDS} li .play`);
      // One menu: while a friend is being asked, there is no match code to show.
      await b.waitForSelector('.friends-ask[open]');
      assert.equal(await a.locator('.online-panel').isVisible(), false);
      await b.click('.friends-ask[open] .accept');
      await h.online(a, 'connected');
      await h.online(b, 'connected');
      // The scoreboard names the friend.
      await a.waitForSelector('.team.away .name:text-is("Rui")');
      await b.waitForSelector('.team.home .name:text-is("Ana")');
    });
  }

  it('does not recognise somebody using a friend code without the key', async () => {
    const { a, b, idA } = await pair();
    assert.ok((await h.stored(a, 'keys')), 'a key was agreed');
    const profile = await h.stored(b, 'profile');
    await b.close();
    await a.waitForSelector(`${FRIENDS} li.offline`);

    const impostor = await site.phone();
    await impostor.evaluate(([me, friend]) => {
      localStorage.setItem('joguinhos:profile', JSON.stringify(me));
      localStorage.setItem('joguinhos:friends', JSON.stringify([{ id: friend, nick: 'Ana' }]));
      localStorage.setItem('joguinhos:keys', JSON.stringify({ [friend]: { key: '0'.repeat(64), ok: true } }));
    }, [profile, idA]);
    await impostor.reload();

    await a.waitForSelector('text=Not recognised');
    assert.equal(await a.locator(`${FRIENDS} li.online`).count(), 0);
  });

  it('makes friends from a match by code, sharing a key', async () => {
    const a = await site.phone(site.GAME);
    const b = await site.phone(site.GAME);
    await h.setNick(a, 'Ana');
    await h.setNick(b, 'Rui');
    await h.matchByCode(a, b, site.GAME);

    await a.click('.friends-dialog[open] .befriend');
    await b.click('.befriend:text-is("Accept Ana as a friend")');

    for (const page of [a, b]) {
      await page.goto(site.HOME);
      await h.openFriends(page);
      await page.waitForSelector(`${FRIENDS} li.online`);
    }
    const [keyA, keyB] = [await h.stored(a, 'keys'), await h.stored(b, 'keys')].map((keys) => Object.values(keys)[0]);
    assert.match(keyA.key, /^[0-9a-f]{64}$/);
    assert.deepEqual(keyA, keyB);
  });
});

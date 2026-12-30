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
    await b.waitForSelector('text=Ana wants to be your friend. Save a nickname, then tap Add.');
    await b.fill('#friends-nick', 'Rui');
    await b.press('#friends-nick', 'Enter');
    await b.click(`${FRIENDS} li.request .add`);
    await h.openFriends(a);
    await a.waitForSelector(`${FRIENDS} li.request`);
  });

  it('keeps a log of the connections, with no keys in it', async () => {
    const { a, b } = await pair();
    await b.close();
    await a.waitForFunction(() => localStorage.getItem('joguinhos:log').includes('Rui: Offline'));
    await h.openFriends(a);
    await a.click(`${FRIENDS} .log summary`);
    await a.waitForFunction(() => document.querySelector('.log textarea').value.includes('Rui: Offline'));
    const text = await a.inputValue(`${FRIENDS} .log textarea`);
    assert.match(text, /connection open/);
    assert.match(text, /; version unpublished; relay/);
    assert.match(text, /runs version unpublished/);
    assert.match(text, /Rui: Online/);
    for (const { key } of Object.values(await h.stored(a, 'keys'))) assert.ok(!text.includes(key));
    await h.openFriends(a);
    assert.ok(await a.isHidden(`${FRIENDS} .log .copy`), 'folded again when the menu reopens');
  });

  it('asks again when somebody removed adds you again', async () => {
    const { a, b, idA } = await pair();
    const remove = async (page) => {
      await h.openFriends(page);
      await page.click(`${FRIENDS} li .remove`);
      await page.click(`${FRIENDS} li .remove`);
    };
    // Removed on one side only: the other one still calling does not ask again.
    await remove(a);
    await b.waitForSelector('text=Has not added you yet', { state: 'attached' });
    await a.waitForTimeout(7000);
    assert.deepEqual(await h.stored(a, 'requests'), []);
    // Removed on both, and added again from an invite link.
    await remove(b);
    await b.goto(`${site.HOME}?friend=${idA}&name=Ana`);
    await b.click(`${FRIENDS} li.request .add`);
    await h.openFriends(a);
    await a.click(`${FRIENDS} li.request .add`);
    await a.waitForSelector(`${FRIENDS} li.online`);
    await b.waitForSelector(`${FRIENDS} li.online`);
  });

  it('shows a friend offline once they close the page', async () => {
    const { a, b } = await pair();
    await b.close();
    await a.waitForSelector(`${FRIENDS} li.offline`);
  });

  it('connects the tab in use, when there are several', async () => {
    const { a, b } = await pair();
    const second = await b.context().newPage();
    await second.goto(site.HOME);
    await h.openFriends(second);
    await second.waitForSelector(`${FRIENDS} li.online`);
    await h.openFriends(a);
    await a.waitForSelector(`${FRIENDS} li.online`);
    await b.waitForSelector(`${FRIENDS} .notice:text-is("Friends are open in another tab.")`, { state: 'attached' });
    // Both in view: the one left alone does not take it back by itself.
    await second.waitForTimeout(8000);
    assert.equal(await b.locator(`${FRIENDS} li.online`).count(), 0);
    assert.equal(await second.locator(`${FRIENDS} li.online`).count(), 1);
    // Touching it does.
    await h.openFriends(b);
    await b.waitForSelector(`${FRIENDS} li.online`);
    await second.waitForSelector('text=Friends are open in another tab.');
    // And it passes on when that one closes.
    await b.close();
    await second.waitForSelector(`${FRIENDS} li.online`);
  });

  it('keeps a match going when another tab takes over', async () => {
    const { a, b } = await pair(site.GAME, site.GAME);
    await h.closeDialogs(b);
    await h.playWithFriend(a, b);
    const second = await b.context().newPage();
    await second.goto(site.HOME);
    await h.openFriends(second);
    await second.waitForSelector(`${FRIENDS} li.online`);
    await second.waitForTimeout(5000);
    await h.online(a, 'connected');
    await h.online(b, 'connected');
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

  it('says when a friend is there but the networks cannot connect', async () => {
    // Only a relay is allowed, and the tests have none.
    const phone = async () => {
      const page = await site.phone();
      await page.context().addInitScript(() => {
        window.RTCPeerConnection = class extends window.RTCPeerConnection {
          constructor(config) { super({ ...config, iceTransportPolicy: 'relay' }); }
        };
      });
      await page.reload();
      return page;
    };
    const a = await phone();
    const b = await phone();
    const idA = await h.setNick(a, 'Ana');
    const idB = await h.setNick(b, 'Rui');
    await h.typeFriendCode(a, idB);
    await h.typeFriendCode(b, idA);
    for (const page of [a, b]) await page.waitForSelector('text=Cannot connect from this network');
    // Once they leave, they are only offline.
    await b.close();
    await a.waitForSelector(`${FRIENDS} li small:text-is("Offline")`);
  });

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

  it('starts again, by removing and adding, when the key was lost', async () => {
    const { a, b, idA, idB } = await pair();
    await b.evaluate(() => localStorage.removeItem('joguinhos:keys'));
    await b.evaluate((id) => localStorage.setItem('joguinhos:keys', JSON.stringify({ [id]: { key: '0'.repeat(64), ok: true } })), idA);
    await b.reload();
    for (const page of [a, b]) {
      await h.openFriends(page);
      await page.waitForSelector('text=Not recognised');
    }
    for (const page of [a, b]) {
      await page.click(`${FRIENDS} li .remove`);
      await page.click(`${FRIENDS} li .remove:text-is("Remove?")`);
    }
    await h.befriend(a, idA, b, idB);
  });
});

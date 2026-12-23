const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

describe('online match', { timeout: 600000 }, () => {
  let site;
  before(async () => { site = await h.start(); });
  after(async () => { await site?.stop(); });
  afterEach(async () => { assert.deepEqual(await site.reset(), [], 'errors thrown by the pages'); });

  async function match() {
    const host = await site.phone(site.GAME);
    const guest = await site.phone(site.GAME);
    const idHost = await h.setNick(host, 'Ana');
    const idGuest = await h.setNick(guest, 'Rui');
    await h.befriend(host, idHost, guest, idGuest);
    await h.closeDialogs(guest);
    await h.playWithFriend(host, guest);
    await h.closeDialogs(host);
    await h.closeDialogs(guest);
    return { host, guest };
  }

  // The host takes the first kick-off, and Go waits for its pass.
  const planPass = (page) => page.evaluate(() => {
    window.Football.setBallPlan(300, 220);
    window.Football.controls.update();
  });

  const turn = (page, n) => page.waitForSelector(`.scoreboard .turn:text-is("Turn ${n}")`);

  it('plays a turn once both have pressed Go', async () => {
    const { host, guest } = await match();
    await planPass(host);
    await guest.click('.go');
    await host.waitForSelector('.team.away .name:text-is("Ready ✓")');
    await host.click('.go');
    await turn(host, 2);
    await turn(guest, 2);
  });

  it('ends the match for both when one leaves', async () => {
    const { host, guest } = await match();
    await h.openFriends(guest);
    await guest.click('.online-panel .leave');
    await h.online(host, 'idle');
    await host.waitForSelector('text=The other player left');
  });

  it('keeps the match and reconnects after the link drops', async () => {
    const { host, guest } = await match();
    // Cut the link under PeerJS's feet, without saying goodbye.
    await guest.evaluate(() => {
      window.FootballOnline.timing.retry = 1000;
      window.connections.forEach((c) => c.close());
    });
    await h.online(guest, 'reconnecting');
    await h.online(guest, 'connected');
    await h.online(host, 'connected');
    await h.closeDialogs(host);
    await h.closeDialogs(guest);
    await planPass(host);
    await guest.click('.go');
    await host.click('.go');
    await turn(host, 2);
    await turn(guest, 2);
  });

  it('says when the match is not there', async () => {
    const page = await site.phone(`${site.GAME}?join=ZZZZZ`);
    await page.waitForSelector('text=Could not connect to your friend.');
  });
});

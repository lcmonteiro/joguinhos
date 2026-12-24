const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

describe('energy', { timeout: 120000 }, () => {
  let site;
  before(async () => { site = await h.start(); });
  after(async () => { await site?.stop(); });
  afterEach(async () => { assert.deepEqual(await site.reset(), [], 'errors thrown by the pages'); });

  it('falls with long runs, comes back with short ones and limits the run', async () => {
    const page = await site.phone(site.GAME);
    const result = await page.evaluate(() => {
      const F = window.Football;
      const p = window.FootballScene.scene.players[1];
      const reach = () => {
        const to = F.limitPlayer(p, p.x + 500, p.y);
        return to ? Math.round(to.x - p.x) : 0;
      };
      p.heading = 0;
      const after = (run) => F.energyAfter(p, run ? { x: p.x + run, y: p.y } : undefined);
      // 150 is the longest run there is: straight ahead at full energy.
      const out = { full: reach(), sprint: after(150), half: after(75), side: F.energyAfter(p, { x: p.x, y: p.y + 97.5 }) };
      p.energy = 0.5;
      Object.assign(out, { tired: reach(), rest: after(0), jog: after(37.5), allOut: after(75) });
      p.energy = 0;
      Object.assign(out, { empty: reach(), recover: after(0) });
      F.kickoff('home');
      out.fresh = p.energy;
      return out;
    });
    assert.deepEqual(result, { full: 150, sprint: 0.8, half: 1, side: 0.94, tired: 75, rest: 0.7, jog: 0.6, allOut: 0.5, empty: 0, recover: 0.2, fresh: 1 });
  });

  it('shortens passes and shots less than runs', async () => {
    const page = await site.phone(site.GAME);
    const result = await page.evaluate(() => {
      const F = window.Football;
      const { ball } = window.FootballScene.scene;
      const p = F.holder();
      // Straight ahead of him.
      const reach = (energy) => {
        p.energy = energy;
        return Math.round(F.kickReach(ball.x + Math.cos(p.heading) * 100, ball.y + Math.sin(p.heading) * 100));
      };
      return [reach(1), reach(0.5), reach(0)];
    });
    assert.deepEqual(result, [300, 240, 180]);
  });

  it('is the same on both phones of an online match', async () => {
    const [a, b] = [await site.phone(site.GAME), await site.phone(site.GAME)];
    const [idA, idB] = [await h.setNick(a, 'Ana'), await h.setNick(b, 'Bia')];
    await h.befriend(a, idA, b, idB);
    await h.closeDialogs(b);
    await h.playWithFriend(a, b);
    await h.closeDialogs(a);
    await h.closeDialogs(b);
    await a.evaluate(() => {
      const F = window.Football;
      const { players, ball } = window.FootballScene.scene;
      const p = players[1];
      F.setPlayerPlan(p, p.x + 500, p.y);
      F.setBallPlan(ball.x - 100, ball.y - 40);
    });
    await a.evaluate(() => window.FootballPlay.go());
    await b.evaluate(() => window.FootballPlay.go());
    const energies = (page) => page.evaluate(() => window.FootballScene.scene.players.map((p) => p.energy));
    for (const page of [a, b]) await page.waitForFunction(() => window.Football.match.turn === 2 && window.Football.match.phase === 'plan');
    const host = await energies(a);
    assert.ok(host[1] < 1);
    assert.deepEqual(await energies(b), host);
  });
});

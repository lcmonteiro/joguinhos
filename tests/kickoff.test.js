const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

describe('kick-off', { timeout: 120000 }, () => {
  let site;
  before(async () => { site = await h.start(); });
  after(async () => { await site?.stop(); });
  afterEach(async () => { assert.deepEqual(await site.reset(), [], 'errors thrown by the pages'); });

  /** Sets a kick-off for `team` and reports what its kicker may do. */
  const kickOff = (page, team) => page.evaluate((side) => {
    const F = window.Football;
    const { players, ball } = window.FootballScene.scene;
    F.clearPlans();
    F.kickoff(side);
    const k = F.match.kicker;
    const own = side === 'home' ? -1 : 1; // the direction of the kicker's own half
    return {
      team: k.team,
      beyondBall: (ball.x - k.x) * own,
      facing: Math.round(Math.cos(k.heading) * own),
      move: F.limitPlayer(k, k.x + 80 * own, k.y),
      forward: (F.limitBall(ball.x - 200 * own, ball.y - 100).x - ball.x) * own,
      mate: players.filter((p) => p.team === side && !p.keeper && p !== k)
        .some((p) => { const to = F.forcedPass(); return Math.hypot(p.x - to.x, p.y - to.y) < 1; }),
    };
  }, team);

  for (const team of ['home', 'away']) {
    it(`has the ${team} kicker face his own half and only pass`, async () => {
      const page = await site.phone(site.GAME);
      const result = await kickOff(page, team);
      assert.equal(result.team, team);
      assert.ok(result.beyondBall > 0, 'the ball is in front of him, towards his half');
      assert.equal(result.facing, 1);
      assert.equal(result.move, null);
      assert.ok(result.forward >= 0, 'the ball cannot be played forward');
      assert.ok(result.mate, 'with no target it goes to a team-mate');
    });
  }

  it('passes the ball even when nothing was planned', async () => {
    const page = await site.phone(site.GAME);
    const after = await page.evaluate(() => {
      const { players, ball } = window.FootballScene.scene;
      const kicker = window.Football.match.kicker;
      const from = { x: ball.x, y: ball.y };
      window.FootballPlay.playInstant();
      return {
        moved: Math.hypot(ball.x - from.x, ball.y - from.y),
        holder: players.indexOf(window.Football.holder()),
        kicker: players.indexOf(kicker),
        left: window.Football.match.kicker,
      };
    });
    assert.ok(after.moved > 40);
    assert.notEqual(after.holder, after.kicker);
    assert.equal(after.left, null);
  });
});

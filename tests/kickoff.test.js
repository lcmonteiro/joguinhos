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
        .some((p) => { const to = F.forcedBall(); return Math.hypot(p.x - to.x, p.y - to.y) < 1; }),
    };
  }, team);

  for (const team of ['home', 'away']) {
    it(`has the ${team} kicker face his own half and pass it there`, async () => {
      const page = await site.phone(site.GAME);
      const result = await kickOff(page, team);
      assert.equal(result.team, team);
      assert.ok(result.beyondBall > 0, 'the ball is in front of him, towards his half');
      assert.equal(result.facing, 1);
      assert.ok(result.move, 'he may plan a run of his own');
      assert.ok(result.forward >= 0, 'the ball cannot be played forward');
      assert.ok(result.mate, 'with no target it goes to a team-mate');
    });
  }

  it('keeps Go disabled until the pass is planned, then lets the taker run too', async () => {
    const page = await site.phone(site.GAME);
    assert.ok(await page.isDisabled('.go'));
    const after = await page.evaluate(() => {
      const F = window.Football;
      const { ball } = window.FootballScene.scene;
      const kicker = F.match.kicker;
      const from = { x: ball.x, y: ball.y };
      const start = { x: kicker.x, y: kicker.y };
      const early = window.FootballPlay.playInstant();
      F.setPlayerPlan(kicker, kicker.x, kicker.y + 100);
      F.setBallPlan(ball.x - 100, ball.y - 40);
      F.controls.update();
      const enabled = !document.querySelector('.go').disabled;
      window.FootballPlay.playInstant();
      return {
        early, enabled,
        passed: Math.hypot(ball.x - from.x, ball.y - from.y),
        ran: Math.hypot(kicker.x - start.x, kicker.y - start.y),
        left: F.match.kicker,
      };
    });
    assert.equal(after.early, false);
    assert.ok(after.enabled);
    assert.ok(after.passed > 40);
    assert.ok(after.ran > 40);
    assert.equal(after.left, null);
  });
});

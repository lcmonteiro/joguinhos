const { describe, it, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');

describe('kick-off', { timeout: 600000 }, () => {
  let site;
  before(async () => { site = await h.start(); });
  after(async () => { await site?.stop(); });
  afterEach(async () => { assert.deepEqual(await site.reset(), [], 'errors thrown by the pages'); });

  const look = (page) => page.evaluate(() => {
    const { match } = window.Football;
    const { players, ball } = window.FootballScene.scene;
    const taker = match.kickoffBy;
    return { ball: [ball.x, ball.y], taker: taker && { i: players.indexOf(taker), x: taker.x, y: taker.y, heading: taker.heading } };
  });

  it('has the kicker face their own half, stay put and pass', async () => {
    const page = await site.phone(site.GAME);
    const start = await look(page);
    assert.ok(start.taker.x > start.ball[0], 'stands across the halfway line');
    assert.equal(Math.abs(start.taker.heading), Math.PI, 'faces their own goal');
    const plans = await page.evaluate(() => {
      const F = window.Football;
      return {
        move: F.limitPlayer(F.match.kickoffBy, 300, 100),
        dribble: F.limitBall(380, 260),        // too short to be a pass
        forward: F.limitBall(600, 260),        // behind the kicker's back
        back: F.limitBall(250, 260),
      };
    });
    assert.equal(plans.move, null);
    assert.equal(plans.dribble, null);
    assert.equal(plans.forward, null);
    assert.ok(plans.back.x < start.ball[0]);
    // Pressing Go with nothing planned still passes it.
    await page.evaluate(() => window.FootballPlay.playInstant());
    const end = await look(page);
    assert.equal(end.taker, null);
    assert.ok(Math.hypot(end.ball[0] - start.ball[0], end.ball[1] - start.ball[1]) > 50, 'the ball left the kicker');
  });
});

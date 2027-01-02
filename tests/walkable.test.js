// The outline of where a player can run: it leaves out what he may not reach.
const test = require('node:test');
const assert = require('node:assert');
const { start } = require('./helpers');

let site;
test.before(async () => { site = await start(); });
test.after(() => site.stop());
test.afterEach(async () => assert.deepStrictEqual(await site.reset(), []));

test('the reach of an opponent stops at the circle around a restart', async () => {
  const page = await site.phone(site.GAME);
  const { nearest, radius, ahead } = await page.evaluate(() => {
    const F = window.Football;
    const p = window.FootballScene.scene.players[1];
    p.heading = 0;
    F.match.zone = { x: p.x + 100, y: p.y, team: 'away' };
    const edge = F.walkable(p);
    const to = ({ x, y }) => Math.hypot(x - F.match.zone.x, y - F.match.zone.y);
    return { nearest: Math.min(...edge.map(to)), radius: F.constants.BACK_OFF, ahead: edge[0].x - p.x };
  });
  assert.ok(nearest >= radius, `inside the circle: ${nearest}`);
  assert.ok(ahead <= 100 - radius, `straight ahead he stops at the circle: ${ahead}`);
});

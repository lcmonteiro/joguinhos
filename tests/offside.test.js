// The offside rule: who is offside when the ball is passed, and the free kick after it.
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert');
const { start } = require('./helpers');

let site;
before(async () => { site = await start(); });
after(async () => { await site.stop(); });
afterEach(async () => { assert.deepStrictEqual(await site.reset(), []); });

/**
 * Blue's number 4 passes straight ahead to number 5, who stands at `x`; red's last
 * outfield player is at x = 600 and everybody else is out of the way.
 * Plays the turn and returns how it ended.
 */
const passTo = (page, x, extra = {}) => page.evaluate(({ x, extra }) => {
  const F = window.Football;
  const { FIELD, scene } = window.FootballScene;
  F.match.kicker = null;
  F.match.zone = null;
  F.match.noOffside = Boolean(extra.noOffside);
  scene.players.forEach((p, i) => Object.assign(p, { x: 80 + i * 40, y: p.team === 'home' ? 30 : 490 }));
  Object.assign(scene.players[5], { x: FIELD.right - 20, y: 490 }); // red's keeper
  Object.assign(scene.players[6], { x: 600, y: 490 });
  Object.assign(scene.players[3], { x: 420, y: FIELD.cy, heading: 0 });
  Object.assign(scene.players[4], { x, y: FIELD.cy });
  Object.assign(scene.ball, { x: 442, y: FIELD.cy });
  F.match.ballPlan = { x: x - 10, y: FIELD.cy };
  const run = F.turn.create();
  F.match.phase = 'run';
  F.match.run = run;
  while (F.match.phase === 'run') window.FootballPlay.step(1 / 60);
  return {
    phase: F.match.phase,
    call: Boolean(F.match.call),
    sign: document.querySelector('.board-sign').hidden ? null : document.querySelector('.board-sign strong').textContent,
  };
}, { x, extra });

test('a pass to an offside player gives the other team a free kick', async () => {
  const page = await site.phone(site.GAME);
  assert.deepStrictEqual(await passTo(page, 640), { phase: 'out', call: true, sign: 'Offside!' });
  await page.waitForFunction(() => window.Football.match.phase === 'plan');
  const after = await page.evaluate(() => {
    const F = window.Football;
    return { team: F.holder()?.team, zone: F.match.zone?.team, call: F.match.call, x: window.FootballScene.scene.ball.x };
  });
  assert.strictEqual(after.team, 'away');
  assert.strictEqual(after.zone, 'away');
  assert.strictEqual(after.call, null);
  assert.ok(after.x > 600);
});

test('level or behind the second-last opponent is onside', async () => {
  const page = await site.phone(site.GAME);
  assert.deepStrictEqual(await passTo(page, 600), { phase: 'plan', call: false, sign: null });
});

test('there is no offside from a throw-in, goal kick or corner', async () => {
  const page = await site.phone(site.GAME);
  assert.deepStrictEqual(await passTo(page, 640, { noOffside: true }), { phase: 'plan', call: false, sign: null });
});

test('the line shows only while the ball is pressed with a team-mate offside', async () => {
  const page = await site.phone(site.GAME);
  const dashes = (x, selected) => page.evaluate(({ x, selected }) => {
    const F = window.Football;
    const S = window.FootballScene;
    F.match.kicker = null;
    S.scene.players.forEach((p, i) => Object.assign(p, { x: 80 + i * 40, y: p.team === 'home' ? 30 : 490 }));
    Object.assign(S.scene.players[6], { x: 600 });
    Object.assign(S.scene.players[5], { x: 740 });
    Object.assign(S.scene.players[3], { x: 420, y: 260, heading: 0 });
    Object.assign(S.scene.players[4], { x, y: 260 });
    Object.assign(S.scene.ball, { x: 442, y: 260 });
    let drawn = false; // the line is the only thing dashed like this
    const set = S.ctx.setLineDash;
    S.ctx.setLineDash = (d) => { if (String(d) === '2,6') drawn = true; set.call(S.ctx, d); };
    window.FootballPlay.select(selected);
    S.ctx.setLineDash = set;
    return drawn;
  }, { x, selected });
  assert.strictEqual(await dashes(640, 'ball'), true);
  assert.strictEqual(await dashes(640, null), false);
  assert.strictEqual(await dashes(560, 'ball'), false);
});

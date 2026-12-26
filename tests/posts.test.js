// The goalposts: the ball bounces off them, on the ground and in the air.
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert');
const { start } = require('./helpers');

let site;
before(async () => { site = await start(); });
after(async () => { await site.stop(); });
afterEach(async () => { assert.deepStrictEqual(await site.reset(), []); });

/**
 * Plays a turn with everybody out of the way: the ball at `from`, kicked to `to`
 * (both measured from the middle of the right goal line). Reports how it went.
 */
const kick = (page, from, to) => page.evaluate(([a, b]) => {
  const F = window.Football;
  const { FIELD, scene, posts } = window.FootballScene;
  const at = (p) => ({ x: FIELD.right + p.x, y: FIELD.cy + p.y });
  window.FootballPlay.stopOnline(); // a fresh match
  F.match.kicker = null;
  for (const p of scene.players) { p.x = FIELD.left + 60; p.y = p.team === 'home' ? 40 : 470; }
  Object.assign(scene.ball, at(a));
  // The taker stands just behind the ball.
  Object.assign(scene.players[3], { x: scene.ball.x - 22, y: scene.ball.y, heading: 0 });
  F.match.ballPlan = at(b);
  F.match.phase = 'run';
  F.match.run = F.turn.create();
  let nearest = Infinity;
  while (F.match.phase === 'run') {
    window.FootballPlay.step(1 / 120);
    for (const post of posts) nearest = Math.min(nearest, Math.hypot(scene.ball.x - post.x, scene.ball.y - post.y));
  }
  return {
    phase: F.match.phase, scored: F.match.score.home,
    x: scene.ball.x - FIELD.right, y: scene.ball.y - FIELD.cy,
    gap: nearest - posts[0].r - scene.ball.r,
  };
}, [from, to]);

test('a shot straight at a post comes back into play', async () => {
  const page = await site.phone(site.GAME);
  const r = await kick(page, { x: -120, y: 65 }, { x: 20, y: 65 });
  assert.strictEqual(r.scored, 0);
  assert.strictEqual(r.phase, 'plan');
  assert.ok(r.x < -20, `the ball is back out: ${r.x}`);
  assert.ok(r.gap > -0.5, `never inside the post: ${r.gap}`);
});

test('a shot off the inside of a post goes in, and off the outside goes out', async () => {
  const page = await site.phone(site.GAME);
  assert.strictEqual((await kick(page, { x: -120, y: 53.5 }, { x: 20, y: 53.5 })).scored, 1);
  const wide = await kick(page, { x: -120, y: 76 }, { x: 20, y: 76 });
  assert.strictEqual(wide.scored, 0);
  assert.strictEqual(wide.phase, 'out');
  assert.ok(wide.y > 76, `it glanced outwards: ${wide.y}`);
});

test('a low flying ball bounces off a post, a high one passes over', async () => {
  const page = await site.phone(site.GAME);
  const at = (height) => page.evaluate((z) => {
    const { FIELD, posts, scene: { ball } } = window.FootballScene;
    const post = posts.find((p) => p.x === FIELD.right && p.y > FIELD.cy);
    Object.assign(ball, { x: post.x - 15, y: post.y, z });
    const path = { sx: ball.x, sy: ball.y, tx: ball.x + 30, ty: ball.y };
    const spot = window.Football.posts.rebound(path, 0, 1, path.tx, path.ty);
    ball.z = 0;
    return spot && spot.x - post.x;
  }, height);
  assert.ok((await at(10)) < -12);
  assert.strictEqual(await at(40), null);
});

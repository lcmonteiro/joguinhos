// The small area (nobody but a keeper plans a run that ends in it) and the ball off a close defender.
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert');
const { start } = require('./helpers');

let site;
before(async () => { site = await start(); });
after(async () => { await site.stop(); });
afterEach(async () => { assert.deepStrictEqual(await site.reset(), []); });

/**
 * Sets the pitch out and plays one turn. Everybody not named waits far from the right
 * goal. Players are 0..4 (blue) and 5..9 (red), keepers first.
 */
const turn = (page, setup) => page.evaluate(({ at = {}, ball = [400, 100], run = {}, kick, face = {} }) => {
  const F = window.Football;
  const { players, ball: b } = window.FootballScene.scene;
  players.forEach((p, i) => { p.x = 60 + 40 * i; p.y = 40; p.energy = 1; delete p.heading; });
  players[5].x = 744; players[5].y = 260;
  for (const [i, [x, y]] of Object.entries(at)) Object.assign(players[i], { x, y });
  Object.assign(b, { x: ball[0], y: ball[1], z: 0 });
  for (const [i, h] of Object.entries(face)) players[i].heading = h;
  F.match.zone = F.match.kicker = F.match.throwIn = null;
  F.clearPlans();
  for (const [i, [x, y]] of Object.entries(run)) F.setPlayerPlan(players[i], x, y);
  if (kick) F.setBallPlan(...kick);
  const planned = Object.fromEntries([...F.match.plans].map(([p, to]) => [players.indexOf(p), to]));
  F.turn.faceBall();
  const r = F.turn.create();
  let high = 0;
  let goal = null;
  for (let over = false; !over && !goal;) {
    over = F.turn.advance(r, F.turn.TICK);
    high = Math.max(high, b.z);
    goal = F.turn.goalScoredBy();
  }
  const inside = players.map((p) => !p.keeper && (F.inArea('home', p.x, p.y) || F.inArea('away', p.x, p.y)));
  return { planned, high, goal, ball: { x: b.x, y: b.y }, inside, players: players.map((p) => ({ x: p.x, y: p.y })) };
}, setup);

test('a run cannot finish in a small area, of either team, but may cross it', async () => {
  const page = await site.phone(site.GAME);
  const stopped = await turn(page, { at: { 3: [660, 220], 6: [660, 300] }, run: { 3: [745, 220], 6: [745, 300] } });
  assert.ok(stopped.planned[3].x < 726 && stopped.planned[6].x < 726);
  assert.ok(!stopped.inside.some(Boolean));

  const across = await turn(page, { at: { 5: [700, 420], 6: [745, 190] }, face: { 6: Math.PI / 2 }, run: { 6: [745, 335] } });
  assert.ok(across.planned[6].y > 320);
});

test('a player pushed into a small area stays there, but cannot plan to finish in it', async () => {
  const page = await site.phone(site.GAME);
  // Blue 3 runs into red 6, who stands just outside, and drives him in.
  const pushed = await turn(page, { at: { 3: [640, 220], 6: [712, 220] }, run: { 3: [725, 220] } });
  assert.ok(pushed.inside[6], `pushed in: ${pushed.players[6].x}`);

  const later = await page.evaluate(() => {
    const F = window.Football;
    const p = window.FootballScene.scene.players[6];
    const plan = F.limitPlayer(p, p.x + 5, p.y);
    const r = F.turn.create();
    while (!F.turn.advance(r, F.turn.TICK));
    return { plan, inside: F.inArea('away', p.x, p.y) };
  });
  assert.strictEqual(later.plan, null);
  assert.strictEqual(later.inside, true);
});

const wall = { 5: [750, 296], 9: [710, 260] };

test('a shot from very close bounces over a defender; from further away it is blocked', async () => {
  const page = await site.phone(site.GAME);
  const close = await turn(page, { at: { ...wall, 3: [646, 260] }, ball: [668, 260], kick: [786, 260] });
  assert.ok(close.high > 14);
  assert.strictEqual(close.goal, 'home');

  const far = await turn(page, { at: { ...wall, 3: [618, 260] }, ball: [640, 260], kick: [786, 260] });
  assert.strictEqual(far.high, 0);
  assert.strictEqual(far.goal, null);
});

test('the keeper stops the high ball', async () => {
  const page = await site.phone(site.GAME);
  const saved = await turn(page, { at: { 5: [750, 262], 9: [710, 260], 3: [646, 260] }, ball: [668, 260], kick: [786, 260] });
  assert.ok(saved.high > 14);
  assert.strictEqual(saved.goal, null);
});

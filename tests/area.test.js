// The small area (no defender but the keeper plans a run that ends in his own) and the ball off a close defender.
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
const turn = (page, setup) => page.evaluate(({ at = {}, ball = [400, 100], run, kick, face = {} }) => {
  const F = window.Football;
  const { players, ball: b } = window.FootballScene.scene;
  players.forEach((p, i) => { p.x = 60 + 40 * i; p.y = 40; p.energy = 1; delete p.heading; });
  players[5].x = 744; players[5].y = 260;
  for (const [i, [x, y]] of Object.entries(at)) Object.assign(players[i], { x, y });
  Object.assign(b, { x: ball[0], y: ball[1], z: 0 });
  for (const [i, h] of Object.entries(face)) players[i].heading = h;
  F.match.zone = F.match.kicker = F.match.throwIn = null;
  F.clearPlans();
  for (const [i, [x, y]] of Object.entries(run || {})) F.setPlayerPlan(players[i], x, y);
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

test('a defender cannot finish a run in his own small area, but may cross it', async () => {
  const page = await site.phone(site.GAME);
  const stopped = await turn(page, { at: { 6: [660, 300] }, run: { 6: [745, 300] } });
  assert.ok(stopped.planned[6].x <= 712, `the whole circle stays out: ${stopped.planned[6].x}`);
  assert.ok(!stopped.inside.some(Boolean));

  // The centre would be outside, the edge of the circle not.
  const edge = await turn(page, { at: { 6: [660, 300] }, run: { 6: [720, 300] } });
  assert.ok(edge.planned[6].x <= 712, `not even the edge: ${edge.planned[6].x}`);

  const across = await turn(page, { at: { 5: [700, 420], 6: [745, 190] }, face: { 6: Math.PI / 2 }, run: { 6: [745, 335] } });
  assert.ok(across.planned[6].y > 320);
});

test('an attacker may plan into the small area, to press the keeper', async () => {
  const page = await site.phone(site.GAME);
  const attack = await turn(page, { at: { 3: [670, 220] }, run: { 3: [745, 220] } });
  assert.ok(attack.planned[3].x > 726);
  assert.ok(attack.inside[3]);
});

test('the computer presses the keeper inside the small area', async () => {
  const page = await site.phone(site.GAME);
  const plans = await page.evaluate(() => {
    const F = window.Football;
    const { players, ball, } = window.FootballScene.scene;
    F.match.zone = F.match.kicker = F.match.throwIn = null;
    players.forEach((p, i) => { p.x = 300 + 40 * i; p.y = 40; });
    // The blue keeper has the ball in his small area, a red forward is close.
    Object.assign(players[0], { x: 50, y: 260, heading: 0 });
    Object.assign(players[8], { x: 130, y: 260 });
    Object.assign(ball, { x: 62, y: 260, z: 0 });
    F.clearPlans();
    F.bot.plan();
    const to = F.match.plans.get(players[8]);
    return { to, inside: Boolean(to) && F.inArea('home', to.x, to.y) };
  });
  assert.ok(plans.inside, JSON.stringify(plans.to));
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

test('a defender running at the ball adds to the bounce, one running away takes from it', async () => {
  const page = await site.phone(site.GAME);
  // Out from the goal, so that the defender is free to run either way.
  const height = async (to) => (await turn(page, {
    at: { 5: [750, 296], 9: [560, 260], 3: [496, 260] }, ball: [518, 260], kick: [786, 260], run: to && { 9: [to, 260] }, face: { 9: Math.PI },
  })).high;
  const still = await height();
  const towards = await height(450);
  const away = await height(620);
  assert.ok(towards > still + 0.5, `towards ${towards}, still ${still}`);
  assert.ok(away < still - 0.5, `away ${away}, still ${still}`);
  assert.ok(towards < 30, 'under the bar');
});

test('a run drawn into his own small area shows the area while it is being drawn', async () => {
  const page = await site.phone(site.GAME);
  const at = (x, y) => page.evaluate(([px, py]) => window.FootballScene.toClient(px, py), [x, y]);
  /** Where the blue player n stands, and where his own goal line is. */
  const place = (n) => page.evaluate((i) => {
    const S = window.FootballScene; const p = S.scene.players[i];
    p.x = S.FIELD.left + 90; p.y = S.FIELD.cy; S.drawScene();
    return { x: p.x, y: p.y, line: S.FIELD.left };
  }, n);
  const refused = () => page.evaluate(() => window.Football.input.refused());
  const drag = async (from, to) => {
    const a = await at(from.x, from.y); const b = await at(to.x, to.y);
    await page.mouse.move(a.x, a.y); await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 8 });
  };

  const own = await place(1);
  await drag(own, { x: own.line + 20, y: own.y });
  assert.strictEqual(await refused(), 'home');
  await page.mouse.move(...Object.values(await at(own.x, own.y - 60)));
  assert.strictEqual(await refused(), null, 'gone once the finger leaves the area');
  await page.mouse.move(...Object.values(await at(own.line + 20, own.y)));
  await page.mouse.up();
  assert.strictEqual(await refused(), null, 'gone once the finger is lifted');

  await page.evaluate(() => { window.Football.clearPlans(); window.FootballScene.scene.players[1].x = 300; window.FootballScene.scene.players[1].y = 60; });
  const keeper = await place(0);
  await drag(keeper, { x: keeper.line + 20, y: keeper.y });
  assert.strictEqual(await refused(), null, 'the keeper may go there');
  await page.mouse.up();
});

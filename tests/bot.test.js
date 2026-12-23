// The computer opponent: how the red team positions itself.
const test = require('node:test');
const assert = require('node:assert');
const site = require('./helpers');

let server;
test.before(async () => { server = await site.start(); });
test.after(() => server.stop());
test.afterEach(async () => assert.deepStrictEqual(await server.reset(), []));

/** Puts the ball at the feet of `owner` and returns where red's outfield players mean to go. */
const redPlans = (page, owner, userPlan) => page.evaluate(([owner, userPlan]) => {
  const { players, ball } = window.FootballScene.scene;
  const F = window.Football;
  F.match.kicker = null;
  const p = players.find((q) => q.team === owner.team && q.number === owner.number);
  Object.assign(p, { x: owner.x, y: owner.y });
  Object.assign(ball, { x: owner.x + (owner.team === 'home' ? 20 : -20), y: owner.y });
  F.clearPlans();
  if (userPlan) window.FootballPlay.setPlayerPlan(players[1], 250, 100);
  window.FootballPlay.planCpu();
  return players.filter((q) => q.team === 'away' && !q.keeper)
    .map((q) => F.match.plans.get(q) || { x: q.x, y: q.y });
}, [owner, userPlan]);

const span = (spots, axis) => Math.max(...spots.map((s) => s[axis])) - Math.min(...spots.map((s) => s[axis]));

test('red spreads out with the ball and closes up without it', async () => {
  const page = await server.phone(server.GAME);
  const attack = await redPlans(page, { team: 'away', number: 4, x: 480, y: 260 });
  await page.reload();
  const defence = await redPlans(page, { team: 'home', number: 4, x: 420, y: 260 });
  assert.ok(span(attack, 'y') > 260, `attacking width ${span(attack, 'y')}`);
  assert.ok(span(defence, 'y') < 200, `defending width ${span(defence, 'y')}`);
});

test('red does not look at the blue plans', async () => {
  const page = await server.phone(server.GAME);
  const without = await redPlans(page, { team: 'home', number: 4, x: 420, y: 260 });
  await page.reload();
  const withPlan = await redPlans(page, { team: 'home', number: 4, x: 420, y: 260 }, true);
  assert.deepStrictEqual(withPlan, without);
});

test('red marks an opponent in its zone from the goal side', async () => {
  const page = await server.phone(server.GAME);
  const forward = { x: 560, y: 120 };
  await page.evaluate((at) => Object.assign(window.FootballScene.scene.players[1], at), forward);
  const plans = await redPlans(page, { team: 'home', number: 4, x: 420, y: 260 });
  const marker = plans.find((s) => Math.hypot(s.x - forward.x, s.y - forward.y) < 40);
  assert.ok(marker && marker.x > forward.x, JSON.stringify(plans));
});

test('only one red player goes to the ball, wherever it is', async () => {
  const page = await server.phone(server.GAME);
  const crowded = await page.evaluate(() => {
    const { players, ball } = window.FootballScene.scene;
    const F = window.Football;
    F.match.kicker = null;
    const red = players.filter((p) => p.team === 'away');
    const start = red.map((p) => ({ x: p.x, y: p.y }));
    const bad = [];
    // The ball all over the pitch, loose or at a blue player's feet, near the goal too.
    for (let x = 100; x <= 740; x += 40) {
      for (let y = 40; y <= 480; y += 40) {
        for (const held of [false, true]) {
          red.forEach((p, i) => Object.assign(p, start[i]));
          Object.assign(players[4], held ? { x: x - 20, y } : { x: 60, y: 30 });
          Object.assign(ball, { x, y });
          F.clearPlans();
          window.FootballPlay.planCpu();
          const going = red.filter((p) => {
            const to = F.match.plans.get(p) || p;
            return (!p.keeper || (to.x === x && to.y === y)) && Math.hypot(to.x - x, to.y - y) < F.constants.PULL_RANGE;
          });
          if (going.length > 1) bad.push({ x, y, held, going: going.map((p) => p.number) });
        }
      }
    }
    return bad;
  });
  assert.deepStrictEqual(crowded, []);
});

test('another bot can be added and picked', async () => {
  const page = await server.phone(`${server.GAME}?bot=still`);
  const planned = await page.evaluate(() => {
    const F = window.Football;
    F.bots.add('still', { plan() {} });
    F.match.kicker = null;
    window.FootballPlay.planCpu();
    const still = F.match.plans.size;
    F.bots.add('still', F.bots.variant('positional', { settings: { shootFrom: 0 } }));
    window.FootballPlay.planCpu();
    return [still, F.match.plans.size > 0];
  });
  assert.deepStrictEqual(planned, [0, true]);
});

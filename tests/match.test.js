// Changing ends and the end of the match, against the computer and between two phones.
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert');
const { start, setNick, befriend, playWithFriend } = require('./helpers');

let site;
before(async () => { site = await start(); });
after(async () => { await site.stop(); });
afterEach(async () => { assert.deepStrictEqual(await site.reset(), []); });

/** Puts the ball just short of the goal `team` attacks, with nobody near, and plays it in. */
const scoreFor = (page, team) => page.evaluate((t) => {
  const F = window.Football;
  const { FIELD, scene } = window.FootballScene;
  const x = t === 'home' ? FIELD.right - 25 : FIELD.left + 25;
  F.match.plans.clear();
  F.match.kicker = null;
  F.match.zone = null;
  for (const p of scene.players) { p.x = FIELD.cx; p.y = p.team === 'home' ? 40 : 470; }
  Object.assign(scene.ball, { x, y: FIELD.cy + 45 });
  F.match.ballPlan = { x: t === 'home' ? FIELD.right + 20 : FIELD.left - 20, y: FIELD.cy + 45 };
  const run = F.turn.create();
  F.match.phase = 'run';
  F.match.run = run;
  while (F.match.phase === 'run') window.FootballPlay.step(1 / 60);
}, team);

const look = (page) => page.evaluate(() => ({
  phase: window.Football.match.phase,
  score: { ...window.Football.match.score },
  turned: window.FootballScene.isTurned(),
  go: document.querySelector('.go .label').textContent,
  middle: document.querySelector('.scoreboard .turn').textContent,
  sign: document.querySelector('.board-sign').hidden ? null : document.querySelector('.board-sign strong').textContent,
}));

const phase = (page, wanted) => page.waitForFunction((p) => window.Football.match.phase === p, wanted);

test('ends change at 3 goals and the match ends at 6', async () => {
  const page = await site.phone(site.GAME);
  const before = await page.evaluate(() => window.FootballScene.toClient(100, 100));
  for (let n = 1; n <= 5; n++) {
    await scoreFor(page, 'home');
    const at = await look(page);
    assert.strictEqual(at.score.home, n);
    assert.strictEqual(at.go, n === 3 ? 'Change ends!' : 'Goal!');
    assert.strictEqual(at.sign, n === 3 ? 'Change ends!' : null);
    await phase(page, 'plan');
    assert.strictEqual((await look(page)).turned, n >= 3);
  }
  // The board is half a turn round, and a touch still lands where it is drawn.
  const { after: moved, back } = await page.evaluate(() => {
    const S = window.FootballScene;
    const at = S.toClient(100, 100);
    return { after: at, back: S.toPitch(at.x, at.y) };
  });
  assert.notDeepStrictEqual(moved, before);
  assert.ok(Math.abs(back.x - 100) < 1e-6 && Math.abs(back.y - 100) < 1e-6);

  await scoreFor(page, 'home');
  await page.waitForTimeout(1200); // longer than the pause after a goal: nothing restarts
  assert.deepStrictEqual(await look(page), { phase: 'over', score: { home: 6, away: 0 }, turned: true, go: 'Play again', middle: 'You win!', sign: 'You win!' });
  await page.click('.go');
  assert.deepStrictEqual(await look(page), { phase: 'plan', score: { home: 0, away: 0 }, turned: false, go: 'Pass first', middle: 'Turn 1', sign: null });
});

test('online both phones change ends and either can ask to play again', async () => {
  const a = await site.phone();
  const idA = await setNick(a, 'Ana');
  const b = await site.phone();
  const idB = await setNick(b, 'Rui');
  await a.goto(site.GAME);
  await b.goto(site.GAME);
  await befriend(a, idA, b, idB);
  await playWithFriend(a, b);

  for (let n = 1; n <= 6; n++) {
    await scoreFor(a, 'away');
    await b.waitForFunction((goals) => window.Football.match.score.away === goals, n);
    if (n < 6) {
      for (const page of [a, b]) {
        await phase(page, 'plan');
        await page.waitForFunction((t) => window.FootballScene.isTurned() === t, n >= 3);
      }
    }
  }
  await phase(b, 'over');
  assert.strictEqual((await look(a)).middle, 'You lose');
  assert.strictEqual((await look(b)).middle, 'You win!');
  assert.deepStrictEqual([(await look(a)).sign, (await look(b)).sign], ['Rui wins', 'You win!']);

  await b.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
  await b.click('.go');
  for (const page of [a, b]) {
    await phase(page, 'plan');
    const at = await look(page);
    assert.deepStrictEqual([at.score, at.turned], [{ home: 0, away: 0 }, false]);
  }
});

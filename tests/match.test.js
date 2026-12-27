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

/** The goals that change ends and that win, as config.js has them. */
const goals = (page) => page.evaluate(() => window.FootballConfig.match);

/** Waits for the replay of the goal, skips to its end and continues. */
const watchReplay = async (page) => {
  await page.waitForFunction(() => window.Football.replay.stage === 'playing');
  await page.evaluate(() => { window.FootballPlay.go(); window.FootballPlay.go(); });
};

const phase = (page, wanted) => page.waitForFunction((p) => window.Football.match.phase === p, wanted);

test('ends change part of the way and the match ends at the winning goal', async () => {
  const page = await site.phone(site.GAME);
  const before = await page.evaluate(() => window.FootballScene.toClient(100, 100));
  const { CHANGE_ENDS_AT: half, WIN_AT: win } = await goals(page);
  for (let n = 1; n < win; n++) {
    await scoreFor(page, 'home');
    const at = await look(page);
    assert.strictEqual(at.score.home, n);
    assert.strictEqual(at.go, 'Goal!');
    assert.strictEqual(at.sign, null); // no sign until the replay has been watched
    await watchReplay(page);
    await phase(page, 'plan');
    assert.strictEqual((await look(page)).turned, n >= half);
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
  await watchReplay(page);
  await page.waitForTimeout(1200); // longer than the pause after a goal: nothing restarts
  assert.deepStrictEqual(await look(page), { phase: 'over', score: { home: win, away: 0 }, turned: true, go: 'Play again', middle: 'You win!', sign: 'You win!' });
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

  const { CHANGE_ENDS_AT: half, WIN_AT: win } = await goals(a);
  for (let n = 1; n <= win; n++) {
    await scoreFor(a, 'away');
    await b.waitForFunction((score) => window.Football.match.score.away === score, n);
    await watchReplay(a); // the guest never played these turns, so it has no replay
    if (n < win) {
      for (const page of [a, b]) {
        await phase(page, 'plan');
        await page.waitForFunction((t) => window.FootballScene.isTurned() === t, n >= half);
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

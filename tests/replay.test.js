// The replay after a goal: the turns played are shown again, then the match goes on.
const { test, before, after, afterEach } = require('node:test');
const assert = require('node:assert');
const { start, setNick, befriend, playWithFriend, closeDialogs } = require('./helpers');

let site;
before(async () => { site = await start(); });
after(async () => { await site.stop(); });
afterEach(async () => { assert.deepStrictEqual(await site.reset(), []); });

/** Everybody out of the way, and blue's ball about to be shot into the goal. */
const setUpShot = (page) => page.evaluate(() => {
  const F = window.Football;
  const { FIELD, scene } = window.FootballScene;
  F.match.kicker = null;
  F.match.zone = null;
  for (const p of scene.players) { p.x = FIELD.cx; p.y = p.team === 'home' ? 40 : 470; }
  Object.assign(scene.ball, { x: FIELD.right - 120, y: FIELD.cy + 45 });
  Object.assign(scene.players[3], { x: scene.ball.x - 22, y: scene.ball.y, heading: 0 });
});
const shoot = (page) => page.evaluate(() => {
  const { FIELD } = window.FootballScene;
  window.Football.match.ballPlan = { x: FIELD.right + 20, y: FIELD.cy + 45 };
});

const look = (page) => page.evaluate(() => ({
  stage: window.Football.replay.stage,
  phase: window.Football.match.phase,
  button: document.querySelector('.go .label').textContent,
  replaying: Boolean(window.FootballScene.scene.view),
}));
const stage = (page, wanted) => page.waitForFunction((s) => window.Football.replay.stage === s, wanted);
const phase = (page, wanted) => page.waitForFunction((p) => window.Football.match.phase === p, wanted);

test('a goal is replayed, stays on the last picture, and Continue restarts', async () => {
  const page = await site.phone(site.GAME);
  await setUpShot(page);
  await shoot(page);
  await page.evaluate(() => window.FootballPlay.playInstant());
  assert.deepStrictEqual(await look(page), { stage: 'waiting', phase: 'goal', button: 'Goal!', replaying: false });
  await stage(page, 'playing');
  assert.strictEqual((await look(page)).button, 'Skip');
  await stage(page, 'holding'); // it gets to the end by itself
  await page.waitForTimeout(1000);
  assert.deepStrictEqual(await look(page), { stage: 'holding', phase: 'goal', button: 'Continue', replaying: true });
  await page.click('.go');
  assert.deepStrictEqual(await look(page), { stage: null, phase: 'plan', button: 'Go', replaying: false });
});

test('the replay can be paused and gone through turn by turn', async () => {
  const page = await site.phone(site.GAME);
  // A turn in which nothing moves, then the goal.
  await page.evaluate(() => { window.Football.match.kicker = null; });
  await page.evaluate(() => {
    const F = window.Football;
    const run = F.turn.create();
    F.match.phase = 'run';
    F.match.run = run;
    while (F.match.phase === 'run') window.FootballPlay.step(1 / 60);
  });
  await setUpShot(page);
  await shoot(page);
  await page.evaluate(() => window.FootballPlay.playInstant());
  await stage(page, 'playing');
  const count = () => page.textContent('.replay-bar .count');
  const press = async (name) => { await page.click(`.replay-bar .${name}`); return [(await look(page)).stage, await count()]; };

  assert.deepStrictEqual(await press('play-pause'), ['paused', '1/2']);
  assert.strictEqual((await look(page)).button, 'Skip');
  assert.deepStrictEqual(await press('next-step'), ['paused', '1/2']); // the end of turn 1
  assert.deepStrictEqual(await press('next-step'), ['holding', '2/2']);
  assert.strictEqual((await look(page)).button, 'Continue');
  assert.deepStrictEqual(await press('back-step'), ['paused', '2/2']);
  assert.deepStrictEqual(await press('back-step'), ['paused', '1/2']);
  assert.deepStrictEqual(await press('play-pause'), ['playing', '1/2']);
  await stage(page, 'holding');
  assert.deepStrictEqual(await press('play-pause'), ['playing', '1/2']); // again from the start
  await page.click('.go'); // Skip
  await page.click('.go'); // Continue
  assert.strictEqual(await page.isVisible('.replay-bar'), false);
  assert.strictEqual(await page.isVisible('.scoreboard'), true);
});

test('online each phone watches its own replay', async () => {
  const a = await site.phone();
  const idA = await setNick(a, 'Ana');
  const b = await site.phone();
  const idB = await setNick(b, 'Rui');
  await a.goto(site.GAME);
  await b.goto(site.GAME);
  await befriend(a, idA, b, idB);
  await playWithFriend(a, b);
  for (const page of [a, b]) await closeDialogs(page);

  await setUpShot(a);
  await a.evaluate(() => window.Football.sync.sendState());
  await b.waitForFunction(() => window.FootballScene.scene.players[3].y !== window.Football.spotOf(window.FootballScene.scene.players[3]).y);
  await shoot(a);
  for (const page of [a, b]) await page.evaluate(() => window.FootballPlay.go());
  for (const page of [a, b]) await stage(page, 'playing');

  // The host goes on while the guest is still watching: its replay is not cut short.
  await a.evaluate(() => { window.FootballPlay.go(); window.FootballPlay.go(); });
  await phase(b, 'plan');
  assert.strictEqual((await look(b)).replaying, true);
  await b.click('.go'); // Skip
  await b.click('.go'); // Continue
  for (const page of [a, b]) assert.strictEqual((await look(page)).replaying, false);
});

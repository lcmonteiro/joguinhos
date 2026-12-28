(function () {
  // Turn-based play on the football board: the flow of the match.
  //
  // Each turn has two parts. Planning: you pick one of your players and choose
  // where he will go; if your team has the ball you can also pick the ball and
  // choose where it will go. Then you press Go: your plans and the other team's
  // all play out at the same time. Players who meet push each
  // other aside; the ball can't go through a player.
  //
  // This file is Go, the turn, goals and restarts. The other parts are listed
  // under "Football code" in the README; the movement and collision maths is in
  // shared/physics/.
  const F = window.Football;
  const S = window.FootballScene;
  const match = F.match;
  const { turn: Turn, controls, sync } = F;
  const { GOAL_PAUSE, CHANGE_PAUSE, OUT_PAUSE, OFFSIDE_PAUSE } = window.FootballConfig.time;

  let pauseTimer;                // the restart waiting for that pause to end

  function startRun() {
    match.phase = 'run';
    match.selected = null;
    match.run = Turn.create();
    controls.update();
  }

  /** Opens the planning of the next turn, with whoever has the ball facing it. */
  function nextTurn() {
    Turn.faceBall();
    match.turn += 1;
    match.phase = 'plan';
    controls.update();
    sync.sendState();
  }

  function finishTurn() {
    S.scene.ball.z = 0;
    Turn.nudgeBall(match.run);
    match.run = null;
    nextTurn();
  }

  /** Puts everybody back after a goal or a ball out, and starts the next turn. */
  function restartNow() {
    clearTimeout(pauseTimer);
    if (match.phase === 'goal') {
      F.kickoff(match.pending);
      controls.showScorer(null);
    } else F.restart(match.pending, match.call);
    nextTurn();
    S.drawScene();
  }

  /** The same after `pause` ms. reset() cancels it. */
  const resumeAfter = (pause) => { pauseTimer = setTimeout(restartNow, pause); };

  /** The ball went out: a short pause, then the other team restarts near the spot. */
  function out(team, pause = OUT_PAUSE) {
    match.run = null;
    match.phase = 'out';
    match.pending = team;
    controls.update();
    sync.sendState();
    resumeAfter(pause);
  }

  /** `p` was offside: a sign, then a free kick to the other team where he was. */
  function offside(p) {
    match.call = { x: p.x, y: p.y };
    S.scene.ball.z = 0;
    out(F.other(p.team), OFFSIDE_PAUSE);
  }

  function goal(team) {
    match.score[team] += 1;
    match.run = null;
    const won = Boolean(F.winner());
    match.phase = won ? 'over' : 'goal';
    match.pending = F.other(team);
    // First the move is seen again; the kick-off, or the end of the match, comes after.
    const replaying = F.replay.start(won ? null : afterReplay, GOAL_PAUSE);
    controls.update();
    controls.showScorer(team);
    sync.sendState(team);
    // Without one, the match ends here, or restarts after a pause, longer when the
    // teams are about to change ends (the board has not turned yet).
    if (!replaying && !won) resumeAfter(changing() ? CHANGE_PAUSE : GOAL_PAUSE);
  }

  const changing = () => F.endsChanged() && !S.isTurned();

  /** The kick-off once the replay has been watched, with time to read the change of ends. */
  function afterReplay() {
    if (changing()) resumeAfter(CHANGE_PAUSE);
    else restartNow();
  }

  /** Steps the turn by dt and redraws. Returns true when the turn is over. */
  function step(dt) {
    const { run } = match;
    run.clock += dt;
    const guest = match.online?.role === 'guest';
    let over = run.t >= run.end;
    let scorer = null;
    let lostBy = null;           // the team that put the ball out
    while (!over && !scorer && !lostBy && run.t < Math.min(run.clock, run.end) - 1e-9) {
      over = Turn.advance(run, Turn.TICK);
      F.replay.record(run);
      if (guest) continue;
      if (run.offside) break;
      scorer = Turn.goalScoredBy();
      if (!scorer && Turn.wentOut(run)) lostBy = run.hop?.touch ?? run.ball?.passer?.team;
    }
    controls.progress(run.t / run.end);
    // The online guest only shows the turn; the host decides the result and sends it.
    if (!guest) {
      if (run.offside) offside(run.offside);
      else if (scorer) { goal(scorer); over = true; }
      else if (lostBy) { out(F.other(lostBy)); over = true; }
      else if (over) finishTurn();
    }
    S.drawScene();
    return over;
  }

  /** Starts the turn: the computer plans its moves, then everything starts playing out. */
  function begin() {
    if (match.phase !== 'plan' || F.passMissing()) return false;
    if (!match.online) F.bot.plan();
    startRun();
    return true;
  }

  /** Plays the started turn with animation. */
  function animate() {
    let last = performance.now();
    function frame(now) {
      if (match.phase !== 'run' || !match.run) return;
      const over = step(Math.min((now - last) / 1000, 0.05));
      last = now;
      if (!over) requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  /** After a match has ended: a new one. Online the host starts it, whoever asks. */
  function again() {
    if (match.phase !== 'over' || match.locked) return false;
    if (match.online?.role === 'guest') { match.online.send({ t: 'again' }); return true; }
    reset();
    controls.update();
    S.drawScene();
    sync.sendState();
    return true;
  }

  function go() {
    // During a replay the button (and Enter) moves it on.
    if (F.replay.stage) { F.replay.next(); return true; }
    if (match.phase === 'over') return again();
    if (match.phase !== 'plan' || match.locked || F.passMissing()) return false;
    // Online both players plan, press Go, and the turn starts when both have.
    if (match.online) { sync.ready(); return true; }
    if (!begin()) return false;
    animate();
    return true;
  }

  /** Plays the whole turn at once, without animation. For tests. */
  function playInstant() {
    if (!begin()) return false;
    while (match.phase === 'run') step(1 / 60);
    return true;
  }

  /** A fresh match: nothing planned, 0-0, kick-off for blue. */
  function reset() {
    clearTimeout(pauseTimer);
    F.clearPlans();
    match.selected = null;
    match.run = null;
    match.locked = false;
    match.offline = false;
    match.call = null;
    sync.reset();
    F.replay.clear();
    match.score.home = 0; match.score.away = 0;
    match.turn = 1;
    match.phase = 'plan';
    controls.showScorer(null);
    F.kickoff('home');
  }

  F.flow = { go, again, startRun, animate, reset, restartNow };

  // --- Start ----------------------------------------------------------------

  F.kickoff('home');
  controls.update();
  S.drawScene();

  // The planning and turn functions, for tests and building on.
  window.FootballPlay = {
    go, playInstant, step,
    pick: F.input.pick, holder: F.holder,
    stopOnline: sync.stop,
    setPlayerPlan: F.setPlayerPlan, setBallPlan: F.setBallPlan,
    limitPlayer: F.limitPlayer, limitBall: F.limitBall, planCpu: F.bot.plan,
    select(sel) { match.selected = sel; S.drawScene(); },
    get state() {
      const { phase, selected, score, plans, ballPlan } = match;
      return { phase, selected, score, plans, ballPlan };
    },
    constants: F.constants,
  };
})();

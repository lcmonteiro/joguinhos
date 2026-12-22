(function () {
  // Turn-based play on the football board: the flow of the match.
  //
  // Each turn has two parts. Planning: you pick one of your players and choose
  // where he will go; if your team has the ball you can also pick the ball and
  // choose where it will go. Then you press Go: your plans and the other team's
  // all play out at the same time. Players who meet push each
  // other aside; the ball can't go through a player.
  // The movement and collision maths is in shared/physics/.
  //
  // Where things are:
  //   rules.js     limits, possession, plans, kick-off and the match state
  //   dribble.js   dribbling and stealing
  //   magnet.js    the pull of the ball on nearby players
  //   jostle.js    pushing and pressure between players
  //   bounce.js    the ball popping up and flying in a parabola
  //   turn.js      playing a turn out, step by step, and spotting goals
  //   bot.js       the computer opponent
  //   sync.js      the messages of an online match (online.js is the connection)
  //   controls.js  scoreboard and Go button
  //   input.js     planning by touch and drawing the plans
  //   play.js      this file: Go, the turn, goals and restarts
  const F = window.Football;
  const S = window.FootballScene;
  const match = F.match;
  const { turn: Turn, controls, sync } = F;

  const GOAL_PAUSE = 900;        // ms before the restart after a goal
  const OUT_PAUSE = 700;         // and after the ball goes out

  function startRun() {
    match.phase = 'run';
    match.selected = null;
    match.run = Turn.create();
    controls.update();
  }

  function finishTurn() {
    S.scene.ball.z = 0;
    Turn.nudgeBall(match.run);
    Turn.faceBall();
    match.run = null;
    match.turn += 1;
    match.phase = 'plan';
    controls.update();
    sync.sendState();
  }

  /** The ball went out: a short pause, then the other team restarts near the spot. */
  function out(team) {
    match.run = null;
    match.phase = 'out';
    controls.update();
    sync.sendState();
    setTimeout(() => {
      // Someone may have left or restarted the match during the pause.
      if (match.phase !== 'out') return;
      F.restart(team);
      match.phase = 'plan';
      match.turn += 1;
      controls.update();
      S.drawScene();
      sync.sendState();
    }, OUT_PAUSE);
  }

  function goal(team) {
    match.score[team] += 1;
    match.run = null;
    match.phase = 'goal';
    controls.update();
    controls.showScorer(team);
    sync.sendState(team);
    setTimeout(() => {
      F.kickoff(F.other(team));
      match.phase = 'plan';
      match.turn += 1;
      controls.showScorer(null);
      controls.update();
      S.drawScene();
      sync.sendState();
    }, GOAL_PAUSE);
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
      if (guest) continue;
      scorer = Turn.goalScoredBy();
      // Only a pass, a shot or a ball in the air can leave the pitch.
      if (!scorer && (run.ball || run.hop) && F.ballIsOut()) lostBy = run.hop?.touch ?? run.ball?.passer?.team;
    }
    controls.progress(run.t / run.end);
    // The online guest only shows the turn; the host decides the result and sends it.
    if (!guest) {
      if (scorer) { goal(scorer); over = true; }
      else if (lostBy) { out(F.other(lostBy)); over = true; }
      else if (over) finishTurn();
    }
    S.drawScene();
    return over;
  }

  /** Starts the turn: the computer plans its moves, then everything starts playing out. */
  function begin() {
    if (match.phase !== 'plan') return false;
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

  function go() {
    if (match.phase !== 'plan' || match.locked) return false;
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
    F.clearPlans();
    match.selected = null;
    match.run = null;
    match.locked = false;
    sync.reset();
    match.score.home = 0; match.score.away = 0;
    match.turn = 1;
    match.phase = 'plan';
    controls.showScorer(null);
    F.kickoff('home');
  }

  F.flow = { go, startRun, animate, reset };

  // --- Start ----------------------------------------------------------------

  F.kickoff('home');
  controls.update();
  S.drawScene();

  // The planning and turn functions, for tests, online.js and building on.
  window.FootballPlay = {
    go, playInstant, step,
    pick: F.input.pick, holder: F.holder,
    startOnline: sync.start, stopOnline: sync.stop, receive: sync.receive,
    get online() { return match.online; },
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

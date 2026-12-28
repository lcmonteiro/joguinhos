(function () {
  // Keeping two phones on the same match. The host is in charge: it plays the turn
  // and sends the result. The guest sends its plans when it presses Go, plays the
  // same turn for the animation, and then takes the host's result as the truth.
  // The connection itself is in online.js; this file only knows the messages.
  const F = window.Football;
  const S = window.FootballScene;
  const { players, ball } = S.scene;
  const match = F.match;

  let hostReady = false;         // host: the host pressed Go
  let guestPlan = null;          // host: the plans the guest sent
  let hostHold = false;          // guest: the host pressed Go and waits for us
  let last = null;               // the match as last settled, to come back to

  /** Whether the other player has already pressed Go. */
  const friendReady = () => (match.online?.role === 'host' ? !!guestPlan : hostHold);

  const packPlans = () => ({
    p: [...match.plans].map(([p, plan]) => [players.indexOf(p), plan.x, plan.y]),
    b: match.ballPlan,
  });

  function unpackPlans(data) {
    for (const [i, x, y] of data.p) match.plans.set(players[i], { x, y });
    if (data.b) match.ballPlan = data.b;
  }

  /** This player pressed Go: tell the other one, and wait for them. */
  function ready() {
    match.locked = true;
    if (match.online.role === 'guest') match.online.send({ t: 'ready', plans: packPlans() });
    else { hostReady = true; match.online.send({ t: 'hold' }); startTurn(); }
    F.controls.update();
    S.drawScene();
  }

  /** Host: when both players have pressed Go, play the turn and tell the guest. */
  function startTurn() {
    if (!hostReady || !guestPlan || match.phase !== 'plan') return;
    unpackPlans(guestPlan);
    match.online.send({ t: 'run', plans: packPlans() });
    guestPlan = null;
    hostReady = false;
    match.locked = false;
    F.flow.startRun();
    F.flow.animate();
  }

  /** What the guest needs to show the same match: where everything is, the score and the turn. */
  function sendState(scorer = null, resumed = false) {
    if (match.online?.role !== 'host') return;
    const { score, turn, phase } = match;
    const msg = {
      t: 'state',
      pos: players.map((p) => [p.x, p.y]),
      ball: [ball.x, ball.y],
      energy: players.map((p) => p.energy),
      headings: players.map(S.headingOf), // where each one faces decides how far he can go
      throwIn: players.indexOf(match.throwIn), // -1 when there is none
      kicker: players.indexOf(match.kicker),
      zone: match.zone,
      offside: match.offside.map((p) => players.indexOf(p)),
      noOffside: match.noOffside,
      call: match.call,
      pending: match.pending, // who restarts after a goal or the ball going out
      score, turn, phase, scorer, resumed,
    };
    keep(msg);
    match.online.send(msg);
  }

  /** Copies a state, unless it is in the middle of a turn. */
  function keep(msg) {
    if (msg.phase !== 'run') last = JSON.parse(JSON.stringify(msg));
  }

  /** The link dropped: keep the match as it is and hold Go until it is back. */
  function pause() {
    if (!match.online) return;
    match.offline = true;
    match.locked = true;
    F.controls.update();
  }

  /**
   * The link is back; send(msg) now delivers over the new one. Anything said about
   * this turn may have been lost, so both press Go again, and the host sends the
   * match as it stands.
   */
  function resume(send) {
    if (!match.online) return;
    match.online.send = send;
    match.offline = false;
    match.locked = false;
    reset();
    F.controls.update();
    S.drawScene();
    sendState(null, true);
  }

  /** Guest: take the host's result. Also puts back a match this page had left. */
  function applyState(msg) {
    // A turn still playing here is recorded to its end before the result replaces it.
    if (match.run) F.replay.finish(match.run);
    // The host started a new match while this phone was still watching the last goal.
    if (F.replay.stage && !msg.score.home && !msg.score.away) F.replay.clear();
    msg.pos.forEach(([x, y], i) => { players[i].x = x; players[i].y = y; });
    ball.x = msg.ball[0]; ball.y = msg.ball[1];
    msg.headings?.forEach((h, i) => { players[i].heading = h; });
    msg.energy?.forEach((e, i) => { players[i].energy = e; });
    ball.z = 0;
    // Back after a drop on the same turn: what you had planned still stands.
    const keepPlans = msg.resumed && msg.turn === match.turn && match.phase === 'plan';
    match.score.home = msg.score.home; match.score.away = msg.score.away;
    match.turn = msg.turn;
    match.phase = msg.phase;
    match.run = null;
    match.throwIn = players[msg.throwIn] || null;
    match.kicker = players[msg.kicker] || null;
    match.zone = msg.zone || null;
    match.offside = (msg.offside || []).map((i) => players[i]);
    match.noOffside = Boolean(msg.noOffside);
    match.call = msg.call || null;
    if (msg.phase === 'plan') {
      if (!keepPlans) F.clearPlans();
      match.locked = false;
      hostHold = false;
      match.selected = null;
    }
    if (msg.scorer) F.replay.start(null, window.FootballConfig.time.GOAL_PAUSE);
    // After a goal the teams only change ends at the kick-off, and never in the middle
    // of a replay (it turns when that is over).
    if (msg.phase !== 'goal' && !F.replay.stage) S.setTurned(F.endsChanged());
    F.controls.showScorer(msg.scorer);
    F.controls.update();
    S.drawScene();
  }

  /** A message from the other player. */
  function receive(msg) {
    if (!match.online || !msg) return;
    const { role } = match.online;
    if (msg.t === 'ready' && role === 'host') {
      guestPlan = msg.plans;
      startTurn();
      F.controls.update();
    } else if (msg.t === 'hold' && role === 'guest') {
      hostHold = true;
      F.controls.update();
    } else if (msg.t === 'run' && role === 'guest') {
      F.clearPlans();
      unpackPlans(msg.plans);
      match.locked = false;
      hostHold = false;
      F.flow.startRun();
      F.flow.animate();
    } else if (msg.t === 'again' && role === 'host') {
      F.flow.again();
    } else if (msg.t === 'state' && role === 'guest') {
      keep(msg);
      applyState(msg);
    }
  }

  /** Back on the page after leaving it: the match as it was, in a match just started. */
  function restore(msg) {
    keep(msg);
    applyState(msg);
    match.pending = msg.pending;
    // The pause after a goal or a ball out went with the page: the host restarts now.
    if (match.online.role === 'host' && (msg.phase === 'goal' || msg.phase === 'out')) F.flow.restartNow();
  }

  /** Forgets who pressed Go. */
  function reset() {
    hostReady = false;
    guestPlan = null;
    hostHold = false;
  }

  /** Starts an online match as 'host' (blue) or 'guest' (red); send(msg) delivers a message to the other player. */
  function start(role, send) {
    last = null;
    F.flow.reset();
    match.online = { role, send };
    match.me = role === 'host' ? 'home' : 'away';
    F.controls.setOnline(true);
    F.controls.update();
    S.drawScene();
    sendState();
  }

  /** Back to playing the computer, with a fresh match. */
  function stop() {
    match.online = null;
    match.me = 'home';
    F.controls.setOnline(false);
    F.flow.reset();
    F.controls.update();
    S.drawScene();
  }

  F.sync = { start, stop, restore, snapshot: () => last, pause, resume, receive, ready, sendState, friendReady, reset };
})();

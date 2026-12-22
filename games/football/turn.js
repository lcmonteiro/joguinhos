(function () {
  // Playing a turn out: everybody's plans happen at the same time, in small fixed
  // steps, and we check for goals. This file moves things; play.js decides what
  // happens to the match.
  const F = window.Football;
  const S = window.FootballScene;
  const { dist, lerp, smoothstep, firstHit, freeSpot, nearest } = window.Physics;
  const { FIELD, GOAL_HALF, BALL_R: B, scene } = S;
  const { players, ball } = scene;
  const { GAP, CONTACT } = F.constants;

  const TURN_SECONDS = 1.4;      // how long the moves take to play out
  const TICK = 1 / 120;          // fixed simulation step, so every screen plays a turn the same way
  const TURN_RATE = 14;          // how fast a player turns (radians per second)
  const BAR = 30;                // a ball higher than this goes over a goal, not into it

  /** Turns the current plans into a turn ready to be played, and clears them. */
  function create() {
    const { plans, ballPlan } = F.match;
    const owner = F.holder();
    const run = {
      t: 0,
      clock: 0,
      end: TURN_SECONDS,       // when the turn is over (later if the ball is still in the air)
      travelled: 0,            // how far the ball has gone this turn
      hop: null,               // the ball's flight through the air (bounce.js)
      dribble: null,
      off: new Map(),          // how far each player has been moved off his planned line (jostle.js)
      pulled: new Map(),       // how much of that the ball has pulled him (magnet.js)
      attracted: new Set(),    // the players the ball is drawing right now
      moves: [...plans].map(([p, plan]) => ({ p, sx: p.x, sy: p.y, tx: plan.x, ty: plan.y })),
      ball: ballPlan && { passer: owner, sx: ball.x, sy: ball.y, tx: ballPlan.x, ty: ballPlan.y, stopped: false },
    };
    // A player on the ball takes it with him, unless a pass or shot was planned.
    if (owner && !ballPlan) run.dribble = F.dribble.start(run, owner);
    F.clearPlans();
    return run;
  }

  /** Moves everything on by dt seconds. Returns true when the turn is over. */
  function advance(run, dt) {
    run.t = Math.min(run.t + dt, run.end);
    if (run.end - run.t < 1e-6) run.t = run.end; // adding up ticks can fall a hair short
    const s = smoothstep(Math.min(1, run.t / TURN_SECONDS));
    const from = { x: ball.x, y: ball.y };
    const before = players.map((p) => ({ x: p.x, y: p.y }));

    for (const { p, sx, sy, tx, ty } of run.moves) {
      // Where his run has him now, carried on from wherever he has been pushed or pulled.
      const off = run.off.get(p) || { x: 0, y: 0 };
      const x = lerp(sx, tx, s) + off.x;
      const y = lerp(sy, ty, s) + off.y;
      if (F.playerOk(p, x, y)) { p.x = x; p.y = y; }
    }

    F.magnet.pull(run, dt);
    // How fast everybody is coming, before the pushing and shoving.
    const velocity = new Map(players.map((p, i) => [p, { x: (p.x - before[i].x) / dt, y: (p.y - before[i].y) / dt }]));
    F.jostle.jostle(run, dt);
    F.bounce.fromClash(run, velocity);
    if (run.dribble) F.dribble.move(run);
    F.bounce.fly(run);

    const b = run.ball;
    if (b && !b.stopped) {
      const x = lerp(b.sx, b.tx, s);
      const y = lerp(b.sy, b.ty, s);
      // The ball stops when it meets a player, other than the one who played it,
      // unless they meet so hard that it flies up.
      const hit = firstHit(ball, x, y, players.filter((p) => p !== b.passer));
      if (!hit) { ball.x = x; ball.y = y; }
      else if (!F.bounce.fromKick(run, hit, { x: (x - ball.x) / dt, y: (y - ball.y) / dt }, velocity.get(hit))) b.stopped = true;
    }
    run.travelled += dist(from, ball);

    // A player on the move who wins a ball that isn't flying takes it with him.
    const flying = (run.ball && !run.ball.stopped) || (run.hop && !run.hop.done);
    if (!run.dribble && !flying) {
      const winner = F.holder();
      if (winner && winner !== run.ball?.passer) run.dribble = F.dribble.start(run, winner);
    }

    face(run, before, dt);

    return run.t >= run.end;
  }

  /** The angle p's arrow points to: where he last turned, else the way his team attacks. */
  const headingOf = (p) => p.heading ?? (p.team === 'home' ? 0 : Math.PI);
  const towardsBall = (p) => Math.atan2(ball.y - p.y, ball.x - p.x);

  /**
   * Turns everybody a step towards where he should look: at the ball when it is
   * drawing him, or when he has it and is standing; otherwise the way he is going
   * (which, on the ball, is where dribble.js then puts it: in front of him).
   */
  function face(run, before, dt) {
    const owner = run.dribble?.p || F.holder();
    players.forEach((p, i) => {
      const dx = p.x - before[i].x;
      const dy = p.y - before[i].y;
      const moved = Math.hypot(dx, dy) > 0.05;
      let want;
      if (run.attracted.has(p) || (p === owner && !moved)) want = towardsBall(p);
      else if (moved) want = Math.atan2(dy, dx);
      else return;
      const from = headingOf(p);
      const swing = Math.atan2(Math.sin(want - from), Math.cos(want - from));
      p.heading = from + Math.max(-TURN_RATE * dt, Math.min(TURN_RATE * dt, swing));
    });
  }

  /** Whoever has the ball now looks straight at it, so it is in front of him. */
  function faceBall() {
    const owner = F.holder();
    if (owner) owner.heading = towardsBall(owner);
  }

  /** A ball a player ended up on top of is pushed out beside him, the way he was heading. */
  function nudgeBall(run) {
    if (!players.some((p) => dist(p, ball) < CONTACT)) return;
    // Favour the way the nearest player was heading.
    const near = nearest(players, ball.x, ball.y);
    const m = run.moves.find((mv) => mv.p === near);
    const len = m ? Math.hypot(m.tx - m.sx, m.ty - m.sy) : 0;
    const spot = freeSpot(ball, players, {
      gap: 1,
      inside: (x, y) => x >= FIELD.left + B && x <= FIELD.right - B && y >= FIELD.top + B && y <= FIELD.bottom - B,
      prefer: len > 0 ? { x: (m.tx - m.sx) / len, y: (m.ty - m.sy) / len } : null,
    });
    if (spot) { ball.x = spot.x; ball.y = spot.y; }
  }

  /** 'home' or 'away' when the ball is in a goal. */
  function goalScoredBy() {
    if (Math.abs(ball.y - FIELD.cy) > GOAL_HALF || ball.z > BAR) return null;
    if (ball.x > FIELD.right + B) return 'home';
    if (ball.x < FIELD.left - B) return 'away';
    return null;
  }

  F.turn = { create, advance, nudgeBall, faceBall, goalScoredBy, TICK, TURN_SECONDS };
  F.constants.BAR = BAR;
  F.constants.TURN_SECONDS = TURN_SECONDS;
})();

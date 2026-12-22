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

  /** Turns the current plans into a turn ready to be played, and clears them. */
  function create() {
    const { plans, ballPlan } = F.match;
    const owner = F.holder();
    const run = {
      t: 0,
      clock: 0,
      dribble: null,
      drawn: new Map(),        // how far the ball has pulled each player off his plan (magnet.js)
      moves: [...plans].map(([p, plan]) => ({ p, sx: p.x, sy: p.y, tx: plan.x, ty: plan.y, stopped: false })),
      ball: ballPlan && { passer: owner, sx: ball.x, sy: ball.y, tx: ballPlan.x, ty: ballPlan.y, stopped: false },
    };
    // A player on the ball takes it with him, unless a pass or shot was planned.
    if (owner && !ballPlan) run.dribble = F.dribble.start(run, owner);
    F.clearPlans();
    return run;
  }

  /** Moves everything on by dt seconds. Returns true when the turn is over. */
  function advance(run, dt) {
    run.t = Math.min(run.t + dt, TURN_SECONDS);
    if (TURN_SECONDS - run.t < 1e-6) run.t = TURN_SECONDS; // adding up ticks can fall a hair short
    const s = smoothstep(run.t / TURN_SECONDS);
    const before = players.map((p) => ({ x: p.x, y: p.y }));

    for (const m of run.moves) {
      if (m.stopped) continue;
      const drawn = run.drawn.get(m.p);
      const x = lerp(m.sx, m.tx, s) + (drawn?.x || 0);
      const y = lerp(m.sy, m.ty, s) + (drawn?.y || 0);
      if (drawn && !F.playerOk(m.p, x, y)) continue;
      // A player stops when a step would bring him into another player.
      if (firstHit(m.p, x, y, players, GAP)) m.stopped = true;
      else { m.p.x = x; m.p.y = y; }
    }

    F.magnet.pull(run, dt);
    // Each arrow follows the path the player really took, pull included.
    players.forEach((p, i) => {
      const dx = p.x - before[i].x;
      const dy = p.y - before[i].y;
      if (Math.hypot(dx, dy) > 0.05) p.heading = Math.atan2(dy, dx);
    });
    if (run.dribble) F.dribble.move(run);

    const b = run.ball;
    if (b && !b.stopped) {
      const x = lerp(b.sx, b.tx, s);
      const y = lerp(b.sy, b.ty, s);
      // The ball stops when it meets a player, other than the one who played it.
      if (firstHit(ball, x, y, players.filter((p) => p !== b.passer))) b.stopped = true;
      else { ball.x = x; ball.y = y; }
    }

    // A player on the move who wins a ball that isn't flying takes it with him.
    if (!run.dribble && !(b && !b.stopped)) {
      const winner = F.holder();
      if (winner && winner !== b?.passer) run.dribble = F.dribble.start(run, winner);
    }

    return run.t >= TURN_SECONDS;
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
    if (Math.abs(ball.y - FIELD.cy) > GOAL_HALF) return null;
    if (ball.x > FIELD.right + B) return 'home';
    if (ball.x < FIELD.left - B) return 'away';
    return null;
  }

  F.turn = { create, advance, nudgeBall, goalScoredBy, TICK, TURN_SECONDS };
  F.constants.TURN_SECONDS = TURN_SECONDS;
})();

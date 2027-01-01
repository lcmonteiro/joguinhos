(function () {
  // Playing a turn out: everybody's plans happen at the same time, in small fixed
  // steps, and we check for goals. This file moves things; play.js decides what
  // happens to the match.
  const F = window.Football;
  const S = window.FootballScene;
  const { dist, clamp, lerp, smoothstep, angleDiff, firstHit, freeSpot, nearest } = window.Physics;
  const { FIELD, GOAL_HALF, BALL_R: B, posts, scene, headingOf } = S;
  const { players, ball } = scene;
  const { GAP, CONTACT, MAX_KICK } = F.constants;
  const { TURN_SECONDS, TICK } = window.FootballConfig.time;
  const { TURN_RATE } = window.FootballConfig.run;
  const { BAR } = window.FootballConfig.board;


  // How far along a pass or shot is at u (0..1) of the turn. It leaves the foot at
  // full speed and slows to a stop: its speed is the parabola 1.5 * (1 - u * u),
  // so it peaks as high as a player's run of the same length, but at the start.
  const kicked = (u) => (3 * u - u * u * u) / 2;

  /** Whether a kick to `to` is a shot: aimed on or past the goal line of the other team, between the posts. */
  function isShot(passer, to) {
    // Aimed at a post counts too.
    if (!passer || Math.abs(to.y - FIELD.cy) > GOAL_HALF + 2 * posts[0].r) return false;
    return S.TEAMS[passer.team].dir > 0 ? to.x >= FIELD.right - B : to.x <= FIELD.left + B;
  }

  /** Turns the current plans into a turn ready to be played, and clears them. */
  function create() {
    const { plans } = F.match;
    // A throw-in and a kick-off are always played, even with no target chosen.
    const ballPlan = F.match.ballPlan || F.forcedBall();
    const owner = F.holder();
    const run = {
      t: 0,
      clock: 0,
      end: TURN_SECONDS,       // when the turn is over (later if the ball is still in the air)
      travelled: 0,            // how far the ball has gone this turn
      // The furthest it can go: longer for a kick forwards than for one backwards.
      reach: ballPlan ? F.kickReach(ballPlan.x, ballPlan.y) : MAX_KICK,
      hop: null,               // the ball's flight through the air (bounce.js)
      dribble: null,
      off: new Map(),          // how far each player has been moved off his planned line (jostle.js)
      pulled: new Map(),       // how much of that the ball has pulled him (magnet.js)
      attracted: new Set(),    // the players the ball is drawing right now
      moves: [...plans].map(([p, plan]) => ({ p, sx: p.x, sy: p.y, tx: plan.x, ty: plan.y })),
      ball: ballPlan && {
        passer: owner, sx: ball.x, sy: ball.y, tx: ballPlan.x, ty: ballPlan.y, stopped: false,
        // A throw-in is never a shot.
        shot: !F.match.throwIn && isShot(owner, ballPlan),
        k: 0,                  // how far along it the ball has got
        rebounded: false,      // off a post: whoever kicked it may win it back
      },
    };
    // A shot is hit as hard as the longest kick, however near the goal is, so it
    // gets there before the turn is over.
    if (run.ball) run.ball.boost = run.ball.shot ? run.reach / Math.max(1, dist(ball, ballPlan)) : 1;
    // A pass or shot decides who is offside; a player keeping the ball ends it.
    if (ballPlan && owner) F.match.offside = F.match.noOffside ? [] : F.offside.positions(owner);
    else if (owner) F.match.offside = [];
    F.match.noOffside = false;
    // A player on the ball takes it with him, unless a pass or shot was planned.
    if (owner && !ballPlan) run.dribble = F.dribble.start(run, owner);
    // Running tires and resting restores, by what was planned: being pushed or pulled
    // by the ball does not count.
    for (const p of players) p.energy = F.energyAfter(p, plans.get(p));
    F.clearPlans();
    F.match.throwIn = null;
    F.match.kicker = null;
    return run;
  }

  /**
   * Whoever was pushed or pulled into a small area, and is still there when the turn
   * ends, steps out to the nearest free spot, taking the ball along if it is his.
   */
  function leaveAreas() {
    const owner = F.holder();
    for (const p of players) {
      if (!F.barred(p, p.x, p.y)) continue;
      const spot = freeSpot(p, players, {
        gap: GAP, maxRadius: 200, inside: (x, y) => F.playerOk(p, x, y) && !F.barred(p, x, y),
      });
      if (!spot) continue;
      if (p === owner && !goalScoredBy()) {
        Object.assign(ball, F.clampToPitch(ball.x + spot.x - p.x, ball.y + spot.y - p.y, B));
      }
      p.x = spot.x;
      p.y = spot.y;
    }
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

    F.magnet.pull(run, dt, before);
    // How fast everybody is coming, before the pushing and shoving.
    const velocity = new Map(players.map((p, i) => [p, { x: (p.x - before[i].x) / dt, y: (p.y - before[i].y) / dt }]));
    F.jostle.jostle(run, dt);
    F.bounce.fromClash(run, velocity);
    if (run.dribble) F.dribble.move(run);
    F.bounce.fly(run);

    const b = run.ball;
    if (b && !b.stopped) {
      const k = Math.min(1, kicked(Math.min(1, run.t / TURN_SECONDS)) * b.boost);
      let x = lerp(b.sx, b.tx, k);
      let y = lerp(b.sy, b.ty, k);
      const off = F.posts.rebound(b, b.k, k, x, y);
      if (off) { ({ x, y } = off); b.rebounded = true; }
      b.k = k;
      // The ball stops when it meets a player, other than the one who played it,
      // unless they meet so hard that it flies up.
      const hit = firstHit(ball, x, y, players.filter((p) => p !== b.passer || b.rebounded));
      if (hit) F.offside.touched(run, hit);
      if (!hit) { ball.x = x; ball.y = y; }
      else {
        const v = { x: (x - ball.x) / dt, y: (y - ball.y) / dt };
        if (!F.bounce.fromShot(run, hit, v) && !F.bounce.fromKick(run, hit, v, velocity.get(hit))) b.stopped = true;
      }
    }
    F.posts.clear();
    run.travelled += dist(from, ball);

    // A player on the move who wins a ball that isn't flying takes it with him.
    const flying = (run.ball && !run.ball.stopped) || (run.hop && !run.hop.done);
    if (!run.dribble && !flying) {
      const winner = F.holder();
      if (winner && (winner !== run.ball?.passer || run.ball.rebounded)) run.dribble = F.dribble.start(run, winner);
    }

    F.offside.check(run);
    face(run, before, dt);

    const over = run.t >= run.end || Boolean(run.offside);
    if (over) {
      F.match.zone = null; // the restart has been played
      leaveAreas();
    }
    return over;
  }

  const towardsBall = (p) => Math.atan2(ball.y - p.y, ball.x - p.x);

  /**
   * Turns everybody a step towards where he should look: at the ball when it is
   * drawing him, or when he has it and is standing, and a keeper without the ball
   * always (he steps sideways or back watching it); otherwise the way he is going
   * (which, on the ball, is where dribble.js then puts it: in front of him).
   */
  function face(run, before, dt) {
    const owner = run.dribble?.p || F.holder();
    players.forEach((p, i) => {
      const dx = p.x - before[i].x;
      const dy = p.y - before[i].y;
      const moved = Math.hypot(dx, dy) > 0.05;
      let want;
      if (run.attracted.has(p) || (p === owner && !moved) || (p.keeper && p !== owner)) want = towardsBall(p);
      else if (moved) want = Math.atan2(dy, dx);
      else return;
      const from = headingOf(p);
      p.heading = from + clamp(angleDiff(from, want), -TURN_RATE * dt, TURN_RATE * dt);
    });
  }

  /** Whoever has the ball now looks straight at it, so it is in front of him; so do the keepers. */
  function faceBall() {
    const owner = F.holder();
    // A thrower has it on his head, and keeps facing straight in.
    if (owner && owner !== F.match.throwIn) owner.heading = towardsBall(owner);
    for (const p of players) if (p.keeper && p !== owner) p.heading = towardsBall(p);
  }

  /** A ball a player ended up on top of is pushed out beside him, the way he was heading. */
  function nudgeBall(run) {
    if (!players.some((p) => dist(p, ball) < CONTACT)) return;
    // Favour the way the nearest player was heading.
    const near = nearest(players, ball.x, ball.y);
    const spot = freeSpot(ball, players, {
      gap: 1,
      inside: (x, y) => F.onPitch(x, y, B),
      prefer: F.jostle.running(run, near),
    });
    if (spot) { ball.x = spot.x; ball.y = spot.y; }
    F.posts.clear();
  }

  /** 'home' or 'away' when the ball is in a goal. */
  function goalScoredBy() {
    if (Math.abs(ball.y - FIELD.cy) > GOAL_HALF || ball.z > BAR) return null;
    if (ball.x > FIELD.right + B) return 'home';
    if (ball.x < FIELD.left - B) return 'away';
    return null;
  }

  /** Whether the ball has left the pitch: only a pass, a shot or a ball in the air can. */
  const wentOut = (run) => Boolean((run.ball || run.hop) && F.ballIsOut());

  F.turn = { create, advance, nudgeBall, faceBall, goalScoredBy, wentOut, TICK };
})();

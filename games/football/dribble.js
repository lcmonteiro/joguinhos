(function () {
  // Dribbling and stealing. A player who moves with the ball plays it in little
  // touches: the ball runs ahead, faster than he does, and he catches up with it.
  // While it is away from his feet, an opponent close to it can take it.
  const F = window.Football;
  const S = window.FootballScene;
  const { dist, clamp, lerp, nearest } = window.Physics;
  const { FIELD, BALL_R: B, scene } = S;
  const { players, ball } = scene;
  const { CONTACT, POSSESS } = F.constants;
  const { ballOk } = F;

  const TOUCH_EVERY = 55;        // a dribbling player touches the ball about this often (distance)
  const TOUCH_REACH = 24;        // how far a touch pushes the ball ahead of the player's feet
  const STEAL_REACH = CONTACT + 14; // an opponent this close to a loose ball can take it
  const STEAL_WAIT = 0.15;       // seconds after the ball changes feet before it can again

  /** The dribble of player p for the rest of his move, or null when he is not going anywhere. */
  function start(run, p, after = 0) {
    const m = run.moves.find((mv) => mv.p === p);
    if (!m || m.stopped) return null;
    const total = Math.hypot(m.tx - p.x, m.ty - p.y);
    if (total < 8) return null;
    return {
      p, m, total,
      x: p.x, y: p.y,                                    // where he started dribbling
      touches: Math.max(1, Math.round(total / TOUCH_EVERY)),
      from: Math.atan2(ball.y - p.y, ball.x - p.x),      // where the ball is around him
      reach: dist(p, ball),
      to: Math.atan2(m.ty - p.y, m.tx - p.x),            // where he is heading
      after,                                             // no stealing before this time
    };
  }

  function move(run) {
    const d = run.dribble;
    const p = d.p;
    // A player who is stopped leaves the ball where it is.
    if (d.m.stopped) { run.dribble = null; return; }
    const done = Math.min(1, Math.hypot(p.x - d.x, p.y - d.y) / d.total);
    const phaseOfTouch = done >= 0.999 ? 0 : (done * d.touches) % 1;
    // A quick push away, then he closes in on it again.
    const push = phaseOfTouch < 0.35 ? Math.sin((phaseOfTouch / 0.35) * (Math.PI / 2)) : (1 - phaseOfTouch) / 0.65;
    // The first touch also brings the ball round in front of him.
    const turned = Math.min(1, done * d.touches * 3);
    const swing = Math.atan2(Math.sin(d.to - d.from), Math.cos(d.to - d.from));
    const angle = d.from + swing * turned;
    const reach = lerp(d.reach, CONTACT + 1, turned) + TOUCH_REACH * push;
    let x = p.x + Math.cos(angle) * reach;
    let y = p.y + Math.sin(angle) * reach;
    if (!ballOk(x, y)) {
      x = clamp(x, FIELD.left + B, FIELD.right - B);
      y = clamp(y, FIELD.top + B, FIELD.bottom - B);
    }

    if (run.t >= d.after) {
      // Anyone the ball runs into takes it; an opponent also when it is loose and within his reach.
      const loose = Math.hypot(x - p.x, y - p.y) > POSSESS;
      const rivals = players.filter((q) => q !== p
        && Math.hypot(x - q.x, y - q.y) < (loose && q.team !== p.team ? STEAL_REACH : CONTACT));
      const taker = nearest(rivals, x, y);
      if (taker) {
        // It goes to his feet, on the side it came from.
        const a = Math.atan2(y - taker.y, x - taker.x);
        ball.x = taker.x + Math.cos(a) * (CONTACT + 1);
        ball.y = taker.y + Math.sin(a) * (CONTACT + 1);
        run.dribble = start(run, taker, run.t + STEAL_WAIT);
        return;
      }
    }
    ball.x = x;
    ball.y = y;
  }

  F.dribble = { start, move };
  F.constants.TOUCH_REACH = TOUCH_REACH;
})();

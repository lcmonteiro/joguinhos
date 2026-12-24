(function () {
  // Dribbling and stealing. A player who moves with the ball plays it in little
  // touches: the ball runs ahead, faster than he does, and he catches up with it.
  // While it is away from his feet, an opponent close to it can take it.
  const F = window.Football;
  const S = window.FootballScene;
  const { dist, lerp, smoothstep, angleDiff, nearest } = window.Physics;
  const { BALL_R: B, scene } = S;
  const { players, ball } = scene;
  const { CONTACT, POSSESS } = F.constants;
  const { ballOk, clampToPitch } = F;

  const TOUCH_EVERY = 55;        // a dribbling player touches the ball about this often (distance)
  const TOUCH_REACH = 24;        // how far a touch pushes the ball ahead of the player's feet
  const STEAL_REACH = CONTACT + 14; // an opponent with a loose ball this close in front of him can take it
  const STEAL_BACK = CONTACT + 1;   // and this close behind him (to his side, about 27): an oval
  const STEAL_WAIT = 0.15;       // seconds after the ball changes feet before it can again
  const RECEIVE = 0.5;           // seconds to bring a ball won on the run round in front of him
  const CLOSE = 0.25;            // in the last moments of a turn he gathers the ball to his foot

  /** The dribble of player p for the rest of his move, or null when he is not going anywhere. */
  function start(run, p, after = 0) {
    const m = run.moves.find((mv) => mv.p === p);
    if (!m) return null;
    const total = dist(p, { x: m.tx, y: m.ty });
    if (total < 8) return null;
    return {
      p, total,
      x: p.x, y: p.y,                                    // where he started dribbling
      touches: Math.max(1, Math.round(total / TOUCH_EVERY)),
      from: Math.atan2(ball.y - p.y, ball.x - p.x),      // where the ball is around him
      reach: dist(p, ball),
      to: Math.atan2(m.ty - p.y, m.tx - p.x),            // where he is heading
      after,                                             // no stealing before this time
      since: run.t,                                      // when he got the ball (0: had it already)
    };
  }

  function move(run) {
    const d = run.dribble;
    const p = d.p;
    const done = Math.min(1, dist(p, d) / d.total);
    const phaseOfTouch = done >= 0.999 ? 0 : (done * d.touches) % 1;
    // Goes from 1 to 0 as the turn ends. Pushed or pulled off his line, he may not
    // cover the distance his touches were counted on, so the last one is cut short.
    const open = Math.max(0, Math.min(1, (run.end - run.t) / CLOSE));
    // A quick push away, then he closes in on it again.
    const push = open * (phaseOfTouch < 0.35 ? Math.sin((phaseOfTouch / 0.35) * (Math.PI / 2)) : (1 - phaseOfTouch) / 0.65);
    // The first touch also brings the ball round in front of him. A ball won during
    // the turn (a pass received, a steal) comes round calmly, over RECEIVE seconds.
    const control = d.since > 0
      ? smoothstep(Math.min(1, (run.t - d.since) / RECEIVE))
      : Math.min(1, done * d.touches * 3);
    const turned = Math.max(1 - open, control);
    // In front of him: the way he is facing right now.
    const to = p.heading ?? d.to;
    const angle = d.from + angleDiff(d.from, to) * turned;
    // He only touches it ahead once it is under control.
    const reach = lerp(d.reach, CONTACT + 1, turned) + TOUCH_REACH * push * (d.since > 0 ? control : 1);
    let x = p.x + Math.cos(angle) * reach;
    let y = p.y + Math.sin(angle) * reach;
    if (!ballOk(x, y)) ({ x, y } = clampToPitch(x, y, B));

    if (run.t >= d.after) {
      // Anyone the ball runs into takes it; an opponent also when it is loose and within his reach.
      const loose = Math.hypot(x - p.x, y - p.y) > POSSESS;
      const rivals = players.filter((q) => q !== p
        && Math.hypot(x - q.x, y - q.y) < (loose && q.team !== p.team
          ? F.ovalReach(q, x, y, STEAL_REACH, STEAL_BACK) : CONTACT));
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

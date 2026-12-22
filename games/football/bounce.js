(function () {
  // The ball in the air. When it is hit hard from opposite sides at once (a fast
  // ball into a player coming the other way, or two opponents meeting head-on over
  // it) it pops up and flies in a parabola: x and y on the pitch, z above it.
  // While it is high it passes over everybody; once low it can be won again.
  const F = window.Football;
  const S = window.FootballScene;
  const { clamp, nearest } = window.Physics;
  const { WIDTH, HEIGHT, scene } = S;
  const { players, ball } = scene;
  const { CONTACT, MAX_KICK } = F.constants;

  const REACH_Z = 14;            // a player can play a ball no higher than this
  const HARD_BALL = 260;         // closing speed (per second) of ball and player that pops it up
  const AGAINST = 60;            // ...if the player is coming at it at least this fast
  const HARD_CLASH = 170;        // closing speed of two opponents that pops it up
  const NEAR = CONTACT + 12;     // how close to the ball both must be for that
  const CARRY = 0.55;            // flight across the pitch for each unit of closing speed
  const RISE = 0.4;              // height of the top of the flight, per unit across
  const AIR_SPEED = 260;         // how fast it crosses the pitch while in the air
  const MIN_AIR = 0.35;          // never quicker than this, so the hop can be seen

  /** Length of the curve flown: a parabola `across` long on the ground and `height` high. */
  function arcLength(across, height) {
    const n = 40;
    let length = 0;
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n;
      length += Math.hypot(across, 4 * height * (1 - 2 * u)) / n;
    }
    return length;
  }

  /**
   * Sends the ball up towards (dx, dy) with the given strength. The distance along
   * the parabola, added to what it has already travelled this turn, is never more
   * than the furthest a ball can go (MAX_KICK).
   */
  function launch(run, dx, dy, strength, touch) {
    const len = Math.hypot(dx, dy);
    const left = MAX_KICK - run.travelled;
    let across = clamp(strength * CARRY, 50, 180);
    let height = across * RISE;
    if (len < 1e-6 || left < 40) return false;
    const fit = Math.min(1, left / arcLength(across, height));
    across *= fit;
    height *= fit;
    const air = Math.max(MIN_AIR, across / AIR_SPEED);
    run.hop = {
      sx: ball.x, sy: ball.y,
      tx: clamp(ball.x + (dx / len) * across, 0, WIDTH),
      ty: clamp(ball.y + (dy / len) * across, 0, HEIGHT),
      across, height, length: arcLength(across, height),
      start: run.t, air,
      touch,                     // the team that touched it last
      done: false,
    };
    // A hop late in the turn still gets to come down.
    run.end = Math.max(run.end, run.t + air);
    run.ball = null;
    run.dribble = null;
    return true;
  }

  /**
   * The flying ball (moving at v) has run into player p (moving at pv). Returns
   * true when they met hard enough to send it up.
   */
  function fromKick(run, p, v, pv) {
    if (run.hop) return false;
    const d = Math.hypot(p.x - ball.x, p.y - ball.y) || 1;
    const nx = (p.x - ball.x) / d;
    const ny = (p.y - ball.y) / d;
    const against = -(pv.x * nx + pv.y * ny);       // the player's speed into the ball
    const closing = v.x * nx + v.y * ny + against;
    if (against < AGAINST || closing < HARD_BALL || v.x * pv.x + v.y * pv.y >= 0) return false;
    // It comes off him: away from his body, carried the way he was running.
    const ps = Math.hypot(pv.x, pv.y) || 1;
    const side = v.x * ny - v.y * nx < 0 ? -1 : 1;  // glance off to the side it was off-centre
    return launch(run, -nx + 0.5 * (pv.x / ps) - 0.4 * side * ny,
      -ny + 0.5 * (pv.y / ps) + 0.4 * side * nx, closing, p.team);
  }

  /** Two opponents meeting head-on over the ball squeeze it up. */
  function fromClash(run, velocity) {
    if (run.hop || (run.ball && !run.ball.stopped)) return false;
    const close = players.filter((p) => Math.hypot(p.x - ball.x, p.y - ball.y) <= NEAR);
    for (const a of close) {
      for (const b of close) {
        if (a.team !== 'home' || b.team !== 'away') continue;
        const va = velocity.get(a);
        const vb = velocity.get(b);
        const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const nx = (b.x - a.x) / d;
        const ny = (b.y - a.y) / d;
        const closing = (va.x - vb.x) * nx + (va.y - vb.y) * ny;
        if (closing < HARD_CLASH || va.x * vb.x + va.y * vb.y >= 0) continue;
        // Squirts out to the side it was on, leaning the way of the stronger run.
        const side = (ball.x - a.x) * -ny + (ball.y - a.y) * nx < 0 ? -1 : 1;
        const sx = va.x + vb.x;
        const sy = va.y + vb.y;
        const touch = Math.hypot(va.x, va.y) >= Math.hypot(vb.x, vb.y) ? a.team : b.team;
        return launch(run, -ny * side + sx / closing, nx * side + sy / closing, closing, touch);
      }
    }
    return false;
  }

  /** Moves a ball that is in the air to where it is at run.t. */
  function fly(run) {
    const hop = run.hop;
    if (!hop || hop.done) return;
    let u = Math.min(1, (run.t - hop.start) / hop.air);
    if (u > 0.9999) u = 1;
    ball.x = hop.sx + (hop.tx - hop.sx) * u;
    ball.y = hop.sy + (hop.ty - hop.sy) * u;
    ball.z = 4 * hop.height * u * (1 - u);
    // Coming down, the first player it reaches brings it under control.
    const trapper = u > 0.5 && ball.z <= REACH_Z && nearest(players, ball.x, ball.y, CONTACT);
    if (u >= 1 || trapper) {
      ball.z = 0;
      hop.done = true;
      if (trapper) hop.touch = trapper.team;
    }
  }

  F.bounce = { fromKick, fromClash, fly, arcLength };
  F.constants.REACH_Z = REACH_Z;
})();

(function () {
  // The ball in the air. When it is hit hard from opposite sides at once (a fast
  // ball into a player coming the other way, or two opponents meeting head-on over
  // it) it pops up and flies in a parabola: x and y on the pitch, z above it.
  // While it is high it passes over everybody; once low it can be won again.
  const F = window.Football;
  const S = window.FootballScene;
  const { dist, clamp, nearest } = window.Physics;
  const { WIDTH, HEIGHT, scene } = S;
  const { players, ball } = scene;
  const { CONTACT, BAR } = F.constants;
  const { REACH_Z, HARD_BALL, AGAINST, HARD_CLASH, NEAR_EXTRA, CARRY, RISE, AIR_SPEED, MIN_AIR,
    CHIP_WITHIN, CHIP_SPEED, CHIP_HEIGHT, CHIP_BEND,
    KEEPER_Z } = window.FootballConfig.air;
  const NEAR = CONTACT + NEAR_EXTRA; // how close to the ball two opponents must be to squeeze it up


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
   * than the furthest a ball can go (run.reach).
   */
  function launch(run, dx, dy, strength, touch, shape = null) {
    const len = Math.hypot(dx, dy);
    const left = run.reach - run.travelled;
    let across = shape ? shape.across : clamp(strength * CARRY, 50, 180);
    let height = shape ? shape.height : across * RISE;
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
      u: 0,                      // how far along it the ball has got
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
    const d = dist(p, ball) || 1;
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

  /**
   * A pass or shot (moving at v) has run into an opponent (moving at pv). Kicked from
   * close to him, it bounces up, even if he is standing still, and never above the bar.
   * What counts is the speed they meet at: a defender coming at the ball adds his
   * speed to it, and the bounce goes higher and further; one moving away takes his
   * off, and it stays lower and shorter. The angle they meet at matters: dead centre it pops up high and carries straight on over
   * him; the further off centre, the more it glances away to that side and the lower
   * it stays. The keeper saves it as before.
   */
  function fromShot(run, p, v, pv) {
    const b = run.ball;
    if (run.hop || !b.passer || b.rebounded || p.keeper || p.team === b.passer.team) return false;
    // The ball as he meets it: its speed less his.
    const rx = v.x - pv.x;
    const ry = v.y - pv.y;
    const speed = Math.hypot(rx, ry);
    if (Math.hypot(ball.x - b.sx, ball.y - b.sy) > CHIP_WITHIN || speed < CHIP_SPEED) return false;
    // How much harder, or softer, than off a defender who is standing still.
    const power = clamp(speed / (Math.hypot(v.x, v.y) || 1), 0.5, 1.5);
    const across = clamp(dist(ball, { x: b.tx, y: b.ty }) * power, 50, 180);
    // The angle between the way they are closing and the line to his middle.
    const nx = p.x - ball.x;
    const ny = p.y - ball.y;
    const hit = Math.atan2(rx * ny - ry * nx, rx * nx + ry * ny);
    const way = Math.atan2(v.y, v.x) - CHIP_BEND * hit;
    const height = Math.min(BAR - 1, CHIP_HEIGHT * (0.4 + 0.6 * Math.max(0, Math.cos(hit))) * power);
    return launch(run, Math.cos(way), Math.sin(way), 0, b.passer.team, { across, height });
  }

  /** Two opponents meeting head-on over the ball squeeze it up. */
  function fromClash(run, velocity) {
    if (run.hop || (run.ball && !run.ball.stopped)) return false;
    const close = players.filter((p) => dist(p, ball) <= NEAR);
    for (const a of close) {
      for (const b of close) {
        if (a.team !== 'home' || b.team !== 'away') continue;
        const va = velocity.get(a);
        const vb = velocity.get(b);
        const d = dist(a, b) || 1;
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
    const x = hop.sx + (hop.tx - hop.sx) * u;
    const y = hop.sy + (hop.ty - hop.sy) * u;
    ball.z = 4 * hop.height * u * (1 - u);
    // Low enough, it comes off a post like any other ball.
    const spot = F.posts.rebound(hop, hop.u, u, x, y) || { x, y };
    ball.x = spot.x;
    ball.y = spot.y;
    hop.u = u;
    // Coming down, the first player it reaches brings it under control.
    // A keeper uses his hands: he stops it higher up, on the way up too (but not in
    // the first moments, or he would catch again what has just come off him).
    const keeper = u > 0.2 && ball.z <= KEEPER_Z
      && players.find((p) => p.keeper && dist(p, ball) <= CONTACT);
    const trapper = keeper || (u > 0.5 && ball.z <= REACH_Z && nearest(players, ball.x, ball.y, CONTACT));
    if (u >= 1 || trapper) {
      ball.z = 0;
      hop.done = true;
      if (trapper) hop.touch = trapper.team;
    }
  }

  F.bounce = { fromShot, fromKick, fromClash, fly, arcLength };
})();

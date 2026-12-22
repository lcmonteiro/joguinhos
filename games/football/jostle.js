(function () {
  // Shoulder to shoulder. A player may run any path; whoever is in the way feels
  // him coming, is pressed aside bit by bit and presses back, which slows and
  // bends the runner's path too. Two players never end up on top of each other.
  const F = window.Football;
  const { players } = window.FootballScene.scene;
  const { dist } = window.Physics;
  const { GAP } = F.constants;

  const SOFT = 8;                // the pressure starts this far before they touch
  const SOFT_RATE = 6;           // how quickly the soft pressure moves them apart
  const SIDEWAYS = 0.6;          // how much they slip past rather than shove straight on
  const GIVE = 0.75;             // share of the push taken by a player who isn't running

  /**
   * Moves p by (dx, dy), as far as the pitch (and a keeper's box) allows, and
   * remembers it so his planned run carries on from where he now is.
   * Returns true when he moved all the way.
   */
  function shift(run, p, dx, dy) {
    let mx = dx;
    let my = dy;
    if (!F.playerOk(p, p.x + mx, p.y + my)) {
      // Slide along the edge.
      if (F.playerOk(p, p.x + mx, p.y)) my = 0;
      else if (F.playerOk(p, p.x, p.y + my)) mx = 0;
      else return false;
    }
    p.x += mx;
    p.y += my;
    const off = run.off.get(p) || { x: 0, y: 0 };
    run.off.set(p, { x: off.x + mx, y: off.y + my });
    return mx === dx && my === dy;
  }

  /** The direction of p's run this turn, or null when he isn't running. */
  function running(run, p) {
    const m = run.moves.find((mv) => mv.p === p);
    if (!m) return null;
    const len = Math.hypot(m.tx - m.sx, m.ty - m.sy);
    return len > 0 ? { x: (m.tx - m.sx) / len, y: (m.ty - m.sy) / len } : null;
  }

  /** Pushes p away from q (along nx, ny), slipping to one side of the runner's line. */
  function push(run, p, nx, ny, amount, line) {
    let x = nx;
    let y = ny;
    if (line) {
      const side = line.x * ny - line.y * nx < 0 ? -1 : 1;
      x += -line.y * side * SIDEWAYS;
      y += line.x * side * SIDEWAYS;
    }
    const len = Math.hypot(x, y);
    return shift(run, p, (x / len) * amount, (y / len) * amount);
  }

  /** Separates a and b by `amount`, sharing it by who is running. */
  function part(run, a, b, d, amount) {
    const nx = d > 0.01 ? (b.x - a.x) / d : 1;
    const ny = d > 0.01 ? (b.y - a.y) / d : 0;
    const da = running(run, a);
    const db = running(run, b);
    const shareB = da && !db ? GIVE : db && !da ? 1 - GIVE : 0.5;
    // Whoever is stuck against the edge leaves the rest to the other.
    const okB = push(run, b, nx, ny, amount * shareB, db || da);
    const okA = push(run, a, -nx, -ny, amount * (okB ? 1 - shareB : 1), da || db);
    if (!okA && okB) push(run, b, nx, ny, amount * (1 - shareB), null);
  }

  function pairs(fn) {
    for (let i = 0; i < players.length; i++) {
      for (let j = i + 1; j < players.length; j++) {
        const a = players[i];
        const b = players[j];
        fn(a, b, dist(a, b));
      }
    }
  }

  /** One step of pressure between players who are close. */
  function jostle(run, dt) {
    pairs((a, b, d) => {
      const near = a.r + b.r + SOFT;
      if (d < near && (running(run, a) || running(run, b))) part(run, a, b, d, (near - d) * SOFT_RATE * dt);
    });
    // Then make sure nobody overlaps; parting one pair can squeeze another.
    for (let pass = 0; pass < 4; pass++) {
      pairs((a, b, d) => {
        const touch = a.r + b.r + GAP;
        if (d < touch - 0.01) part(run, a, b, d, touch - d);
      });
    }
  }

  F.jostle = { jostle, shift, running };
})();

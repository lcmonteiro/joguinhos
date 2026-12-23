(function () {
  // The pull of the ball. A player who is near the ball, or whose run takes him
  // near it, is drawn towards it to win it. While somebody has the ball only his
  // opponents feel it, and the player who has just passed or shot never does.
  // It bends a run but does not lengthen it: a running player covers the same
  // distance, just in another direction. A standing player is drawn over.
  // It draws a player further and harder when it is in front of him (his oval).
  const F = window.Football;
  const { dist } = window.Physics;
  const { players, ball } = window.FootballScene.scene;
  const { CONTACT, FRONT } = F.constants;

  const PULL_RANGE = 70;         // the ball pulls players this close to it
  const PULL_SPEED = 160;        // how fast it pulls a player right next to it (per second)
  const PULL_MAX = 55;           // how far it can draw a player off his plan in one turn

  /**
   * Moves the players near the ball a little towards it, for one step of the turn.
   * `before` is where everybody was when the step started.
   */
  function pull(run, dt, before) {
    const owner = run.dribble ? run.dribble.p : F.holder();
    const passer = run.ball?.passer;
    run.attracted.clear();
    if (ball.z > F.constants.REACH_Z) return;
    players.forEach((p, i) => {
      if (p === passer || (owner && p.team === owner.team)) return;
      const d = dist(p, ball);
      const oval = F.stretch(p, ball.x, ball.y);
      const range = PULL_RANGE * oval;
      if (d > range) return;
      run.attracted.add(p);
      if (d <= CONTACT + 1) return;
      const used = run.pulled.get(p) || 0;
      // Stronger the closer he is.
      const step = Math.min(PULL_SPEED * oval * (1.5 - d / range) * dt, d - (CONTACT + 1), PULL_MAX * oval - used);
      if (step <= 0) return;
      let dx = ((ball.x - p.x) / d) * step;
      let dy = ((ball.y - p.y) / d) * step;
      if (F.jostle.running(run, p)) {
        // Turn this step of his run towards the ball, keeping its length.
        const vx = p.x - before[i].x;
        const vy = p.y - before[i].y;
        const len = Math.hypot(vx + dx, vy + dy);
        const k = len > 1e-6 ? Math.hypot(vx, vy) / len : 0;
        dx = (vx + dx) * k - vx;
        dy = (vy + dy) * k - vy;
      }
      F.jostle.shift(run, p, dx, dy);
      run.pulled.set(p, used + step);
    });
  }

  F.magnet = { pull };
  F.constants.PULL_RANGE = PULL_RANGE;
  F.constants.PULL_FRONT = PULL_RANGE * FRONT; // the furthest it ever reaches
})();

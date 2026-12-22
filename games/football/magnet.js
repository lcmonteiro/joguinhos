(function () {
  // The pull of the ball. A player who is near the ball, or whose run takes him
  // near it, is drawn towards it to win it. While somebody has the ball only his
  // opponents feel it, and the player who has just passed or shot never does.
  const F = window.Football;
  const { dist } = window.Physics;
  const { players, ball } = window.FootballScene.scene;
  const { CONTACT } = F.constants;

  const PULL_RANGE = 70;         // the ball pulls players this close to it
  const PULL_SPEED = 160;        // how fast it pulls a player right next to it (per second)
  const PULL_MAX = 55;           // how far it can draw a player off his plan in one turn

  /** Moves the players near the ball a little towards it, for one step of the turn. */
  function pull(run, dt) {
    const owner = run.dribble ? run.dribble.p : F.holder();
    const passer = run.ball?.passer;
    run.attracted.clear();
    if (ball.z > F.constants.REACH_Z) return;
    for (const p of players) {
      if (p === passer || (owner && p.team === owner.team)) continue;
      const d = dist(p, ball);
      if (d > PULL_RANGE) continue;
      run.attracted.add(p);
      if (d <= CONTACT + 1) continue;
      const used = run.pulled.get(p) || 0;
      // Stronger the closer he is.
      const step = Math.min(PULL_SPEED * (1.5 - d / PULL_RANGE) * dt, d - (CONTACT + 1), PULL_MAX - used);
      if (step <= 0) continue;
      F.jostle.shift(run, p, ((ball.x - p.x) / d) * step, ((ball.y - p.y) / d) * step);
      run.pulled.set(p, used + step);
    }
  }

  F.magnet = { pull };
  F.constants.PULL_RANGE = PULL_RANGE;
})();

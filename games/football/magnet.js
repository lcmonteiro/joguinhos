(function () {
  // The pull of the ball. A player who is near the ball, or whose run takes him
  // near it, is drawn towards it to win it. While somebody has the ball only his
  // opponents feel it, and the player who has just passed or shot never does.
  // Players still can't go through each other.
  const F = window.Football;
  const { dist, firstHit } = window.Physics;
  const { players, ball } = window.FootballScene.scene;
  const { GAP, CONTACT } = F.constants;

  const PULL_RANGE = 70;         // the ball pulls players this close to it
  const PULL_SPEED = 160;        // how fast it pulls a player right next to it (per second)
  const PULL_MAX = 55;           // how far it can draw a player off his plan in one turn

  /** Moves the players near the ball a little towards it, for one step of the turn. */
  function pull(run, dt) {
    const owner = run.dribble ? run.dribble.p : F.holder();
    const passer = run.ball?.passer;
    for (const p of players) {
      if (p === passer || (owner && p.team === owner.team)) continue;
      const d = dist(p, ball);
      if (d > PULL_RANGE || d <= CONTACT + 1) continue;
      const drawn = run.drawn.get(p) || { x: 0, y: 0, used: 0 };
      // Stronger the closer he is.
      const step = Math.min(PULL_SPEED * (1.5 - d / PULL_RANGE) * dt, d - (CONTACT + 1), PULL_MAX - drawn.used);
      if (step <= 0) continue;
      const dx = ((ball.x - p.x) / d) * step;
      const dy = ((ball.y - p.y) / d) * step;
      if (!F.playerOk(p, p.x + dx, p.y + dy) || firstHit(p, p.x + dx, p.y + dy, players, GAP)) continue;
      p.x += dx;
      p.y += dy;
      run.drawn.set(p, { x: drawn.x + dx, y: drawn.y + dy, used: drawn.used + step });
    }
  }

  F.magnet = { pull };
  F.constants.PULL_RANGE = PULL_RANGE;
})();

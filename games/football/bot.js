(function () {
  // The computer opponent: it fills in the red team's plans for a turn.
  const F = window.Football;
  const S = window.FootballScene;
  const { dist, clamp } = window.Physics;
  const { FIELD, scene } = S;
  const { players, ball } = scene;
  const { MAX_KICK, CONTACT } = F.constants;
  const { holder, spotOf, limitPlayer, firstStop, setPlayerPlan, setBallPlan } = F;

  const CPU = 'away';

  /** The computer (red) attacks the left goal. */
  function plan() {
    const mine = players.filter((p) => p.team === CPU);
    const keeper = mine.find((p) => p.keeper);
    const field = mine.filter((p) => !p.keeper);
    const owner = holder();
    const goalY = FIELD.cy;

    // Keeper: stay on the line facing the ball, and go for it when it comes close.
    if (owner !== keeper) {
      const close = dist(ball, keeper) < 90 && owner?.team !== CPU;
      if (close) setPlayerPlan(keeper, ball.x, ball.y);
      else setPlayerPlan(keeper, FIELD.right - 22, clamp(ball.y, goalY - 35, goalY + 35));
    }

    let receiver = null;         // stands still to take the kick-off pass
    if (owner?.team === CPU) {
      if (owner === F.match.kickoffTaker) {
        // Pass to a team-mate with a clear lane; with none, turn.js picks the nearest.
        receiver = field.filter((r) => r !== owner)
          .filter((r) => { const end = firstStop(r.x, r.y); return end && dist(end, r) < CONTACT + 8; })
          .sort((a, b) => dist(a, ball) - dist(b, ball))[0];
        if (receiver) setBallPlan(receiver.x, receiver.y);
      } else if (owner === F.match.throwIn) {
        // Throw to the most advanced team-mate it can reach, else straight in.
        const open = field.filter((r) => r !== owner && dist(r, ball) <= MAX_KICK)
          .filter((r) => { const end = firstStop(r.x, r.y); return end && dist(end, r) < CONTACT + 8; })
          .sort((a, b) => a.x - b.x)[0];
        if (open) setBallPlan(open.x, open.y);
      } else if (owner === keeper) {
        // Clear it up the pitch.
        setBallPlan(keeper.x - MAX_KICK, clamp(ball.y + (Math.random() - 0.5) * 200, FIELD.top + 60, FIELD.bottom - 60));
      } else if (owner.x - FIELD.left < 330) {
        // Close enough: shoot.
        setBallPlan(FIELD.left - 12, goalY + (Math.random() - 0.5) * 90);
      } else {
        // Pass to a more advanced team-mate if the lane is clear, otherwise run with it.
        let pass = null;
        for (const r of field) {
          if (r === owner || r.x > owner.x - 40) continue;
          const spot = limitPlayer(r, r.x - 60, r.y + (goalY - r.y) * 0.3);
          const dest = spot || { x: r.x, y: r.y };
          const path = firstStop(dest.x, dest.y);
          if (path && dist(path, dest) < CONTACT + 8 && (!pass || dest.x < pass.dest.x)) pass = { r, dest, spot };
        }
        if (pass) {
          if (pass.spot) F.match.plans.set(pass.r, pass.spot);
          setBallPlan(pass.dest.x, pass.dest.y);
        } else {
          const run = setPlayerPlan(owner, owner.x - 100, owner.y + (goalY - owner.y) * 0.25);
          // With no ball move planned he dribbles; if he can't move, he nudges it ahead.
          if (!run) setBallPlan(owner.x - (CONTACT + 1), owner.y);
        }
      }
    }

    // Everybody else: attackers push forward, defenders press the ball or hold their shape.
    const others = field.filter((p) => p !== owner);
    const byBall = [...others].sort((a, b) => dist(a, ball) - dist(b, ball));
    byBall.forEach((p, i) => {
      if (F.match.plans.has(p) || p === receiver) return;
      if (owner?.team === CPU) {
        setPlayerPlan(p, p.x - 80, p.y + (goalY - p.y) * 0.2);
      } else if (i < 2) {
        setPlayerPlan(p, ball.x, ball.y); // chase the ball, or press whoever has it
      } else {
        const spot = spotOf(p);
        setPlayerPlan(p, spot.x + (ball.x - FIELD.cx) * 0.5, spot.y);
      }
    });
  }

  F.bot = { plan };
})();

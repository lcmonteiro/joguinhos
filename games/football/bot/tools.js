(function () {
  // What bot rules use to read the pitch. Nothing here looks at the blue team's plans.
  const F = window.Football;
  const { dist, clamp, lerp } = window.Physics;
  const { FIELD, scene } = window.FootballScene;
  const { players, ball } = scene;
  const { MAX_MOVE, CONTACT } = F.constants;
  const { limitPlayer, limitBall } = F;

  const CPU = F.bot.team;
  const GOAL = { x: FIELD.right, y: FIELD.cy }; // the goal red defends
  // Only the presser comes nearer the ball than this: any closer and the ball
  // draws a player to it (magnet.js).
  const CLEAR = F.constants.PULL_RANGE + window.FootballConfig.cpu.clearExtra;

  const foes = () => players.filter((p) => p.team !== CPU);
  /** How far the nearest opponent is from a spot. */
  const room = (spot) => Math.min(...foes().map((p) => dist(p, spot)));

  /** Whether the ball can be passed along the ground from where it is to `to`. */
  function open(to, passer, receiver) {
    const end = limitBall(to.x, to.y);
    if (!end || dist(end, to) > 4) return false;
    const dx = to.x - ball.x;
    const dy = to.y - ball.y;
    const len2 = dx * dx + dy * dy || 1;
    return players.every((p) => {
      if (p === passer || p === receiver) return true;
      const t = clamp(((p.x - ball.x) * dx + (p.y - ball.y) * dy) / len2, 0, 1);
      // Opponents get a wider berth: they step into the lane.
      const margin = p.team === CPU ? 2 : 14;
      return Math.hypot(p.x - ball.x - dx * t, p.y - ball.y - dy * t) > CONTACT + margin;
    });
  }

  /** Who takes which place: the pairing with the least running in total. */
  function assign(who, places) {
    let best = { cost: Infinity, pairs: [] };
    (function search(i, left, cost, pairs) {
      if (cost >= best.cost) return;
      if (i === who.length || !left.length) { best = { cost, pairs }; return; }
      for (const place of left) {
        search(i + 1, left.filter((l) => l !== place), cost + dist(who[i], place), [...pairs, [who[i], place]]);
      }
    })(0, places, 0, []);
    return best.pairs;
  }

  const inside = (x, y) => ({ x: clamp(x, FIELD.left + 60, FIELD.right - 60), y: clamp(y, FIELD.top + 40, FIELD.bottom - 40) });

  /** The point `gap` from `from` on the way to the goal red defends. */
  function goalSide(from, gap) {
    const t = Math.min(1, gap / (dist(from, GOAL) || 1));
    return inside(lerp(from.x, GOAL.x, t), lerp(from.y, GOAL.y, t));
  }

  /** How near the straight run from p to `to` comes to the ball. */
  function passes(p, to) {
    const dx = to.x - p.x;
    const dy = to.y - p.y;
    const t = clamp(((ball.x - p.x) * dx + (ball.y - p.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
    return Math.hypot(p.x + dx * t - ball.x, p.y + dy * t - ball.y);
  }

  /**
   * The spot nearest to `place` that p can run to without joining in on the ball:
   * he ends well away from it and does not cross it on the way.
   */
  function stayOff(p, place) {
    const spots = [limitPlayer(p, place.x, place.y), p];
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12;
      const [x, y] = [Math.cos(a), Math.sin(a)];
      spots.push(limitPlayer(p, ball.x + x * (CLEAR + 5), ball.y + y * (CLEAR + 5)));
      spots.push(limitPlayer(p, p.x + x * MAX_MOVE, p.y + y * MAX_MOVE));
    }
    const near = Math.min(dist(p, ball), CLEAR) - 1; // one already close only has to leave
    const clear = spots.filter((s) => s && dist(s, ball) >= CLEAR && passes(p, s) >= near);
    clear.sort((a, b) => dist(a, place) - dist(b, place));
    return clear[0] || limitPlayer(p, place.x, place.y) || p;
  }

  F.botTools = { GOAL, CLEAR, foes, room, open, assign, inside, goalSide, stayOff };
})();

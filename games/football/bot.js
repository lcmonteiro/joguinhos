(function () {
  // The computer opponent: it fills in the red team's plans for a turn. It plays
  // by the basic ideas of football, so that watching it teaches them:
  //
  // - with the ball, "casa grande" (a big house): spread across the width and the
  //   length of the pitch, and move into empty space where a pass can reach you;
  // - without it, "casa pequena" (a small house): close together between the ball
  //   and your own goal. Only one player goes to the ball; a second stays behind
  //   him as cover. The other two mark by zone: an opponent who comes into a zone
  //   is marked close, from the goal side.
  //
  // It only looks at where everybody is now, never at the blue team's plans.
  const F = window.Football;
  const S = window.FootballScene;
  const { dist, clamp, lerp } = window.Physics;
  const { FIELD, scene } = S;
  const { players, ball } = scene;
  const { MAX_MOVE, MAX_KICK, CONTACT } = F.constants;
  const { holder, limitPlayer, limitBall, setPlayerPlan, setBallPlan } = F;

  const CPU = 'away';            // red, which attacks the left goal
  const SHOOT_FROM = 330;        // how far from the goal line it shoots
  const WING = 65;               // how far in from the side line a wide player stands
  const FREE = 55;               // a team-mate with no opponent this close is free
  const PRESSED = 90;            // an opponent this close to the ball is pressing
  const ZONE = 190;              // how far from the middle of his zone a defender goes to mark
  const MARK = 34;               // how close he stands to the opponent he marks
  const BEHIND = 130;            // an opponent this far behind the ball is left alone
  const GOAL = { x: FIELD.right, y: FIELD.cy }; // the goal red defends
  // Only the presser comes nearer the ball than this: any closer and the ball
  // draws a player to it (magnet.js).
  const CLEAR = F.constants.PULL_RANGE + 8;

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

  /** "Casa grande": the places of the team with the ball, far apart. */
  function bigHouse(count) {
    const top = FIELD.top + WING;
    const bottom = FIELD.bottom - WING;
    if (count > 3) {
      // The keeper has it: two wide at the back, two up the pitch.
      return [
        inside(FIELD.right - 160, top), inside(FIELD.right - 160, bottom),
        inside(FIELD.cx - 40, FIELD.cy - 110), inside(FIELD.cx - 40, FIELD.cy + 110),
      ];
    }
    // One on each wing, and the third ahead (ball at the back) or behind (ball up front).
    return [
      inside(ball.x - 100, top), inside(ball.x - 100, bottom),
      inside(ball.x > FIELD.cx ? ball.x - 230 : ball.x + 160, FIELD.cy),
    ];
  }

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

  /**
   * "Casa pequena", marking by zone: one covers on the ball's way to goal, and two
   * hold a zone each behind him. An opponent in a zone is marked from the goal
   * side, so that he is never left far away with a clear run at goal.
   */
  function defend(defenders, owner) {
    const middle = lerp(FIELD.cy, ball.y, 0.45);
    const zone = (y) => ({ x: clamp(ball.x + 150, FIELD.left + 60, FIELD.right - 90), y });
    const cover = goalSide(ball, CLEAR + 7);
    const places = [cover, zone(middle - 90), zone(middle + 90)];
    if (defenders.length > places.length) places.push(zone(middle));
    const pairs = assign(defenders, places);
    const targets = new Map(pairs);
    const free = pairs.filter(([, place]) => place !== cover);
    // The opponents off the ball, the nearest to goal first.
    const threats = foes()
      .filter((q) => !q.keeper && q !== owner && dist(q, ball) > CONTACT + 8 && q.x > ball.x - BEHIND)
      .sort((a, b) => dist(a, GOAL) - dist(b, GOAL));
    for (const q of threats) {
      let near = -1;
      free.forEach(([, place], i) => {
        if (dist(place, q) < ZONE && (near < 0 || dist(place, q) < dist(free[near][1], q))) near = i;
      });
      if (near < 0) continue;
      const [[p]] = free.splice(near, 1);
      targets.set(p, goalSide(q, MARK));
    }
    for (const [p, place] of targets) {
      const spot = stayOff(p, place);
      setPlayerPlan(p, spot.x, spot.y);
    }
  }

  /**
   * Into empty space: of the spots p can reach this turn, the one that is near his
   * place in the shape, away from everybody and open to a pass.
   */
  function intoSpace(p, place, taken) {
    const spots = [p, limitPlayer(p, place.x, place.y)];
    for (const radius of [50, 100, MAX_MOVE]) {
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        spots.push(limitPlayer(p, p.x + Math.cos(a) * radius, p.y + Math.sin(a) * radius));
      }
    }
    let best = null;
    for (const spot of spots) {
      if (!spot) continue;
      const mates = Math.min(...taken.map((t) => dist(t, spot)));
      const value = Math.min(room(spot), 100) + Math.min(mates, 130) * 0.6
        + (dist(spot, ball) <= MAX_KICK && open(spot, holder(), p) ? 40 : 0) - dist(spot, place) * 0.9;
      if (!best || value > best.value) best = { spot, value };
    }
    return best.spot;
  }

  /** The best team-mate to pass to, aiming where he is going; `ok` filters the choices. */
  function bestPass(owner, mates, ok = () => true) {
    let best = null;
    for (const r of mates) {
      if (r === owner) continue;
      const to = F.match.plans.get(r) || { x: r.x, y: r.y };
      const gain = ball.x - to.x; // how much nearer the goal
      const free = room(to);
      if (dist(ball, to) < 60 || free < FREE || !ok(gain) || !open(to, owner, r)) continue;
      const value = gain + Math.min(free, 120);
      if (!best || value > best.value) best = { r, to, value };
    }
    return best;
  }

  /** Runs with the ball into the space ahead. */
  function carry(owner) {
    const spots = [-0.9, -0.45, 0, 0.45, 0.9]
      .map((a) => limitPlayer(owner, owner.x - Math.cos(a) * 110, owner.y + Math.sin(a) * 110))
      .filter(Boolean);
    const value = (s) => (owner.x - s.x) + Math.min(room(s), 100) - Math.abs(s.y - FIELD.cy) * 0.15;
    spots.sort((a, b) => value(b) - value(a));
    // With no ball move planned he dribbles; if he can't move, he nudges it ahead.
    if (spots[0]) F.match.plans.set(owner, spots[0]);
    else setBallPlan(owner.x - (CONTACT + 1), owner.y);
  }

  function play(owner, keeper, field) {
    if (owner === F.match.kicker) {
      const mate = F.kickoffMate();
      setBallPlan(mate.x, mate.y);
      return;
    }
    if (owner !== keeper && owner !== F.match.throwIn && owner.x - FIELD.left < SHOOT_FROM) {
      // Close enough: shoot, unless somebody is right in the way.
      const x = FIELD.left - 12;
      const y = FIELD.cy + (Math.random() - 0.5) * 90;
      const stop = F.firstStop(x, y);
      if (stop && dist(ball, stop) > 80) { setBallPlan(x, y); return; }
    }
    // A thrower and a keeper have to get rid of it, so they pass any way.
    const mustPass = owner === keeper || owner === F.match.throwIn;
    let pass = bestPass(owner, field, (gain) => gain > (mustPass ? -Infinity : 50));
    // Under pressure, sideways or back to a free team-mate beats losing it.
    if (!pass && room(ball) < PRESSED) pass = bestPass(owner, field);
    if (pass) setBallPlan(pass.to.x, pass.to.y);
    else if (owner === keeper) {
      setBallPlan(keeper.x - MAX_KICK, clamp(ball.y + (Math.random() - 0.5) * 200, FIELD.top + 60, FIELD.bottom - 60));
    } else if (owner !== F.match.throwIn) carry(owner);
  }

  /** The computer (red) attacks the left goal. */
  function plan() {
    const mine = players.filter((p) => p.team === CPU);
    const keeper = mine.find((p) => p.keeper);
    const field = mine.filter((p) => !p.keeper);
    const owner = holder();

    // Keeper: stay on the line facing the ball. He goes for it when it is close and
    // he is the nearest to it; then no other red player does.
    let keeperGoes = false;
    if (owner !== keeper) {
      keeperGoes = owner?.team !== CPU && dist(ball, keeper) < 90
        && field.every((p) => dist(keeper, ball) < dist(p, ball));
      if (keeperGoes) setPlayerPlan(keeper, ball.x, ball.y);
      else setPlayerPlan(keeper, FIELD.right - 22, clamp(ball.y, FIELD.cy - 35, FIELD.cy + 35));
    }

    if (owner?.team === CPU) {
      // The one a kick-off is for waits for it.
      const receiver = owner === F.match.kicker ? F.kickoffMate() : null;
      const others = field.filter((p) => p !== owner && p !== receiver);
      // Where team-mates will be: each new run keeps away from these.
      const taken = [owner, ...(receiver ? [receiver] : [])];
      for (const [p, place] of assign(others, bigHouse(others.length))) {
        const spot = intoSpace(p, place, taken);
        setPlayerPlan(p, spot.x, spot.y);
        taken.push(spot);
      }
      // The runs come first, so a pass can be played into the space ahead of one.
      play(owner, keeper, field);
      return;
    }

    // Without the ball: one goes for it, getting goal side first, and the others mark.
    const [presser, ...others] = [...field].sort((a, b) => dist(a, ball) - dist(b, ball));
    if (keeperGoes) {
      defend([presser, ...others], owner); // one of them is the cover
      return;
    }
    const press = presser.x > ball.x ? ball : goalSide(ball, CONTACT - 6);
    setPlayerPlan(presser, press.x, press.y);
    defend(others, owner);
  }

  F.bot = { plan };
})();
